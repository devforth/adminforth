import type {
  AdminForthResource,
  CreateResourceRecordParams,
  CreateResourceRecordResult,
  DeleteResourceRecordParams,
  DeleteResourceRecordResult,
  IAdminForth,
  IAdminForthAndOrFilter,
  IAdminForthDataSourceConnectorBase,
  IAdminForthSingleFilter,
  IAdminForthSort,
  IAggregationRule,
  IGroupByRule,
  IScopedOperationalResource,
  OperationalResourceUserOptions,
  UpdateResourceRecordParams,
  UpdateResourceRecordResult,
} from '../types/Back.js';
import { Filters } from '../types/Back.js';
import { ActionCheckSource, AdminForthFilterOperators, AllowedActionsEnum, type AdminUser } from '../types/Common.js';
import {
  columnsAggregatableError,
  filterColumnsReadableError,
  recordWriteError,
  sortColumnsReadableError,
  stripReadForbiddenColumns,
  type ColumnAccessContext,
} from './columnAccess.js';
import { encodeRecordId } from './recordId.js';
import { consumeResourceAccessGrant, interpretResource, RESOURCE_ACCESS_GRANT } from './resourceAccess.js';
import { filtersTools } from './filtersTools.js';
import { rejectApiRawFilters } from './filterSecurity.js';
import { hookResponseError, listify } from './utils.js';
import { warnAboutStrictFilters } from '../dataConnectors/filters.js';
import { resolvePolymorphicReferences } from './polymorphicReferences.js';
import type OperationalResource from './operationalResource.js';

/**
 * Which resource permission guards which operation, and which check source the permission
 * callbacks are told about. Kept as one table so the whole mapping can be audited at a glance
 * instead of being read out of seven method bodies.
 */
const OPERATION_ACCESS = {
  get: [AllowedActionsEnum.show, ActionCheckSource.ShowRequest],
  list: [AllowedActionsEnum.list, ActionCheckSource.ListRequest],
  count: [AllowedActionsEnum.list, ActionCheckSource.ListRequest],
  create: [AllowedActionsEnum.create, ActionCheckSource.CreateRequest],
  update: [AllowedActionsEnum.edit, ActionCheckSource.EditRequest],
  delete: [AllowedActionsEnum.delete, ActionCheckSource.DeleteRequest],
} as const;

type GuardedOperation = keyof typeof OPERATION_ACCESS;

export function hookFilters(
  filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter> | undefined,
  resource: AdminForthResource,
  strictFilters?: boolean,
): Array<IAdminForthSingleFilter | IAdminForthAndOrFilter> {
  // with strictFilters an empty OR group finds nothing
  const group = filter as IAdminForthAndOrFilter;
  if (!filter) {
    return [];
  }
  if (group.subFilters?.length === 0 && !(strictFilters && group.operator === AdminForthFilterOperators.OR)) {
    warnAboutStrictFilters(group, [], resource);
    return [];
  }
  // hooks push the row scope into query.filters, so they get a copy rather than the caller's array
  return Array.isArray(filter) ? [...filter] : [filter];
}

/** Hook-running write paths, supplied by AdminForth. */
export interface ResourceHookExecutors {
  create(params: CreateResourceRecordParams): Promise<CreateResourceRecordResult>;
  update(params: UpdateResourceRecordParams): Promise<UpdateResourceRecordResult>;
  delete(params: DeleteResourceRecordParams, cascadeChildren?: boolean): Promise<DeleteResourceRecordResult>;
}


/**
 * Resource API bound to an authenticated admin user. Every operation enforces the resource ACL
 * and the column access rules, and runs the resource lifecycle hooks.
 */
export default class UserScopedResource implements IScopedOperationalResource {
  readonly dataConnector: IAdminForthDataSourceConnectorBase;
  readonly resourceConfig: AdminForthResource;

  constructor(
    private readonly data: OperationalResource,
    private readonly adminforth: IAdminForth,
    private readonly executors: ResourceHookExecutors,
    private readonly adminUser: AdminUser,
    private readonly options: OperationalResourceUserOptions & { [RESOURCE_ACCESS_GRANT]?: object },
  ) {
    this.dataConnector = data.dataConnector;
    this.resourceConfig = data.resourceConfig;
  }

  private get meta(): any {
    return this.options.meta ?? {};
  }

  private columnCtx(source: ActionCheckSource, meta: any = this.meta): ColumnAccessContext {
    return {
      adminUser: this.adminUser,
      resource: this.resourceConfig,
      meta,
      source,
      adminforth: this.adminforth,
    };
  }

  /** @returns the reason the operation is not allowed, or null when it is. */
  private async accessError(operation: GuardedOperation, meta: any = this.meta): Promise<string | null> {
    const [action, source] = OPERATION_ACCESS[operation];
    const { allowedActions } = await interpretResource(
      this.adminUser,
      this.resourceConfig,
      meta,
      source,
      this.adminforth,
    );
    const allowed = allowedActions[action] as boolean | string | undefined;
    return allowed === true ? null : typeof allowed === 'string' ? allowed : 'Action is not allowed';
  }

  /**
   * Runs one phase of the resource read hooks. `beforeDatasourceRequest` may narrow `query`
   * (this is how row-level multi-tenancy is expressed); `afterDatasourceResponse` may rewrite
   * the records it is handed.
   */
  private async runReadHooks(
    page: 'show' | 'list',
    phase: 'beforeDatasourceRequest' | 'afterDatasourceResponse',
    query: any,
    records?: any[],
    extra = this.options.extra,
  ): Promise<void> {
    const hooks = listify(this.resourceConfig.hooks?.[page]?.[phase]);
    if (!hooks.length) {
      return;
    }

    for (const hook of hooks) {
      const payload: any = {
        resource: this.resourceConfig,
        query,
        adminUser: this.adminUser,
        extra: extra ?? {
          body: query,
          query: {},
          headers: {},
          cookies: [],
          requestUrl: '',
        },
        adminforth: this.adminforth,
      };

      if (phase === 'beforeDatasourceRequest') {
        // hooks reach these either as their own argument or off the query, and the documented
        // spelling is query.filtersTools — so both have to be present, same as the REST path
        payload.filtersTools = filtersTools.get(query);
        query.filtersTools = payload.filtersTools;
      } else {
        payload.response = records;
      }

      const error = hookResponseError(await hook(payload));
      if (error) {
        throw new Error(error.error);
      }
    }
  }

  /**
   * Finds a record through the list scope before a mutation. A primary-key connector lookup
   * would bypass tenant filters installed by `beforeDatasourceRequest` hooks.
   */
  private async findScopedRecord(primaryKey: any, candidate?: any): Promise<any | null> {
    const keyColumns = this.resourceConfig.columns.filter((column) => column.primaryKey);
    // Connectors own composite recordId interpretation. A scalar key needs no extra lookup.
    let identityFilters: ReturnType<typeof Filters.EQ>[];
    if (keyColumns.length === 1) {
      identityFilters = [Filters.EQ(keyColumns[0].name, primaryKey)];
    } else {
      const compositeRecord = candidate
        ?? await this.dataConnector.getRecordByPrimaryKey(this.resourceConfig, primaryKey);
      if (!compositeRecord) {
        return null;
      }
      identityFilters = keyColumns.map((column) => Filters.EQ(column.name, compositeRecord[column.name]));
    }
    const query = {
      resourceId: this.resourceConfig.resourceId,
      source: 'list',
      filters: identityFilters.map((filter) => ({ ...filter })),
      limit: 1,
      offset: 0,
      sort: [],
    };
    const listExtra = this.options.extra
      ? { ...this.options.extra, body: query }
      : undefined;
    await this.runReadHooks('list', 'beforeDatasourceRequest', query, undefined, listExtra);
    const scopedFilters = this.dataConnector.validateAndNormalizeInputFilters(query.filters);
    return this.data.get(Filters.AND(...identityFilters, scopedFilters));
  }

  async get(filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>): Promise<any | null> {
    // a show callback may read meta.pk. A caller that does not pass it is checked for the record it is about to get
    const checkFoundRecord = this.meta.pk === undefined
      && typeof this.resourceConfig.options.allowedActions.show === 'function';
    const accessError = checkFoundRecord ? null : await this.accessError('get');
    if (accessError) {
      throw new Error(accessError);
    }

    const filterError = await filterColumnsReadableError(
      this.columnCtx(ActionCheckSource.ShowRequest),
      filter,
    );
    if (filterError) {
      throw new Error(filterError);
    }

    const rawFilterError = rejectApiRawFilters(filter);
    if (rawFilterError) {
      throw new Error(rawFilterError.error);
    }

    const query = { filters: hookFilters(filter, this.resourceConfig, this.dataConnector.strictFilters), limit: 1, offset: 0, sort: [] };
    await this.runReadHooks('show', 'beforeDatasourceRequest', query);
    const record = await this.data.get(query.filters);
    const records = record ? [record] : [];

    const meta = checkFoundRecord && record
      ? { ...this.meta, pk: encodeRecordId(this.resourceConfig, record) }
      : this.meta;
    const recordAccessError = checkFoundRecord ? await this.accessError('get', meta) : null;
    if (recordAccessError) {
      throw new Error(recordAccessError);
    }

    if (record) {
      await stripReadForbiddenColumns(this.columnCtx(ActionCheckSource.ShowRequest, meta), record);
    }
    await this.runReadHooks('show', 'afterDatasourceResponse', query, records);
    return record && (records[0] ?? null);
  }

  async list(
      filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>,
      limit: number | null = null,
      offset: number | null = null,
      sort: IAdminForthSort | IAdminForthSort[] = [],
      columns?: string[]
  ): Promise<any[]> {
    const accessError = await this.accessError('list');
    if (accessError) {
      throw new Error(accessError);
    }

    const filterError = await filterColumnsReadableError(
      this.columnCtx(ActionCheckSource.ListRequest),
      filter,
    );
    if (filterError) {
      throw new Error(filterError);
    }

    const rawFilterError = rejectApiRawFilters(filter);
    if (rawFilterError) {
      throw new Error(rawFilterError.error);
    }

    const sortError = await sortColumnsReadableError(
      this.columnCtx(ActionCheckSource.ListRequest),
      sort,
    );
    if (sortError) {
      throw new Error(sortError);
    }

    const query = { filters: hookFilters(filter, this.resourceConfig, this.dataConnector.strictFilters), limit, offset, sort };
    await this.runReadHooks('list', 'beforeDatasourceRequest', query);
    const data = await this.data.list(query.filters, query.limit, query.offset, query.sort, columns);

    const ctx = this.columnCtx(ActionCheckSource.ListRequest);
    for (const record of data) {
      await stripReadForbiddenColumns(ctx, record);
    }
    await this.runReadHooks('list', 'afterDatasourceResponse', query, data);
    return data;
  }

  async aggregate(
    filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter>,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: IGroupByRule | IGroupByRule[]
  ): Promise<Array<{ group?: string, [key: string]: any }>> {
    // an aggregation reads a whole set of records at once, so it needs list access, and its
    // min/max/groupBy return raw per-field values, which is what the show view does
    const accessError = (await this.accessError('list')) ?? (await this.accessError('get'));
    if (accessError) {
      throw new Error(accessError);
    }

    const columnError = await columnsAggregatableError(
      this.columnCtx(ActionCheckSource.ShowRequest),
      { aggregations, groupBy, filters: filter },
    );
    if (columnError) {
      throw new Error(columnError);
    }

    const rawFilterError = rejectApiRawFilters(filter);
    if (rawFilterError) {
      throw new Error(rawFilterError.error);
    }

    // An aggregation reads the same rows a list does, so the row-scoping hooks have to narrow
    // it too, or groupBy/min/max/sum report across every tenant. They run after the column check
    // above, so that check still sees the caller's own filters. The response hooks get the
    // aggregation rows, they can tell this call by query.aggregations.
    const query = { filters: hookFilters(filter, this.resourceConfig, this.dataConnector.strictFilters), aggregations, groupBy, limit: null, offset: 0, sort: [] };
    await this.runReadHooks('list', 'beforeDatasourceRequest', query);

    const rows = await this.data.aggregate(query.filters, aggregations, groupBy);
    await this.runReadHooks('list', 'afterDatasourceResponse', query, rows);
    return rows;
  }

  async count(filter?: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter> | undefined): Promise<number> {
    const accessError = await this.accessError('count');
    if (accessError) {
      throw new Error(accessError);
    }

    const filterError = await filterColumnsReadableError(
      this.columnCtx(ActionCheckSource.ListRequest),
      filter,
    );
    if (filterError) {
      throw new Error(filterError);
    }

    const rawFilterError = rejectApiRawFilters(filter);
    if (rawFilterError) {
      throw new Error(rawFilterError.error);
    }

    // a count is a list the caller only learns the size of, so it is row-scoped the same way
    const query = { filters: hookFilters(filter, this.resourceConfig, this.dataConnector.strictFilters), limit: null, offset: 0, sort: [] };
    await this.runReadHooks('list', 'beforeDatasourceRequest', query);

    return this.data.count(query.filters);
  }

  async create(recordValues: any): Promise<CreateResourceRecordResult & { ok: boolean; createdRecord: any }> {
    const meta = { ...this.meta, newRecord: recordValues };
    const accessError = consumeResourceAccessGrant(
      this.options[RESOURCE_ACCESS_GRANT], this.adminUser, this.resourceConfig,
      AllowedActionsEnum.create, recordValues,
    ) ? null : await this.accessError('create', meta);
    if (accessError) {
      return { ok: false, createdRecord: undefined, error: accessError };
    }

    const columnError = await recordWriteError(
      this.columnCtx(ActionCheckSource.CreateRequest, meta),
      recordValues,
      'create',
    );
    if (columnError) {
      return { ok: false, createdRecord: undefined, error: columnError };
    }

    await resolvePolymorphicReferences(this.resourceConfig, recordValues, this.adminforth);

    const result = await this.executors.create({
      resource: this.resourceConfig,
      record: recordValues,
      adminUser: this.adminUser,
      extra: this.options.extra,
    });
    return { ...result, ok: !result.error, createdRecord: result.createdRecord };
  }

  async update(primaryKey: any, record: any): Promise<any> {
    const currentRecord = this.options.oldRecord
      ?? await this.dataConnector.getRecordByPrimaryKey(this.resourceConfig, primaryKey);
    // edit permission callbacks read meta.oldRecord, so they only ever see an existing record
    if (!currentRecord) {
      const primaryKeyColumn = this.resourceConfig.columns.find((column) => column.primaryKey);
      return { ok: false, error: `Record with ${primaryKeyColumn.name} ${primaryKey} not found` };
    }
    const meta = { ...this.meta, newRecord: record, oldRecord: currentRecord, pk: primaryKey };
    const accessError = consumeResourceAccessGrant(
      this.options[RESOURCE_ACCESS_GRANT], this.adminUser, this.resourceConfig,
      AllowedActionsEnum.edit, record, primaryKey,
    ) ? null : await this.accessError('update', meta);
    if (accessError) {
      return { ok: false, error: accessError };
    }

    const scopedRecord = await this.findScopedRecord(primaryKey, currentRecord);
    if (!scopedRecord) {
      const primaryKeyColumn = this.resourceConfig.columns.find((column) => column.primaryKey);
      return { ok: false, error: `Record with ${primaryKeyColumn.name} ${primaryKey} not found` };
    }
    const oldRecord = this.options.oldRecord ?? scopedRecord;

    const columnError = await recordWriteError(
      this.columnCtx(ActionCheckSource.EditRequest, meta),
      record,
      'edit',
    );
    if (columnError) {
      return { ok: false, error: columnError };
    }

    await resolvePolymorphicReferences(this.resourceConfig, record, this.adminforth, scopedRecord);

    const result = await this.executors.update({
      resource: this.resourceConfig,
      recordId: primaryKey,
      updates: record,
      oldRecord,
      adminUser: this.adminUser,
      extra: this.options.extra,
    });
    return { ...result, ok: !result.error };
  }

  async delete(primaryKey: any): Promise<boolean> {
    const currentRecord = this.options.record
      ?? await this.dataConnector.getRecordByPrimaryKey(this.resourceConfig, primaryKey);
    // delete permission callbacks read meta.record, so they only ever see an existing record
    if (!currentRecord) {
      return false;
    }
    const accessError = consumeResourceAccessGrant(
      this.options[RESOURCE_ACCESS_GRANT], this.adminUser, this.resourceConfig,
      AllowedActionsEnum.delete, currentRecord, primaryKey,
    ) ? null : await this.accessError('delete', { ...this.meta, record: currentRecord, pk: primaryKey });
    if (accessError) {
      throw new Error(accessError);
    }

    const scopedRecord = await this.findScopedRecord(primaryKey, currentRecord);
    if (!scopedRecord) {
      return false;
    }
    const record = this.options.record ?? scopedRecord;

    const { error } = await this.executors.delete({
      resource: this.resourceConfig,
      recordId: primaryKey,
      record,
      adminUser: this.adminUser,
      extra: this.options.extra,
    }, true);
    if (error) {
      throw new Error(error);
    }
    return true;
  }
}
