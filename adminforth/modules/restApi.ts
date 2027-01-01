import { 
  type IAdminForth, 
  type IHttpServer,
  BeforeLoginAttemptFunction,
  AfterLoginFailedFunction,
  LoginFailureReason,
  BeforeLoginConfirmationFunction,
  BeforeLogoutFunction,
  AdminForthResource,
  AdminForthResourceColumn,
  AllowedActionValue,
  AllowedActions,
  AfterDataSourceResponseFunction,
  BeforeDataSourceRequestFunction,
  IAdminForthEndpointHandlerInput,
  ITranslateFunction,
  IAdminForthRestAPI,
  IAdminForthSort,
  HttpExtra,
  IAdminForthAndOrFilter,
  Filters,
} from "../types/Back.js";
import type { AnySchemaObject } from 'ajv';

import { encodeRecordId, isCompositePrimaryKey, isReadableRecordId, primaryKeyColumnNames } from './recordId.js';
import { afLogger } from "./logger.js";

import { ADMINFORTH_VERSION, listify, md5hash, getLoginPromptHTML, hookResponseError, parseLooseJson, RateLimiter, checkShowIf } from './utils.js';

import AdminForthAuth from "../auth.js";
import { ActionCheckSource, AdminForthActionFront, AdminForthConfigMenuItem, AdminForthDataTypes, AdminForthFilterOperators, AdminForthResourceColumnInputCommon, AdminForthResourceFrontend,
  AdminForthSortDirections,
   AdminUser, AllowedActionsEnum,
   AnnouncementBadgeResponse,
   GetConfigResponse,
   ShowInResolved,
   type AdminForthPageInjectionDeclaration } from "../types/Common.js";
import { filtersTools } from "../modules/filtersTools.js";
import { normalizeColumnValue } from './columnValueNormalizer.js';
import { isEmptyColumnValue, runColumnValidators } from './columnValueValidator.js';
import { rejectApiRawFilters } from './filterSecurity.js';
export { rejectApiRawFilters } from './filterSecurity.js';
import {
  collectFilterFields,
  filterColumnsReadableError,
  isBackendOnly,
  isShown,
  recordWriteError,
  sortColumnsReadableError,
  stripReadForbiddenColumns,
} from './columnAccess.js';
import { authorizeResourceOperation, interpretResource, RESOURCE_ACCESS_GRANT } from './resourceAccess.js';
import { getRequestContext } from './requestContext.js';
import { hookFilters } from './userScopedResource.js';

const PAGE_REQUEST_SOURCE: Record<string, ActionCheckSource> = {
  list: ActionCheckSource.ListRequest,
  filter: ActionCheckSource.ListRequest,
  show: ActionCheckSource.ShowRequest,
  edit: ActionCheckSource.EditRequest,
  create: ActionCheckSource.CreateRequest,
};

/** The work of the action is done here, so an answer in another form must not end as a server error. */
function normalizeActionResponse(actionResponse: any, actionId: string): Record<string, any> {
  if (typeof actionResponse?.ok !== 'boolean' && !actionResponse?.error && !actionResponse?.redirectUrl) {
    afLogger.warn(`Action "${actionId}" must return { ok: boolean, error?: string }`);
  }
  const result = actionResponse instanceof Error ? { error: actionResponse }
    : actionResponse && typeof actionResponse === 'object' ? actionResponse
      : { ok: actionResponse !== false };
  if (result.ok === undefined ? !result.error : result.ok) {
    return { ...result, ok: true };
  }
  const error = result.error || result.message || 'Action failed';
  return { ...result, ok: false, error: typeof error === 'string' ? error : String(error.message || 'Action failed') };
}

function stripResourceColumnFrontendMeta(column: Record<string, any>) {
  const { default: _default, _baseTypeDebug, ...sanitizedColumn } = column;
  return sanitizedColumn;
}

/**
 * Drops the page injections whose isVisible returns false for the user, and the isVisible callbacks themselves.
 */
async function getVisiblePageInjections(adminUser: AdminUser, resource: AdminForthResource) {
  return Object.fromEntries(await Promise.all(
    Object.entries(resource.options.pageInjections ?? {}).map(async ([page, slots]) => [
      page,
      Object.fromEntries(await Promise.all(
        Object.entries(slots as Record<string, AdminForthPageInjectionDeclaration[]>).map(async ([slot, injections]) => {
          const visible = await Promise.all(injections.map(async (injection) => {
            if (typeof injection === 'string' || !injection.isVisible) {
              return injection;
            }
            const { isVisible, ...rest } = injection;
            return await isVisible({ adminUser, resource }) ? rest : null;
          }));
          return [slot, visible.filter(Boolean)];
        })
      )),
    ])
  ));
}

// a DATE key of MySQL is a Date object, the list returns it as an ISO string
function recordIdText(resource: AdminForthResource, record: any): string {
  const id = encodeRecordId(resource, record);
  return id instanceof Date ? id.toISOString() : String(id);
}

const SIMPLE_FILTER_OPERATORS = Object.values(AdminForthFilterOperators).filter((operator) => {
  return operator !== AdminForthFilterOperators.AND && operator !== AdminForthFilterOperators.OR;
});

const genericObjectSchema: AnySchemaObject = {
  type: 'object',
  additionalProperties: true,
};

const errorResponseSchema: AnySchemaObject = {
  title: 'AdminForthErrorResponse',
  description: 'Standard error response returned by AdminForth endpoints.',
  type: 'object',
  required: ['error'],
  properties: {
    error: { type: 'string' },
  },
  additionalProperties: true,
};

// a filter value which the column can not hold: the Postgres codes, then the texts of core, DuckDB and ClickHouse
const FILTER_VALUE_ERROR = /^(22003|22007|22008|22009|22P02) |^undefined Value is not |Conversion Error: |bigint out of |cannot be parsed as |Cannot parse |Cannot read (?:DateTime|floating point value)|Unknown element |Unexpected value 0 in enum|Attempt to read after eof: [Ww]hile converting|Invalid IPv[46] value|String too long for type |Too many digits |Decimal (?:convert|math) overflow|Decimal value is too big|Overflow while parsing |Expected boolean value|can't be in the list of |Out of Range Error: |Invalid Input Error: (?!Attempting )|Unable to parse (?:fragment|readable size) |Invalid base(?:58|64)Decode value|cannot be safely converted into type|number not found, str: |Value \d+ for \w+ must be in the range |Cannot insert data into JSON column|Incorrect string value: .* for function /;

/** Answer to the user when the error comes from a value of a filter, undefined for any other error */
function refusedFilterText(e: any): string | undefined {
  // ClickHouse adds the whole query to the message
  const [text] = `${e.code} ${e.message}`.split(/\n|[.:?] (?:Note: |In scope |[Ww]hile (?:processing|executing) )| in scope SELECT /);
  if (!FILTER_VALUE_ERROR.test(text) && !/ for query parameter '/.test(e.message)) {
    return undefined;
  }
  // texts of the core itself
  if (/^(Value is not |Filter on resource )/.test(e.message)) {
    return e.message;
  }
  afLogger.warn(`The database refused a filter value: ${e.message}`);
  return 'Filter: the database can not read a value of this filter or of the records';
}

// Taken and returned only as a string: a JSON number loses digits past 2^53, so a long id would point to another record.
const recordIdentifierSchema: AnySchemaObject = {
  title: 'AdminForthRecordIdentifier',
  description: 'Primary key of the record as a string, numeric keys too, for example "42".',
  type: 'string',
};

const actionIdentifierSchema: AnySchemaObject = {
  title: 'AdminForthActionIdentifier',
  description: 'Action identifier accepted by AdminForth. Depending on configuration it can be a string or a number.',
  anyOf: [
    { type: 'string' },
    { type: 'number' },
  ],
};

const validationResultSchema: AnySchemaObject = {
  title: 'AdminForthValidationResult',
  type: 'object',
  required: ['isValid'],
  properties: {
    isValid: { type: 'boolean' },
    message: { type: 'string' },
  },
  additionalProperties: true,
};

const filterConditionExample = {
  field: 'status',
  operator: AdminForthFilterOperators.EQ,
  value: 'active',
};

const filterGroupExample = {
  operator: AdminForthFilterOperators.AND,
  subFilters: [filterConditionExample],
};

const sortItemExample = {
  field: 'createdAt',
  direction: AdminForthSortDirections.desc,
};

const filterConditionSchema: AnySchemaObject = {
  title: 'AdminForthFilterCondition',
  description: 'Single field comparison used in AdminForth filtering. like and ilike find a part of the text, do not add % to it.',
  type: 'object',
  properties: {
    field: { type: 'string' },
    operator: { type: 'string', enum: SIMPLE_FILTER_OPERATORS },
    value: {},
    rightField: { type: 'string' },
  },
  additionalProperties: true,
  examples: [filterConditionExample],
};

const filterGroupSchema: AnySchemaObject = {
  title: 'AdminForthFilterGroup',
  description: 'Nested boolean filter group. Use this for AND or OR combinations of filter nodes.',
  type: 'object',
  required: ['operator', 'subFilters'],
  properties: {
    operator: {
      type: 'string',
      enum: [AdminForthFilterOperators.AND, AdminForthFilterOperators.OR],
    },
    subFilters: {
      type: 'array',
      items: { $ref: '#/$defs/filterNode' },
      description: 'Nested filters evaluated with the selected operator.',
    },
  },
  additionalProperties: true,
  examples: [filterGroupExample],
};

const sortItemSchema: AnySchemaObject = {
  title: 'AdminForthSortItem',
  description: 'Single sort instruction applied in order with the rest of the list.',
  type: 'object',
  required: ['field', 'direction'],
  properties: {
    field: { type: 'string' },
    direction: { type: 'string', enum: Object.values(AdminForthSortDirections) },
  },
  additionalProperties: true,
  examples: [sortItemExample],
};

const commonFilterSchemaDefs: Record<string, AnySchemaObject> = {
  singleFilter: filterConditionSchema,
  filterGroup: filterGroupSchema,
  filterNode: {
    title: 'AdminForthFilterNode',
    description: 'Either a single filter condition or a nested filter group.',
    anyOf: [
      { $ref: '#/$defs/singleFilter' },
      { $ref: '#/$defs/filterGroup' },
    ],
    examples: [filterConditionExample, filterGroupExample],
  },
  sortItem: sortItemSchema,
};

const commonSortSchema: AnySchemaObject = {
  title: 'AdminForthSortList',
  description: 'Ordered list of sort instructions.',
  type: 'array',
  items: { $ref: '#/$defs/sortItem' },
  examples: [[sortItemExample]],
};

const commonFiltersSchema: AnySchemaObject = {
  title: 'AdminForthFilterInput',
  description: 'Runtime accepts either a single filter node or an array of filter nodes. The OpenAPI document normalizes this to the array form for readability.',
  oneOf: [
    {
      type: 'array',
      items: { $ref: '#/$defs/filterNode' },
    },
    { $ref: '#/$defs/filterNode' },
  ],
};

function createErrorOrSuccessSchema(successSchema: AnySchemaObject): AnySchemaObject {
  return {
    anyOf: [
      errorResponseSchema,
      successSchema,
    ],
  };
}

const getResourceDataRequestSchema: AnySchemaObject = {
  type: 'object',
  $defs: commonFilterSchemaDefs,
  required: ['resourceId', 'source', 'limit', 'offset'],
  properties: {
    resourceId: { type: 'string' },
    source: {
      type: 'string',
      enum: ['show', 'list', 'edit'],
      description: 'Target UI context. Show and edit requests take exactly one eq filter per primary key column and return at most that record.',
    },
    limit: {
      type: 'integer',
      description: 'Maximum number of rows to return for the current page.',
    },
    offset: {
      type: 'integer',
      description: 'Zero-based row offset used for pagination.',
    },
    sort: commonSortSchema,
    filters: commonFiltersSchema,
    columns: {
      type: 'array',
      description: 'Optional list of resource column names to include in returned rows. For list requests, computed row helper fields such as _label and _clickUrl are still returned when available.',
      minItems: 1,
      uniqueItems: true,
      items: { type: 'string' },
    },
  },
  additionalProperties: true,
  allOf: [
    {
      if: {
        properties: {
          source: { enum: ['show', 'edit'] },
        },
        required: ['source'],
      },
      then: {
        properties: {
          filters: {
            type: 'array',
            items: {
              allOf: [
                { $ref: '#/$defs/singleFilter' },
                {
                  type: 'object',
                  required: ['field'],
                },
              ],
            },
          },
        },
      },
    },
  ],
};

const getResourceDataResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['data'],
  properties: {
    data: {
      type: 'array',
      items: genericObjectSchema,
    },
    total: { type: 'number' },
    recordIds: { type: 'array', items: {} },
    options: genericObjectSchema,
  },
  additionalProperties: true,
});

const getMenuBadgesResponseSchema: AnySchemaObject = {
  type: 'object',
  additionalProperties: {
    anyOf: [
      { type: 'string' },
      { type: 'number' },
      { type: 'null' },
    ],
  },
};

const getResourceRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId'],
  properties: {
    resourceId: { type: 'string' },
  },
  additionalProperties: true,
};

const getResourceResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['resource'],
  properties: {
    resource: genericObjectSchema,
  },
  additionalProperties: true,
});

const getResourceForeignDataRequestSchema: AnySchemaObject = {
  type: 'object',
  $defs: commonFilterSchemaDefs,
  required: ['resourceId', 'column', 'limit', 'offset'],
  properties: {
    resourceId: { type: 'string' },
    column: { type: 'string' },
    limit: {
      type: 'integer',
      description: 'Maximum number of dropdown options to return.',
    },
    offset: {
      type: 'integer',
      description: 'Zero-based offset used to fetch the next option page.',
    },
    search: { type: 'string' },
    filters: commonFiltersSchema,
    sort: commonSortSchema,
    currentValue: {
      description: 'When set, guarantees this PK value appears in the returned items even if it falls outside the requested page.',
    },
  },
  additionalProperties: true,
};

const getResourceForeignDataResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['value', 'label'],
        properties: {
          value: {},
          label: { type: 'string' },
        },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
});

// column normalize functions and password hashing expect strings
const loginRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['username', 'password'],
  properties: {
    username: { type: 'string' },
    password: { type: 'string' },
  },
  additionalProperties: true,
};

const getMinMaxForColumnsRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId'],
  properties: {
    resourceId: { type: 'string' },
  },
  additionalProperties: true,
};

const getMinMaxForColumnsResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  additionalProperties: {
    type: 'object',
    required: ['min', 'max'],
    properties: {
      min: {},
      max: {},
    },
    additionalProperties: true,
  },
});

const createRecordRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'record'],
  properties: {
    resourceId: { type: 'string' },
    record: genericObjectSchema,
    meta: genericObjectSchema,
  },
  additionalProperties: true,
};

const createRecordResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['ok', 'newRecordId', 'redirectToRecordId'],
  properties: {
    ok: { const: true },
    newRecordId: recordIdentifierSchema,
    redirectToRecordId: recordIdentifierSchema,
  },
  additionalProperties: true,
});

const updateRecordRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'recordId', 'record'],
  properties: {
    resourceId: { type: 'string' },
    recordId: recordIdentifierSchema,
    record: genericObjectSchema,
    meta: genericObjectSchema,
  },
  additionalProperties: true,
};

const updateRecordResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['ok'],
  properties: {
    ok: { const: true },
    recordId: recordIdentifierSchema,
  },
  additionalProperties: true,
});

const deleteRecordRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'primaryKey'],
  properties: {
    resourceId: { type: 'string' },
    primaryKey: recordIdentifierSchema,
  },
  additionalProperties: true,
};

const deleteRecordResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['ok', 'recordId'],
  properties: {
    ok: { const: true },
    recordId: recordIdentifierSchema,
  },
  additionalProperties: true,
});

const startCustomActionRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'actionId', 'recordId'],
  properties: {
    resourceId: { type: 'string' },
    actionId: actionIdentifierSchema,
    recordId: recordIdentifierSchema,
    extra: genericObjectSchema,
  },
  additionalProperties: true,
};

const startCustomActionResponseSchema: AnySchemaObject = {
  anyOf: [
    errorResponseSchema,
    {
      type: 'object',
      required: ['actionId', 'resourceId', 'recordId', 'redirectUrl'],
      properties: {
        actionId: actionIdentifierSchema,
        resourceId: { type: 'string' },
        recordId: recordIdentifierSchema,
        redirectUrl: { type: 'string' },
      },
      additionalProperties: true,
    },
    {
      type: 'object',
      required: ['actionId', 'resourceId', 'recordId', 'ok'],
      properties: {
        actionId: actionIdentifierSchema,
        resourceId: { type: 'string' },
        recordId: recordIdentifierSchema,
        ok: { const: true },
      },
      additionalProperties: true,
    },
  ],
};

const startCustomBulkActionRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'actionId', 'recordIds'],
  properties: {
    resourceId: { type: 'string' },
    actionId: actionIdentifierSchema,
    recordIds: {
      type: 'array',
      items: recordIdentifierSchema,
      // the records are matched by an OR of their keys, which is empty without them
      minItems: 1,
    },
    extra: genericObjectSchema,
  },
  additionalProperties: true,
};

const startCustomBulkActionResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['actionId', 'resourceId', 'recordIds', 'ok'],
  properties: {
    actionId: actionIdentifierSchema,
    resourceId: { type: 'string' },
    recordIds: {
      type: 'array',
      items: recordIdentifierSchema,
    },
    ok: { const: true },
  },
  additionalProperties: true,
});

const validateColumnsRequestSchema: AnySchemaObject = {
  type: 'object',
  required: ['resourceId', 'editableColumns', 'record'],
  properties: {
    resourceId: { type: 'string' },
    editableColumns: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string' },
          value: {},
        },
        additionalProperties: true,
      },
    },
    record: genericObjectSchema,
  },
  additionalProperties: true,
};

const validateColumnsResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
  type: 'object',
  required: ['validationResults'],
  properties: {
    validationResults: {
      type: 'object',
      additionalProperties: validationResultSchema,
    },
  },
  additionalProperties: true,
});

export default class AdminForthRestAPI implements IAdminForthRestAPI {

  adminforth: IAdminForth;
  loginRateLimiters: RateLimiter[] = [];
  
  constructor(adminforth: IAdminForth) {
    this.adminforth = adminforth;
  }
  private async getAdminUserFromRequest(
    { body, query, headers, cookies, requestUrl, response }: Pick<IAdminForthEndpointHandlerInput, 'body' | 'query' | 'headers' | 'cookies' | 'requestUrl' | 'response'>
  ): Promise<AdminUser | null> {
    const result = await this.adminforth.auth.authorizeByCookies({
      cookies,
      response,
      extra: { body, query, headers, cookies, requestUrl, meta: {}, response },
    });

    if (result.status === 'verifyFailed') {
      throw result.error;
    }
    return result.status === 'ok' ? result.adminUser : null;
  }

  private normalizeJsonColumns(resource: AdminForthResource, record: any): string | null {
    for (const column of resource.columns) {
      if (
        column.type === AdminForthDataTypes.JSON &&
        !column.isArray?.enabled &&
        typeof record[column.name] === 'string' &&
        record[column.name].trim() !== ''
      ) {
        try {
          record[column.name] = parseLooseJson(record[column.name]);
        } catch (e) {
          return `Field "${column.name}" contains invalid JSON: ${e.message}`;
        }
      }
    }
    return null;
  }

  /**
   * Runs beforeLoginAttempt hooks. Returns error to answer with, or null if login attempt is allowed to proceed.
   */
  async processBeforeLoginAttempt(username: string, extra: HttpExtra, tr: ITranslateFunction): Promise<{ error: string } | null> {
    const beforeLoginAttempt = this.adminforth.config.auth.beforeLoginAttempt as (BeforeLoginAttemptFunction[] | undefined);

    for (const hook of listify(beforeLoginAttempt)) {
      const hookRespError = hookResponseError(await hook({ username, adminforth: this.adminforth, extra, tr }), 'beforeLoginAttempt');
      if (hookRespError) {
        return hookRespError;
      }
    }
    return null;
  }

  /**
   * Runs afterLoginFailed hooks. Hooks can't change the 401 response, they are called for logging only.
   */
  async processAfterLoginFailed(username: string, pk: string | null, reason: LoginFailureReason, extra: HttpExtra) {
    const afterLoginFailed = this.adminforth.config.auth.afterLoginFailed as (AfterLoginFailedFunction[] | undefined);

    for (const hook of listify(afterLoginFailed)) {
      try {
        await hook({ username, pk, reason, adminforth: this.adminforth, extra });
      } catch (e) {
        afLogger.error(`Error in afterLoginFailed hook, continuing with failed login response: ${e}`);
      }
    }
  }

  async processLoginCallbacks(adminUser: AdminUser, toReturn: { redirectTo?: string, allowedLogin:boolean, error?: string }, response: any, extra: HttpExtra, sessionDuration?: string) {
    const beforeLoginConfirmation = this.adminforth.config.auth.beforeLoginConfirmation as (BeforeLoginConfirmationFunction[] | undefined);

    let hookRedirect: string | undefined;
    for (const hook of listify(beforeLoginConfirmation)) {
      const resp = await hook({
        adminUser,
        adminforth: this.adminforth,
        extra,
        sessionDuration,
      });
      
      if (resp?.body?.redirectTo || resp?.error || resp?.body?.allowedLogin === false) {
        // delete all items from toReturn and add these:
        hookRedirect = (!resp.error && resp.body?.allowedLogin && hookRedirect) || resp?.body?.redirectTo;
        toReturn.redirectTo = hookRedirect;
        toReturn.allowedLogin = resp?.body?.allowedLogin;
        toReturn.error = resp?.error ?? (resp?.body?.redirectTo ? undefined : 'Login is not allowed');
        if (toReturn.error || !toReturn.allowedLogin) break;
      }
    }
  }

  /**
   * Runs beforeLogout hooks. Hooks can't block logout, they are called for cleanup and logging only.
   */
  async processBeforeLogout(adminUser: AdminUser | null, extra: HttpExtra, tr: ITranslateFunction) {
    const beforeLogout = this.adminforth.config.auth.beforeLogout as (BeforeLogoutFunction[] | undefined);

    for (const hook of listify(beforeLogout)) {
      try {
        await hook({ adminUser, adminforth: this.adminforth, extra, tr });
      } catch (e) {
        afLogger.error(`Error in beforeLogout hook, continuing logout: ${e}`);
      }
    }
  }

  /**
   * Whether the user can list every one of the records: the resource ACL and the row scope of the list hooks apply,
   * so a custom action can't reach a record hidden from the user.
   */
  private async canListRecords(adminUser: AdminUser, resource: AdminForthResource, recordIds: any[], extra: HttpExtra): Promise<boolean> {
    if (!recordIds.every((recordId) => isReadableRecordId(resource, recordId))) {
      return false;
    }
    const connector = this.adminforth.connectors[resource.dataSource];
    const records = this.adminforth
      .resource(resource.resourceId)
      .asUser(adminUser, { meta: { requestBody: extra.body }, extra });
    const ids = [...new Set(recordIds)];
    // SQLite limits the depth of an expression and the number of parameters; without ids the ACL is still checked once
    for (let i = 0; i === 0 || i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const count = await records.count(isCompositePrimaryKey(resource)
        ? Filters.OR(chunk.map((recordId) => Filters.AND(connector.getPrimaryKeyFilters(resource, recordId))))
        // inside AND, so a list hook which replaces the top filter of the key column does not remove it
        : Filters.AND(Filters.IN(primaryKeyColumnNames(resource)[0], chunk)));
      if (count !== chunk.length) {
        return false;
      }
    }
    return true;
  }

  checkAbortSignal(abortSignal: AbortSignal): boolean {
    if (abortSignal.aborted) {
      return true;
    }
    return false;
  }

  registerEndpoints(server: IHttpServer) {
    this.loginRateLimiters = this.adminforth.config.auth.rateLimit.map((rate) => new RateLimiter(rate));

    server.endpoint({
      noAuth: true,
      method: 'POST',
      path: '/login',
      agent: {
        hiddenFromAgents: true,
      },
      request_schema: loginRequestSchema,
      handler: async ({ body, response, headers, query, cookies, requestUrl, tr }) => {
       
        const INVALID_MESSAGE = await tr('Invalid username or password', 'errors');
        const loginRateLimitKey = this.adminforth.auth.getClientIp(headers) || getRequestContext()?.remoteAddress || 'unknown';
        const rateLimitResults = await Promise.all(this.loginRateLimiters.map((limiter) => limiter.consume(loginRateLimitKey)));
        if (!rateLimitResults.every(Boolean)) {
          response.setStatus(429);
          return { error: await tr('Too many login attempts, please try again later', 'errors') };
        }

        const { username, password, rememberMe } = body;
        let adminUser: AdminUser;
        let toReturn: { redirectTo?: string, allowedLogin:boolean, error?: string } = { allowedLogin: true };

        // get resource from db
        if (!this.adminforth.config.auth) {
          throw new Error('No config.auth defined we need it to find user, please follow the docs');
        }
        const userResource = this.adminforth.config.resources.find((res) => res.resourceId === this.adminforth.config.auth.usersResourceId);
        const usernameColumn = userResource.columns.find((col) => col.name === this.adminforth.config.auth.usernameField);
        const normalizedUsername = normalizeColumnValue(usernameColumn, username);
        const extra: HttpExtra = { body, headers, query, cookies, requestUrl, response };

        // hooks are called before any lookup in database, so rejected attempt looks the same
        // for existing and non-existing users (e.g. captcha check should not leak valid credentials)
        const loginAttemptError = await this.processBeforeLoginAttempt(normalizedUsername, extra, tr);
        if (loginAttemptError) {
          response.setStatus(401);
          await this.processAfterLoginFailed(normalizedUsername, null, 'rejected', extra);
          return loginAttemptError;
        }

        const userRecord = (
          await this.adminforth.connectors[userResource.dataSource].getData({
            resource: userResource,
            filters: { operator: AdminForthFilterOperators.AND, subFilters: [
              { field: this.adminforth.config.auth.usernameField, operator: AdminForthFilterOperators.EQ, value: normalizedUsername },
            ]},
            limit: 1,
            offset: 0,
            sort: [],
          })
        ).data?.[0];


        if (!userRecord) {
          // costs the same time as for a known user, otherwise the response time tells which usernames exist
          await AdminForthAuth.verifyPassword(password, ':');
          response.setStatus(401);
          await this.processAfterLoginFailed(normalizedUsername, null, 'user_not_found', extra);
          return { error: INVALID_MESSAGE };
        }

        const pk = userRecord[userResource.columns.find((col) => col.primaryKey).name];
        const passwordHash = userRecord[this.adminforth.config.auth.passwordHashField];
        const valid = await AdminForthAuth.verifyPassword(password, passwordHash);
        if (valid) {
          adminUser = {
            dbUser: userRecord,
            pk,
            username: normalizedUsername,
          };

          const expireInDuration = rememberMe
            ? (this.adminforth.config.auth.rememberMeDuration || '30d')
            : /^[1-9]\d*[smhd]$/.test(process.env.ADMINFORTH_AUTH_EXPIRESIN) ? process.env.ADMINFORTH_AUTH_EXPIRESIN : '1d';

          await this.processLoginCallbacks(adminUser, toReturn, response, extra, expireInDuration);

          if (toReturn.allowedLogin) {

            await this.adminforth.auth.setAuthCookie({
              expireInDuration,
              response,
              username: normalizedUsername,
              pk,
              extra,
            });
          }
        } else {
          response.setStatus(401);
          await this.processAfterLoginFailed(normalizedUsername, pk, 'invalid_password', extra);
          return { error: INVALID_MESSAGE };
        }

        
        return toReturn;
    }
    });

    server.endpoint({
      method: 'POST',
      path: '/check_auth',
      agent: {
        hiddenFromAgents: true,
      },
      handler: async ({ adminUser }) => {
        return { ok: true };
      },
    });

    server.endpoint({
        noAuth: true,
        method: 'POST',
        path: '/logout',
        agent: {
          hiddenFromAgents: true,
        },
        handler: async ({ body, headers, query, cookies, requestUrl, response, tr }) => {
          // endpoint is noAuth (expired session should be able to log out as well), so user is resolved here
          const jwt = this.adminforth.auth.getAuthCookie(cookies);
          const adminUser = jwt ? await this.adminforth.auth.verify(jwt, 'auth') as AdminUser | null : null;

          await this.processBeforeLogout(adminUser, {
            body, headers, query, cookies, requestUrl, response
          }, tr);

          this.adminforth.auth.removeAuthCookie( response );
          return { ok: true };
        },
    })

    server.endpoint({
      noAuth: true,
      method: 'GET',
      path: '/get_login_form_config',
      agent: {
        hiddenFromAgents: true,
      },
      handler: async ({ tr }) => {
        const loginPromptHTML = await getLoginPromptHTML(this.adminforth.config.auth.loginPromptHTML);
        return {
          loginPromptHTML: loginPromptHTML ? await tr(loginPromptHTML, 'system.loginPromptHTML') : null,
        }
      }
    })

    server.endpoint({
      noAuth: true,
      method: 'GET',
      path: '/get_config',
      agent: {
        hiddenFromAgents: true,
      },
      handler: async ({ body, query, headers, cookies, requestUrl, tr, response }): Promise<GetConfigResponse>=> {
        let username = ''
        let userFullName = ''

        // find resource
        if (!this.adminforth.config.auth) {
          throw new Error('No config.auth defined');
        }

        response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        response.setHeader('Pragma', 'no-cache');
        response.setHeader('Expires', '0');
        response.setHeader('Surrogate-Control', 'no-store');

        const userResource = this.adminforth.config.resources.find((res) => res.resourceId === this.adminforth.config.auth.usersResourceId);

        const usernameField = this.adminforth.config.auth.usernameField;
        const usernameColumn = userResource.columns.find((col) => col.name === usernameField);

        const public_config = {
          brandName: this.adminforth.config.customization.brandName,
          usernameFieldName: usernameColumn.label,
          loginBackgroundImage: this.adminforth.config.auth.loginBackgroundImage,
          loginBackgroundPosition: this.adminforth.config.auth.loginBackgroundPosition,
          removeBackgroundBlendMode: this.adminforth.config.auth.removeBackgroundBlendMode,
          title: this.adminforth.config.customization?.title,
          demoCredentials: this.adminforth.config.auth.demoCredentials,
          loginPageInjections: this.adminforth.config.customization.loginPageInjections,
          globalInjections: {
            everyPageBottom: this.adminforth.config.customization.globalInjections.everyPageBottom,
          },
          rememberMeDuration: this.adminforth.config.auth.rememberMeDuration,
          singleTheme: this.adminforth.config.customization.singleTheme,
          customHeadItems: this.adminforth.config.customization.customHeadItems,
        };

        // this endpoint is noAuth (login page needs public config), so here we repeat authorize flow
        // of express server to understand whether caller is allowed to get base config as well
        const adminUser = await this.getAdminUserFromRequest({ body, query, headers, cookies, requestUrl, response });

        if (!adminUser) {
          return { loggedIn: false, config: public_config };
        }

        const dbUser = adminUser.dbUser;
        username = dbUser[this.adminforth.config.auth.usernameField];
        userFullName = dbUser[this.adminforth.config.auth.userFullNameField];

        const userPk = dbUser[userResource.columns.find((col) => col.primaryKey).name];

        const userAvatarUrl = await this.adminforth.config.auth.avatarUrl?.(adminUser);

        const userData = {
            [this.adminforth.config.auth.usernameField]: username,
            [this.adminforth.config.auth.userFullNameField]: userFullName,
            pk: userPk,
            userAvatarUrl: userAvatarUrl || null,
        };
        const checkIsMenuItemVisible = (menuItem) => {
          if (typeof menuItem.visible === 'function') {
            const toReturn = menuItem.visible( adminUser );  // todo better to use  { adminUser } for consistency with allowed actions
            if (typeof toReturn !== 'boolean') {
              throw new Error(`'visible' function of ${menuItem.label || menuItem.type }  must return boolean value`);
            }
            return toReturn;
          }
        }

        let newMenu = []
        for (let menuItem of await this.adminforth.getMenuWithContributions(adminUser)) {
          let newMenuItem = {...menuItem,}
          if (menuItem.visible){
            if (!checkIsMenuItemVisible(menuItem)){
              continue
            }
          }
          if (menuItem.children) {
            let newChildren = []
            for (let child of menuItem.children){
              let newChild = {...child,}
              if (child.visible){
                if (!checkIsMenuItemVisible(child)){
                  continue
                }
              }
              newChildren.push(newChild)
            }
            newMenuItem = {...newMenuItem, children: newChildren}
          }
          newMenu.push(newMenuItem)
        }

        const announcementBadge: AnnouncementBadgeResponse = this.adminforth.config.customization.announcementBadge?.(adminUser);
        
        const settingPages = []
        for ( const settingPage of this.adminforth.config.auth.userMenuSettingsPages || [] ) {
          const isVisible = settingPage.isVisible ? await settingPage.isVisible( adminUser ) : true;
          settingPages.push( { ...settingPage, isVisible } );
        }

        const usersResource = this.adminforth.config.resources.find((res) => res.resourceId === this.adminforth.config.auth.usersResourceId);
        const defaultUserExists = await this.adminforth
          .resource(usersResource.resourceId)
          .get(Filters.EQ(usernameField, 'adminforth')) ? true : false;

        const loggedInPart = {
          showBrandNameInSidebar: this.adminforth.config.customization.showBrandNameInSidebar,
          showBrandLogoInSidebar: this.adminforth.config.customization.showBrandLogoInSidebar,
          brandLogo: this.adminforth.config.customization.brandLogo,
          iconOnlySidebar: this.adminforth.config.customization.iconOnlySidebar,
          datesFormat: this.adminforth.config.customization.datesFormat,
          timeFormat: this.adminforth.config.customization.timeFormat,
          auth: this.adminforth.config.auth,
          usernameField: this.adminforth.config.auth.usernameField,
          title: this.adminforth.config.customization.title,
          emptyFieldPlaceholder: this.adminforth.config.customization.emptyFieldPlaceholder,
          announcementBadge,
          globalInjections: this.adminforth.config.customization.globalInjections,
          userFullnameField: this.adminforth.config.auth.userFullNameField,
          settingPages: settingPages,
          defaultUserExists: defaultUserExists,
        }

        // translate menu labels
        const translateRoutines: Promise<void>[] = [];

        const processItem = (menuItem) => {
          if (menuItem.label) {
            translateRoutines.push(
              (async () => {
                const rawLabel = typeof menuItem.label === 'function' ? await menuItem.label(adminUser, this.adminforth) : menuItem.label;
                menuItem.label = await tr(rawLabel, `menu.${menuItem.itemId}`);
              })()
            );
          }
          if (menuItem.badgeTooltip) {
            translateRoutines.push(
              (async () => {
                menuItem.badgeTooltip = await tr(menuItem.badgeTooltip, `menu.${menuItem.itemId}`);
              })()
            );
          }
          if (menuItem.children) {
            menuItem.children.forEach(processItem);
          }
          if (menuItem.pageLabel) {
            translateRoutines.push(
              (async () => {
                menuItem.pageLabel = await tr(menuItem.pageLabel, `UserMenu.${menuItem.pageLabel}`);
              })()
            );
          }
        }
        newMenu.forEach((menuItem) => {
          processItem(menuItem);
        });
        settingPages.forEach((page) => {
          processItem(page);
        });
        await Promise.all(translateRoutines);

        // strip all backendOnly fields or not described in adminForth fields from dbUser
        // (when user defines column and does not set backendOnly, we assume it is not backendOnly)
        const ctx = {
          adminUser,
          resource: userResource,
          meta: {},
          source: ActionCheckSource.ShowRequest,
          adminforth: this.adminforth,
        };
        await stripReadForbiddenColumns(ctx, adminUser.dbUser);

        return {
          loggedIn: true,
          config: {
            ...public_config,
            ...loggedInPart,
          },
          user: userData,
          resources: this.adminforth.config.resources.map((res) => ({
            resourceId: res.resourceId,
            label: res.label,
          })),
          menu: newMenu,
          adminUser,
          version: ADMINFORTH_VERSION,
        };
      },
    });

    server.endpoint({
      method: 'GET', 
      path: '/get_menu_badges',
      description: 'Computes the current menu badge values for the authenticated admin user. Static badges are returned directly, and dynamic badge callbacks are resolved for all configured menu items, including nested items.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      response_schema: getMenuBadgesResponseSchema,
      handler: async ({ adminUser }) => {
        const badges = {};

        const badgeFunctions = [];

        const adminforth = this.adminforth;

        function processMenuItem(menuItem) {
          if (typeof menuItem.visible === 'function' && !menuItem.visible(adminUser)) return;
          if (menuItem.badge) {
            if (typeof menuItem.badge === 'function') {
              badgeFunctions.push(async () => {
                const badge = await menuItem.badge(adminUser, adminforth) ?? null;
                if (badge !== null && !['string', 'number'].includes(typeof badge)) {
                  throw new Error(`Badge of menu item '${menuItem.label}' must be a string, a number or null, got ${typeof badge}`);
                }
                badges[menuItem.itemId] = badge;
              });
            } else {
              badges[menuItem.itemId] = menuItem.badge;
            }
          }
          if (menuItem.children) {
            menuItem.children.forEach(processMenuItem);
          }
        }

        (await this.adminforth.getMenuWithContributions(adminUser)).map((menuItem) => {
          processMenuItem(menuItem)
        })

        await Promise.all(badgeFunctions.map((fn) => fn().catch((e) => afLogger.error(`Error in menu badge function, badge is skipped: ${e?.stack ?? e}`))));
        return badges;
      }
    }); 

    function checkAccess(action: AllowedActionsEnum, allowedActions: AllowedActions): { allowed: boolean, error?: string } {
      const allowed = (allowedActions[action] as boolean | string | undefined);
      if (allowed !== true) {
        return { error: typeof allowed === 'string' ? allowed : 'Action is not allowed', allowed: false };
      }
      return { allowed: true };
    }
   
    server.endpoint({
      method: 'POST',
      path: '/get_resource',
      description: 'Returns the definition of a single resource. The response includes translated labels, column metadata, allowed actions, visible bulk actions, frontend action metadata, and resource options after permission checks and removal of backend-only internals.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: getResourceRequestSchema,
      response_schema: getResourceResponseSchema,
      handler: async ({ body, adminUser, tr }): Promise<{ resource?: AdminForthResourceFrontend, error?: string }> => {
        const { resourceId } = body;
        if (!this.adminforth.statuses.dbDiscover) {
          return { error: 'Database discovery not started' };
        }
        if (this.adminforth.statuses.dbDiscover !== 'done') {
          return { error : 'Database discovery is still in progress, please try later' };
        }
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource ${resourceId} not found` };
        }

        const { allowedActions } = await interpretResource(adminUser, resource, {}, ActionCheckSource.DisplayButtons, this.adminforth);

        const allowedBulkActions = [];
        await Promise.all(
          resource.options.bulkActions.map(async (action) => {
            if (action.allowed) {
              const res = await action.allowed({ adminUser, resource, allowedActions });
              if (res) {
                allowedBulkActions.push(action);
              }
            } else {
              allowedBulkActions.push(action);
            }
          })
        );

        const allowedCustomActions: Array<(typeof resource.options.actions)[number] & { allowed: boolean }> = [];
        if (resource.options.actions) {
          await Promise.all(
            resource.options.actions.map(async (action) => {
              if (typeof action.allowed === 'function') {
                let res: boolean | string = false;
                try {
                  res = await action.allowed({ adminUser, standardAllowedActions: allowedActions });
                } catch (e) {
                  // one broken check refuses its own action, the pages of the resource must still open
                  afLogger.error(`Error in allowed() of action "${action.name}" in resource "${resource.resourceId}", the action is not allowed: ${e?.stack ?? e}`);
                }
                allowedCustomActions.push({ ...action, allowed: !!res && typeof res !== 'string' });
              } else {
                allowedCustomActions.push({ ...action, allowed: action.allowed !== false });
              }
            })
          );
        }

        // translate
        const translateRoutines: Record<string, Promise<string>> = {};
        translateRoutines.resLabel = tr(resource.label, `resource.${resource.resourceId}`);
        resource.columns.forEach((col, i) => {
          translateRoutines[`resCol${i}`] = tr(col.label, `resource.${resource.resourceId}`);
        })
        allowedBulkActions.forEach((action, i) => {
          if (action.label) {
            translateRoutines[`bulkAction${i}`] = tr(action.label, `resource.${resource.resourceId}`);
          }
          if (action.confirm) {
            if (typeof action.confirm === 'string') {
              translateRoutines[`bulkActionConfirm${i}`] = tr(action.confirm, `resource.${resource.resourceId}`);
            } else {
              Object.entries(action.confirm).forEach(([key, value]: [string, string]) => {
                if (value) {
                  translateRoutines[`bulkActionConfirm${i}_${key}`] = tr(value, `resource.${resource.resourceId}`);
                }
              });
            }
          }
        });

        if (resource.options.fieldGroups) {
          resource.options.fieldGroups.forEach((group, i) => {
            if (group.groupName) {
              translateRoutines[`fieldGroup${i}`] = tr(group.groupName, `resource.${resource.resourceId}.fieldGroup`);
            }
          });
        }

        const translated: Record<string, string> = {};
        await Promise.all(
          Object.entries(translateRoutines).map(async ([key, value]) => {
            translated[key] = await value;
          })
        );

        
        const toReturn = {
            resourceId: resource.resourceId,
            label: translated.resLabel,
            columns:
              await Promise.all(
                resource.columns.map(
                  async (inCol, i) => {
                    const col = JSON.parse(JSON.stringify(stripResourceColumnFrontendMeta(inCol)));
                    let validation = null;
                    if (col.validation) {
                      validation = await Promise.all(                  
                        col.validation.map(async (val, index) => {
                          return  {
                            ...val,
                            validator: inCol.validation[index].validator ? true: false,
                            message: await tr(val.message, `resource.${resource.resourceId}`),
                          }
                        })
                      );
                    }
                    let enumItems = undefined;
                    if (col.enum) {
                      enumItems = await Promise.all(
                        col.enum.map(async (item) => {
                          return {
                            ...item,
                            label: await tr(item.label, `resource.${resource.resourceId}.enum.${col.name}`),
                          }
                        })
                      );
                    }
                    const showIn = {} as ShowInResolved;
                    await Promise.all(
                      Object.entries(inCol.showIn).map(
                        async ([key, value]: [string, AllowedActionValue]) => {
                          // if callable then call
                          if (typeof value === 'function') {
                            showIn[key] = await value({ adminUser, resource, meta: {}, source: ActionCheckSource.DisplayButtons, adminforth: this.adminforth });
                          } else {
                            showIn[key] = value;
                          }
                          // such a page has no value to show or can not save it, only a custom component may still have a use for the column
                          if (showIn[key] && !inCol.components?.[key] && !inCol.components?.[`${key}Row`]) {
                            const ctx = { adminUser, resource, meta: { requestBody: body }, source: PAGE_REQUEST_SOURCE[key], adminforth: this.adminforth };
                            // a rule which needs the record can not be answered yet
                            showIn[key] = !await isBackendOnly(inCol, ctx).catch(() => false);
                          }
                        })
                    );
                    // TODO: better to move all coroutines to translationRoutines
                    if (col.editingNote?.create) {
                      col.editingNote.create = await tr(col.editingNote.create, `resource.${resource.resourceId}.editingNote`);
                    }
                    if (col.editingNote?.edit) {
                      col.editingNote.edit = await tr(col.editingNote.edit, `resource.${resource.resourceId}.editingNote`);
                    }
                    if (col.foreignResource?.unsetLabel) {
                      col.foreignResource.unsetLabel = await tr(col.foreignResource.unsetLabel, `resource.${resource.resourceId}.foreignResource.unsetLabel`);
                    }
                    if (col.foreignResource) {
                      if (col.foreignResource.resourceId) {
                        const foreignResource = this.adminforth.config.resources.find((res) => res.resourceId === col.foreignResource.resourceId);
                        const allowedActionsForForeignResource = await interpretResource(adminUser, foreignResource, {}, ActionCheckSource.DisplayButtons, this.adminforth);
                        col.foreignResource.allowedActions = allowedActionsForForeignResource.allowedActions;
                      } else {
                        await Promise.all(
                          col.foreignResource.polymorphicResources
                            .filter((polymorphicResource) => polymorphicResource.resourceId !== null)
                            .map(async (polymorphicResource) => {
                              const foreignResource = this.adminforth.config.resources.find((res) => res.resourceId === polymorphicResource.resourceId);
                              const allowedActionsForForeignResource = await interpretResource(adminUser, foreignResource, {}, ActionCheckSource.DisplayButtons, this.adminforth);
                              polymorphicResource.allowedActions = allowedActionsForForeignResource.allowedActions;
                            })
                        );
                      }
                    }
                    if (inCol.suggestOnCreate && typeof inCol.suggestOnCreate === 'function') {
                      col.suggestOnCreate = await inCol.suggestOnCreate({ adminUser });
                    }
                    const createCtx = { adminUser, resource, meta: { requestBody: body }, source: ActionCheckSource.CreateRequest, adminforth: this.adminforth };
                    if (col.suggestOnCreate !== undefined && await recordWriteError(createCtx, { [col.name]: null }, 'create').catch(() => null)) {
                      delete col.suggestOnCreate; // the create form sends every suggestion, a refused one would block it
                    }

                    return {
                      ...col,
                      showIn,
                      validation,
                      label: translated[`resCol${i}`],
                      enum: enumItems,
                    }
                  }
                ),
            ),
            options: {
              ...resource.options,
              pageInjections: await getVisiblePageInjections(adminUser, resource),
              listPageSizeOptions: typeof resource.options.listPageSizeOptions === 'function'
                ? await resource.options.listPageSizeOptions({ adminUser, adminforth: this.adminforth })
                : resource.options.listPageSizeOptions,
              fieldGroups: resource.options.fieldGroups?.map((group, i) => ({
                ...group,
                noTitle: group.noTitle ?? false,
                groupName: translated[`fieldGroup${i}`] || group.groupName,
              })),
              bulkActions: allowedBulkActions.map(
                (action, i) => ({
                  ...action,
                  label: action.label ? translated[`bulkAction${i}`] : action.label,
                  confirm: !action.confirm ? action.confirm : (
                    typeof action.confirm === 'string'
                      ? translated[`bulkActionConfirm${i}`]
                      : Object.fromEntries(
                          Object.entries(action.confirm).map(([key, value]) => [
                            key,
                            value ? translated[`bulkActionConfirm${i}_${key}`] : value,
                          ])
                        )
                  ),
                })
              ),
              actions: allowedCustomActions.map(({ bulkHandler, action: actionFn, ...rest }) => ({
                ...rest,
                ...(bulkHandler && { bulkHandler: true }),
              })) as AdminForthActionFront[],
              allowedActions,
            } 
        }

        return { 
          resource: toReturn,
        };
      },
    });
    server.endpoint({
      method: 'POST',
      path: '/get_resource_data',
      description: 'Loads resource rows for list, show, or edit views. The endpoint validates access, applies request hooks, filters, sorting, pagination, record labels, and row click URLs, then returns the final dataset with resource options.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: getResourceDataRequestSchema,
      response_schema: getResourceDataResponseSchema,
      handler: async ({ body, adminUser, headers, query, cookies, requestUrl, abortSignal }) => {
        const { resourceId, source } = body;
        if (['show', 'list', 'edit'].includes(source) === false) {
          return { error: 'Invalid source, should be list or show' };
        }
        if (!this.adminforth.statuses.dbDiscover) {
          return { error: 'Database discovery not started' };
        }
        if (this.adminforth.statuses.dbDiscover !== 'done') {
          return { error : 'Database discovery is still in progress, please try later' };
        }
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource ${resourceId} not found` };
        }
        const rawFilterError = rejectApiRawFilters(body.filters);
        if (rawFilterError) {
          return rawFilterError;
        }

        const meta = { requestBody: body, pk: undefined };
        if (source === 'edit' || source === 'show') {
          // the show permission is checked for the record these filters name, so the read may not reach any other row
          const pkFieldNames = primaryKeyColumnNames(resource);
          const filters = body.filters ?? [];
          const namesOneRecord = filters.length === pkFieldNames.length && pkFieldNames.every((name) => (
            filters.some((f) => f.field === name && f.operator === AdminForthFilterOperators.EQ)
          ));
          if (!namesOneRecord) {
            return { error: 'Show and edit requests take exactly one eq filter per primary key column' };
          }
          body.limit = 1;
          body.offset = 0;
          if (isCompositePrimaryKey(resource)) {
            const pkFieldNames = primaryKeyColumnNames(resource);
            const pkValues = pkFieldNames.reduce((acc, name) => {
              acc[name] = (body.filters as any[]).find((f) => f.field === name)?.value;
              return acc;
            }, {});
            if (pkFieldNames.every((name) => pkValues[name] !== undefined)) {
              meta.pk = encodeRecordId(resource, pkValues);
            }
          } else {
            meta.pk = body.filters.find((f) => f.field === resource.columns.find((col) => col.primaryKey).name)?.value;
          }
        }

        const columnCtx = {
          adminUser,
          resource,
          meta,
          source: {
            'show': ActionCheckSource.ShowRequest,
            'list': ActionCheckSource.ListRequest,
            'edit': ActionCheckSource.EditLoadRequest,
          }[source],
          adminforth: this.adminforth,
        };

        const { allowedActions } = await interpretResource(
          adminUser,
          resource,
          meta,
          columnCtx.source,
          this.adminforth
        );

        const { allowed, error } = checkAccess({
          'show': AllowedActionsEnum.show,
          'list': AllowedActionsEnum.list,
          'edit': AllowedActionsEnum.show // here we check show, bacuse by convention show request is called for edit
        }[source], allowedActions);

        if (!allowed) {
          return { error };
        }
        const filterError = await filterColumnsReadableError(columnCtx, body.filters);
        if (filterError) {
          return { error: filterError };
        }
        if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }
        const hookSource = {
          'show': 'show',
          'list': 'list',
          'edit': 'show',
        }[source];

        body.filters = hookFilters(body.filters, resource, this.adminforth.connectors[resource.dataSource].strictFilters);
        for (const hook of listify(resource.hooks?.[hookSource]?.beforeDatasourceRequest as BeforeDataSourceRequestFunction[])) {
          const filterTools = filtersTools.get(body);
          body.filtersTools = filterTools;
          if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }
          const resp = await (hook as BeforeDataSourceRequestFunction)({
            resource,
            query: body,
            adminUser,
            filtersTools: filterTools, 
            extra: {
              body, query, headers, cookies, requestUrl
            },
            adminforth: this.adminforth,
          });
          const hookRespError = hookResponseError(resp);
          if (hookRespError) {
            return hookRespError;
          }
        }
        const { limit, offset, filters, sort } = body;
        const selectedColumnNames = body.columns
          ? [...new Set(body.columns as string[])]
          : undefined;

        if (selectedColumnNames) {
          const resourceColumnNames = new Set(resource.columns.map((col) => col.name));
          const invalidColumnName = selectedColumnNames.find((columnName) => !resourceColumnNames.has(columnName));

          if (invalidColumnName) {
            return { error: `Column ${invalidColumnName} not found in resource ${resourceId}` };
          }
        }
        const selectedColumnNameSet = selectedColumnNames ? new Set(selectedColumnNames) : undefined;
        const shouldAddListHelpers = source === 'list';
        const selectedDataSourceColumnNameSet = selectedColumnNames
          ? new Set(selectedColumnNames.filter((columnName) => resource.dataSourceColumns.some((col) => col.name === columnName)))
          : undefined;

        if (selectedDataSourceColumnNameSet) {
          for (const col of resource.columns) {
            if (
              selectedColumnNameSet.has(col.name) &&
              col.foreignResource?.polymorphicOn
            ) {
              selectedDataSourceColumnNameSet.add(col.foreignResource.polymorphicOn);
            }
          }
          if (isCompositePrimaryKey(resource)) {
            // all key columns are needed to build record id out of the row
            for (const pkName of primaryKeyColumnNames(resource)) {
              selectedDataSourceColumnNameSet.add(pkName);
            }
          }
        }

        const selectedDataSourceColumns = selectedDataSourceColumnNameSet && !shouldAddListHelpers
          ? (
              resource.dataSourceColumns.some((col) => selectedDataSourceColumnNameSet.has(col.name))
                ? resource.dataSourceColumns.filter((col) => selectedDataSourceColumnNameSet.has(col.name))
                : resource.dataSourceColumns.filter((col) => col.primaryKey || col.name === resource.dataSourceColumns[0]?.name)
            )
          : undefined;

        // remove virtual fields from sort if still presented after beforeDatasourceRequest hook
        // and drop sort items referencing columns that don't exist in resource config
        const sortFiltered = (sort || []).filter((sortItem: IAdminForthSort) => {
          const col = resource.columns.find((col) => col.name === sortItem.field);
          return col && !col.virtual;
        });
        const sortError = await sortColumnsReadableError(columnCtx, sortFiltered);
        if (sortError) {
          return { error: sortError };
        }

        // after beforeDatasourceRequest hook, filter can be anything
        // so, we need to turn it into AndOr filter
        // (validation and normalization of individual filters will be done inside getData)
        const normalizedFilters = { operator: AdminForthFilterOperators.AND, subFilters: [] };
        if (filters) {
          if (typeof filters !== 'object') {
            throw new Error(`Filter should be an array or an object`);
          }
          if (Array.isArray(filters)) {
            // if filters are an array, they will be connected with "AND" operator by default
            normalizedFilters.subFilters = filters;
          } else if (filters.field) {
            // assume filter is a SingleFilter
            normalizedFilters.subFilters = [filters];
          } else if (filters.subFilters) {
            // assume filter is a AndOr filter
            normalizedFilters.operator = filters.operator;
            normalizedFilters.subFilters = filters.subFilters;
          } else {
            // wrong filter
            throw new Error(`Wrong filter object value: ${JSON.stringify(filters)}`);
          }
        }
        if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }

        const data = await this.adminforth.connectors[resource.dataSource].getData({
          resource,
          limit,
          offset,
          filters: normalizedFilters as IAdminForthAndOrFilter,
          sort: sortFiltered,
          getTotals: source === 'list',
          columns: selectedDataSourceColumns,
        }).catch((e) => {
          const refused = source === 'list' && normalizedFilters.subFilters.length ? refusedFilterText(e) : undefined;
          if (refused) {
            return { error: refused };
          }
          const filterFields = collectFilterFields(filters);
          const virtualColumn = resource.columns.find((col) => col.virtual && filterFields.has(col.name));
          if (source === 'list' && virtualColumn) {
            afLogger.error(`Filter by the virtual column ${virtualColumn.name} failed: ${e.message}`);
            return { error: `Filter: column "${virtualColumn.name}" is virtual, so the database can not filter by it. Replace this filter in hooks.list.beforeDatasourceRequest or set showIn.filter to false.` };
          }
          throw e;
        });
        if ('error' in data) {
          return data;
        }

        if (shouldAddListHelpers && isCompositePrimaryKey(resource)) {
          // single primary key rows keep exactly the shape they had before, frontend derives id itself
          for (const item of data.data) {
            item._primaryKeyValue = encodeRecordId(resource, item);
          }
        }

        // recordLabel should get raw foreign key values, not { label, pk } references added below
        const rawItems = data.data.map((item) => ({ ...item }));

        // for foreign keys, add references
        await Promise.all(
          resource.columns.filter((col) => (
            col.foreignResource && (!selectedColumnNameSet || shouldAddListHelpers || selectedColumnNameSet.has(col.name))
          )).map(async (col) => {
            let targetDataMap = {};

            if (col.foreignResource.resourceId) {
              const targetResource = this.adminforth.config.resources.find((res) => res.resourceId == col.foreignResource.resourceId);
              const targetConnector = this.adminforth.connectors[targetResource.dataSource];
              const targetResourcePkField = targetResource.columns.find((col) => col.primaryKey).name;
              const pksUnique = [...new Set(data.data.reduce((pks, item) => {
                if (col.isArray?.enabled) {
                  if (item[col.name]?.length) {
                    pks = pks.concat(item[col.name]);
                  }
                } else if (item[col.name] != null) {
                  pks.push(item[col.name]);
                }
                return pks;
              }, []))];
              if (pksUnique.length === 0) {
                return;
              }
              if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }
              const targetData = await targetConnector.getData({
                resource: targetResource,
                limit: pksUnique.length,
                offset: 0,
                filters: { operator: AdminForthFilterOperators.AND, subFilters: [
                  {
                    field: targetResourcePkField,
                    operator: AdminForthFilterOperators.IN,
                    value: pksUnique,
                  }
                ]},
                sort: [],
              });
              targetDataMap = targetData.data.reduce((acc, item) => {
                acc[item[targetResourcePkField]] = {
                  label: targetResource.recordLabel(item),
                  pk: item[targetResourcePkField],
                }
                return acc;
              }, {});
            } else {
              const targetResources = {};
              const targetConnectors = {};
              const targetResourcePkFields = {};
              const pksUniques = {};
              col.foreignResource.polymorphicResources.forEach((pr) => {
                if (pr.resourceId === null) {
                  return;
                }
                const targetResource = this.adminforth.config.resources.find((res) => res.resourceId == pr.resourceId);
                if (!targetResource) {
                  return;
                }
                targetResources[pr.whenValue] = targetResource;
                targetConnectors[pr.whenValue] = this.adminforth.connectors[targetResources[pr.whenValue].dataSource];
                targetResourcePkFields[pr.whenValue] = targetResources[pr.whenValue].columns.find((col) => col.primaryKey).name;
                const pksUnique = [...new Set(data.data.filter((item) => item[col.name] != null && item[col.foreignResource.polymorphicOn] === pr.whenValue).map((item) => item[col.name]))];
                if (pksUnique.length !== 0) {
                  pksUniques[pr.whenValue] = pksUnique;
                }
                if (Object.keys(pksUniques).length === 0) {
                  return;
                }
              });
              if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }

              const targetData = (await Promise.all(Object.keys(pksUniques).map((polymorphicOnValue) =>
                targetConnectors[polymorphicOnValue].getData({
                  resource: targetResources[polymorphicOnValue],
                  limit: limit,
                  offset: 0,
                  filters: { operator: AdminForthFilterOperators.AND, subFilters: [
                    {
                      field: targetResourcePkFields[polymorphicOnValue],
                      operator: AdminForthFilterOperators.IN,
                      value: pksUniques[polymorphicOnValue],
                    }
                  ]},
                  sort: [],
                })
              ))).reduce((acc: any, td: any, tdi) => ({
                ...acc,
                [Object.keys(pksUniques)[tdi]]: td,
              }), {});
              targetDataMap = Object.keys(targetData).reduce((tdAcc, polymorphicOnValue) => ({
                ...tdAcc,
                [polymorphicOnValue]: targetData[polymorphicOnValue].data.reduce((dAcc, item) => {
                  dAcc[item[targetResourcePkFields[polymorphicOnValue]]] = {
                    label: targetResources[polymorphicOnValue].recordLabel(item),
                    pk: item[targetResourcePkFields[polymorphicOnValue]],
                  }
                  return dAcc;
                }, {}),
              }), {});
            }
            
            data.data.forEach((item) => {
              // item[col.name] = targetDataMap[item[col.name]];, commented by @Vitalii
              if (col.isArray?.enabled) {
                if (item[col.name]?.length) {
                  item[col.name] = item[col.name].map((i) => targetDataMap[i] ?? { pk: i, label: i });
                }
              } else {
                const itemTargetDataMap = col.foreignResource.resourceId
                  ? targetDataMap
                  : targetDataMap[item[col.foreignResource.polymorphicOn]];
                const id = item[col.name];
                // the target record may be gone; a polymorphic type without a resource still gives nothing
                item[col.name] = itemTargetDataMap?.[id] ?? (col.primaryKey || (itemTargetDataMap && id != null && id !== '') ? { pk: id, label: id } : undefined);
              }
            });
          })
        );

        // remove all columns which are not defined in resources, or defined but backendOnly
        {
          for (const [i, item] of data.data.entries()) {
            const encodedId = item._primaryKeyValue;
            await stripReadForbiddenColumns(columnCtx, item);
            if (encodedId !== undefined) {
              item._primaryKeyValue = encodedId;
            }
            const rawItem = rawItems[i];
            for (const key of Object.keys(rawItem)) {
              if (!(key in item)) {
                delete rawItem[key];
              }
            }
            if (!selectedColumnNameSet || shouldAddListHelpers) {
              item._label = resource.recordLabel(rawItem);
            }
          }
        }
        if (shouldAddListHelpers && resource.options.listTableClickUrl) {
          await Promise.all(
            data.data.map(async (item) => {
                item._clickUrl = await resource.options.listTableClickUrl(item, adminUser, resource);
            })
          );
        }

        // only after adminforth made all post processing, give user ability to edit it
        for (const hook of listify(resource.hooks?.[hookSource]?.afterDatasourceResponse)) {
          if (this.checkAbortSignal(abortSignal)) { return { error: 'Request aborted' }; }
          const resp = await hook({
            resource,
            query: body,
            response: data.data,
            adminUser,
            extra: {
              body, query, headers, cookies, requestUrl
            },
            adminforth: this.adminforth,
          });
          const hookRespError = hookResponseError(resp);
          if (hookRespError) {
            return hookRespError;
          }
        }

        if (source === 'list') {
          if (isCompositePrimaryKey(resource)) {
            (data as any).recordIds = data.data.map((item) => item._primaryKeyValue ?? encodeRecordId(resource, item));
          } else {
            const pkField = resource.columns.find((col) => col.primaryKey).name;
            (data as any).recordIds = data.data.map((item) => item[pkField]?.pk ?? item[pkField]);
          }
        }

        if (selectedColumnNameSet) {
          for (const item of data.data) {
            for (const key of Object.keys(item)) {
              if (!selectedColumnNameSet.has(key) && key !== '_label' && key !== '_clickUrl' && key !== '_primaryKeyValue') {
                delete item[key];
              }
            }
          }
        }

        return data;
      },
    });

    const aggregateRequestSchema: AnySchemaObject = {
      type: 'object',
      required: ['resourceId', 'aggregations'],
      properties: {
        resourceId: { type: 'string' },
        aggregations: {
          type: 'object',
          description: 'Map of alias → aggregation rule. Each rule has an "operation" (sum, count, count_distinct, avg, min, max, median) and an optional "field".',
          additionalProperties: {
            type: 'object',
            required: ['operation'],
            properties: {
              operation: { type: 'string', enum: ['sum', 'count', 'count_distinct', 'avg', 'min', 'max', 'median'] },
              field: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        filters: commonFiltersSchema,
        groupBy: {
          description: 'Optional grouping rule or array of grouping rules.',
          anyOf: [
            { $ref: '#/$defs/aggregateGroupByRule' },
            { type: 'array', items: { $ref: '#/$defs/aggregateGroupByRule' } },
          ],
        },
      },
      $defs: {
        ...commonFilterSchemaDefs,
        aggregateGroupByRule: {
          anyOf: [
            {
              type: 'object',
              required: ['type', 'field'],
              properties: {
                type: { type: 'string', enum: ['field'] },
                field: { type: 'string' },
                as: { type: 'string' },
              },
              additionalProperties: false,
            },
            {
              type: 'object',
              required: ['type', 'field', 'truncation'],
              properties: {
                type: { type: 'string', enum: ['date_trunc'] },
                field: { type: 'string' },
                truncation: { type: 'string', enum: ['day', 'week', 'month', 'year'] },
                timezone: { type: 'string' },
                as: { type: 'string' },
              },
              additionalProperties: false,
            },
          ],
        },
      },
      additionalProperties: false,
    };

    const aggregateResponseSchema: AnySchemaObject = createErrorOrSuccessSchema({
      type: 'object',
      required: ['data'],
      properties: {
        data: {
          type: 'array',
          items: genericObjectSchema,
        },
      },
      additionalProperties: true,
    });

    server.endpoint({
      method: 'POST',
      path: '/aggregate',
      description: 'Performs aggregation queries (sum, count, avg, min, max, median) on a resource, with optional grouping by field value or date truncation. Requires list and show access to the resource, and only accepts columns the user can read on the show view: backend-only columns and columns hidden from the show view are rejected. Runs the resource list.beforeDatasourceRequest and list.afterDatasourceResponse hooks.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: aggregateRequestSchema,
      response_schema: aggregateResponseSchema,
      handler: async ({ body, adminUser, headers, query, cookies, requestUrl, response }) => {
        const { resourceId } = body;
        if (!this.adminforth.statuses.dbDiscover) {
          return { error: 'Database discovery not started' };
        }
        if (this.adminforth.statuses.dbDiscover !== 'done') {
          return { error: 'Database discovery is still in progress, please try later' };
        }
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource ${resourceId} not found` };
        }

        const { aggregations, filters, groupBy } = body;
        const userTimeZone = headers['x-timezone'];
        const applyUserTimeZone = (groupByRule: any) => groupByRule?.type === 'date_trunc' && userTimeZone
          ? { ...groupByRule, timezone: groupByRule.timezone ?? userTimeZone }
          : groupByRule;
        const aggregateGroupBy = Array.isArray(groupBy)
          ? groupBy.map(applyUserTimeZone)
          : applyUserTimeZone(groupBy);

        try {
          const data = await this.adminforth
            .resource(resource.resourceId)
            .asUser(adminUser, {
              meta: { requestBody: body, pk: undefined },
              extra: { body, query, headers, cookies, requestUrl, response },
            })
            .aggregate(filters, aggregations, aggregateGroupBy);
          return { data };
        } catch (e) {
          return { error: refusedFilterText(e) ?? e.message };
        }
      },
    });

    server.endpoint({
      method: 'POST',
      path: '/get_resource_foreign_data',
      description: 'Loads dropdown options for a foreign-key column. It resolves the referenced resource or polymorphic resources, applies optional search text, hook-injected filters, pagination, and per-record labels, then returns sanitized option items.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: getResourceForeignDataRequestSchema,
      response_schema: getResourceForeignDataResponseSchema,
      handler: async ({ body, adminUser, headers, query, cookies, requestUrl }) => {
        const { resourceId, column, search, currentValue } = body;
        if (!this.adminforth.statuses.dbDiscover) {
          return { error: 'Database discovery not started' };
        }
        if (this.adminforth.statuses.dbDiscover !== 'done') {
          return { error : 'Database discovery is still in progress, please try later' };
        }
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource '${resourceId}' not found` };
        }
        const columnConfig = resource.columns.find((col) => col.name == column);
        if (!columnConfig) {
          return { error: `Column "${column}' not found in resource with resourceId '${resourceId}'` };
        }
        if (!columnConfig.foreignResource) {
          return { error: `Column '${column}' in resource '${resourceId}' is not a foreign key` };
        }
        const rawFilterError = rejectApiRawFilters(body.filters);
        if (rawFilterError) {
          return rawFilterError;
        }
        const meta = { requestBody: body, pk: undefined };
        const { allowedActions } = await interpretResource(
          adminUser,
          resource,
          meta,
          ActionCheckSource.ListRequest,
          this.adminforth
        );
        const { allowed, error } = checkAccess(AllowedActionsEnum.list, allowedActions);
        if (!allowed) {
          return { error };
        }


        const targetResourceIds = columnConfig.foreignResource.resourceId ? [columnConfig.foreignResource.resourceId] : columnConfig.foreignResource.polymorphicResources.filter(pr => pr.resourceId !== null).map((pr) => pr.resourceId);
        const targetResources = targetResourceIds.map((trId) => this.adminforth.config.resources.find((res) => res.resourceId == trId));

        // request filters and sort are applied to the target resources, so their columns are what has to be readable
        for (const targetResource of targetResources) {
          const targetCtx = { adminUser, resource: targetResource, meta, source: ActionCheckSource.ListRequest, adminforth: this.adminforth };
          const readError = await filterColumnsReadableError(targetCtx, body.filters)
            ?? await sortColumnsReadableError(targetCtx, body.sort || []);
          if (readError) {
            return { error: readError };
          }
        }

        if (body.filters) body.filters = hookFilters(body.filters, resource, targetResources.every(({ dataSource }) => this.adminforth.connectors[dataSource].strictFilters));
        const responses = await Promise.all(
          targetResources.map(async (targetResource) => {
            for (const hook of listify(columnConfig.foreignResource.hooks?.dropdownList?.beforeDatasourceRequest as BeforeDataSourceRequestFunction[])) {
              const filterTools = filtersTools.get(body);
              body.filtersTools = filterTools;
              const resp = await hook({
                query: body,
                adminUser,
                filtersTools: filterTools, 
                resource: targetResource,
                extra: {
                  body, query, headers, cookies, requestUrl
                },
                adminforth: this.adminforth,
              });
              if (!resp || (!resp.ok && !resp.error)) {
                throw new Error(`Hook must return object with {ok: true} or { error: 'Error' } `);
              }

              if (resp.error) {
                return { error: resp.error };
              }
            }
            const { limit, offset, filters, sort } = body;

            // after beforeDatasourceRequest hook, filter can be anything
            // so, we need to turn it into AndOr filter
            // (validation and normalization of individual filters will be done inside getData)
            const normalizedFilters = { operator: AdminForthFilterOperators.AND, subFilters: [] };
            if (filters) {
              if (typeof filters !== 'object') {
                throw new Error(`Filter should be an array or an object`);
              }
              if (Array.isArray(filters)) {
                // if filters are an array, they will be connected with "AND" operator by default
                normalizedFilters.subFilters = [...filters];
              } else if (filters.field) {
                // assume filter is a SingleFilter
                normalizedFilters.subFilters = [filters];
              } else if (filters.subFilters) {
                // assume filter is a AndOr filter
                normalizedFilters.subFilters = hookFilters(filters, targetResource, this.adminforth.connectors[targetResource.dataSource].strictFilters);
              } else {
                // wrong filter
                throw new Error(`Wrong filter object value: ${JSON.stringify(filters)}`);
              }
            }

            if (search && search.trim() && columnConfig.foreignResource.searchableFields) {
              const searchableFields = Array.isArray(columnConfig.foreignResource.searchableFields) 
                ? columnConfig.foreignResource.searchableFields 
                : [columnConfig.foreignResource.searchableFields];

              const searchOperator = columnConfig.foreignResource.searchIsCaseSensitive 
                ? AdminForthFilterOperators.LIKE 
                : AdminForthFilterOperators.ILIKE;
              const connector = this.adminforth.connectors[targetResource.dataSource] as any;
              const availableSearchFields = searchableFields.filter((fieldName) => {
                const column = targetResource.columns.find(col => col.name === fieldName);
                if (!column) {
                  afLogger.trace(`⚠️  Field '${fieldName}' not found in polymorphic target resource '${targetResource.resourceId}', skipping in search filter.`);
                  return false;
                }
                if (connector.strictFilters) {
                  // there the search looks at the text of any value
                  return true;
                }
                try {
                  connector.validateAndSetFieldValue?.(column, search.trim());
                  return true;
                } catch {
                  // the text cannot be a value of this column, like 'suv' for a number, so the column cannot match
                  return false;
                }
              });

              if (availableSearchFields.length === 0) {
                afLogger.trace(`⚠️  No searchable fields available in polymorphic target resource '${targetResource.resourceId}', skipping resource.`);
                return { items: [] };
              }
              const searchFilters = availableSearchFields.map((fieldName) => {
                const filter = {
                field: fieldName,
                operator: searchOperator,
                value: search.trim(),
                };
                return filter;
              });

              if (searchFilters.length > 1) {
                normalizedFilters.subFilters.push({
                  operator: AdminForthFilterOperators.OR,
                  subFilters: searchFilters,
                });
              } else if (searchFilters.length === 1) {
                normalizedFilters.subFilters.push(searchFilters[0]);
              }
            }
            if (currentValue !== undefined && currentValue !== null && currentValue !== '') {
              const pkField = targetResource.columns.find((col) => col.primaryKey);
              if (pkField) {
                normalizedFilters.subFilters.push({ field: pkField.name, operator: AdminForthFilterOperators.EQ, value: currentValue });
              }
            }
            const dbDataItems = await this.adminforth.connectors[targetResource.dataSource].getData({
              resource: targetResource,
              limit,
              offset,
              filters: normalizedFilters as IAdminForthAndOrFilter,
              sort: sort || [],
            });
            const items = dbDataItems.data.map((item) => {
              const pk = item[targetResource.columns.find((col) => col.primaryKey).name];
              const labler = targetResource.recordLabel;
              return {
                value: pk,
                label: labler(item),
                _item: item, // user might need it in hook to form new label
              }
            });
            const response = {
              items
            };

            for (const hook of listify(columnConfig.foreignResource.hooks?.dropdownList?.afterDatasourceResponse as AfterDataSourceResponseFunction[])) {
              const resp = await hook({
                response,
                adminUser,
                query: body,
                resource: targetResource,
                extra: {
                  body, query, headers, cookies, requestUrl
                },
                adminforth: this.adminforth,
              });
              if (!resp || (!resp.ok && !resp.error)) {
                throw new Error(`Hook must return object with {ok: true} or { error: 'Error' } `);
              }

              if (resp.error) {
                return { error: resp.error };
              }
            }

            // remove _item from response (might expose sensitive data like backendOnly fields)
            response.items.forEach((item) => {
              delete item._item;
              item.label = String(item.label ?? item.value);
            });

            return response;
          })
        );

        const errorResponse = responses.find((response: any) => response.error);
        if (errorResponse) {
          return errorResponse;
        }

        return { items: responses.flatMap((response: any) => response.items) };
      },
    });

    server.endpoint({
      method: 'POST',
      path: '/get_min_max_for_columns',
      description: 'Returns min and max values for resource columns that explicitly opt in to min/max queries. This is used to build range-based filter controls without exposing columns that do not allow the query. Requires list access; the range covers only records the user can list (filters added by list.beforeDatasourceRequest applied, client filters ignored) and only columns the user can see in list or filter.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: getMinMaxForColumnsRequestSchema,
      response_schema: getMinMaxForColumnsResponseSchema,
      handler: async ({ body, adminUser, headers, query, cookies, requestUrl }) => {
        const { resourceId } = body;
        if (!this.adminforth.statuses.dbDiscover) {
          return { error: 'Database discovery not started' };
        }
        if (this.adminforth.statuses.dbDiscover !== 'done') {
          return { error : 'Database discovery is still in progress, please try later' };
        }
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource '${resourceId}' not found` };
        }
        // the list query is built here: client filters, sort and source never reach the access check or the hooks
        const listQuery: any = { resourceId: resource.resourceId, source: 'list', filters: [], sort: [] };
        const columnCtx = {
          adminUser,
          resource,
          meta: { requestBody: listQuery, pk: undefined },
          source: ActionCheckSource.ListRequest,
          adminforth: this.adminforth,
        };
        const { allowedActions } = await interpretResource(adminUser, resource, columnCtx.meta, columnCtx.source, this.adminforth);
        const { allowed, error } = checkAccess(AllowedActionsEnum.list, allowedActions);
        if (!allowed) {
          return { error };
        }

        const columns = [];
        for (const col of resource.columns) {
          if (
            [
              AdminForthDataTypes.INTEGER,
              AdminForthDataTypes.FLOAT,
              AdminForthDataTypes.DATE,
              AdminForthDataTypes.DATETIME,
              AdminForthDataTypes.TIME,
              AdminForthDataTypes.DECIMAL,
            ].includes(col.type) && col.allowMinMaxQuery === true
            && !await isBackendOnly(col, columnCtx)
            && (await isShown(col, 'list', columnCtx) || await isShown(col, 'filter', columnCtx))
          ) {
            columns.push(col);
          }
        }
        if (!columns.length) {
          return {};
        }

        // min/max must cover only the rows the list hooks let this user read
        const extra = { body: listQuery, query, headers, cookies, requestUrl };
        for (const hook of listify(resource.hooks?.list?.beforeDatasourceRequest as BeforeDataSourceRequestFunction[])) {
          const filterTools = filtersTools.get(listQuery);
          listQuery.filtersTools = filterTools;
          const hookRespError = hookResponseError(await hook({
            resource,
            query: listQuery,
            adminUser,
            filtersTools: filterTools,
            extra,
            adminforth: this.adminforth,
          }));
          if (hookRespError) {
            return hookRespError;
          }
        }
        // snapshot the scope before after hooks run: they must not be able to widen it
        const connector = this.adminforth.connectors[resource.dataSource];
        const scope = connector.validateAndNormalizeInputFilters(listQuery.filters);
        // as on /aggregate, a list refused in afterDatasourceResponse refuses the range too
        for (const hook of listify(resource.hooks?.list?.afterDatasourceResponse as AfterDataSourceResponseFunction[])) {
          const hookRespError = hookResponseError(await hook({
            resource,
            query: listQuery,
            response: [],
            adminUser,
            extra,
            adminforth: this.adminforth,
          }));
          if (hookRespError) {
            return hookRespError;
          }
        }

        // with strictFilters an empty OR group finds nothing
        if (!scope.subFilters.length && !(connector.strictFilters && scope.operator === AdminForthFilterOperators.OR)) {
          return await connector.getMinMaxForColumns({ resource, columns });
        }
        // connector min/max takes no filters, so a scoped range is read as the first row of each sort order
        const edge = async (col: AdminForthResourceColumn, direction: AdminForthSortDirections) => {
          const { data } = await connector.getData({
            resource,
            limit: 1,
            offset: 0,
            sort: [{ field: col.name, direction }],
            filters: { operator: AdminForthFilterOperators.AND, subFilters: [scope, { field: col.name, operator: AdminForthFilterOperators.IS_NOT_EMPTY }] },
            getTotals: false,
            columns: [col],
          });
          return data[0]?.[col.name] ?? null;
        };
        return Object.fromEntries(await Promise.all(columns.map(async (col) => {
          const [min, max] = await Promise.all([edge(col, AdminForthSortDirections.asc), edge(col, AdminForthSortDirections.desc)]);
          return [col.name, { min, max }];
        })));
      },
    });
    server.endpoint({
        method: 'POST',
        path: '/create_record',
      description: 'Creates a new record in the specified resource. The endpoint validates create permissions, required fields, hidden or backend-only field rules, polymorphic foreign keys, and resource hooks before persisting and returning the created primary key.',
      agent: {
        requiresHumanApproval: true,
        callsExternalServices: false,
      },
      request_schema: createRecordRequestSchema,
      response_schema: createRecordResponseSchema,
        handler: async ({ body, adminUser, query, headers, cookies, requestUrl, response }) => {
            const resource = this.adminforth.config.resources.find((res) => res.resourceId == body['resourceId']);
            if (!resource) {
                return { error: `Resource '${body['resourceId']}' not found` };
            }
            // Check before revealing existing records or required columns. The scoped write
            // consumes this one-use grant, so the ACL callback is not invoked twice.
            const createAccess = await authorizeResourceOperation(
              adminUser, resource, { requestBody: body, newRecord: body.record }, ActionCheckSource.CreateRequest,
              AllowedActionsEnum.create, this.adminforth, body.record,
            );
            if (createAccess.error) {
              return { error: createAccess.error };
            }

            const { record } = body;

            const ctxCreate = {
              adminUser,
              resource,
              meta: { requestBody: body, newRecord: record },
              source: ActionCheckSource.CreateRequest,
              adminforth: this.adminforth,
            };

            for (const column of resource.columns) {
              if (
                column.required.create &&
                isEmptyColumnValue(column, record[column.name]) &&
                await isShown(column, 'create', ctxCreate) &&
                checkShowIf(column, record, resource.columns)
              ) {
                return { error: `Column '${column.name}' is required`, ok: false };
              }
            }

            if (isCompositePrimaryKey(resource)) {
              const createPkColumnNames = primaryKeyColumnNames(resource);
              if (createPkColumnNames.every((name) => record[name] !== undefined)) {
                const existingRecord = await this.adminforth.resource(resource.resourceId).get(
                  createPkColumnNames.map((name) => Filters.EQ(name, record[name]))
                );
                if (existingRecord) {
                  return {
                    error: `Record with ${createPkColumnNames.map((name) => `${name} '${record[name]}'`).join(', ')} already exists`,
                    ok: false,
                  };
                }
              }
            } else {
              const primaryKeyColumn = resource.columns.find((col) => col.primaryKey);
              if (record[primaryKeyColumn.name] !== undefined) {
                const existingRecord = await this.adminforth.resource(resource.resourceId)
                  .get([Filters.EQ(primaryKeyColumn.name, record[primaryKeyColumn.name])]);
                if (existingRecord) {
                  return { error: `Record with ${primaryKeyColumn.name} '${record[primaryKeyColumn.name]}' already exists`, ok: false };
                }
              }
            }

            const jsonError = this.normalizeJsonColumns(resource, record);
            if (jsonError) {
              return { error: jsonError, ok: false };
            }

            const scopedCreateOptions = {
              meta: ctxCreate.meta,
              extra: { body, query, headers, cookies, requestUrl, response },
              [RESOURCE_ACCESS_GRANT]: createAccess.grant,
            };
            const createRecordResponse = await this.adminforth
              .resource(resource.resourceId)
              .asUser(adminUser, scopedCreateOptions)
              .create(record);
            if (createRecordResponse.error) {
              return {
                error: createRecordResponse.error,
                ok: false,
                newRecordId: createRecordResponse.redirectToRecordId,
                redirectToRecordId: createRecordResponse.redirectToRecordId
              };
            }
            const newRecordId = recordIdText(resource, createRecordResponse.createdRecord);

            return {
              newRecordId,
              redirectToRecordId: newRecordId,
              ok: true,
              warnings: createRecordResponse.warnings,
            }
        }
    });
    server.endpoint({
      method: 'POST',
      path: '/update_record',
      description: 'Updates an existing record by primary key. The endpoint validates edit permissions, current record existence, hidden, backend-only, and read-only field rules, polymorphic foreign keys, and resource hooks before saving changes.',
      agent: {
        requiresHumanApproval: true,
        idempotent: true,
        callsExternalServices: false,
      },
      request_schema: updateRecordRequestSchema,
      response_schema: updateRecordResponseSchema,
        handler: async ({ body, adminUser, query, headers, cookies, requestUrl, response }) => {
            const resource = this.adminforth.config.resources.find((res) => res.resourceId == body['resourceId']);
            if (!resource) {
                return { error: `Resource '${body['resourceId']}' not found` };
            }
            
            const recordId = body['recordId'];
            const connector = this.adminforth.connectors[resource.dataSource];
            const oldRecord = await connector.getRecordByPrimaryKey(resource, recordId)
            // edit permission callbacks read meta.oldRecord, so they only ever see an existing record
            if (!oldRecord) {
                const primaryKeyColumn = resource.columns.find((col) => col.primaryKey);
                return { error: `Record with ${isCompositePrimaryKey(resource) ? primaryKeyColumnNames(resource).join(', ') : primaryKeyColumn.name} ${recordId} not found` };
            }
            const record = body['record'];

            // Check before revealing whether another record has the requested key.
            const editAccess = await authorizeResourceOperation(
              adminUser,
              resource,
              { requestBody: body, newRecord: record, oldRecord, pk: recordId },
              ActionCheckSource.EditRequest,
              AllowedActionsEnum.edit,
              this.adminforth,
              record,
              recordId,
            );
            if (editAccess.error) {
              return { error: editAccess.error };
            }

            if (isCompositePrimaryKey(resource)) {
              const pkColumnNames = primaryKeyColumnNames(resource);
              const pkIsChanged = pkColumnNames.some(
                (name) => record[name] !== undefined && String(record[name]) !== String(oldRecord[name])
              );
              if (pkIsChanged) {
                const newPkValues = pkColumnNames.reduce((acc, name) => {
                  acc[name] = record[name] !== undefined ? record[name] : oldRecord[name];
                  return acc;
                }, {});
                const existingRecord = await this.adminforth.resource(resource.resourceId).get(
                  pkColumnNames.map((name) => Filters.EQ(name, newPkValues[name]))
                );
                if (existingRecord) {
                  return {
                    error: `Record with ${pkColumnNames.map((name) => `${name} '${newPkValues[name]}'`).join(', ')} already exists`,
                    ok: false,
                  };
                }
              }
            } else {
              const primaryKeyColumn = resource.columns.find((col) => col.primaryKey);
              if (record[primaryKeyColumn.name] !== undefined && String(record[primaryKeyColumn.name]) !== String(oldRecord[primaryKeyColumn.name])) {
                const existingRecord = await this.adminforth.resource(resource.resourceId)
                  .get([Filters.EQ(primaryKeyColumn.name, record[primaryKeyColumn.name])]);
                if (existingRecord) {
                  return { error: `Record with ${primaryKeyColumn.name} '${record[primaryKeyColumn.name]}' already exists`, ok: false };
                }
              }
            }

            const ctxEdit = {
              adminUser,
              resource,
              meta: { requestBody: body, newRecord: record, oldRecord, pk: recordId },
              source: ActionCheckSource.EditRequest,
              adminforth: this.adminforth,
            };

            for (const column of resource.columns) {
              if (
                column.name in record &&
                column.required.edit &&
                isEmptyColumnValue(column, record[column.name]) &&
                await isShown(column, 'edit', ctxEdit) &&
                checkShowIf(column, { ...oldRecord, ...record }, resource.columns)
              ) {
                return { error: `Column '${column.name}' is required`, ok: false };
              }
            }

            const jsonError = this.normalizeJsonColumns(resource, record);
            if (jsonError) {
              return { error: jsonError, ok: false };
            }
            const scopedEditOptions = {
              meta: ctxEdit.meta,
              oldRecord,
              extra: { body, query, headers, cookies, requestUrl, response },
              [RESOURCE_ACCESS_GRANT]: editAccess.grant,
            };
            const { error } = await this.adminforth
              .resource(resource.resourceId)
              .asUser(adminUser, scopedEditOptions)
              .update(recordId, record);
            if (error) {
              return { error };
            }
            return {
              recordId: recordIdText(resource, { ...oldRecord, ...record }),
              ok: true
            }
        }
    });
    server.endpoint({
      method: 'POST',
      path: '/delete_record',
      description: 'Deletes an existing record by primary key. The endpoint validates delete permissions, loads the current record, executes configured cascade child deletion, and then removes the record.',
      agent: {
        requiresHumanApproval: true,
        idempotent: true,
        callsExternalServices: false,
      },
      request_schema: deleteRecordRequestSchema,
      response_schema: deleteRecordResponseSchema,
        handler: async ({ body, adminUser, query, headers, cookies, requestUrl, response }) => {
            const resource = this.adminforth.config.resources.find((res) => res.resourceId == body['resourceId']);
            if (!resource) {
                return { error: `Resource '${body['resourceId']}' not found` };
            }
            const record = await this.adminforth.connectors[resource.dataSource].getRecordByPrimaryKey(resource, body['primaryKey']);
            // delete permission callbacks read meta.record, so they only ever see an existing record
            if (!record) {
              return { error: `Record with ${body['primaryKey']} not found` };
            }
            const deleteAccess = await authorizeResourceOperation(
              adminUser,
              resource,
              { requestBody: body, record, pk: body.primaryKey },
              ActionCheckSource.DeleteRequest,
              AllowedActionsEnum.delete,
              this.adminforth,
              record,
              body.primaryKey,
            );
            if (deleteAccess.error) {
              return { error: deleteAccess.error };
            }

            try {
              const scopedDeleteOptions = {
                meta: { requestBody: body, record },
                record,
                extra: { body, query, headers, cookies, requestUrl, response },
                [RESOURCE_ACCESS_GRANT]: deleteAccess.grant,
              };
              const deleted = await this.adminforth
                .resource(resource.resourceId)
                .asUser(adminUser, scopedDeleteOptions)
                .delete(body.primaryKey);
              if (!deleted) {
                return { error: `Record with ${body.primaryKey} not found` };
              }
            } catch (error) {
              return { error: (error as Error).message };
            }
            return {
              ok: true,
              recordId: body['primaryKey']
            }
        }
    });
    server.endpoint({
        method: 'POST',
        path: '/start_bulk_action',
        // runs the built-in bulk actions, like "Delete checked"
        agent: {
          requiresHumanApproval: true,
          idempotent: true,
          callsExternalServices: false,
        },
        handler: async ({ body, adminUser, tr, query, headers, cookies, requestUrl, response }) => {
            const { resourceId, actionId, recordIds } = body;
            const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
            if (!resource) {
                return { error: await tr(`Resource {resourceId} not found`, 'errors', { resourceId }) };
            }
            const { allowedActions } = await interpretResource(
              adminUser, 
              resource, 
              { requestBody: body },
              ActionCheckSource.BulkActionRequest,
              this.adminforth
            );

            const action = resource.options.bulkActions.find((act) => act.id == actionId);
            if (!action) {
              return { error: await tr(`Action {actionId} not found`, 'errors', { actionId }) };
            } 
            
            if (action.allowed) {
              const execAllowed = await action.allowed({ adminUser, resource, selectedIds: recordIds, allowedActions });
              if (!execAllowed) {
                return { error: await tr(`Action "{actionId}" not allowed`, 'errors', { actionId: action.label }) };
              }
            }
            const bulkActionResponse = await action.action({
              selectedIds: recordIds, adminUser, resource, tr,
              extra: { body, query, headers, cookies, requestUrl, response },
            });
            
            return {
              actionId,
              recordIds,
              resourceId,
              ...bulkActionResponse
            }
        }
    })

    server.endpoint({
      method: 'POST',
      path: '/start_custom_action',
      description: 'Executes a custom resource action for a single record. The endpoint validates the resource, action existence, and action permissions, then either returns a redirect URL or executes the action handler and returns its result together with action context.',
      // the action code is the app's own and may call any service, so callsExternalServices keeps the MCP default
      agent: {
        requiresHumanApproval: true,
      },
      request_schema: startCustomActionRequestSchema,
      response_schema: startCustomActionResponseSchema,
      handler: async ({ body, adminUser, tr, cookies, response, headers, query, requestUrl }) => {
        const { resourceId, actionId, recordId, extra } = body;
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: await tr(`Resource {resourceId} not found`, 'errors', { resourceId }) };
        }

        let listable: boolean;
        try {
          listable = await this.canListRecords(adminUser, resource, [recordId], { body, query, headers, cookies, requestUrl, response });
        } catch (e) {
          return { error: e.message };
        }
        // a record the user can't list is reported as missing, so it is not revealed whether it exists
        const record = listable ? await this.adminforth.connectors[resource.dataSource].getRecordByPrimaryKey(resource, recordId) : null;
        if (!record){
            return { error: `Record with ${recordId} not found` };
        }
        const { allowedActions } = await interpretResource(
          adminUser, 
          resource, 
          { requestBody: body },
          ActionCheckSource.CustomActionRequest,
          this.adminforth
        );
        const action = resource.options.actions.find((act) => act.id == actionId);
        if (!action) {
          return { error: await tr(`Action {actionId} not found`, 'errors', { actionId }) };
        }
        if (typeof action.allowed === 'function') {
          const execAllowed = await action.allowed({ adminUser, standardAllowedActions: allowedActions });
          if (!execAllowed) {
            return { error: await tr(`Action "{actionId}" not allowed`, 'errors', { actionId: action.name }) };
          }
          if (typeof execAllowed === 'string') {
            return { error: execAllowed };
          }
        } else if (action.allowed === false) {
          return { error: await tr(`Action "{actionId}" not allowed`, 'errors', { actionId: action.name }) };
        }

        if (action.url) {
          const redirectUrl = typeof action.url === 'function'
            ? await action.url({ record, recordId, adminUser, resource })
            : action.url;
          if (redirectUrl == null) {
            return { error: await tr(`Action "{actionId}" has no url for this record`, 'errors', { actionId: action.name }) };
          }
          // the record is not returned: it is the raw row, backendOnly columns included
          return {
            actionId,
            recordId,
            resourceId,
            redirectUrl,
          }
        }
        if (!action.action) {
          return { error: await tr(`Action "{actionId}" has only a bulkHandler, use start_custom_bulk_action`, 'errors', { actionId }) };
        }
        const actionResponse = await action.action({ recordId, adminUser, resource, tr, adminforth: this.adminforth, response, extra: {...Object.fromEntries(Object.entries(extra ?? {}).filter(([key]) => !key.startsWith('adminforth_'))), cookies: cookies, headers: headers} as HttpExtra });
        return {
          actionId,
          resourceId,
          ...normalizeActionResponse(actionResponse, action.name),
          recordId: String((actionResponse as any)?.recordId ?? recordId),
        }
      }
    });
    server.endpoint({
      method: 'POST',
      path: '/start_custom_bulk_action',
      description: 'Executes a custom resource action in bulk mode for multiple records. The endpoint validates the resource, action existence, bulk handler availability, and permissions, then runs the bulk handler and returns its result together with action context.',
      // the action code is the app's own and may call any service, so callsExternalServices keeps the MCP default
      agent: {
        requiresHumanApproval: true,
      },
      request_schema: startCustomBulkActionRequestSchema,
      response_schema: startCustomBulkActionResponseSchema,
      handler: async ({ body, adminUser, tr, response, cookies, headers, query, requestUrl }) => {
        const { resourceId, actionId, recordIds, extra } = body;
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: await tr(`Resource {resourceId} not found`, 'errors', { resourceId }) };
        }
        let listable: boolean;
        try {
          listable = await this.canListRecords(adminUser, resource, recordIds, { body, query, headers, cookies, requestUrl, response });
        } catch (e) {
          return { error: e.message };
        }
        if (!listable) {
          return { error: 'Some of the selected records were not found' };
        }
        const { allowedActions } = await interpretResource(
          adminUser,
          resource,
          { requestBody: body },
          ActionCheckSource.CustomActionRequest,
          this.adminforth
        );
        const action = resource.options.actions.find((act) => act.id == actionId);
        if (!action) {
          return { error: await tr(`Action {actionId} not found`, 'errors', { actionId }) };
        }
        if (!action.bulkHandler) {
          return { error: await tr(`Action "{actionId}" has no bulkHandler`, 'errors', { actionId }) };
        }
        if (typeof action.allowed === 'function') {
          const execAllowed = await action.allowed({ adminUser, standardAllowedActions: allowedActions });
          if (!execAllowed) {
            return { error: await tr(`Action "{actionId}" not allowed`, 'errors', { actionId: action.name }) };
          }
          if (typeof execAllowed === 'string') {
            return { error: execAllowed };
          }
        } else if (action.allowed === false) {
          return { error: await tr(`Action "{actionId}" not allowed`, 'errors', { actionId: action.name }) };
        }
        const result = await action.bulkHandler({
          recordIds,
          adminUser,
          resource,
          tr,
          adminforth: this.adminforth,
          response,
          extra: { ...Object.fromEntries(Object.entries(extra ?? {}).filter(([key]) => !key.startsWith('adminforth_'))), cookies, headers } as HttpExtra,
        });
        return {
          actionId,
          resourceId,
          ...normalizeActionResponse(result, action.name),
          recordIds: ((result as any)?.recordIds ?? recordIds).map(String),
        };
      }
    });
    server.endpoint({
      method: 'POST',
      path: '/validate_columns',
      description: 'Runs server-side custom validators for editable columns in a resource form. Only validators defined on submitted columns are executed, and the response maps each invalid column to its validation result.',
      agent: {
        onlyReadsData: true,
        callsExternalServices: false,
      },
      request_schema: validateColumnsRequestSchema,
      response_schema: validateColumnsResponseSchema,
      handler: async ({ body, adminUser, query, headers, cookies, requestUrl, response }) => {
        const { resourceId, editableColumns, record } = body;
        const resource = this.adminforth.config.resources.find((res) => res.resourceId == resourceId);
        if (!resource) {
          return { error: `Resource '${resourceId}' not found` };
        }
        const validationResults = {};
        const customColumnValidatorsFunctions = [];
        for (const col of editableColumns) {
          const columnConfig = resource.columns.find((c) => c.name === col.name);
          if (columnConfig && columnConfig.validation)  {
            customColumnValidatorsFunctions.push(async ()=>{
              const failedResult = await runColumnValidators(columnConfig, col.value, record, this.adminforth);
              if (failedResult) {
                validationResults[col.name] = failedResult;
              }
            })
          }
        }
        
        if (customColumnValidatorsFunctions.length) {
          await Promise.all(customColumnValidatorsFunctions.map((fn) => fn()));
        }

        return {
          validationResults
        }
      }
    });
    // setup endpoints for all plugins
    this.adminforth.activatedPlugins.forEach((plugin) => {
      plugin.setupEndpoints(server);
    });
    
  }
}
