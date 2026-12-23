
import path from 'path';
import fs from 'fs';
import { Express } from 'express';
import type { AnySchemaObject } from 'ajv';
import { apiReference } from '@scalar/express-api-reference';
import fetch from 'node-fetch';
import {
  IAdminForth,
  IAdminForthAuthenticatedEndpointOptions,
  IAdminForthEndpointOptions,
  IAdminForthExpressRouteSchema,
  IAdminForthNoAuthEndpointOptions,
  IExpressHttpServer,
  HttpExtra,
  IAdminForthHttpResponse,
} from '../types/Back.js';
import { WebSocket, WebSocketServer } from 'ws';
import { WebSocketClient } from './common.js';
import http from 'http';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import { afLogger } from '../modules/logger.js';
import { ADMINFORTH_CLIENT_ID_HEADER, runWithRequestContext } from '../modules/requestContext.js';
import * as z from 'zod';
import multer from 'multer';
import { createRequire } from 'module';
import { renderSpaBuildingPage, renderViteStartingPage } from './startingPages.js';

// express is a peer dependency, so resolve it from the host project at runtime
// instead of a static JSON import (which would hard-link a peer dep at parse time).
const require = createRequire(import.meta.url);
const expressVersion: string = require('express/package.json').version;
const expressMajor = Number(expressVersion.split('.')[0]);

function replaceAtStart(string, substring) {
  if (string.startsWith(substring)) {
    return string.slice(substring.length);
  }
  return string;
}

async function proxyTo(url, res) {
  const actual = await fetch(url);
  actual.headers.forEach((v, n) => res.setHeader(n, v));
  actual.body.pipe(res);
}

function parseCookiesString(cookiesString: string): Array<{
  key: string, 
  value: string
}> {
  const parts = cookiesString.split('; ');
  const result = [];
  parts.forEach(part => {
    const [key, value] = part.split(/=(.*)/);
    result.push({key, value});
  });
  return result;
}

// 101 upgrade response is already sent when websocket connection is established, so auth hooks can't change it
const WS_HANDSHAKE_RESPONSE: IAdminForthHttpResponse = {
  setHeader: () => {},
  setStatus: () => {},
  blobStream: () => {
    throw new Error('Websocket handshake response has no body');
  },
};

function getHeaderString(headers: Record<string, any>, name: string): string | undefined {
  const value = headers[name];
  return typeof value === 'string' ? value : undefined;
}

async function parseExpressCookie(req): Promise<
  Array<{
    key: string, 
    value: string
  }>
> {
  const cookies = req.headers.cookie;
  if (!cookies) {
    return [];
  }
  return parseCookiesString(cookies);
}

const EXPRESS_ROUTE_SCHEMA = Symbol('adminforth.express.withSchema');
const EXPRESS_REGEXP_LEADING_SLASH_RE = /^\\\//;
const EXPRESS_REGEXP_OPTIONAL_TRAILING_SLASH_RE = /\\\/\?\(\?=\\\/\|\$\)\$$/;
const EXPRESS_REGEXP_PARAM_CAPTURE_RE = /\(\?:\(\[\^\\\/]\+\?\)\)/g;
const EXPRESS_REGEXP_ESCAPED_SLASH_RE = /\\\//g;
const EXPRESS_REGEXP_TRAILING_DOLLAR_RE = /\$$/;
const EXPRESS_REGEXP_LEADING_CARET_RE = /^\^/;
type MulterParser = (req: any, res: any, callback: (error?: unknown) => void) => void;

type RegisteredExpressRouteSchema = IAdminForthExpressRouteSchema & {
  request?: AnySchemaObject;
  response?: AnySchemaObject;
};

type SchemaAnnotatedHandler = ((...args: any[]) => any) & {
  [EXPRESS_ROUTE_SCHEMA]?: RegisteredExpressRouteSchema;
};

type ZodSchemaLike = {
  _zod?: unknown;
  _def?: unknown;
  safeParse?: (...args: any[]) => any;
};

function isZodSchemaLike(schema: unknown): schema is ZodSchemaLike {
  return !!schema
    && typeof schema === 'object'
    && 'safeParse' in schema
    && typeof (schema as ZodSchemaLike).safeParse === 'function'
    && ('_zod' in schema || '_def' in schema);
}

function normalizeExpressRuntimeSchema(schema: unknown): AnySchemaObject | undefined {
  if (!schema) {
    return undefined;
  }

  if (isZodSchemaLike(schema)) {
    return z.toJSONSchema(schema as any, { target: 'draft-07' }) as AnySchemaObject;
  }

  return schema as AnySchemaObject;
}

function normalizeExpressLayerRegexpSource(regexpSource: string): string {
  return regexpSource
    .replace(EXPRESS_REGEXP_LEADING_SLASH_RE, '/')
    .replace(EXPRESS_REGEXP_OPTIONAL_TRAILING_SLASH_RE, '')
    .replace(EXPRESS_REGEXP_PARAM_CAPTURE_RE, ':param')
    .replace(EXPRESS_REGEXP_ESCAPED_SLASH_RE, '/')
    .replace(EXPRESS_REGEXP_TRAILING_DOLLAR_RE, '')
    .replace(EXPRESS_REGEXP_LEADING_CARET_RE, '');
}

class ExpressServer implements IExpressHttpServer {

  expressApp: Express;
  adminforth: IAdminForth;
  server: http.Server;
  schemaAwareRouteRegistrationPatched = false;
  uploadParser: MulterParser;
  pendingEndpointRegistrations: Array<() => void> = [];

  constructor(adminforth: IAdminForth) {
    this.adminforth = adminforth;
    this.uploadParser = multer({
      storage: multer.memoryStorage(),
    }).any();
  }

  setupSpaServer() {
    const prefix = this.adminforth.config.baseUrl

    const slashedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;

    // Express 5 (path-to-regexp v8) requires named wildcards instead of a bare `*`.
    // `{*splat}` is an optional catch-all so the SPA route also matches the base path itself
    // (e.g. `/admin` as well as `/admin/...`; `/` as well as `/foo` when baseUrl is empty).
    let assetsRoute = `${slashedPrefix}assets/*splat`;
    let spaCatchAll = prefix ? `${prefix}{*splat}` : '/{*splat}';
    if (expressMajor === 4) {
      assetsRoute = `${slashedPrefix}assets/*`;
      spaCatchAll = `${prefix}*`;
    }

    const setRobotsHeader = (req, res, next) => {
      if (this.adminforth.config.hideFromSearchEngines) {
        res.setHeader('X-Robots-Tag', 'noindex');
      }
      next();
    };

    if (this.adminforth.runningHotReload) {
      const viteStartingPage = renderViteStartingPage(this.adminforth);
      const handler = async (req, res) => {
        // proxy using fetch to webpack dev server 
        try {
          if (this.adminforth.codeInjector.devServerPort === null) {
            throw new Error('Dev server port is not set');
          }
          await proxyTo(`http://localhost:${this.adminforth.codeInjector.devServerPort}${req.url}`, res);
        } catch (e) {
          res.status(503).send(viteStartingPage);
          return;
        }
      }
      this.expressApp.get(assetsRoute, handler);
      afLogger.trace(`®️ Registering SPA serve handler', ${assetsRoute}`);
      this.expressApp.get(spaCatchAll, setRobotsHeader, handler);
     

    } else {
      const spaBuildingPage = renderSpaBuildingPage(this.adminforth);
      const codeInjector = this.adminforth.codeInjector;
      this.expressApp.get(assetsRoute, (req, res) => {
        if (req.url?.includes('..')) {
          res.status(400).send('Invalid path');
          return;
        }
        // normalized from the root, so an encoded ../ can't leave the serve folder
        const fullPath = path.join(codeInjector.getServeDir(), path.normalize(`/${decodeURIComponent(replaceAtStart(req.path, prefix))}`));
        res.sendFile(
          fullPath,
          {
            cacheControl: false,
            dotfiles: 'allow',
            // store for a year
            headers: {
              'Cache-Control': 'public, max-age=31536000',
              'Pragma': 'public',
            }
          }
        , (err) => {
          if (err && !res.headersSent) {
            res.status(404).send('Not found');
          }
        });
      })

      this.expressApp.get(spaCatchAll, setRobotsHeader, async (req, res) => {
        const fullPath = path.join(codeInjector.getServeDir(), 'index.html');
        
        let fileExists = true;
        try { 
          await fs.promises.access(fullPath, fs.constants.F_OK);
        } catch (e) {
          fileExists = false;
        }
        if (!fileExists) {
          res.status(503).send(spaBuildingPage);
          return;
        }
        res.sendFile(fullPath, { 
          dotfiles: 'allow',
          cacheControl: false,
          headers: { 
            'Content-Type': 'text/html', 
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
         } });
      });
    }
  }

  setupWsServer() {
    let base = this.adminforth.config.baseUrl || '';
    if (base.endsWith('/')) {
      base = base.slice(0, -1); 
    }

    this.server = http.createServer(this.expressApp);
    // the SPA sends only subscribe, unsubscribe and ping frames, and anyone can open the socket without a session
    const wss = new WebSocketServer({ server: this.server, path: `${base}/afws`, maxPayload: 64 * 1024 });
    afLogger.info(`${this.adminforth.formatAdminForth()} 🚂 Using express v${expressVersion}`);
    afLogger.info(`${this.adminforth.formatAdminForth()} 🌐 WebSocket server started`);
    // Handle WebSocket connections
    wss.on('connection', async (ws, req) => {
      // set before any await: ws emits 'error' on a malformed frame, and an unhandled one kills the process.
      // ws closes the socket itself
      ws.on('error', (e) => afLogger.warn(`WebSocket error: ${e.message}`));
      try {
        const cookies = await parseExpressCookie(req);
        const url = new URL(req.url, 'http://localhost');
        const extra: HttpExtra = {
          body: {},
          query: Object.fromEntries(url.searchParams),
          headers: req.headers as Record<string, string>,
          cookies,
          requestUrl: req.url,
          meta: {},
          response: WS_HANDSHAKE_RESPONSE,
          websocket: 'handshake',
        };
        const reauthorizeExtra: HttpExtra = { ...extra, websocket: 'reauthorize' };
        const authorize = () => this.adminforth.auth.authorizeByCookies({
          cookies, response: WS_HANDSHAKE_RESPONSE, extra: reauthorizeExtra,
        });

        const result = await this.adminforth.auth.authorizeByCookies({ cookies, response: WS_HANDSHAKE_RESPONSE, extra });
        if (result.status === 'verifyFailed') {
          throw result.error;
        }
        if (ws.readyState !== WebSocket.OPEN) {
          return;
        }

        this.adminforth.websocket.registerWsClient(
          new WebSocketClient({
            id: randomUUID(),
            clientId: url.searchParams.get('clientId') || undefined,
            // user denied by adminUserAuthorize connects as anonymous, same as without auth cookie. Closing the socket
            // instead would make frontend reconnect instantly, over and over
            adminUser: result.status === 'ok' ? result.adminUser : null,
            authorize,
            send: (data) => ws.send(data),
            close: () => ws.close(),
            onMessage: (handler) => ws.on('message', handler),
            onClose: (handler) => ws.on('close', handler),
          })
        );
      } catch (e) {
        afLogger.error(`Failed to handle WS connection ${e}`);
        // unregistered socket would stay open and silent, so the browser would never subscribe or reconnect
        ws.close();
      }
    });
  }

  serve(app) {
    this.expressApp = app;
    this.expressApp.use((req, res, next) => this.runInRequestContext(req, next));
    this.patchSchemaAwareRouteRegistration();
    this.flushPendingEndpointRegistrations();
    // Express 5 exposes the router as `app.router`; Express 4 used the internal `app._router`.
    const stack = ((this.expressApp as any)?._router ?? (this.expressApp as any)?.router)?.stack;
    if (Array.isArray(stack)) {
      this.registerSchemaAwareStack(stack, '');
    }
    this.setupWsServer();
    this.adminforth.setupEndpoints(this);
    this.setupOpenApiRoutes();
    this.setupSpaServer();
  }

  flushPendingEndpointRegistrations() {
    this.pendingEndpointRegistrations.splice(0).forEach((registerEndpoint) => {
      registerEndpoint();
    });
  }

  listen(...args) {
    this.server.listen(...args);
  }

  getInternalApiOrigin(): string | undefined {
    const address = this.server?.address();

    if (!address || typeof address === 'string') {
      return undefined;
    }

    return `http://127.0.0.1:${(address as AddressInfo).port}`;
  }


  runInRequestContext<T>(req, callback: () => T): T {
    return runWithRequestContext({
      websocketClientId: getHeaderString(req.headers, ADMINFORTH_CLIENT_ID_HEADER),
      remoteAddress: req.socket.remoteAddress,
    }, callback);
  }
  

  authorize(handler) {
    return async (req, res, next) => {
      return this.runInRequestContext(req, async () => {
        const cookies = await parseExpressCookie(req);
        const result = await this.adminforth.auth.authorizeByCookies({
          cookies,
          response: res,
          extra: {
            body: req.body,
            query: req.query,
            headers: req.headers,
            cookies: cookies as any,
            requestUrl: req.url,
            meta: {},
            response: res
          },
        });

        if (result.status === 'verifyFailed') {
          // this might happen if e.g. database intialization in progress.
          // so we can't answer with 401 (would logout user)
          // reproduced during usage of listRowsAutoRefreshSeconds
          afLogger.error(result.error.stack);
          res.status(500).send('Failed to verify JWT token - something went wrong');
          return;
        }
        if (result.status !== 'ok') {
          res.status(401).send('Unauthorized by AdminForth');
          return;
        }

        req.adminUser = result.adminUser;
        return handler(req, res, next);
      }).catch(next);
    };
  }

  withSchema(schema, handler) {
    const wrapped = ((...args: any[]) => handler(...args)) as SchemaAnnotatedHandler;
    wrapped[EXPRESS_ROUTE_SCHEMA] = {
      ...schema,
      request: normalizeExpressRuntimeSchema(schema.request),
      response: normalizeExpressRuntimeSchema(schema.response),
    };
    return wrapped;
  }

  translatable(handler) {
    // same as authorize, but injects tr function into request
    return async (req, res, next) => {
      const tr = (msg: string, category: string, params: any, pluralizationNumber?: number): Promise<string> => this.adminforth.tr(msg, category, req.headers['accept-language'], params, pluralizationNumber);
      req.tr = tr;
      return handler(req, res, next);
    }
  }

  patchSchemaAwareRouteRegistration() {
    if (this.schemaAwareRouteRegistrationPatched) {
      return;
    }

    const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

    methods.forEach((method) => {
      const original = this.expressApp[method]?.bind(this.expressApp);
      if (!original) {
        return;
      }

      this.expressApp[method] = ((path, ...handlers) => {
        this.registerSchemaAwareRoute([method], path, handlers);
        return original(path, ...handlers);
      }) as any;
    });

    const originalUse = this.expressApp.use?.bind(this.expressApp);
    if (originalUse) {
      this.expressApp.use = ((...args) => {
        const [firstArg, ...restArgs] = args;
        const path = typeof firstArg === 'string' || Array.isArray(firstArg)
          ? firstArg
          : '';
        const handlers = path ? restArgs : args;

        this.flattenHandlers(handlers).forEach((handler) => {
          if (Array.isArray((handler as any)?.stack)) {
            this.registerSchemaAwareStack((handler as any).stack, path);
          }
        });
        return originalUse(...args);
      }) as any;
    }

    this.schemaAwareRouteRegistrationPatched = true;
  }

  registerSchemaAwareRoute(methods, path, handlers) {
    const flatHandlers = this.flattenHandlers(handlers);
    const schema = flatHandlers.find((handler) => (handler as SchemaAnnotatedHandler)?.[EXPRESS_ROUTE_SCHEMA])?.[EXPRESS_ROUTE_SCHEMA];

    if (!schema || (!schema.request && !schema.response)) {
      return;
    }

    const normalizedMethods = methods.filter((method, index, allMethods) => {
      if (!method || method === '_all') {
        return false;
      }

      if (method === 'head' && allMethods.includes('get')) {
        return false;
      }

      return allMethods.indexOf(method) === index;
    });

    const routePaths = Array.isArray(path) ? path : [path];
    routePaths.forEach((routePath) => {
      if (typeof routePath !== 'string') {
        return;
      }

      normalizedMethods.forEach((method) => {
        this.adminforth.openApi.registerApiSchema({
          method: method.toUpperCase(),
          path: routePath,
          description: schema.description,
          agent: schema.agent,
          request_schema: schema.request,
          response_schema: schema.response,
          meta: schema.meta,
          handler: undefined as never,
        });
      });
    });
  }

  registerSchemaAwareStack(stack, prefix) {
    const prefixes = this.flattenPaths(prefix);

    stack.forEach((layer) => {
      if (layer.route) {
        const methods = Object.keys(layer.route.methods || {}).filter((method) => layer.route.methods[method]);
        const handlers = (layer.route.stack || []).map((routeLayer) => routeLayer.handle);
        this.registerSchemaAwareRoute(methods, this.combineRoutePaths(prefixes, layer.route.path), handlers);
        return;
      }

      const nestedStack = layer.handle?.stack;
      if (!Array.isArray(nestedStack)) {
        return;
      }

      const layerPath = this.extractLayerPath(layer);
      const nestedPrefix = this.combineRoutePaths(prefixes, layerPath);
      this.registerSchemaAwareStack(nestedStack, nestedPrefix);
    });
  }

  combineRoutePaths(prefixes, paths) {
    return prefixes.flatMap((prefix) => this.flattenPaths(paths).map((path) => {
      if (!prefix) return path || '/';
      if (!path || path === '/') return prefix;
      return `${prefix.endsWith('/') ? prefix.slice(0, -1) : prefix}${path.startsWith('/') ? path : `/${path}`}`;
    }));
  }

  extractLayerPath(layer) {
    if (typeof layer.path === 'string') {
      return layer.path;
    }

    const regexpSource = layer.regexp?.source;
    if (typeof regexpSource !== 'string') {
      return '';
    }

    if (layer.regexp?.fast_slash) {
      return '';
    }

    return normalizeExpressLayerRegexpSource(regexpSource);
  }

  flattenHandlers(handlers) {
    return handlers.flat(Infinity);
  }

  flattenPaths(paths) {
    const flattened = (Array.isArray(paths) ? paths : [paths]).flat(Infinity);
    const stringPaths = flattened.filter((path): path is string => typeof path === 'string');
    return stringPaths.length ? stringPaths : [''];
  }

  setupOpenApiRoutes() {
    let base = this.adminforth.config.baseUrl || '';
    if (base.endsWith('/')) {
      base = base.slice(0, -1);
    }

    const openApiJsonPath = `${base}/api/v1/openapi.json`;

    // the schema maps the whole admin API and its exact version, so only signed-in admins get it
    this.expressApp.get(openApiJsonPath, this.authorize((req, res) => {
      res.json(this.adminforth.openApi.renderOpenApiDocument());
    }));

    this.expressApp.use(`${base}/api-docs`, this.authorize(apiReference({
      url: openApiJsonPath,
      theme: 'saturn',
    })));
  }

  endpoint(options: IAdminForthAuthenticatedEndpointOptions): void;
  endpoint(options: IAdminForthNoAuthEndpointOptions): void;
  endpoint(options: IAdminForthEndpointOptions) {
    const {
      method='GET',
      path,
      handler,
      noAuth=false,
      description,
      request_schema,
      response_schema,
      agent,
      target='json'
    } = options;
    if (!path.startsWith('/')) {
      throw new Error(`Path must start with /, got: ${path}`);
    }
    const fullPath = `${this.adminforth.config.baseUrl}/adminapi/v1${path}`;
    const normalizedRequestSchema = normalizeExpressRuntimeSchema(request_schema);
    const normalizedResponseSchema = normalizeExpressRuntimeSchema(response_schema);
    const registeredApiSchema = (normalizedRequestSchema || normalizedResponseSchema)
      ? this.adminforth.openApi.registerApiSchema({
        method,
        noAuth,
        path: fullPath,
        description,
        request_schema: normalizedRequestSchema,
        response_schema: normalizedResponseSchema,
        agent,
        handler,
      })
      : null;

    const expressHandler = async (req, res) => this.runInRequestContext(req, async () => {
      const abortController = new AbortController();
      res.on('close', () => {
        if(req.destroyed) {
          abortController.abort();
        }
      });
      // Enforce JSON-only for mutation HTTP methods
      // AdminForth API endpoints accept only application/json for POST, PUT, PATCH, DELETE
      // If you need other content types, use a custom server endpoint.
      const method = (req.method || '').toUpperCase();
      const contentTypeHeader = (req.headers?.['content-type'] || '').toString();
      if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        const expectedContentType = target === 'upload' ? 'multipart/form-data' : 'application/json';
        const hasExpectedContentType = contentTypeHeader.toLowerCase().startsWith(expectedContentType);
        if (!hasExpectedContentType) {
          const passed = contentTypeHeader || 'undefined';
          res.status(415).send(`AdminForth API endpoint supports only requests with Content-Type: ${expectedContentType}, when you passed: ${passed}. Please use custom server endpoint if you really need this content type`);
          return;
        }
      }
      if (target === 'upload') {
        try {
          await new Promise<void>((resolve, reject) => {
            this.uploadParser(req, res, (error?: unknown) => {
              if (error) {
                reject(error);
                return;
              }

              resolve();
            });
          });
          if (!(req as any).file && Array.isArray((req as any).files) && (req as any).files.length) {
            (req as any).file = (req as any).files[0];
          }
        } catch (error) {
          afLogger.error(`Failed to parse multipart form-data body, ${error}`);
          res.status(400).send('Invalid multipart/form-data body');
          return;
        }
      }
      let body = req.body || {};
      if (typeof body === 'string' && target === 'json') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          afLogger.error(`Failed to parse body, ${e}`);
          res.status(400).send('Invalid JSON body');
          return;
        }
      }

      const requestValidation = this.adminforth.openApi.validateRequestSchema(registeredApiSchema, body);
      if (!requestValidation.valid) {
        res.status(400).json({
          error: 'Request body validation failed',
          details: requestValidation.errors,
        });
        return;
      }
      
      const query = req.query;
      const adminUser = req.adminUser;
      // lower request headers
      const headers = req.headers;
      const cookies = await parseExpressCookie(req);

      const response = {
        headers: [],
        status: 200,
        message: undefined,

        setHeader(name, value) {
          afLogger.trace(`🪲Setting header, ${name}, ${value}`);
          this.headers.push([name, value]);
        },
        
        setStatus(code, message) {
          this.status = code;
          this.message = message;
        },

        blobStream() {
          return res;
        }
        
      };

      const requestUrl = req.url;

      const acceptLang = headers['accept-language'];
      const tr = (msg: string, category: string, params: any, pluralizationNumber?: number): Promise<string> => this.adminforth.tr(msg, category, acceptLang, params, pluralizationNumber);
      const input = { body, query, headers, cookies, adminUser, response, requestUrl, _raw_express_req: req, _raw_express_res: res, tr, abortSignal: abortController.signal};
      
      let output;
      if (expressMajor === 5) {
        output = await handler(input);
      } else if (expressMajor === 4) {
        // Express 4 does not support async handlers, so we need to wrap it in a try/catch
        try {
          output = await handler(input);
        } catch (e) {
          afLogger.error(`Error in handler ${e}`);
          afLogger.error(e.stack);

          const expressErrorCallback = this.adminforth.config.expressErrorCallback;
          
          if (expressErrorCallback) {
            try {
              await expressErrorCallback({
                error: e,
                adminforth: this.adminforth,
                extra: {
                  body,
                  query,
                  headers,
                  cookies: cookies as any,
                  requestUrl,
                  meta: {},
                  response,
                },
              });
            } catch (callbackError) {
              afLogger.error(`Error in expressErrorCallback ${callbackError}`);
              afLogger.error(callbackError?.stack);
            }
          }

          res.status(500).send('Internal server error');
          return;
        }
      }

      response.headers.forEach(([name, value]) => {
        // setHeader replaces previous value, so cookies set by hooks would be lost behind auth cookie
        if (name.toLowerCase() === 'set-cookie') {
          res.append(name, value);
        } else {
          res.setHeader(name, value);
        }
      });
      res.status(response.status);
      if (response.message) {
        res.send(response.message);
        return;
      }
      if (output === null) {
        // nothing should be returned anymore
        return;
      }

      const responseValidation = this.adminforth.openApi.validateResponseSchema(registeredApiSchema, output);
      if (!responseValidation.valid) {
        res.status(500).json({
          error: 'Response validation failed',
          details: responseValidation.errors,
        });
        return;
      }

      res.json(output);
    });

    const registerEndpoint = () => {
      afLogger.trace(`👂 Adding endpoint ${method} ${fullPath}`);
      this.expressApp[method.toLowerCase()](fullPath, noAuth ? expressHandler : this.authorize(expressHandler));
    };

    if (this.expressApp) {
      registerEndpoint();
      return;
    }

    this.pendingEndpointRegistrations.push(registerEndpoint);
  }

}

export default ExpressServer;
