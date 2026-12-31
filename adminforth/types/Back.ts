import type { Express, Request, Response } from 'express';
import type { AnySchemaObject } from 'ajv';
import type { Writable } from 'stream';
import type { ZodType } from 'zod';

import { ActionCheckSource, AdminForthFilterOperators, AdminForthSortDirections, AllowedActionsEnum, AdminForthResourcePages,
  type AdminForthComponentDeclaration, 
  type AdminUser, type AllowedActionsResolved, 
  type AdminForthBulkActionCommon, 
  type AdminForthForeignResourceCommon,
  type AdminForthResourceColumnCommon,
  type AdminForthResourceInputCommon,
  type AdminForthComponentDeclarationFull,
  type AdminForthConfigMenuItem,
  type AdminForthMenuContribution,
  type AnnouncementBadgeResponse,
  type AdminForthResourceColumnInputCommon,
  type ColumnMinMaxValue,
} from './Common.js';

export const PERIOD_UNITS = ['s', 'm', 'h', 'd'] as const;
export type PeriodUnit = typeof PERIOD_UNITS[number];
export type PeriodString = `${bigint}${PeriodUnit}`;
export type RateLimitString = `${bigint}/${PeriodString}`;

export interface ICodeInjector {
  srcFoldersToSync: Object;
  allComponentNames: Object;
  devServerPort: number;

  getServeDir(): string;
  getSpaDir(): string;
  registerCustomComponent(filePath: string): void;
  spaTmpPath(): string;
}

export interface IConfigValidator {
  validateConfig(): void;
  validateAfterPluginsActivation(): void;
  postProcessAfterDiscover(resource: AdminForthResource): void;
}

export interface IAdminForthHttpResponse {
    setHeader: (key: string, value: string) => void,
    setStatus: (code: number, message?: string) => void,
    blobStream: () => Writable,
};

export interface IAdminForthEndpointHandlerInput {
  body: any;
  adminUser: AdminUser | undefined;
  query: {[key: string]: any};
  headers: {[key: string]: any};
  cookies: Array<{ key: string, value: string }>;
  response: IAdminForthHttpResponse;
  requestUrl: string;
  abortSignal: AbortSignal;
  _raw_express_req: Request;
  _raw_express_res: Response;
  tr: ITranslateFunction;
}

export interface IAdminForthAuthenticatedEndpointHandlerInput extends IAdminForthEndpointHandlerInput {
  adminUser: AdminUser;
}

export type AgentToolMeta = {
  /**
   * @deprecated Will be removed in AdminForth v5. With `@adminforth/mcp` 3.7.1 or newer it changes nothing: the agent
   * asks for approval before every endpoint without `onlyReadsData: true`. Older versions of the plugin still read it.
   */
  requiresHumanApproval?: boolean;
  hiddenFromAgents?: boolean;
  onlyReadsData?: boolean;
  idempotent?: boolean;
  callsExternalServices?: boolean;
};

export type AgentResourceMeta = {
  hiddenFromAgents?: boolean;
};

export interface IAdminForthEndpointOptionsBase {
  method: string,
  path: string,
  description?: string,
  request_schema?: AnySchemaObject,
  response_schema?: AnySchemaObject,
  agent?: AgentToolMeta,
  meta?: Record<string, unknown>,
  target?: 'json' | 'upload',
}

export interface IAdminForthAuthenticatedEndpointOptions extends IAdminForthEndpointOptionsBase {
  noAuth?: false,
  handler: (input: IAdminForthAuthenticatedEndpointHandlerInput) => void | Promise<any>,
}

export interface IAdminForthNoAuthEndpointOptions extends IAdminForthEndpointOptionsBase {
  noAuth: true,
  handler: (input: IAdminForthEndpointHandlerInput) => void | Promise<any>,
}

export type IAdminForthEndpointOptions =
  | IAdminForthAuthenticatedEndpointOptions
  | IAdminForthNoAuthEndpointOptions;

export type AdminForthExpressSchemaInput = AnySchemaObject | ZodType;

export interface IAdminForthExpressRouteSchema {
  /**
   * Detailed OpenAPI operation description for a custom Express route.
   */
  description?: string;

  /**
   * JSON schema or Zod schema describing the request body for a custom Express route.
   */
  request?: AdminForthExpressSchemaInput;

  /**
   * JSON schema or Zod schema describing the JSON response body for a custom Express route.
   */
  response?: AdminForthExpressSchemaInput;

  /**
   * AdminForth agent metadata.
   */
  agent?: AgentToolMeta;

  /**
   * Internal metadata for AdminForth integrations. This is not rendered in the OpenAPI document.
   */
  meta?: Record<string, unknown>;
}

export interface IRegisteredApiSchema {
  method: string;
  path: string;
  description?: string;
  agent?: AgentToolMeta;
  meta?: Record<string, unknown>;
  request_schema?: AnySchemaObject;
  response_schema?: AnySchemaObject;
  handler?: (input: IAdminForthEndpointHandlerInput) => void | Promise<any>;
}

export interface IAdminForthApiValidationError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message?: string;
  params: {[key: string]: any};
}

export interface IAdminForthApiValidationResult {
  valid: boolean;
  errors?: IAdminForthApiValidationError[];
}

export interface IOpenApiRegistry {
  registeredSchemas: IRegisteredApiSchema[];

  registerApiSchema(options: IAdminForthEndpointOptions): IRegisteredApiSchema;
  register_api_schema(options: IAdminForthEndpointOptions): IRegisteredApiSchema;
  validateRequestSchema(route: IRegisteredApiSchema | null, payload: any): IAdminForthApiValidationResult;
  validateResponseSchema(route: IRegisteredApiSchema | null, payload: any): IAdminForthApiValidationResult;
  renderOpenApiDocument(): {[key: string]: any};
}

/**
 * Implement this interface to create custom HTTP server adapter for AdminForth.
 */
export interface IHttpServer {

  // constructor(adminforth: IAdminForth): void;

  /**
   * Sets up HTTP server to serve AdminForth SPA.
   * if hotReload is true, it should proxy all requests and headers to Vite dev server at `http://localhost:5173$\{req.url\}`
   * otherwise it should serve AdminForth SPA from dist folder. See Express for example.
   */
  setupSpaServer(): void;

  /**
   * Method which should register endpoint in HTTP server.
   * 
   * @param options : Object with method, path and handler properties.
   */
  endpoint(options: IAdminForthAuthenticatedEndpointOptions): void;
  endpoint(options: IAdminForthNoAuthEndpointOptions): void;

}


export interface IExpressHttpServer extends IHttpServer {

  /**
   * Call this method to serve AdminForth SPA from Express instance.
   * @param app : Express instance
   */
  serve(app: Express): void;

  /**
   * Method to start listening on port.
   */
  listen(port: number, callback: Function): void;
  listen(port: number, host: string, callback: Function): void;

  /**
   * Returns an internal HTTP origin for same-process/server API calls.
   */
  getInternalApiOrigin(): string | undefined;

  /**
   * Method (middleware) to wrap express endpoints with authorization check.
   * Adds adminUser to request object if user is authorized. Drops request with 401 status if user is not authorized.
   * @param callable : Function which will be called if user is authorized.
   * 
   * 
   * @example
   * ```ts
   * expressApp.get('/myApi', authorize((req, res) => {
   *  console.log('User is authorized', req.adminUser);
   *  res.json({ message: 'Hello World' });
   * }));
   * ```
   * 
   */  
  authorize(callable: (...args: any[]) => any): (...args: any[]) => any;

  /**
   * Method (middleware) to inject translation helper into Express request object.
   */
  translatable(callable: (...args: any[]) => any): (...args: any[]) => any;

  /**
   * Registers OpenAPI schemas for a custom Express route.
   *
   * Wrap this around the handler passed to `app.get/post/...`.
   * If you also need authorization, make `withSchema` the outer wrapper:
   *
   * ```ts
  * import * as z from 'zod';
  *
   * app.get('/myApi', admin.express.withSchema({
   *   description: 'Returns current user profile',
  *   response: z.object({ user: z.unknown() }),
   * }, admin.express.authorize((req, res) => {
   *   res.json({ user: { pk: req.adminUser.pk, username: req.adminUser.username } });
   * })));
   * ```
   */
  withSchema(schema: IAdminForthExpressRouteSchema, callable: (...args: any[]) => any): (...args: any[]) => any;
}

export interface ITranslateFunction {
  (
    msg: string,
    category: string,
    params?: any,
    pluralizationNumber?: number
  ): Promise<string>;
}

// Omit <Request, 'param'> is used to remove 'param' method from Request type for correct docs generation
export interface IAdminUserExpressRequest extends Omit<Request, 'protocol' | 'param' | 'unshift'> {
  adminUser: AdminUser;
}

export interface ITranslateExpressRequest extends Omit<Request, 'protocol' | 'param' | 'unshift'> {
  tr: ITranslateFunction;
}

export interface IAdminForthSingleFilter {
  field?: string;
  operator?: AdminForthFilterOperators.EQ | AdminForthFilterOperators.NE
  | AdminForthFilterOperators.GT | AdminForthFilterOperators.LT | AdminForthFilterOperators.GTE
  | AdminForthFilterOperators.LTE | AdminForthFilterOperators.LIKE | AdminForthFilterOperators.ILIKE
  | AdminForthFilterOperators.IN | AdminForthFilterOperators.NIN | AdminForthFilterOperators.IS_EMPTY | AdminForthFilterOperators.IS_NOT_EMPTY;
  value?: any;
  rightField?: string;
  insecureRawSQL?: string;
  insecureRawNoSQL?: any;
}
export interface IAdminForthAndOrFilter {
  operator: AdminForthFilterOperators.AND | AdminForthFilterOperators.OR;
  subFilters: Array<IAdminForthAndOrFilter | IAdminForthSingleFilter>
}

export interface IAdminForthSort {
  field: string, 
  direction: AdminForthSortDirections 
}

export interface IAdminForthDataSourceConnector {

  client: any;

  /** True in a connector which builds its queries with `this.compileSqlFilter` or `this.walkFilter` when `strictFilters` is set. */
  supportsStrictFilters?: boolean;

  /** `strictFilters` of the data source, set by AdminForth. */
  strictFilters?: boolean;

  /** Protocol of the data source url, for example `postgresql`, set by AdminForth. */
  databaseType?: string;

  /**
   * Function to setup client connection to database.
   * @param url URL to database. Examples: clickhouse://demo:demo@localhost:8125/demo
   * @param options Optional connection options. `recovery` mirrors the dataSource
   *   `connectionRecovery` flag (defaults to true when omitted).
   */
  setupClient(url: string, options?: { recovery?: boolean }): Promise<void>;
  
  /**
   * Function to get all tables from database.
   */
  getAllTables(): Promise<Array<string>>;

  /**
   * Function to get all columns in table.
   */
  getAllColumnsInTable(tableName: string): Promise<Array<{ name: string; type?: string; isPrimaryKey?: boolean; sampleValue?: any; }>>;

  /**
   * Function to check whether database has no user data.
   */
  isDatabaseEmpty?(): Promise<boolean>;

  /**
   * Optional.
   * You an redefine this function to define how one record should be fetched from database.
   * You you will not redefine it, AdminForth will use {@link IAdminForthDataSourceConnector.getData} with limit 1 and offset 0 and
   * filter by primary key. 
   */
  getRecordByPrimaryKeyWithOriginalTypes(resource: AdminForthResource, recordId: string): Promise<any>;


  /**
   * Function should go over all columns of table defined in resource.table and try to guess
   * data and constraints for each columns. 
   * Type should be saved to:
   * -  {@link AdminForthResourceColumn.type}
   * Constraints:
   *  - {@link AdminForthResourceColumn.required}
   *  - {@link AdminForthResourceColumn.primaryKey}
   * For string fields:
   *  - {@link AdminForthResourceColumn.maxLength}
   * For numbers:
   *  // min/max are used inside getMinMaxForColumns from base connector
   *  - {@link AdminForthResourceColumn.min}
   *  - {@link AdminForthResourceColumn.max}
   *  - {@link AdminForthResourceColumn.minValue}, 
   *  - {@link AdminForthResourceColumn.maxValue}, 
   *  - {@link AdminForthResourceColumn.enum}, 
   *  - {@link AdminForthResourceColumn.foreignResource}, 
   *  - {@link AdminForthResourceColumn.sortable}, 
   *  - {@link AdminForthResourceColumn.backendOnly}, 
   *  - {@link AdminForthResourceColumn.masked}, 
   *  - {@link AdminForthResourceColumn.virtual}, 
   *  - {@link AdminForthResourceColumn.components}, 
   *  - {@link AdminForthResourceColumn.allowMinMaxQuery}, 
   *  - {@link AdminForthResourceColumn.editingNote}, 
   *  - {@link AdminForthResourceColumn.showIn}, 
   *  - {@link AdminForthResourceColumn.isUnique}, 
   *  - {@link AdminForthResourceColumn.validation})
   * Also you can additionally save original column type to {@link AdminForthResourceColumn._underlineType}. This might be later used
   * in {@link IAdminForthDataSourceConnector.getFieldValue} and {@link IAdminForthDataSourceConnector.setFieldValue} methods.
   * 
   * 
   * @param resource 
   */
  discoverFields(resource: AdminForthResource, config: AdminForthConfig): Promise<{[key: string]: AdminForthResourceColumn}>;


  /**
   * Used to transform record after fetching from database.
   * According to AdminForth convention, if {@link AdminForthResourceColumn.type} is set to {@link AdminForthDataTypes.DATETIME} then it should be transformed to ISO string.
   * @param field 
   * @param value 
   */
  getFieldValue(field: AdminForthResourceColumn, value: any): any;

  /**
   * Used to transform record before saving to database. Should perform operation inverse to {@link IAdminForthDataSourceConnector.getFieldValue}
   * @param field 
   * @param value 
   */
  setFieldValue(field: AdminForthResourceColumn, value: any): any;

  /**
   * Used to fetch data from database.
   * This method is reused both to list records and show one record (by passing limit 1 and offset 0) .
   * 
   * Fields are returned from db "as is" then {@link AdminForthBaseConnector.getData} will transform each field using {@link IAdminForthDataSourceConnector.getFieldValue}
   */
  getDataWithOriginalTypes({ resource, limit, offset, sort, filters, columns }: {
    resource: AdminForthResource,
    limit: number,
    offset: number,
    sort: IAdminForthSort[], 
    filters: IAdminForthAndOrFilter,
    columns?: AdminForthResourceColumn[],
  }): Promise<Array<any>>;

  /**
   * Used to get count of records in database.
   */
  getCount({ resource, filters }: {
    resource: AdminForthResource,
    filters: IAdminForthAndOrFilter,
  }): Promise<number>;

  /**
   * Optional method which used to get min and max values for columns in resource.
   * Called only for columns which have {@link AdminForthResourceColumn.allowMinMaxQuery} set to true.
   * Not called when `list.beforeDatasourceRequest` hooks add filters: AdminForth then reads the range with
   * `getDataWithOriginalTypes` (limit 1, sorted by the column, plus an `isNotEmpty` filter), so that method must support `limit: 1`, a sort on the column and an `isNotEmpty` filter.
   * 
   * Internally should call {@link IAdminForthDataSourceConnector.getFieldValue} for both min and max values.
   */
  getMinMaxForColumnsWithOriginalTypes({ resource, columns }: { resource: AdminForthResource, columns: AdminForthResourceColumn[] }): Promise<ColumnMinMaxValue>;


  /**
   * Used to create record in database. Should return value of primary key column of created record.
   */
  createRecordOriginalValues({ resource, record }: { resource: AdminForthResource, record: any }): Promise<string>;

  /**
   * Set to true if connector is able to work with resources which have several columns marked as
   * {@link AdminForthResourceColumn.primaryKey} (composite primary key).
   * Such connector must build WHERE clause from `pkValues` argument of
   * {@link IAdminForthDataSourceConnector.updateRecordOriginalValues} and
   * {@link IAdminForthDataSourceConnector.deleteRecord} instead of using getPrimaryKey().
   */
  supportsCompositePrimaryKey?: boolean;

  /**
   * Update record in database. newValues might have not all fields in record, but only changed ones.
   * recordId is value of field which is marked as {@link AdminForthResourceColumn.primaryKey}, or,
   * for resources with composite primary key, encoded value of all such columns.
   * pkValues is map of primary key column name to its value, use it to build WHERE clause
   * (it supports both single and composite primary keys).
   */
  updateRecordOriginalValues({ resource, recordId, newValues, pkValues }: { resource: AdminForthResource; recordId: string; newValues: any; pkValues?: Record<string, any>; }): Promise<void>;

  /**
   * Used to delete record in database.
   * pkValues is map of primary key column name to its value, use it to build WHERE clause
   * (it supports both single and composite primary keys).
   */
  deleteRecord({ resource, recordId, pkValues }: { resource: AdminForthResource, recordId: any, pkValues?: Record<string, any> }): Promise<boolean>;

  /**
   * Optional. Used to perform aggregation queries on a resource table.
   * Returns rows with aliased aggregate values and optional group key.
   */
  getAggregateWithOriginalTypes?({ resource, filters, aggregations, groupBy }: {
    resource: AdminForthResource,
    filters: IAdminForthAndOrFilter,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: IGroupByRule | IGroupByRule[],
  }): Promise<Array<{ group?: string, [key: string]: any }>>;
}


/**
 * Interface that exposes methods to interact with AdminForth in standard way
 */
export interface IAdminForthDataSourceConnectorBase extends IAdminForthDataSourceConnector {

  validateAndNormalizeInputFilters(filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter> | undefined): IAdminForthAndOrFilter;

  /**
   * Returns name of first column marked as primaryKey.
   * For resources with composite primary key use {@link getPrimaryKeys}.
   */
  getPrimaryKey(resource: AdminForthResource): string;

  /**
   * Returns names of all columns marked as primaryKey (more then one for composite primary key).
   * Optional: connectors which extend AdminForthBaseConnector get it for free, connectors which
   * implement this interface on their own may not have it, so core always calls it optionally.
   */
  getPrimaryKeys?(resource: AdminForthResource): string[];

  /**
   * Splits recordId into values of primary key columns, casted to data source types.
   * Optional for the same reason as {@link getPrimaryKeys}.
   */
  getPrimaryKeyValues?(resource: AdminForthResource, recordId: any): Record<string, any>;

  /**
   * Builds filters which select exactly one record with given recordId.
   * Optional for the same reason as {@link getPrimaryKeys}.
   */
  getPrimaryKeyFilters?(resource: AdminForthResource, recordId: any): IAdminForthSingleFilter[];

  /**
   * Throws when the resource has a composite primary key and the connector can't handle it.
   * Optional for the same reason as {@link getPrimaryKeys}.
   */
  assertCompositePrimaryKeySupported?(resource: AdminForthResource): void;

  /**
   * Converts a value to the type of the column, throws when it does not fit.
   * Optional for the same reason as {@link getPrimaryKeys}.
   */
  validateAndSetFieldValue?(field: AdminForthResourceColumn, value: any): any;

  getData({ resource, limit, offset, sort, filters, columns }: {
    resource: AdminForthResource,
    limit: number,
    offset: number,
    sort: IAdminForthSort[],
    filters: IAdminForthAndOrFilter,
    getTotals?: boolean,
    columns?: AdminForthResourceColumn[],
  }): Promise<{ data: Array<any>, total: number }>;

  getRecordByPrimaryKey(resource: AdminForthResource, recordId: string): Promise<any>;

  createRecord({ resource, record, adminUser }: { 
    resource: AdminForthResource, 
    record: any 
    adminUser: AdminUser,
  }): Promise<{ok: boolean, error?: string, createdRecord?: any}>;

  updateRecord({ resource, recordId, newValues }: { 
    resource: AdminForthResource, 
    recordId: string, 
    newValues: any, 
  }): Promise<{ok: boolean, error?: string}>;

  getMinMaxForColumns({ resource, columns }: { resource: AdminForthResource, columns: AdminForthResourceColumn[] }): Promise<ColumnMinMaxValue>;

  deleteMany?({resource, recordIds}:{resource: AdminForthResource, recordIds: any[]}): Promise<number>;

  aggregate({ resource, filters, aggregations, groupBy }: {
    resource: AdminForthResource,
    filters: IAdminForthAndOrFilter,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: IGroupByRule | IGroupByRule[],
  }): Promise<Array<{ group?: string, [key: string]: any }>>;
}


export interface IAdminForthDataSourceConnectorConstructor {
  new (): IAdminForthDataSourceConnectorBase;
}

/**
 * Result of {@link IAdminForthAuth.authorizeByCookies}.
 * Statuses are separated because caller decides how to answer: authenticated endpoints answer 401 on any
 * non-ok status except `verifyFailed` (which is a server side problem and must not logout user),
 * while noAuth endpoints just treat caller as anonymous.
 */
export type AdminUserAuthorizationResult =
  | { status: 'ok', adminUser: AdminUser }
  /** no auth cookie in request at all */
  | { status: 'noToken' }
  /** jwt is expired, malformed or its user does not exist anymore */
  | { status: 'invalidToken' }
  /** verification itself failed, e.g. database is not ready yet */
  | { status: 'verifyFailed', error: any }
  /** one of `adminUserAuthorize` hooks denied the user */
  | { status: 'notAllowed', error?: string };

export interface IAdminForthAuth {
  verify(jwt : string, mustHaveType: string, decodeUser?: boolean): Promise<any>;

  /**
   * Takes auth jwt from cookies, verifies it and runs `adminUserAuthorize` hooks.
   */
  authorizeByCookies({ cookies, response, extra }: {
    cookies: {key: string, value: string}[],
    response: IAdminForthHttpResponse,
    extra: HttpExtra,
  }): Promise<AdminUserAuthorizationResult>;

  /**
   * Runs `adminUserAuthorize` hooks for already authenticated user.
   */
  runAdminUserAuthorizeHooks(adminUser: AdminUser, response: IAdminForthHttpResponse, extra: HttpExtra): Promise<{ allowed: boolean, error?: string }>;

  /**
   * Returns auth jwt from cookies, or null if it is not there.
   */
  getAuthCookie(cookies: {key: string, value: string}[]): string | null;

  issueJWT(payload: Object, type: string, expiresIn?: string | number): string;

  removeCustomCookie({response, name}: {response: any, name: string}): void;

  setCustomCookie({response, payload}: {response: any, payload: {name: string, value: string, expirySeconds?: number, httpOnly: boolean, sessionBased?: boolean}}): void;

  getCustomCookie({cookies, name}: {cookies: {key: string, value: string}[], name: string}): string | null;

  /**
   * Issues auth jwt and sets it as auth cookie. Returns session id which is put into the token,
   * generated one if `sessionId` was not passed.
   *
   * Cookie header is set before returned promise is awaited, awaiting is needed only to let
   * `auth.afterSessionCreated` hooks finish before answering to the client.
   */
  setAuthCookie({expireInDuration, response, username, pk, sessionId, extra}: {expireInDuration?: string, response: any, username: string, pk: string, sessionId?: string, extra?: HttpExtra}): Promise<string>;
  
  removeAuthCookie(response: any): void;

  getClientIp(headers: any): string;
}

export interface IAdminForthRestAPI {

  /**
   * Called by AdminForth to initialize all endpoints for REST API.
   */
  registerEndpoints(server: IHttpServer): void;

  /**
   * Called by login endpoint to process login callbacks. Also might be called by plugins, to prevent action if user is not allowed to login.
   * For example signup or login via google might want to check if user is allowed to login by calling this method.
   * @param adminUser - plugin/af pases current adminUser
   * @param toReturn - this is an object which will get status of login process. If a callback returns error, allowedLogin: false or redirectTo without allowedLogin: true, login process will be stopped (future callbacks will not be called).
   * @param response - http response object
   * @param sessionDuration - duration of session in format "1s", "1m", "1h", or "1d" (e.g., "30d" for 30 days)
   */
  processLoginCallbacks(adminUser: AdminUser, toReturn: { redirectTo?: string, allowedLogin: boolean, error?: string }, response: any, extra: HttpExtra, sessionDuration?: string): Promise<void>;
}

export interface IAdminForth {
  config: AdminForthConfig;
  codeInjector: ICodeInjector;
  express: IExpressHttpServer;
  openApi: IOpenApiRegistry;

  restApi: IAdminForthRestAPI;
  activatedPlugins: Array<IAdminForthPlugin>;


  websocket: IWebSocketBroker;

  statuses: {
    dbDiscover: 'running' | 'done',
  };

  connectors: {
    [key: string]: IAdminForthDataSourceConnectorBase;
  };

  formatAdminForth(): string;
  
  tr(msg: string, category: string, lang: string, params: any, pluralizationNumber?: number): Promise<string>;

  /**
   * Creates a record and runs the resource create hooks, without checking permissions.
   * @deprecated Use `resource(resourceId).asSystem({ adminUser })` for the same behavior, or
   * `resource(resourceId).asUser(adminUser, { meta })` for an operation a user requested.
   */
  createResourceRecord(
    params: CreateResourceRecordParams,
  ): Promise<CreateResourceRecordResult>;

  /**
   * Updates a record and runs the resource edit hooks, without checking permissions.
   * @deprecated Use `resource(resourceId).asSystem({ adminUser })` for the same behavior, or
   * `resource(resourceId).asUser(adminUser, { meta })` for an operation a user requested.
   */
  updateResourceRecord(
    params: UpdateResourceRecordParams,
  ): Promise<UpdateResourceRecordResult>;

  /**
   * Deletes a record and runs the resource delete hooks, without checking permissions.
   * @deprecated Use `resource(resourceId).asSystem({ adminUser })` for the same behavior, or
   * `resource(resourceId).asUser(adminUser, { meta })` for an operation a user requested.
   */
  deleteResourceRecord(
    params: DeleteResourceRecordParams,
  ): Promise<DeleteResourceRecordResult>;

  auth: IAdminForthAuth;

  /**
   * Internal flag which indicates if AdminForth is running in hot reload mode.
   */
  runningHotReload: boolean;

  /**
   * Connects to databases defined in datasources and fetches described resource columns to find out data types and constraints.
   * You must call this method as soon as possible after AdminForth class is instantiated.
   */
  discoverDatabases(): Promise<void>;

  /**
   * Bundles AdminForth SPA by injecting custom components into internal pre-made SPA source code. It generates internally dist which then will be
   * served by AdminForth HTTP adapter.
   * Bundle is generated in /tmp folder so if you have ramfs or tmpfs this operation will be faster.
   * 
   * We recommend calling this method from dedicated script which will be run by CI/CD pipeline in build time. This ensures lowest downtime for your users.
   * However for simple setup you can call it from your main script, and users will see some "AdminForth is bundling" message in the admin panel while app is bundling.
   */
  bundleNow({ hotReload, buildTime }: { hotReload: boolean, buildTime: boolean }): Promise<void>;

  /**
   * Resource to get access to operational resources for data api fetching and manipulation.
   */
  resource(resourceId: string): IOperationalResource;

  /**
   * This method will be automatically called from AdminForth HTTP adapter to serve AdminForth SPA.
   */
  setupEndpoints(server: IHttpServer): void;
 
  /**
   * This method can be used when you want to get some plugin instances by class name.
   * Should be used for plugins which might have multiple instances with the same class name.
   * @param className - name of class which is used to identify plugin instance
   */
  getPluginsByClassName<T>(className: string): T[];

  /**
   * This method can be used when you want to get some plugin instance by class name.
   * Should be called only if you are sure there is only one plugin instance with this class name.
   * If several instances are found, this method will drop error.
   * @param className - name of class which is used to identify plugin instance
   * 
   * Example:
   * 
   * ```ts
   * const i18nPlugin = adminforth.getPluginByClassName\<I18nPlugin\>('I18nPlugin');
   * ```
   * 
   */
  getPluginByClassName<T>(className: string): T;

  /**
   *This method can be used when you want to get a plugin instance by its unique identifier.
   * @param id - unique id of the plugin instance (custom identifier passed when registering/configuring the plugin)
   * 
   * Example:
   * ```ts
   * const auditLog = adminforth.getPluginById&lt;AuditLogPlugin&gt;('AuditLogPlugin');
   * ```
   */
  getPluginById<T>(id: string): T;

  registerMenuContribution(contribution: AdminForthMenuContribution): void;
  /**
   * Registers a provider which is called every time the menu is fetched.
   *
   * AdminForth bundles menu icons when it builds the SPA, and providers are called there without `adminUser`,
   * so list in `options.icons` every icon the provider can return, otherwise it renders empty.
   */
  registerMenuContributionProvider(provider: AdminForthMenuContributionProvider, options?: { icons?: string[] }): void;
  getMenuContributions(): AdminForthMenuContribution[];
  getMenuWithContributions(adminUser?: AdminUser, menu?: AdminForthConfigMenuItem[]): Promise<AdminForthConfigMenuItem[]>;

  refreshMenu(adminUser: AdminUser): Promise<void>;
  refreshMenuBadge(menuItemId: string, adminUser: AdminUser): Promise<void>;
}

export type AdminForthMenuContributionProvider = (ctx: {
  adminUser?: AdminUser,
  adminforth: IAdminForth,
}) => AdminForthMenuContribution[] | Promise<AdminForthMenuContribution[]>;


export interface IAdminForthPlugin {
  adminforth: IAdminForth;
  pluginDir: string;
  customFolderName: string;
  pluginInstanceId: string;
  customFolderPath: string;
  pluginOptions: any;
  resourceConfig: AdminForthResource;
  className: string;
  pluginsScope: 'resource' | 'global';

  /**
   * Before activating all plugins are sorted by this number and then activated in order.
   * If you want to make sure that your plugin is activated after some other plugin, set this number to higher value. (default is 0)
   */
  activationOrder: number;


  /**
   * AdminForth plugins concept is based on modification of full AdminForth configuration
   * to add some custom functionality. For example plugin might simply add custom field to resource by reusing 
   * {@link AdminForthResourceColumn.components} object, then add some hook which will modify record before getting or saving it to database.
   * 
   * So this method is core of AdminForth plugins. It allows to modify full resource configuration.
   * @param adminforth Instance of IAdminForth
   * @param resourceConfig Resource configuration object which will be modified by plugin
   */
  modifyResourceConfig?(adminforth: IAdminForth, resourceConfig: AdminForthResource, allPluginInstances?: {pi: IAdminForthPlugin, resource: AdminForthResource}[]): void;
  

  /**
   * This method is used for plugins, applied in global scope (pluginsScope = 'global')
   * @param adminforth Instance of IAdminForth
   */
  modifyGlobalConfig?(adminforth: IAdminForth): void;

  componentPath(componentFile: string): string;

  /**
   * If plugin should support multiple installations per one resource, this function that should return unique string for each instance of plugin.
   * For example if plugin is installed for one column and this column defined as
   * `targetColumn` in plugin options, then this method should return `${pluginOptions.targetColumn}`.
   * 
   * If plugin should support only one installation per resource, option can return  'single'
   * @param pluginOptions - options of plugin
   */
  instanceUniqueRepresentation(pluginOptions: any) : string;


  /**   
   * If this method returns true, AdminForth will allow only one instance of plugin per whole app
   * (only for case when we are creating copy of resource and activating plugins)
   * If false, multiple instances of plugin can be installed on different resources.
   */
  shouldHaveSingleInstancePerWholeApp?(): boolean;

  /**
   * Optional method which will be called after AdminForth discovers all resources and their columns.
   * Can be used to validate types of columns, check if some columns are missing, etc.
   * `resourceConfig` is the resource of a resource plugin; a global plugin gets no resource.
   */
  validateConfigAfterDiscover?(adminforth: IAdminForth, resourceConfig?: AdminForthResource): void;

  /**
   * Here you can register custom endpoints for your plugin.
   * 
   * @param server 
   */
  setupEndpoints(server: IHttpServer): void;
}


/**
 * Modify query to change how data is fetched from database.
 * Return ok: false and error: string to stop execution and show error message to user. Return ok: true to continue execution.
 */
export type BeforeDataSourceRequestFunction = (params: {
  resource: AdminForthResource, 
  adminUser: AdminUser, 
  query: any, 
  extra: {
    body: any,
    query: Record<string, string>,
    headers: Record<string, string>,
    cookies: { key: string, value: string }[],
    requestUrl: string,
  },
  filtersTools: any,
  adminforth: IAdminForth,
}) => Promise<{
  ok: boolean,
  error?: string | null,
  redirectToRecordId?: string
}>;

/**
 * Modify response to change how data is returned after fetching from database.
 * Return ok: false and error: string to stop execution and show error message to user. Return ok: true to continue execution.
 */
export type AfterDataSourceResponseFunction = (params: {
  resource: AdminForthResource, 
  adminUser: AdminUser, 
  query: any,
  response: any, 
  extra: {
    body: any,
    query: Record<string, string>,
    headers: Record<string, string>,
    cookies: { key: string, value: string }[],
    requestUrl: string,
  },
  adminforth: IAdminForth,
}) => Promise<{ok: boolean, error?: string}>;

export interface HttpExtra {
  body: any,
  query: Record<string, string>,
  headers: Record<string, string>,
  cookies: { key: string, value: string }[],
  requestUrl: string,
  meta?: any,
  response: IAdminForthHttpResponse,
  /**
   * Set for a websocket connection: `handshake` when it is established, `reauthorize` when it is checked again later.
   * Cookies of `reauthorize` are the ones of the handshake, so values which were replaced after it are outdated there.
   */
  websocket?: 'handshake' | 'reauthorize',
}

/**
 * Result of {@link IAdminForth.createResourceRecord}.
 */
export type CreateResourceRecordResult = {
  /** Optional error message if creation failed. */
  error?: string;

  /** Created record as returned from the connector. */
  createdRecord?: any;

  /** Warnings of the afterSave hooks, the create page shows them to the user. */
  warnings?: string[];

  /**
   * Optional id of an existing record to redirect to
   * (used when a beforeSave hook aborts creation and supplies redirectToRecordId, allows to implement programmatic creation via API).
   */
  redirectToRecordId?: any;
};

/**
 * Parameters for {@link IAdminForth.createResourceRecord}.
 */
export type CreateResourceRecordParams = {
  /**
   * Resource configuration used to create a record.
   */
  resource: AdminForthResource;

  /**
   * Record data to create.
   */
  record: any;

  /**
   * Admin user performing the action.
   */
  adminUser: AdminUser;

  /**
   * Extra HTTP information.
   */
  extra?: HttpExtra;
};

/**
 * Parameters for {@link IAdminForth.updateResourceRecord}.
 */
export type UpdateResourceRecordParams = {
  /**
   * Resource configuration used to update a record.
   */
  resource: AdminForthResource;

  /**
   * Primary key value of the record to update.
   */
  recordId: any;

  /**
   * Record data before update.
   */
  oldRecord: any;

  /**
   * Admin user performing the action.
   */
  adminUser: AdminUser;

  /**
   * Extra HTTP information.
   */
  extra?: HttpExtra;

  /**
   * Partial record data with only changed fields.
   */
  updates: any;
};

/**
 * Parameters for {@link IAdminForth.deleteResourceRecord}.
 */
export type DeleteResourceRecordParams = {
  /**
   * Resource configuration used to delete a record.
   */
  resource: AdminForthResource;

  /**
   * Primary key value of the record to delete.
   */
  recordId: string;

  /**
   * Admin user performing the action.
   */
  adminUser: AdminUser;

  /**
   * Record data before deletion.
   */
  record: any;

  /**
   * Extra HTTP information.
   */
  extra?: HttpExtra;
};

/**
 * Result of {@link IAdminForth.updateResourceRecord}.
 */
export type UpdateResourceRecordResult = {
  /** Optional error message if update failed. */
  error?: string;
};

/**
 * Result of {@link IAdminForth.deleteResourceRecord}.
 */
export type DeleteResourceRecordResult = {
  /** Optional error message if delete failed. */
  error?: string;
};
/**
 * Modify record to change how data is saved to database.
 * Return ok: false and error: string to stop execution and show error message to user. Return ok: true to continue execution.
 */
export type BeforeDeleteSaveFunction = (params: {
  /**
   * Resource info.
   */
  resource: AdminForthResource, 
  /**
   * Primary key value of the record to delete.
   */
  recordId: any, 
  /**
   * Admin user performing the action.
   */
  adminUser: AdminUser,
  /**
   * Record data before deletion.
   */
  record: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{ok: boolean, error?: string}>;


export type BeforeEditSaveFunction = (params: {
    /**
   * Resource info.
   */
  resource: AdminForthResource, 
    /**
   * Primary key value of the record to delete.
   */
  recordId: any, 
    /**
   * Admin user performing the action.
   */
  adminUser: AdminUser, 
  /*
  * Fields to update in record.
  */
  updates: any,
  /**
   * Record data before update.
   */
  oldRecord: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
    /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{ok: boolean, error?: string | null}>;

export type BeforeCreateSaveFunction = (params: {
  /**
   * Resource info.
   */
  resource: AdminForthResource, 
  /**
   * Admin user performing the action.
   */
  adminUser: AdminUser, 
  /**
  * Record data to create.
  */
  record: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{
  ok: boolean,
  error?: string | null,
  redirectToRecordId?: string
}>;

export type AfterCreateSaveFunction = (params: {
    /**
   * Resource info.
   */
  resource: AdminForthResource, 
    /**
   * Primary key value of the record to delete.
   */
  recordId: any, 
    /**
   * Admin user performing the action.
   */
  adminUser: AdminUser, 
  /**
   * Record data after creation.
   */
  record: any, 
    /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Record with virtual columns after creation.
   */
  recordWithVirtualColumns?: any,
    /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{ok: boolean, error?: string, warning?: string}>;

/**
 * Modify record to change how data is saved to database.
 * Return ok: false and error: string to stop execution and show error message to user. Return ok: true to continue execution.
 */
export type AfterDeleteSaveFunction = (params: {
    /**
   * Resource info.
   */
  resource: AdminForthResource, 
    /**
   * Primary key value of the record to delete.
   */
  recordId: any, 
    /**
   * Admin user performing the action.
   */
  adminUser: AdminUser, 
  /**
   * Record data, that was deleted.
   */
  record: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
    /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{ok: boolean, error?: string}>;


export type AfterEditSaveFunction = (params: {
    /**
   * Resource info.
   */
  resource: AdminForthResource, 
    /**
   * Primary key value of the record to delete.
   */
  recordId: any, 
    /**
   * Admin user performing the action.
   */
  adminUser: AdminUser,
  /**
  * Record updates.
  */
  updates: any,
  /**
   * Record data before update.
   */
  oldRecord: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
    /**
   * Extra HTTP information.
   */
  extra?: HttpExtra,
}) => Promise<{ok: boolean, error?: string}>;

/**
 * Allow to get user data before login confirmation, will triger when user try to login.
 */
export type BeforeLoginConfirmationFunction = (params: { 
    /**
   * Admin user performing the action.
   */
    adminUser: AdminUser,
    /**
     * Adminforth instance.
     */
    adminforth: IAdminForth,
      /**
     * Extra HTTP information.
     */
    extra?: HttpExtra,
      /**
     * Duration of session in format "1s", "1m", "1h", or "1d" (e.g., "30d" for 30 days)
     */
    sessionDuration?: string,
}) => Promise<{
  error?: string, 
  body: {
    redirectTo?: string, 
    allowedLogin?: boolean,
  }
}>;

/**
 * Allows to reject login attempt before AdminForth checks credentials in the database.
 * Called on every call of login endpoint, even if username does not exist or password is wrong,
 * so it is a right place for captcha and other anti-bruteforce checks: user gets the same response
 * regardless of whether credentials were correct.
 */
export type BeforeLoginAttemptFunction = (params: {
  /**
   * Username which user tries to login with, normalized in same way as it is stored in database.
   */
  username: string,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information of login request. Use extra.response to set custom status or headers.
   */
  extra: HttpExtra,
  /**
   * Translate function, respects language of login request.
   */
  tr: ITranslateFunction,
}) => Promise<{ ok: boolean, error?: string }>;

/**
 * Why password login attempt failed:
 * - `rejected`: one of `auth.beforeLoginAttempt` hooks rejected the attempt, credentials were not checked
 * - `user_not_found`: there is no user with such username
 * - `invalid_password`: user exists, but password is wrong
 */
export type LoginFailureReason = 'rejected' | 'user_not_found' | 'invalid_password';

/**
 * Called after password login attempt failed, right before AdminForth answers with `401`.
 * Not called for attempts blocked by `auth.rateLimit`.
 * Useful to log failed attempts or to notify user about bruteforce of their account.
 *
 * Can't change response of the login request: thrown error is logged and login still answers with `401`.
 */
export type AfterLoginFailedFunction = (params: {
  /**
   * Username which user tried to login with, normalized in same way as it is stored in database.
   */
  username: string,
  /**
   * Primary key of user with such username. Is `null` when reason is `rejected` or `user_not_found`.
   */
  pk: string | null,
  /**
   * Why login attempt failed.
   */
  reason: LoginFailureReason,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information of login request.
   */
  extra: HttpExtra,
}) => Promise<void>;

/**
 * Called when user logs out, before AdminForth removes auth cookie.
 * Useful for cleanup of things issued for the session (e.g. revoking tokens on external identity provider,
 * removing custom cookies set by plugins) or for logging logout event.
 */
export type BeforeLogoutFunction = (params: {
  /**
   * User which is logging out. Is `null` when session was already expired or invalid at the moment of logout.
   */
  adminUser: AdminUser | null,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information of logout request. Use extra.response to set custom status, headers or cookies.
   */
  extra: HttpExtra,
  /**
   * Translate function, respects language of logout request.
   */
  tr: ITranslateFunction,
}) => Promise<void>;

/**
 * Called right after auth cookie with new session was issued, no matter which login method issued it
 * (password login, OAuth, passkey, two-factor confirmation or any plugin which calls `auth.setAuthCookie`).
 * Useful to persist sessions to revoke them later, or to log logins.
 *
 * Thrown error is not caught, so it aborts response of the login request.
 */
export type AfterSessionCreatedFunction = (params: {
  /**
   * Primary key of user the session was issued for.
   */
  pk: string | null,
  /**
   * Username of user the session was issued for.
   */
  username: string,
  /**
   * Unique id of created session. Same value is put into auth JWT and is available
   * as {@link AdminUser.sessionId} on every request done with this session.
   */
  sessionId: string,
  /**
   * How long the session (auth token) will live, in seconds.
   */
  expiresInSeconds: number,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information of request which issued the session, e.g. to get client IP or user agent.
   * Not passed when session is issued outside of request handling.
   */
  extra?: HttpExtra,
}) => Promise<void>;

/**
 * Allow to make extra authorization
 */
export type AdminUserAuthorizeFunction = ((params: { 
    /**
   * Admin user performing the action.
   */
    adminUser: AdminUser,
    /**
     * Adminforth instance.
     */
    adminforth: IAdminForth,
      /**
     * Extra HTTP information.
     */
    extra?: HttpExtra,
}) => Promise<{
  error?: string,
  allowed?: boolean,
}>);


/**
 * Callback called when an unhandled error is thrown inside an AdminForth API endpoint handler.
 * Useful to report errors to external services (e.g. Sentry) or to do custom logging.
 * Thrown errors / rejections from this callback are caught and logged, they do not affect the response.
 */
export type ExpressErrorCallbackFunction = ((params: {
  /**
   * The error thrown by the endpoint handler.
   */
  error: any,
  /**
   * Adminforth instance.
   */
  adminforth: IAdminForth,
  /**
   * Extra HTTP information about the request which caused the error.
   */
  extra: HttpExtra,
}) => void | Promise<void>);


/**
 * Data source describes database connection which will be used to fetch data for resources.
 * Each resource should use one data source.
 */
export type AdminForthDataSource = {
  /**
   * ID of datasource which you will use in resources to specify from which database to fetch data from
   */
  id: string,

  /**
    * URL to database. Examples:
    * 
    * - MongoDB: `mongodb://<user>:<password>@<host>:<port>/<database>`
    * - PostgreSQL: `postgresql://<user>:<password>@<host>:<port>/<database>`
    * - SQLite: `sqlite://<path>`
    */
  url: string,

  /**
   * @deprecated Will be removed in AdminForth v5, where the connection always recovers by itself. Remove this option.
   *
   * Controls how the connector reacts to a dropped database connection.
   * Currently honored by the PostgreSQL connector.
   *
   * - `true` (default): self-heal mode. The connection pool recovers automatically — when an
   *   idle connection dies (DB restart, failover, network blip, etc.) it is dropped and a fresh
   *   one is opened on the next query, so the app keeps working without a manual restart.
   * - `false`: legacy mode. On a connection error the pool is destroyed and recreated after 1s.
   *   If the outage outlasts that retry the app can be left with a permanently dead pool and
   *   require a manual restart. Kept only for backward compatibility.
   */
  connectionRecovery?: boolean,

  /**
   * Filters find the same records on every database.
   *
   * - `true`: the rules from the table "Filter operators" in the docs of the Data API.
   * - `false` (default): filters work as before. AdminForth writes a warning for filters which find other records with the new rules.
   *
   * `true` will be the default in AdminForth v5.
   */
  strictFilters?: boolean,
}

type AdminForthPageDeclaration = {
  path: string,
  component: AdminForthComponentDeclaration,
}

interface AdminForthInputConfigCustomization {
  /**
   * Your app name
   */
  brandName?: string,

  /**
   * Whether to use single theme for the app
   */
  singleTheme?: 'light' | 'dark',

  /**
   * Whether to show brand name in sidebar
   * default is true
   */
  showBrandNameInSidebar?: boolean,

  /**
   * Whether to show brand logo in sidebar
   * default is true
   */
  showBrandLogoInSidebar?: boolean,

  /**
   * Path to your app logo
   * 
   * Example:
   * Place file `logo.svg` to `./custom` folder and set this option:
   * 
   * ```ts
   * brandLogo: '@@/logo.svg',
   * ```
   * 
   */
  brandLogo?: string,


  /**
   * Path to your app logo for icon only sidebar
   * 
   * Example:
   * Place file `logo.svg` to `./custom` folder and set this option:
   * 
   */
  iconOnlySidebar?: {
    logo?: string,
    enabled?: boolean,
    /**
     * Width of expanded sidebar (default: '16.5rem')
     */
    expandedSidebarWidth?: string,
  },

  /**
   * Path to your app favicon
   * 
   * Example: 
   * Place file `favicon.png` to `./custom` folder and set this option:
   * 
   * ```ts
   * favicon: '@@/favicon.png',
   * ```
   */
  favicon?: string,

  /**
   * DayJS format string for all dates in the app.
   * Defaulted to 'MMM D, YYYY'
   */
  datesFormat?: string,

  /**
   * DayJS format string for all datetimes in the app.
   * Defaulted to 'HH:mm:ss'
   */
  timeFormat?: string,

  /**
   * HTML title tag value, defaults to brandName
   */
  title?: string,

  /**
   * Placeholder for empty fields in lists and show views, by default empty string ''
   */
  emptyFieldPlaceholder?: {
    show?: string,
    list?: string,
    
  } | string,

  /**
   * Relative or absolute path to custom components directory
   * By default equals  `./custom`.
   * 
   * Custom .vue files, images, and any other assets placed in this directory can be accessed in AdminForth components and configs with `@@/`.
   * 
   * For example if file path is `./custom/comp/my.vue`, you can use it in AdminForth config like this:
   * 
   * ```ts
   * components: {
   *  show: '@@/comp/my.vue',
   * }
   * ```
   * 
   */
  customComponentsDir?: string,

  /**
   * Relative or absolute path to directory where AdminForth prepares SPA sources, installs SPA dependencies and builds SPA.
   * AdminForth creates `spa_tmp` folder inside of it.
   * By default equals `<os.tmpdir()>/adminforth/<brandNameSlug>`.
   *
   * Keep it writable at runtime as well: on start `bundleNow()` prepares sources here to compare them with build in `spaServeDir`.
   * It may be empty at runtime: SPA dependencies are installed here only when build in `spaServeDir` is outdated.
   */
  spaBuildDir?: string,

  /**
   * Relative or absolute path to directory from which built SPA is served.
   * By default equals `dist` folder inside of installed AdminForth package.
   *
   * Use dedicated directory: its content is removed on every rebuild.
   * AdminForth refuses to use non-empty directory which it did not create.
   */
  spaServeDir?: string,

  /**
   * Path to custom .ts file which allows to inject custom Vue uses in SPA or add custom imports.
   * 
   * Example: Create file: `./custom/vue-uses.ts` with next content:
   * 
   * ```ts
   * import HighchartsVue from 'highcharts-vue';
   * // import '@@/custom.scss'; // here is how you can import custom styles
   *
   * export default function (app) {
   *    app.use(HighchartsVue);
   * }
   * ```
   * 
   * Install HighCharts into custom folder:
   * 
   * ```bashcreating rec
   * cd custom
   * pnpm init -y
   * pnpm install highcharts highcharts-vue
   * ```
   * 
   * And specify vueUsesFile in AdminForth config:
   * 
   * ```ts
   * vueUsesFile: '@@/vue-uses.ts',
   * ```
   * 
   */
  vueUsesFile?: string,
    /** 
   * Object to redefine default styles for AdminForth components.  Use this file as reference for all possible adjustments https://github.com/devforth/adminforth/blob/main/adminforth/modules/styles.ts
   */
  styles?: Object,

  /**
   * Description of custom pages which will let register custom pages for custom routes in AdminForth.
   */
  customPages?: Array<AdminForthPageDeclaration>,

  /**
   * Function to return custom badge in side bar for users. Can return text or html
   * If function is not passed or returns null, badge will not be shown.
   * Execution is done on admin app load. 
   */
  announcementBadge?: (user: AdminUser) => AnnouncementBadgeResponse,
  
  /**
   * Custom panel components or array of components which will be displayed in the login form 
   * right after the inputs. Use it to add custom authorization methods like social login or other custom fields e.g. 'reset' 
   * password link.
   */
  loginPageInjections?: {
    underInputs?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    underLoginButton?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    panelHeader?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
  }

  /**
   * Custom component which replaces the built-in login page. The route keeps path `/login` and name `login`.
   * `meta` is merged into the route meta, same as for `customPages`.
   *
   * Not recommended for layout or styling changes: prefer CSS customization and `loginPageInjections`,
   * a replaced page does not receive fixes and new integration points added to the built-in one.
   * See https://adminforth.dev/docs/tutorial/Customization/pageInjections/#replacing-the-login-page
   */
  loginPage?: AdminForthComponentDeclaration,

  /**
   * Custom panel components or array of components which will be displayed in different parts of the admin panel.
   */
  globalInjections?: {
    userMenu?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    header?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    sidebar?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    sidebarTop?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
    everyPageBottom?: AdminForthComponentDeclaration | Array<AdminForthComponentDeclaration>,
  }

  /**
  * Allows adding custom elements (e.g., &lt;link&gt;, &lt;script&gt;, &lt;meta&gt;) to the &lt;head&gt; of the HTML document.
  * Each item must include a tag name and a set of attributes.
  */
  customHeadItems?: {
    tagName: string;
    attributes: Record<string, string | boolean>;
    innerCode?: string;
  }[];

}

export interface AdminForthActionInput {
  name: string;
  bulkConfirmationMessage?: string;
  /**
   * When true, the bulk confirmation dialog renders in red/danger style.
   */
  bulkDangerous?: boolean;
  bulkSuccessMessage?: string;
  showIn?: {
      list?: boolean,
      listThreeDotsMenu?: boolean,
      showButton?: boolean,
      showThreeDotsMenu?: boolean,
      bulkButton?: boolean,
  };
  allowed?: boolean | ((params: {
    adminUser: AdminUser;
    standardAllowedActions: AllowedActions;
  }) => boolean | string | Promise<boolean | string>);
  url?: string | ((params: { adminUser: AdminUser; resource: AdminForthResource; recordId: string, record: any }) => string);
  bulkHandler?: (params: {
      adminforth: IAdminForth;
      resource: AdminForthResource;
      recordIds: (string | number)[];
      adminUser: AdminUser;
      response: IAdminForthHttpResponse;
      extra?: HttpExtra;
      tr: ITranslateFunction;
  }) => Promise<{
      ok: boolean;
      error?: string;
      successMessage?: string;
  }>;
  action?: (params: {
      adminforth: IAdminForth;
      resource: AdminForthResource;
      recordId: string;
      adminUser: AdminUser;
      response: IAdminForthHttpResponse;
      extra?: HttpExtra;
      tr: ITranslateFunction;
  }) => Promise<{
      ok: boolean;
      error?: string;
      message?: string;
      successMessage?: string | null;
      redirectUrl?: string | null;
  }>;
  icon?: string;
  id?: string;
  customComponent?: AdminForthComponentDeclaration;
}

export interface AdminForthResourceInput extends Omit<NonNullable<AdminForthResourceInputCommon>, 'columns' | 'hooks' | 'options'> {

  /**
   * Array of plugins which will be used to modify resource configuration.
   * 
   */
  plugins?: Array<IAdminForthPlugin>,

  /**
   * Hooks allow you to change the data on different stages of resource lifecycle.
   * Hooks are functions which will be called on backend side (only backend side).
   */
  hooks?: {
    show?: {
      /**
       * Typical use-cases: 
       * - request additional data from database before returning to frontend for soft-join 
       */
      beforeDatasourceRequest?: BeforeDataSourceRequestFunction | Array<BeforeDataSourceRequestFunction>,

      /**
       * Typical use-cases:
       * - Transform value for some field for record returned from database before returning to frontend (minimize, sanitize, etc)
       * - If some-why you can't use `backendOnly` you can cleanup sensitive fields here
       * - Attach additional data to record before returning to frontend 
       */
      afterDatasourceResponse?: AfterDataSourceResponseFunction | Array<AfterDataSourceResponseFunction>,
    },
    list?: {
      /**
       * Typical use-cases:
       * - add additional filters in addition to what user selected before fetching data from database.
       * - same as hooks.show.beforeDatasourceRequest 
       */
      beforeDatasourceRequest?: BeforeDataSourceRequestFunction | Array<BeforeDataSourceRequestFunction>,

      /**
       * Typical use-cases:
       * - Same as hooks.show.afterDatasourceResponse but applied for all records returned from database for 
       * showing in list view, e.g. add new field to each record in list view
       */
      afterDatasourceResponse?: AfterDataSourceResponseFunction | Array<AfterDataSourceResponseFunction>,
    },
    create?: {
      /**
       * Typical use-cases:
       * - Validate record before saving to database and interrupt execution if validation failed (`allowedActions.create` should be preferred in most cases)
       * - fill-in adminUser as creator of record
       * - Attach additional data to record before saving to database (mostly fillOnCreate should be used instead)
       */
      beforeSave?: BeforeCreateSaveFunction | Array<BeforeCreateSaveFunction>,

      /**
       * Typical use-cases:
       * - Initiate some trigger after record saved to database (e.g sync to another datasource)
       */
      afterSave?: AfterCreateSaveFunction | Array<AfterCreateSaveFunction>,
    },
    edit?: {
      /**
       * Typical use-cases:
       * - Same as hooks.create.beforeSave but for edit page
       */
      beforeSave?: BeforeEditSaveFunction | Array<BeforeEditSaveFunction>,

      /**
       * Typical use-cases:
       * - Same as hooks.create.afterSave but for edit page
       */
      afterSave?: AfterEditSaveFunction | Array<AfterEditSaveFunction>,
    },
    delete?: {
      /**
       * Typical use-cases:
       * - Validate that record can be deleted and interrupt execution if validation failed (`allowedActions.delete` should be preferred in most cases)
       */
      beforeSave?: BeforeDeleteSaveFunction | Array<BeforeDeleteSaveFunction>,
      /**
       * Typical use-cases:
       * - Initiate some trigger after record deleted from database (e.g sync to another datasource)
       */
      afterSave?: BeforeDeleteSaveFunction | Array<BeforeDeleteSaveFunction>,
    },
  },

  options?: ResourceOptionsInput,

  columns: Array<AdminForthResourceColumnInput>,

  dataSourceColumns?: Array<AdminForthResourceColumn>,
}

/**
 * Main configuration object for AdminForth
 */
export interface AdminForthInputConfig {

    /**
     * Authorization module configuration
     */
    auth?: {
      /**
       * Resource ID for resource which stores user table.
       * Resource is a table in database where users will be stored and fetched from. Resources and their ids are defined in resources section of the config.
       * In other words this setting is a reference to a table in database where users will be fetched from on login. 
       */
      usersResourceId?: string,

      /**
       * Field name (column name) in user resource which will be used as username for searching user in database during login.
       * Can be e.g. 'email' or 'username'
       */
      usernameField: string,
      
      /**
       * Field name (column name) in user resource which will be used to get hash of password.
       * Can be e.g. 'passwordHash'
       */
      passwordHashField: string,

      /**
       * File path to custom background image for login page
       * Example:
       * Place file `login-background.jpg` to `./custom` folder and set this option:
       * 
       * ```ts
       * loginBackgroundImage: '@@/login-background.jpg',
       * ```
       */
      loginBackgroundImage?: string,


      /**
       * Position of background image on login page
       * 'over' - image will be displayed over full login page under login form
       * '1/2' - image will be displayed on left 1/2 of login page
       * 
       * Default: '1/2'
       */
      loginBackgroundPosition?: 'over' | '1/2' | '1/3' | '2/3' | '3/4' | '2/5' | '3/5',

      /**
       * If true, background blend mode will be removed from login background image when position is 'over'
       * 
       * Default: false
       */
      removeBackgroundBlendMode?: boolean,

      /**
       * Function or functions which will be called before AdminForth checks credentials in the database.
       * Each function receives username which user tries to login with and can reject the attempt by
       * returning `{ ok: false, error: 'Some reason' }`.
       * 
       * Use it for captcha/anti-bruteforce checks: rejection happens before user lookup, so response does not
       * depend on whether such user exists or password is correct.
       * 
       * Example:
       * 
       * ```ts
       * beforeLoginAttempt: async ({ username, extra }) => {
       *   if (!await captchaIsValid(extra)) {
       *     return { ok: false, error: 'Captcha verification failed' };
       *   }
       *   return { ok: true };
       * },
       * ```
       */
      beforeLoginAttempt?: BeforeLoginAttemptFunction | Array<BeforeLoginAttemptFunction>,

      /**
       * Function or functions which will be called after password login attempt failed, right before
       * AdminForth answers with `401`. Not called for attempts blocked by `auth.rateLimit`.
       * Use them to log failed attempts. Hooks can't change the response, thrown errors are logged.
       *
       * Example:
       *
       * ```ts
       * afterLoginFailed: async ({ username, pk, reason, adminforth, extra }) => {
       *   if (reason === 'invalid_password') {
       *     await notifyUser(pk, adminforth.auth.getClientIp(extra.headers));
       *   }
       * },
       * ```
       */
      afterLoginFailed?: AfterLoginFailedFunction | Array<AfterLoginFailedFunction>,

      /**
       * Function or functions  which will be called before user try to login.
       * Each function will resive User object as an argument
       * If several functions return `redirectTo` with `allowedLogin: true`, the page of the first one is used.
       */
      beforeLoginConfirmation?: BeforeLoginConfirmationFunction | Array<BeforeLoginConfirmationFunction>,

      /**
       * Function or functions which will be called when user logs out, before AdminForth removes auth cookie.
       * Logout is never blocked by these hooks, so use them for cleanup or logging.
       *
       * Example:
       *
       * ```ts
       * beforeLogout: async ({ adminUser, adminforth }) => {
       *   if (adminUser) await revokeExternalSession(adminUser.pk);
       * },
       * ```
       */
      beforeLogout?: BeforeLogoutFunction | Array<BeforeLogoutFunction>,

      /**
       * Function or functions which will be called right after auth cookie with new session was issued,
       * for any login method. Use them to store sessions (e.g. to revoke them later) or to log logins.
       *
       * Example:
       *
       * ```ts
       * afterSessionCreated: async ({ pk, sessionId, expiresInSeconds, extra, adminforth }) => {
       *   await sessions.set(`${pk}:${sessionId}`, JSON.stringify({
       *     ip: extra && adminforth.auth.getClientIp(extra.headers),
       *   }), expiresInSeconds);
       * },
       * ```
       */
      afterSessionCreated?: AfterSessionCreatedFunction | Array<AfterSessionCreatedFunction>,

      /**
       * Array of functions which will be called before any request to AdminForth API.
       */
      adminUserAuthorize?: AdminUserAuthorizeFunction | Array<AdminUserAuthorizeFunction>,

      /**
       * Optionally if your users table has a field(column) with full name, you can set it here.
       * This field will be used to display user name in the top right corner of the admin panel.
       */
      userFullNameField?: string,

      /**
       * Pair of login and pass substitution for demo mode. Split by ':'
       * ! This option is for demo purposes only, never use it for your projects
       */
      demoCredentials?: string,

      /**
       * Any prompt to show users on login. Supports HTML.
       */
      loginPromptHTML?: string | (() => string | void | undefined | Promise<string | void | undefined>) | undefined 


      /**       
       * Function to return avatar URL for user.
       */
      avatarUrl?: ((adminUser: AdminUser) => string | Promise<string> | undefined | Promise<undefined>),

      /**
       * Remember me duration for "Remember Me" checkbox on login page.
       * If not set or set to null/undefined, "Remember Me" checkbox will not be displayed.
       * If rememberMeDuration is set, then users who check "Remember Me" will be staying logged in for this amount of time.
       * Format: "1s" (seconds), "1m" (minutes), "1h" (hours), or "1d" (days).
       * Example: "30d" for 30 days, "7d" for 7 days, "24h" for 24 hours.
       */ 
      rememberMeDuration?: string,

      /**
       * Rate limits for login attempts.
       * Format: "requests/period", where period is "1s", "1m", "1h", or "1d".
       * Default: ['500/5m', '5000/1h', '10000/1d']
       */
      rateLimit?: RateLimitString[],


      /**
       * Can be used to limit user access when subscribing from frontend to websocket topics.
       * @param topic - topic where user is trying to subscribe
       * @param user - user object
       * @returns - boolean, true if user is allowed to subscribe to this topic, false otherwise
       */
      websocketTopicAuth?: (topic: string, user: AdminUser) => Promise<boolean>,

      /**
       * callback which will be called after user subscribes to websocket topic
       * @param topic - topic on which user subscribed
       * @param user - user object
       * @returns 
       */
      websocketSubscribed?: (topic: string, user: AdminUser) => void,

      /**
       * Client IP header name. If set, AdminForth will use this header to get client IP address.
       * Otherwise it will use last IP address from X-Forwarded-For header (the one added by the nearest proxy).
       * If the header is missing or has a private address, the address of the TCP connection is used.
       * If you are using Cloudflare, set this to 'CF-Connecting-IP'. Case-insensitive.
       */
      clientIpHeader?: string,

      /**
       * Add custom page to the settings page
       */
      userMenuSettingsPages?: {
        icon?: string,
        pageLabel: string,
        slug?: string,
        component: string,
        isVisible?: (adminUser: AdminUser) => boolean,
      }[],
    },

     /**
      * Array of resources which will be displayed in the admin panel.
      * Resource represents one table or collection in database.
      * Each resource has its own configuration.
      */ 
    resources: Array<AdminForthResourceInput>,

    /**
     * Array of left sidebar menu items which will be displayed in the admin panel.
     * Menu items can be links to resources or custom pages.
     * Menu items can be grouped.
     * 
     */
    menu: Array<AdminForthConfigMenuItem>,

    /**
     * If you want use custom DataSource which is not supported by AdminForth yet, you can define it's class here
     * 
     */
    databaseConnectors?: {
        [key: string]: IAdminForthDataSourceConnectorConstructor,
    }, 

    /**
     * List of data sources which will be used to fetch data for resources.
     * Datasource is one database connection
     * 
     */
    dataSources: Array<AdminForthDataSource>,

    /**
     * Settings which allow you to customize AdminForth
     * 
     */
    customization?: AdminForthInputConfigCustomization,

    /**
     * If you want to Serve AdminForth from a subdirectory, e.g. on example.com/backoffice, you can specify it like:
     * 
     * ```ts
     * baseUrl: '/backoffice',
     * ```
     * 
     */
    baseUrl?: string,

    /**
     * Asks Google and other search engines not to show admin pages in search results
     * (sends the `X-Robots-Tag: noindex` header on every admin page, public custom pages included).
     * Default is `true`, most admin panels should not be indexed.
     * Set it to `false` to make pages indexable, e.g. on a public demo, and hide single custom pages
     * with their `meta.hideFromSearchEngines`:
     *
     * ```ts
     * hideFromSearchEngines: false,
     * ```
     *
     */
    hideFromSearchEngines?: boolean,


    /**
     * Most of components are explicitely registered in AdminForth e.g. when you are using them in renderers, page injections and so on.
     * But some times you might want to have some components registered globally Explicitly. E.g. for ussage in other components without import.
     * 
     * ```ts
     * componentsToExplicitRegister: [
     *  {
     *    file: '@@/my-component.vue',
     *    meta: {
     *      some: 'meta'
     *    }
     *  }
     * ```
     * 
     */
    componentsToExplicitRegister?: AdminForthComponentDeclarationFull[]
 
    /**
     * List of plugins that should be applied in global scope.
     */
    globalPlugins?: Array<IAdminForthPlugin>,

    /**
     * Callback executed when an unhandled error is thrown inside an AdminForth API endpoint handler.
     * Receives the thrown error and extra HTTP information about the request.
     * Useful to report errors to external services (e.g. Sentry) or to do custom logging.
     *
     * ```ts
     * expressErrorCallback: ({ error, extra }) => {
     *   Sentry.captureException(error, { extra: { url: extra.requestUrl } });
     * },
     * ```
     */
    expressErrorCallback?: ExpressErrorCallbackFunction,
}


export interface AdminForthConfigCustomization extends Omit<AdminForthInputConfigCustomization, 'loginPage' | 'loginPageInjections' | 'globalInjections'> {
  brandName: string,

  dateFormats: string,
  timeFormat: string,
  
  /**
   * Slug which will be used on tech side e.g. to store cookies separately.
   * Created automatically from brandName if not set. 
   */
  brandNameSlug: string,
  showBrandNameInSidebar: boolean,
  customPages: Array<AdminForthPageDeclaration>,

  loginPage?: AdminForthComponentDeclarationFull,

  loginPageInjections: {
    underInputs: Array<AdminForthComponentDeclarationFull>,
    underLoginButton: Array<AdminForthComponentDeclarationFull>,
    panelHeader: Array<AdminForthComponentDeclarationFull>,
  },

  globalInjections: {
    userMenu: Array<AdminForthComponentDeclarationFull>,
    header: Array<AdminForthComponentDeclarationFull>,
    sidebar: Array<AdminForthComponentDeclarationFull>,
    sidebarTop: Array<AdminForthComponentDeclarationFull>,
    everyPageBottom: Array<AdminForthComponentDeclarationFull>,
  },

  customHeadItems?: {
    tagName: string;
    attributes: Record<string, string | boolean>;
    innerCode?: string;
  }[];
  
}

export interface AdminForthConfig extends Omit<AdminForthInputConfig, 'customization' | 'resources'> {
  baseUrl: string;
  baseUrlSlashed: string;
  hideFromSearchEngines: boolean;

  customization: AdminForthConfigCustomization,

  resources: Array<AdminForthResource>,

}


// define typescript objects which I can instantiate as Filters.EQ(field, value) and they woudl
// return { field: field, operator: 'eq', value: value }. They should be exported with Filters namespace so I can import Filters from this file
// and use Filters.EQ(field, value) in my code

export type FDataFilter = (field: string, value: any) => IAdminForthSingleFilter;

export interface IAggregationRule {
  operation: 'sum' | 'count' | 'count_distinct' | 'avg' | 'min' | 'max' | 'median';
  /** Required for sum, count_distinct, avg, min, max, median. Omit for count. */
  field?: string;
}

export interface IGroupByDateTrunc {
  type: 'date_trunc';
  field: string;
  truncation: 'day' | 'week' | 'month' | 'year';
  /** IANA timezone name, e.g. 'Europe/Kyiv'. Optional, defaults to UTC. */
  timezone?: string;
  /** Output key for this grouping. Defaults to "group" for a single groupBy, or group1/group2/... for multiple. */
  as?: string;
}

export interface IGroupByField {
  type: 'field';
  field: string;
  /** Output key for this grouping. Defaults to "group" for a single groupBy, or group1/group2/... for multiple. */
  as?: string;
}

export type IGroupByRule = IGroupByDateTrunc | IGroupByField;

/**
 * Helper to build aggregation rules for use with resource().aggregate()
 */
export class Aggregates {
  static sum(field: string): IAggregationRule { return { operation: 'sum', field }; }
  static count(): IAggregationRule { return { operation: 'count' }; }
  static countDistinct(field: string): IAggregationRule { return { operation: 'count_distinct', field }; }
  static avg(field: string): IAggregationRule { return { operation: 'avg', field }; }
  static min(field: string): IAggregationRule { return { operation: 'min', field }; }
  static max(field: string): IAggregationRule { return { operation: 'max', field }; }
  static median(field: string): IAggregationRule { return { operation: 'median', field }; }
}

/**
 * Helper to build grouping rules for use with resource().aggregate()
 */
export class GroupBy {
  /**
   * Group by date truncation. Returns ISO date strings (YYYY-MM-DD) for each group.
   * @param field  Column name (must be DATETIME/DATE type in the resource)
   * @param truncation  'day' | 'week' | 'month' | 'year'
   * @param timezone  IANA timezone name, e.g. 'Europe/Kyiv'. Defaults to 'UTC' when omitted.
   */
  static DateTrunc(field: string, truncation: 'day' | 'week' | 'month' | 'year', timezone?: string, as?: string): IGroupByDateTrunc {
    return { type: 'date_trunc', field, truncation, timezone, as };
  }

  /**
   * Group by raw field value. The field value is returned as-is in the `group` key.
   * @param field  Column name to group by
   */
  static Field(field: string, as?: string): IGroupByField {
    return { type: 'field', field, as };
  }
}

export class Filters {
  static EQ(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.EQ, value };
  }
  static NEQ(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.NE, value };
  }
  static GT(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.GT, value };
  }
  static GTE(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.GTE, value };
  }
  static LT(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.LT, value };
  }
  static LTE(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.LTE, value };
  }
  static IN(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.IN, value };
  }
  static NOT_IN(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.NIN, value };
  }
  static LIKE(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.LIKE, value };
  }
  static ILIKE(field: string, value: any): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.ILIKE, value };
  }
  static GT_FIELD(leftField: string, rightField: string): IAdminForthSingleFilter {
    return { field: leftField, operator: AdminForthFilterOperators.GT, rightField };
  }
  static GTE_FIELD(leftField: string, rightField: string): IAdminForthSingleFilter {
    return { field: leftField, operator: AdminForthFilterOperators.GTE, rightField };
  }
  static LT_FIELD(leftField: string, rightField: string): IAdminForthSingleFilter {
    return { field: leftField, operator: AdminForthFilterOperators.LT, rightField };
  }
  static LTE_FIELD(leftField: string, rightField: string): IAdminForthSingleFilter {
    return { field: leftField, operator: AdminForthFilterOperators.LTE, rightField };
  }
  static AND(
    ...args: (IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>)[]
  ): IAdminForthAndOrFilter {
    const subFilters =
      args.length === 1 && Array.isArray(args[0])
        ? args[0]
        : args as Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>;
  
    return {
      operator: AdminForthFilterOperators.AND,
      subFilters,
    };
  }
  static OR(
    ...args: (IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>)[]
  ): IAdminForthAndOrFilter {
    const subFilters =
      args.length === 1 && Array.isArray(args[0])
        ? args[0]
        : args as Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>;
  
    return {
      operator: AdminForthFilterOperators.OR,
      subFilters,
    };
  }

  static IS_EMPTY(field: string): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.IS_EMPTY, value: null };
  }

  static IS_NOT_EMPTY(field: string): IAdminForthSingleFilter {
    return { field, operator: AdminForthFilterOperators.IS_NOT_EMPTY, value: null };
  }
}

export type FDataSort = (field: string, direction: AdminForthSortDirections) => IAdminForthSort;

export class Sorts {
  static ASC(field: string): IAdminForthSort {
    return { field, direction: AdminForthSortDirections.asc };
  }
  static DESC(field: string): IAdminForthSort {
    return { field, direction: AdminForthSortDirections.desc };
  }
}

/**
 * Resource API bound to an authenticated admin user by {@link IOperationalResource.asUser}.
 * Every operation enforces the resource ACL and the column access rules, and runs the resource
 * lifecycle hooks.
 *
 * Error contract: a denied or failed operation is always visible. `get`, `list`, `count`,
 * `aggregate` and `delete` throw, since their return value carries no room for an error;
 * `create` and `update` resolve to `{ ok: false, error }`. `delete` resolves to `false` when the
 * record simply did not exist.
 */
export interface IScopedOperationalResource {
  get: (filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>) => Promise<any | null>;

  list: (filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>, limit?: number, offset?: number, sort?: IAdminForthSort | IAdminForthSort[], columns?: string[]) => Promise<any[]>;

  count: (filter?: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>) => Promise<number>;

  aggregate: (
    filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: IGroupByRule | IGroupByRule[]
  ) => Promise<Array<{ group?: string, [key: string]: any }>>;

  create: (record: any) => Promise<CreateResourceRecordResult & { ok: boolean; createdRecord: any }>;

  update: (primaryKey: any, record: any) => Promise<any>;

  delete: (primaryKey: any) => Promise<boolean>;

  dataConnector: IAdminForthDataSourceConnectorBase;
}

export interface IOperationalResource {
  /**
   * Returns a resource API scoped to an authenticated admin user. Operations enforce the
   * resource ACL and the column access rules, run lifecycle hooks, and validate records.
   * Use it for everything a user asked for.
   */
  asUser: (adminUser: AdminUser, options?: OperationalResourceUserOptions) => IScopedOperationalResource;

  /**
   * Returns a resource API for writes no user asked for, which still have to run the resource
   * lifecycle: validation, save hooks and the onDelete strategy. No permission checks, no column
   * access rules, no row scope. Use it for system writes, e.g. an audit log entry.
   */
  asSystem: (options?: OperationalResourceSystemOptions) => ISystemOperationalResource;

  /**
   * Plain data access: no permission checks, no column access rules, no lifecycle hooks.
   * Writes are still normalized. Use it for internal bookkeeping the user did not
   * ask for; to run hooks without permission checks, use {@link IOperationalResource.asSystem}.
   */
  get: IScopedOperationalResource['get'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  list: IScopedOperationalResource['list'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  count: IScopedOperationalResource['count'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  aggregate: IScopedOperationalResource['aggregate'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  create: IScopedOperationalResource['create'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  update: IScopedOperationalResource['update'];

  /** Plain data access — see {@link IOperationalResource.get}. */
  delete: IScopedOperationalResource['delete'];

  dataConnector: IAdminForthDataSourceConnectorBase;
}

export interface OperationalResourceContextOptions {
  meta?: any;
  extra?: HttpExtra;

  /**
   * Record the caller has already loaded. `update()` uses it instead of loading the record
   * again, passes it to edit permission callbacks as `meta.oldRecord` and to edit save hooks.
   * `update()` still performs a scoped lookup to confirm access to the current row.
   */
  oldRecord?: any;

  /**
   * Record the caller has already loaded. `delete()` uses it instead of loading the record
   * again, passes it to delete permission callbacks as `meta.record` and to delete save hooks.
   * `delete()` still performs a scoped lookup to confirm access to the current row.
   */
  record?: any;
}

export type OperationalResourceUserOptions = OperationalResourceContextOptions;

/**
 * Resource writes returned by {@link IOperationalResource.asSystem}. Same error contract as
 * {@link IScopedOperationalResource}: `create` and `update` resolve to `{ ok: false, error }`,
 * `delete` throws on a hook rejection and resolves to `false` when the record did not exist.
 */
export interface ISystemOperationalResource {
  create: IScopedOperationalResource['create'];
  update: IScopedOperationalResource['update'];
  delete: IScopedOperationalResource['delete'];
}

export interface OperationalResourceSystemOptions {
  /**
   * User the write is done on behalf of, if any. Hooks receive it as `adminUser`,
   * e.g. the audit log records it as the author of a change.
   */
  adminUser?: AdminUser;
  extra?: HttpExtra;

  /** Record the caller has already loaded. `update()` passes it to edit save hooks instead of loading it again. */
  oldRecord?: any;

  /** Record the caller has already loaded. `delete()` passes it to delete save hooks instead of loading it again. */
  record?: any;
}




/**
 * Defines whether user has access to an action, can statically be Boolean
 * or function which returns Boolean or string with error message
 * 
 */
export type AllowedActionValue = boolean | (({adminUser, resource, meta, source, adminforth}: {
  adminUser: AdminUser,
  resource: AdminForthResource,

  /**
   * Meta object which will pass request information just in case
   */
  meta: any,

  /**
   * Source of the check
   */
  source: ActionCheckSource,

  /**
   * Instance of AdminForth, can be used e.g. to call data API adminforth.resource(resourceId)...
   */
  adminforth: IAdminForth,
}) => Promise<boolean | string>);


  
/**
 * Object which describes allowed actions for user.
 */
export type AllowedActionsInput = {
  [key in AllowedActionsEnum]?: AllowedActionValue
} & {
  all?: AllowedActionValue;
}

export type AllowedActions = {
  [key in AllowedActionsEnum]: AllowedActionValue
}

/**
 * General options for resource.
 */
export interface ResourceOptionsInput extends Omit<NonNullable<AdminForthResourceInputCommon['options']>, 'allowedActions' | 'actions'> {

  /**
   * Allowed actions for resource.
   * 
   * Example: 
   * 
   * ```ts
   * allowedActions: {
   *  create: ({ resource, adminUser }) => {
   *    // Allow only superadmin to create records
   *    return adminUser.dbUser.role === 'superadmin';
   *  },
   *  delete: false, // disable delete action for all users
   * }
   * ```
   * 
   */
  allowedActions?: AllowedActionsInput,

  /**
   * Array of actions which will be displayed in the resource.
   * 
   * Example:
   * 
   * ```ts
   * actions: [
   *  {
   *    name: 'Auto submit',
   *    allowed: ({ adminUser, standardAllowedActions }) => {
   *      return adminUser.dbUser.role === 'superadmin';
   *    },
   *    action: ({ adminUser, resource, recordId, adminforth, extra, tr }) => {
   *      console.log("auto submit", recordId, adminUser);
   *      return { ok: true, successMessage: "Auto submitted" };
   *    },
   *    showIn: {
   *      list: true,
   *      showButton: true,
   *      showThreeDotsMenu: true,
   *    },
   *  },
   * ]
   * ```
   */
  actions?: Array<AdminForthActionInput>,

  /**
   * AdminForth agent metadata of the resource.
   */
  agent?: AgentResourceMeta,
};

export interface ResourceOptions extends Omit<ResourceOptionsInput, 'allowedActions'> {
  allowedActions: AllowedActions,
  actions?: Array<AdminForthActionInput>,

  /**
   * Built-in bulk actions (e.g. "Delete checked"). Filled by AdminForth, not configurable by user.
   */
  bulkActions: Array<AdminForthBulkAction>,
}

/**
 * Resource describes one table or collection in database.
 * AdminForth generates set of pages for 'list', 'show', 'edit', 'create', 'filter' operations for each resource.
 */
export interface AdminForthResource extends Omit<AdminForthResourceInput, 'options' | 'columns'> {
  /**
   * Array of plugins which will be used to modify resource configuration.
   * 
   */
  plugins?: Array<IAdminForthPlugin>,

  /**
   * Hooks allow you to change the data on different stages of resource lifecycle.
   * Hooks are functions which will be called on backend side (only backend side).
   */
  hooks?: {
    show?: {
      /**
       * Typical use-cases: 
       * - request additional data from database before returning to frontend for soft-join 
       */
      beforeDatasourceRequest?: Array<BeforeDataSourceRequestFunction>,

      /**
       * Typical use-cases:
       * - Transform value for some field for record returned from database before returning to frontend (minimize, sanitize, etc)
       * - If some-why you can't use `backendOnly` you can cleanup sensitive fields here
       * - Attach additional data to record before returning to frontend 
       */
      afterDatasourceResponse?: Array<AfterDataSourceResponseFunction>,
    },
    list?: {
      /**
       * Typical use-cases:
       * - add additional filters in addition to what user selected before fetching data from database.
       * - same as hooks.show.beforeDatasourceRequest 
       */
      beforeDatasourceRequest?: Array<BeforeDataSourceRequestFunction>,

      /**
       * Typical use-cases:
       * - Same as hooks.show.afterDatasourceResponse but applied for all records returned from database for 
       * showing in list view, e.g. add new field to each record in list view
       */
      afterDatasourceResponse?: Array<AfterDataSourceResponseFunction>,
    },
    create?: {
      /**
       * Should return `ok: true` to continue saving pipeline and allow creating record in database, and `ok: false` to interrupt pipeline and prevent record creation.
       * If you need to show error on UI, set `error: \<error message\>` in response.
       * 
       * Typical use-cases:
       * - Create record by custom code (return `{ ok: false, redirectToRecordId: <id of created record from custom code> }`)
       * - Validate record before saving to database and interrupt execution if validation failed (return `{ ok: false, error: <validation error> }`), though `allowedActions.create` should be preferred in most cases
       * - fill-in adminUser as creator of record (set `record.<some field> = x; return \{ ok: true \}`) 
       * - Attach additional data to record before saving to database (mostly fillOnCreate should be used instead)
       */
      beforeSave?: Array<BeforeCreateSaveFunction>,

      /**
       * Typical use-cases:
       * - Initiate some trigger after record saved to database (e.g sync to another datasource)
       */
      afterSave?: Array<AfterCreateSaveFunction>,
    },
    edit?: {
      /**
       * Typical use-cases:
       * - Same as hooks.create.beforeSave but for edit page
       */
      beforeSave?: Array<BeforeEditSaveFunction>,

      /**
       * Typical use-cases:
       * - Same as hooks.create.afterSave but for edit page
       */
      afterSave?: Array<AfterEditSaveFunction>,
    },
    delete?: {
      /**
       * Typical use-cases:
       * - Validate that record can be deleted and interrupt execution if validation failed (`allowedActions.delete` should be preferred in most cases)
       */
      beforeSave?: Array<BeforeDeleteSaveFunction>,
      /**
       * Typical use-cases:
       * - Initiate some trigger after record deleted from database (e.g sync to another datasource)
       */
      afterSave?: Array<BeforeDeleteSaveFunction>,
    },
  },

  options: ResourceOptions,

  columns: Array<AdminForthResourceColumn>,

  dataSourceColumns: Array<AdminForthResourceColumn>,

  recordLabel: (record: any) => string,

  label: string,

  resourceId: string,
}

export interface AdminForthBulkAction extends AdminForthBulkActionCommon {

  /**
   * Callback which will be called on backend when user clicks on action button.
   * It should return Promise which will be resolved when action is done.
   */
  action: ({ resource, selectedIds, adminUser, extra, tr }: {
    resource: AdminForthResource, selectedIds: Array<any>, adminUser: AdminUser, extra: HttpExtra, tr: ITranslateFunction
  }) => Promise<{ ok: boolean, error?: string, successMessage?: string }>,

  /**
   * Allowed callback called to check whether action is allowed for user.
   * 1. It called first time when user goes to list view. If callback returns false, action button will be hidden on list view.
   * 2. This same callback called second time when user clicks an action button. If callback returns false, action will not be executed.
   * In second time selectedIds will be passed to callback (because checkbox for items are selected), so you can use this to make additional 
   * checks ( for example to check if user has permission for certain records ).
   * 
   * Example:
   * 
   * ```ts
   * allowed: async ({ resource, adminUser, selectedIds }) => {
   *   if (adminUser.dbUser.role !== 'superadmin') {
   *    return false;
   *   } 
   *   return true;
   * }
   * ```
   * 
   */
  allowed?: ({ resource, adminUser, selectedIds, allowedActions }: {
  
    /**
     * recordIds will be passed only once user tries to perform bulk action by clicking on button
     */
    selectedIds?: Array<any>,
    resource: AdminForthResource,

    /**
     * Admin user object
     */
    adminUser: AdminUser,

    /**
     * Allowed standard actions for current user resolved by calling allowedActions callbacks if they are passed.
     */
    allowedActions: AllowedActionsResolved,
  }) => Promise<boolean>,

}

export interface AdminForthForeignResource extends AdminForthForeignResourceCommon {
  hooks?: {
    dropdownList?: {
      beforeDatasourceRequest?: BeforeDataSourceRequestFunction | Array<BeforeDataSourceRequestFunction>,
      afterDatasourceResponse?: AfterDataSourceResponseFunction | Array<AfterDataSourceResponseFunction>,
    },
  },
  onDelete?: 'cascade' | 'setNull'
}

/**
 * Object which describes on what pages should column be displayed on.
 */
export type ShowInInput = {
  [key in AdminForthResourcePages]?: AllowedActionValue
} & {
  all?: AllowedActionValue;
}

export type ShowIn = {
  [key in AdminForthResourcePages]: AllowedActionValue
}
export type BackendOnlyInput =
  | boolean
  | ((p: {
      adminUser: AdminUser;
      resource: AdminForthResource;
      meta: any;
      source: ActionCheckSource;
      adminforth: IAdminForth;
    }) => boolean | Promise<boolean>);


export interface AdminForthResourceColumnInput extends Omit<AdminForthResourceColumnInputCommon, 'showIn' | 'backendOnly'> {
  showIn?: ShowInInput,
  foreignResource?: AdminForthForeignResource,
  backendOnly?: BackendOnlyInput;
}

export interface AdminForthResourceColumn extends Omit<AdminForthResourceColumnCommon, 'showIn' | 'backendOnly'> {
  showIn?: ShowIn,
  foreignResource?: AdminForthForeignResource,
  backendOnly?: BackendOnlyInput;
}

export interface IWebSocketClient {
  id: string;
  clientId?: string;
  lastPing: number;
  topics: Set<string>;
  adminUser: AdminUser;

  /**
   * Authorizes handshake request of this connection again: verifies its auth jwt and runs `adminUserAuthorize` hooks,
   * so access which was revoked after connection was established is noticed.
   */
  authorize: () => Promise<AdminUserAuthorizationResult>;

  send: (message: string) => void;
  close: () => void;
  onMessage: (handler: (message: string) => void) => void;
  onClose: (handler: () => void) => void;
}

export interface IWebSocketBroker {
  /**
   * `data` is the message, or a function which builds it for each receiving user, a null result skips the user.
   * Both functions get null for a client that is not signed in.
   * Resolves to the number of connections the message was sent to.
   */
  publish: (topic: string, data: any, filterUsers?: (adminUser: AdminUser) => Promise<boolean>) => Promise<number>;

  registerWsClient: (client: IWebSocketClient) => void;
}

export interface PluginsCommonOptions {
   /**
     * Id of the plugin. It should be unique across all plugins.
     * It is required if you want to log custom actions, otherwise it is optional.
    */
    id?: string;
}
