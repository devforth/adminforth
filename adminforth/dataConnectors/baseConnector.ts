import {
  AdminForthResource, IAdminForthDataSourceConnectorBase,
  AdminForthResourceColumn,
  IAdminForthSort, IAdminForthSingleFilter, IAdminForthAndOrFilter,
  AdminForthConfig,
  IAggregationRule, IGroupByRule, IGroupByDateTrunc,
  IAdminForthFilterCapabilities,
} from "../types/Back.js";

import type { AdminUser } from "../types/Common.js"

import { suggestIfTypo } from "../modules/utils.js";
import { decodeRecordId, encodeRecordId, isCompositePrimaryKey, primaryKeyColumnNames, primaryKeyColumns } from "../modules/recordId.js";
import { AdminForthDataTypes, AdminForthFilterOperators, AdminForthSortDirections } from "../types/Common.js";
import { randomUUID } from "crypto";
import dayjs from "dayjs";
import { afLogger } from '../modules/logger.js';
import { COMPARISON_OPERATORS } from './filters.js';

const INTEGER_STRING_RE = /^-?\d+$/;
// MySQL, then SQLite and DuckDB; Postgres names the column in a field of the error
const REFUSED_NULL = /Column '(.+?)' cannot be null|NOT NULL constraint failed: .+\."?([^"\n]+)/;

type AdminForthFilterNode = IAdminForthSingleFilter | IAdminForthAndOrFilter;
type AdminForthFilterInput = AdminForthFilterNode | AdminForthFilterNode[];
type AggregateGroupByInput = IGroupByRule | IGroupByRule[] | undefined;
type AdminForthFilterNormalizationResult = {
  ok: boolean;
  error: string;
  normalizedFilters?: AdminForthFilterInput;
};

const RAW_FILTER_KEYS = ['insecureRawSQL', 'insecureRawNoSQL'] as const;

// JSON.parse keeps "__proto__" as an own key, and the compiled object spread (Object.assign) turns it into the copy's prototype
function protoKeyError(node: object): string | undefined {
  if (Object.prototype.hasOwnProperty.call(node, '__proto__')) {
    return `Filter can't have a "__proto__" key: ${JSON.stringify(node)}`;
  }
}

function polymorphicFilterableFields(resource: AdminForthResource): Set<string> | null {
  const resources = global.adminforth?.config?.resources;
  if (!resources) {
    return null;
  }
  const siblingResourceIds = new Set<string>();
  let isTarget = false;
  for (const res of resources) {
    for (const col of res.dataSourceColumns) {
      const polymorphicResources = col.foreignResource?.polymorphicResources;
      if (polymorphicResources?.some((pr) => pr.resourceId === resource.resourceId)) {
        isTarget = true;
        for (const pr of polymorphicResources) {
          if (pr.resourceId) {
            siblingResourceIds.add(pr.resourceId);
          }
        }
      }
    }
  }
  if (!isTarget) {
    return null;
  }
  const fields = new Set<string>();
  for (const res of resources) {
    if (res.resourceId === resource.resourceId || siblingResourceIds.has(res.resourceId)) {
      for (const col of res.dataSourceColumns) {
        fields.add(col.name);
      }
    }
  }
  return fields;
}

async function publishShowPageUpdate(resource: AdminForthResource, recordId: string, updates: Record<string, any>) {
  const connector = global.adminforth.connectors[resource.dataSource];
  await global.adminforth.websocket.publish(`/showPage/${resource.resourceId}/${String(recordId)}`,
    async (adminUser: AdminUser) => {
      if (!adminUser) {
        // anonymous clients should never receive record updates
        return null;
      }
      try {
        // the values come from the record as this user reads it (show ACL, row scope, backendOnly columns,
        // show hooks), the raw updates hold whatever was written, e.g. a 2FA secret or a password hash
        const record = await global.adminforth.resource(resource.resourceId)
          .asUser(adminUser, { meta: { requestBody: null, pk: recordId } })
          .get(connector.getPrimaryKeyFilters(resource, recordId));
        return record && {
          resourceId: resource.resourceId,
          recordId,
          updates: Object.fromEntries(Object.keys(updates).filter((field) => field in record).map((field) => [field, record[field]])),
        };
      } catch (e) {
        afLogger.error(`Error while reading ${resource.resourceId} record ${recordId} for a show page update, assuming update should not be sent: ${e}`);
        return null;
      }
    },
  );
}


export default class AdminForthBaseConnector implements IAdminForthDataSourceConnectorBase {

  client: any;

  setupClient(url: string, options?: { recovery?: boolean }): Promise<void> {
    throw new Error('Method not implemented.');
  }

  /**
   * Set to true in connector which is able to update/delete records of resources with composite primary key
   * (i.e. which uses pkValues argument of updateRecordOriginalValues/deleteRecord instead of getPrimaryKey()).
   */
  supportsCompositePrimaryKey: boolean = false;

  filterCapabilities?: IAdminForthFilterCapabilities;

  /**
   * Returns name of first primary key column.
   * For resources with composite primary key use {@link getPrimaryKeys} instead.
   */
  getPrimaryKey(resource: AdminForthResource): string {
    for (const col of resource.dataSourceColumns) {
        if (col.primaryKey) {
            return col.name;
        }
    }
  }

  /**
   * Returns names of all primary key columns (more then one for resources with composite primary key)
   */
  getPrimaryKeys(resource: AdminForthResource): string[] {
    return primaryKeyColumnNames(resource);
  }

  /**
   * Splits recordId into values of primary key columns, casted to types which data source understands.
   * For resource with single primary key returns object with one key.
   */
  getPrimaryKeyValues(resource: AdminForthResource, recordId: any): Record<string, any> {
    const rawValues = decodeRecordId(resource, recordId);
    return primaryKeyColumns(resource).reduce((acc, col) => {
      acc[col.name] = this.validateAndSetFieldValue(col, this.castRecordIdPart(col, rawValues[col.name]));
      return acc;
    }, {} as Record<string, any>);
  }

  /**
   * Parts of composite record id always come as strings (they are parsed out of url or API payload),
   * so cast them to JS types which validateAndSetFieldValue expects for the column type.
   */
  castRecordIdPart(column: AdminForthResourceColumn, value: any): any {
    if (typeof value !== 'string') {
      return value;
    }
    if (
      column.type === AdminForthDataTypes.INTEGER ||
      column.type === AdminForthDataTypes.FLOAT ||
      column.type === AdminForthDataTypes.DECIMAL
    ) {
      const num = Number(value);
      if (!Number.isFinite(num)) {
        throw new Error(
          `Part '${value}' of record id is not a valid ${column.type} value for primary key column '${column.name}'`
        );
      }
      return num;
    }
    return value;
  }

  /**
   * Filter which excludes record with given composite primary key:
   * record differs from given one if at least one of primary key columns differs.
   */
  compositeOtherRecordFilter(resource: AdminForthResource, record: any): AdminForthFilterNode {
    return {
      operator: AdminForthFilterOperators.OR,
      subFilters: this.getPrimaryKeys(resource).map((primaryKeyField) => ({
        field: primaryKeyField,
        operator: AdminForthFilterOperators.NE as AdminForthFilterOperators.NE,
        value: record[primaryKeyField],
      })),
    };
  }

  /**
   * Builds filters which select exactly one record by recordId
   */
  getPrimaryKeyFilters(resource: AdminForthResource, recordId: any): IAdminForthSingleFilter[] {
    const rawValues = decodeRecordId(resource, recordId);
    return primaryKeyColumnNames(resource).map((name) => ({
      field: name,
      operator: AdminForthFilterOperators.EQ,
      value: rawValues[name],
    }));
  }

  async getRecordByPrimaryKeyWithOriginalTypes(resource: AdminForthResource, id: string): Promise<any> {
    const data = await this.getDataWithOriginalTypes({
      resource,
      limit: 1,
      offset: 0,
      sort: [],
      filters: { operator: AdminForthFilterOperators.AND, subFilters: isCompositePrimaryKey(resource)
        ? this.getPrimaryKeyFilters(resource, id)
        : [{ field: this.getPrimaryKey(resource), operator: AdminForthFilterOperators.EQ, value: id }]},
    });
    return data.length > 0 ? data[0] : null;
  }

  cloneFilterNode(filter: AdminForthFilterNode): AdminForthFilterNode {
    const protoError = protoKeyError(filter);
    if (protoError) {
      throw new Error(protoError);
    }
    if (Array.isArray((filter as IAdminForthAndOrFilter).subFilters)) {
      const complexFilter = filter as IAdminForthAndOrFilter;
      return {
        ...complexFilter,
        subFilters: complexFilter.subFilters.map((subFilter) => this.cloneFilterNode(subFilter)),
      };
    }

    const singleFilter = filter as IAdminForthSingleFilter;
    return {
      ...singleFilter,
      ...(Array.isArray(singleFilter.value) ? { value: [...singleFilter.value] } : {}),
    };
  }

  validateAndNormalizeInputFilters(filter: IAdminForthSingleFilter | IAdminForthAndOrFilter | Array<IAdminForthSingleFilter | IAdminForthAndOrFilter> | undefined): IAdminForthAndOrFilter {
    if (!filter) {
      // if no filter, return empty "and" filter
      return { operator: AdminForthFilterOperators.AND, subFilters: [] };
    }
    if (typeof filter !== 'object') {
      throw new Error(`Filter should be an array or an object`);
    }
    if (Array.isArray(filter)) {
      // if filter is an array, combine them using "and" operator
      return { operator: AdminForthFilterOperators.AND, subFilters: filter.map((subFilter) => this.cloneFilterNode(subFilter)) };
    }
    if ((filter as IAdminForthAndOrFilter).subFilters) {
      // if filter is already AndOr filter - return as is
      return this.cloneFilterNode(filter as IAdminForthAndOrFilter) as IAdminForthAndOrFilter;
    }

    // by default, assume filter is Single filter, turn it into AndOr filter
    return { operator: AdminForthFilterOperators.AND, subFilters: [this.cloneFilterNode(filter as AdminForthFilterNode)] };
  }

  validateAndNormalizeFilters(filters: AdminForthFilterInput, resource: AdminForthResource): AdminForthFilterNormalizationResult {
    if (Array.isArray(filters)) {
      const normalizedFilters: AdminForthFilterNode[] = [];

      for (const filter of filters) {
        const filterValidation = this.validateAndNormalizeFilters(filter, resource);
        if (!filterValidation.ok) {
          return filterValidation;
        }

        let normalizedFilter = filterValidation.normalizedFilters as AdminForthFilterNode;
        const normalizedSingleFilter = normalizedFilter as IAdminForthSingleFilter;

        // in case column isArray and enumerator/foreign resource - IN filter must be transformed into OR filter
        if (!this.filterCapabilities && normalizedSingleFilter.field && normalizedSingleFilter.operator == AdminForthFilterOperators.IN) {
          const column = resource.dataSourceColumns.find((col) => col.name === normalizedSingleFilter.field);
          if (column.isArray?.enabled && (column.enum || column.foreignResource)) {
            normalizedFilter = {
              operator: AdminForthFilterOperators.OR,
              subFilters: normalizedSingleFilter.value.map((v: any) => {
                return { field: column.name, operator: AdminForthFilterOperators.LIKE, value: v };
              }),
            };
          }
        }

        normalizedFilters.push(normalizedFilter);
      }

      return { ok: true, error: '', normalizedFilters };
    }

    const protoError = protoKeyError(filters);
    if (protoError) {
      return { ok: false, error: protoError };
    }
    const capabilities = this.filterCapabilities;
    const filtersAsSingle = filters as IAdminForthSingleFilter;
    if ((filters as IAdminForthAndOrFilter).subFilters &&(filtersAsSingle.field || filtersAsSingle.insecureRawSQL || filtersAsSingle.insecureRawNoSQL)) {
      return { ok: false, error: `Field "subFilters" should not be specified in filter object alongside "field", "insecureRawSQL" or "insecureRawNoSQL": ${JSON.stringify(filters)}` };
    }
    if (filtersAsSingle.field) {
      const normalizedFilter = this.cloneFilterNode(filters) as IAdminForthSingleFilter;

      // if "field" is present, filter must be Single
      if (!normalizedFilter.operator) {
        return { ok: false, error: `Field "operator" not specified in filter object: ${JSON.stringify(filters)}` };
      }
      // Either compare with value or with rightField (field-to-field). If rightField is set, value must be undefined.
      const comparingWithRightField = normalizedFilter.rightField !== undefined && normalizedFilter.rightField !== null;
      if (typeof normalizedFilter.field !== 'string' || (comparingWithRightField && typeof normalizedFilter.rightField !== 'string')) {
        return { ok: false, error: `Fields "field" and "rightField" should be strings in filter object: ${JSON.stringify(filters)}` };
      }
      const isEmptyOperator = normalizedFilter.operator === AdminForthFilterOperators.IS_EMPTY || normalizedFilter.operator === AdminForthFilterOperators.IS_NOT_EMPTY;
      
      if (!comparingWithRightField && !isEmptyOperator && normalizedFilter.value === undefined) {
        return { ok: false, error: `Field "value" not specified in filter object: ${JSON.stringify(filters)}` };
      }
      if (comparingWithRightField && normalizedFilter.value !== undefined) {
        return { ok: false, error: `Specify either "value" or "rightField", not both: ${JSON.stringify(filters)}` };
      }
      if (normalizedFilter.insecureRawSQL) {
        return { ok: false, error: `Field "insecureRawSQL" should not be specified in filter object alongside "field": ${JSON.stringify(filters)}` };
      }
      if (normalizedFilter.insecureRawNoSQL) {
        return { ok: false, error: `Field "insecureRawNoSQL" should not be specified in filter object alongside "field": ${JSON.stringify(filters)}` };
      }
      if (![AdminForthFilterOperators.EQ, AdminForthFilterOperators.NE, AdminForthFilterOperators.GT,
      AdminForthFilterOperators.LT, AdminForthFilterOperators.GTE, AdminForthFilterOperators.LTE,
      AdminForthFilterOperators.LIKE, AdminForthFilterOperators.ILIKE, AdminForthFilterOperators.IN,
      AdminForthFilterOperators.NIN, AdminForthFilterOperators.IS_EMPTY, AdminForthFilterOperators.IS_NOT_EMPTY].includes(normalizedFilter.operator)) {
        return { ok: false, error: `Field "operator" has wrong value in filter object: ${JSON.stringify(filters)}` };
      }
      if (capabilities?.operators && !capabilities.operators.includes(normalizedFilter.operator)) {
        return { ok: false, error: `Operator '${normalizedFilter.operator}' is not supported by ${this.constructor.name}: ${JSON.stringify(filters)}` };
      }
      if (capabilities && comparingWithRightField && !capabilities.rightField) {
        return { ok: false, error: `Field "rightField" is not supported by ${this.constructor.name}: ${JSON.stringify(filters)}` };
      }
      if (capabilities && comparingWithRightField && !COMPARISON_OPERATORS.includes(normalizedFilter.operator)) {
        return { ok: false, error: `Field "rightField" works only with operators ${COMPARISON_OPERATORS.join(', ')}: ${JSON.stringify(filters)}` };
      }
      if (capabilities?.contract) {
        const missingColumn = [normalizedFilter.field, normalizedFilter.rightField]
          .find((name) => name != null && !resource.dataSourceColumns.some((col) => col.name === name));
        if (missingColumn) {
          const similar = suggestIfTypo(resource.dataSourceColumns.map((col) => col.name), missingColumn);
          throw new Error(
            `Filter on '${missingColumn}': resource '${resource.resourceId}' has no such data source column ` +
            `(filters on virtual or polymorphic sibling columns must be replaced in a hook). ${similar ? `Did you mean '${similar}'?` : ''}`
          );
        }
      }
      if (comparingWithRightField
        && !resource.dataSourceColumns.some((col) => col.name === normalizedFilter.rightField)
        && !resource.columns.find((col) => col.name === normalizedFilter.rightField)?.virtual
        && !polymorphicFilterableFields(resource)?.has(normalizedFilter.rightField)) {
        const similar = suggestIfTypo(resource.dataSourceColumns.map((col) => col.name), normalizedFilter.rightField);
        throw new Error(`Field '${normalizedFilter.rightField}' not found in resource '${resource.resourceId}'. ${similar ? `Did you mean '${similar}'?` : ''}`);
      }
      const fieldObj = resource.dataSourceColumns.find((col) => col.name === normalizedFilter.field);
      if (!fieldObj) {
        const resourceColumn = resource.columns.find((col) => col.name === normalizedFilter.field);
        if (resourceColumn?.virtual) {
          return { ok: true, error: '', normalizedFilters: normalizedFilter };
        }

        const similar = suggestIfTypo(resource.dataSourceColumns.map((col) => col.name), normalizedFilter.field);

        const polymorphicFields = polymorphicFilterableFields(resource);
        const rightFieldAllowed = !comparingWithRightField
          || resource.dataSourceColumns.some((col) => col.name === normalizedFilter.rightField)
          || !!polymorphicFields?.has(normalizedFilter.rightField as string);
        if (polymorphicFields?.has(normalizedFilter.field) && rightFieldAllowed) {
          afLogger.trace(`Field '${normalizedFilter.field}' not in resource '${resource.resourceId}' but valid on a polymorphic sibling, allowing query to proceed.`);
          return { ok: true, error: '', normalizedFilters: normalizedFilter };
        }
        throw new Error(`Field '${normalizedFilter.field}' not found in resource '${resource.resourceId}'. ${similar ? `Did you mean '${similar}'?` : ''}`);
      }
      // with the contract null and STRING '' skip conversion: it can turn null on JSON columns into 'null', and STRING '' into NULL
      const isText = fieldObj.type === AdminForthDataTypes.STRING || fieldObj.type === AdminForthDataTypes.TEXT;
      const normalizeValue = (value: any) => {
        if (capabilities?.contract && (value === null || (value === '' && fieldObj.type === AdminForthDataTypes.STRING))) {
          return value;
        }
        // MySQL compares a text column with a number as numbers, so '500 apples' would equal 500
        const textValue = capabilities?.contract && isText && ['number', 'bigint', 'boolean'].includes(typeof value) ? String(value) : value;
        return this.validateAndSetFieldValue(fieldObj, textValue);
      };
      if (comparingWithRightField) {
        // ensure rightField exists in resource
        const rightFieldObj = resource.dataSourceColumns.find((col) => col.name === normalizedFilter.rightField);
        if (!rightFieldObj) {
          const rightResourceColumn = resource.columns.find((col) => col.name === normalizedFilter.rightField);
          if (rightResourceColumn?.virtual) {
            return { ok: true, error: '', normalizedFilters: normalizedFilter };
          }

          const similar = suggestIfTypo(resource.dataSourceColumns.map((col) => col.name), normalizedFilter.rightField as string);
          throw new Error(`Field '${normalizedFilter.rightField}' not found in resource '${resource.resourceId}'. ${similar ? `Did you mean '${similar}'?` : ''}`);
        }
        // No value conversion needed for field-to-field comparison here
      } else if (isEmptyOperator) {
        // IS_EMPTY and IS_NOT_EMPTY don't need value normalization
        // Set value to null if not already set
        if (normalizedFilter.value === undefined) {
          normalizedFilter.value = null;
        }
      } else if (normalizedFilter.operator == AdminForthFilterOperators.IN || normalizedFilter.operator == AdminForthFilterOperators.NIN) {
        if (!Array.isArray(normalizedFilter.value)) {
          return { ok: false, error: `Value for operator '${normalizedFilter.operator}' should be an array, in filter object: ${JSON.stringify(filters) }` };
        }
        if (capabilities && fieldObj.isArray?.enabled && !capabilities.arrayMembership) {
          return { ok: false, error: `Operator '${normalizedFilter.operator}' on array column '${fieldObj.name}' is not supported by ${this.constructor.name}: ${JSON.stringify(filters)}` };
        }
        if (normalizedFilter.value.length === 0 && !capabilities) {
          // nonsense, and some databases might not accept IN []
          const colType = resource.dataSourceColumns.find((col) => col.name === normalizedFilter.field)?.type;
          if (colType === AdminForthDataTypes.STRING || colType === AdminForthDataTypes.TEXT) {
            normalizedFilter.value = [randomUUID()];
            return { ok: true,  error: '', normalizedFilters: normalizedFilter };
          } else {
            return { ok: false, error: `Value for operator '${normalizedFilter.operator}' should not be empty array, in filter object: ${JSON.stringify(filters) }` };
          }
        }
        if (!(capabilities?.arrayMembership && fieldObj.isArray?.enabled)) {
          // items of an array column are compared with array items as they are
          normalizedFilter.value = normalizedFilter.value.map(normalizeValue);
        } else if (normalizedFilter.value.some((item: any) => item !== null && typeof item === 'object' && !(item instanceof Date))) {
          return { ok: false, error: `Items of '${normalizedFilter.operator}' on array column '${fieldObj.name}' must be single values, not arrays or objects: ${JSON.stringify(filters)}` };
        }
      } else if (capabilities?.contract && (normalizedFilter.operator === AdminForthFilterOperators.LIKE || normalizedFilter.operator === AdminForthFilterOperators.ILIKE)) {
        // a LIKE value is a substring, not a column value, so it is not converted
        if (normalizedFilter.value === null) {
          return { ok: false, error: `Value for operator '${normalizedFilter.operator}' should not be null, in filter object: ${JSON.stringify(filters)}` };
        }
      } else {
        normalizedFilter.value = normalizeValue(normalizedFilter.value);
      }

      return { ok: true, error: '', normalizedFilters: normalizedFilter };
    } else if (filtersAsSingle.insecureRawSQL || filtersAsSingle.insecureRawNoSQL) {
      const normalizedFilter = this.cloneFilterNode(filters) as IAdminForthSingleFilter;

      // if "insecureRawSQL" filter is insecure sql string
      if (normalizedFilter.operator) {
        return { ok: false, error: `Field "operator" should not be specified in filter object alongside "insecureRawSQL" or "insecureRawNoSQL": ${JSON.stringify(filters)}` };
      }
      if (normalizedFilter.value !== undefined) {
        return { ok: false, error: `Field "value" should not be specified in filter object alongside "insecureRawSQL" or "insecureRawNoSQL": ${JSON.stringify(filters)}` };
      }
      const undeclaredRawKey = capabilities && RAW_FILTER_KEYS.find((key) => normalizedFilter[key] && !capabilities[key]);
      if (undeclaredRawKey) {
        return { ok: false, error: `Field "${undeclaredRawKey}" is not supported by ${this.constructor.name}: ${JSON.stringify(filters)}` };
      }
      return { ok: true, error: '', normalizedFilters: normalizedFilter };
    } else if ((filters as IAdminForthAndOrFilter).subFilters) {
      const complexFilter = filters as IAdminForthAndOrFilter;

      // if "subFilters" is present, filter must be AndOr
      if (!complexFilter.operator) {
        return { ok: false, error: `Field "operator" not specified in filter object: ${JSON.stringify(filters)}` };
      }
      if (![AdminForthFilterOperators.AND, AdminForthFilterOperators.OR].includes(complexFilter.operator)) {
        return { ok: false, error: `Field "operator" has wrong value in filter object: ${JSON.stringify(filters)}` };
      }
      if (!Array.isArray(complexFilter.subFilters)) {
        return { ok: false, error: `Field "subFilters" should be an array in filter object: ${JSON.stringify(filters)}` };
      }

      const subFiltersValidation = this.validateAndNormalizeFilters(complexFilter.subFilters, resource);
      if (!subFiltersValidation.ok) {
        return subFiltersValidation;
      }

      return {
        ok: true,
        error: '',
        normalizedFilters: {
          ...complexFilter,
          subFilters: subFiltersValidation.normalizedFilters as AdminForthFilterNode[],
        },
      };
    } else {
      return { ok: false, error: `Fields "field" or "subFilters" are not specified in filter object: ${JSON.stringify(filters)}` };
    }
  }

  getDataWithOriginalTypes({ resource, limit, offset, sort, filters, columns }: {
    resource: AdminForthResource,
    limit: number,
    offset: number,
    sort: IAdminForthSort[],
    filters: IAdminForthAndOrFilter,
    columns?: AdminForthResourceColumn[],
  }): Promise<any[]> {
    throw new Error('Method not implemented.');
  }

  getAggregateWithOriginalTypes({ resource, filters, aggregations, groupBy }: {
    resource: AdminForthResource,
    filters: IAdminForthAndOrFilter,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: AggregateGroupByInput,
  }): Promise<Array<{ group?: string, [key: string]: any }>> {
    throw new Error('getAggregateWithOriginalTypes() not implemented for this connector.');
  }

  normalizeGroupByRules(groupBy?: AggregateGroupByInput): IGroupByRule[] {
    return groupBy ? (Array.isArray(groupBy) ? groupBy : [groupBy]) : [];
  }

  getGroupByResultAlias(groupBy: IGroupByRule, index: number, total: number): string {
    return groupBy.as ?? (total === 1 ? 'group' : `group${index + 1}`);
  }

  private validateAggregateParams(
    resource: AdminForthResource,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: AggregateGroupByInput,
  ): void {
    const VALID_ALIAS = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
    const VALID_OPERATIONS = ['sum', 'count', 'count_distinct', 'avg', 'min', 'max', 'median'];
    const VALID_TRUNCATIONS = ['day', 'week', 'month', 'year'];
    const VALID_TIMEZONE = /^[a-zA-Z_\/\-\+0-9]+$/;
    const columnNames = new Set(resource.dataSourceColumns.map(c => c.name));

    const assertColumn = (field: string, context: string) => {
      if (!columnNames.has(field)) {
        throw new Error(`${context}: unknown column "${field}". Available: ${[...columnNames].join(', ')}`);
      }
    };

    for (const [alias, rule] of Object.entries(aggregations)) {
      if (!VALID_ALIAS.test(alias)) {
        throw new Error(`Invalid aggregation alias "${alias}". Must match ${VALID_ALIAS}`);
      }
      if (!VALID_OPERATIONS.includes(rule.operation)) {
        throw new Error(`Invalid aggregation operation "${rule.operation}". Must be one of: ${VALID_OPERATIONS.join(', ')}`);
      }
      if (rule.operation !== 'count') {
        if (!rule.field) {
          throw new Error(`Aggregation "${alias}" with operation "${rule.operation}" requires a field`);
        }
        assertColumn(rule.field, `Aggregation "${alias}"`);
      }
    }

    for (const groupByRule of this.normalizeGroupByRules(groupBy)) {
      if (groupByRule.type === 'field') {
        assertColumn(groupByRule.field, 'GroupBy.Field');
        if (groupByRule.as && !VALID_ALIAS.test(groupByRule.as)) {
          throw new Error(`Invalid groupBy alias "${groupByRule.as}". Must match ${VALID_ALIAS}`);
        }
      } else if (groupByRule.type === 'date_trunc') {
        const g = groupByRule as IGroupByDateTrunc;
        assertColumn(g.field, 'GroupBy.DateTrunc');
        if (!VALID_TRUNCATIONS.includes(g.truncation)) {
          throw new Error(`Invalid truncation "${g.truncation}". Must be one of: ${VALID_TRUNCATIONS.join(', ')}`);
        }
        if (g.timezone && !VALID_TIMEZONE.test(g.timezone)) {
          throw new Error(`Invalid timezone "${g.timezone}". Must be a valid IANA timezone name`);
        }
        if (g.as && !VALID_ALIAS.test(g.as)) {
          throw new Error(`Invalid groupBy alias "${g.as}". Must match ${VALID_ALIAS}`);
        }
      } else {
        throw new Error(`Unknown groupBy type "${(groupByRule as any).type}"`);
      }
    }
  }

  async aggregate({ resource, filters, aggregations, groupBy }: {
    resource: AdminForthResource,
    filters: IAdminForthAndOrFilter,
    aggregations: { [alias: string]: IAggregationRule },
    groupBy?: AggregateGroupByInput,
  }): Promise<Array<{ group?: string, [key: string]: any }>> {
    this.validateAggregateParams(resource, aggregations, groupBy);

    let normalizedFilters = filters;
    if (filters) {
      const filterValidation = this.validateAndNormalizeFilters(filters, resource);
      if (!filterValidation.ok) {
        throw new Error(filterValidation.error);
      }
      normalizedFilters = filterValidation.normalizedFilters as IAdminForthAndOrFilter;
    }
    return this.getAggregateWithOriginalTypes({ resource, filters: normalizedFilters, aggregations, groupBy });
  }

  getCount({ resource, filters }: { resource: AdminForthResource; filters: IAdminForthAndOrFilter; }): Promise<number> {
    throw new Error('Method not implemented.');
  }

  discoverFields(resource: AdminForthResource, config: AdminForthConfig): Promise<{ [key: string]: AdminForthResourceColumn; }> {
    throw new Error('Method not implemented.');
  }

  getFieldValue(field: AdminForthResourceColumn, value: any) {
    throw new Error('Method not implemented.');
  }

  setFieldValue(field: AdminForthResourceColumn, value: any) {
    throw new Error('Method not implemented.');
  }

  validateAndSetFieldValue(field: AdminForthResourceColumn, value: any): any {
    // Int
    if (field.type === AdminForthDataTypes.INTEGER) {
      if (value === "" || value === null) {
        return this.setFieldValue(field, null);
      }
      if (typeof value === "string" && INTEGER_STRING_RE.test(value.trim())) {
        const number = Number(value);
        // past 2^53 a JS number rounds the integer, so the database gets the exact string
        return this.setFieldValue(field, Number.isSafeInteger(number) ? number : value.trim());
      }
      if (!Number.isFinite(value)) {
        throw new Error(`Value is not an integer. Field ${field.name} with type is ${field.type}, but got value: ${value} with type ${typeof value}`);
      }
      return this.setFieldValue(field, value);
    }

    // Float
    if (field.type === AdminForthDataTypes.FLOAT) {
      if (value === "" || value === null) {
        return this.setFieldValue(field, null);
      }

      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(
          `Value is not a float. Field ${field.name} with type is ${field.type}, but got value: ${String(value)} with type ${typeof value}`
        );
      }

      return this.setFieldValue(field, value);
    }

    // Decimal
    if (field.type === AdminForthDataTypes.DECIMAL) {
      if (value === "" || value === null) {
        return this.setFieldValue(field, null);
      }
      // Accept numbers from JSON/OpenAPI clients.
      if (typeof value === "number" && Number.isFinite(value)) {
        return this.setFieldValue(field, String(value));
      }
      // Accept string
      if (typeof value === "string") {
        const string = value.trim();
        if (!string) {
          return this.setFieldValue(field, null);
        }
        if (Number.isFinite(Number(string))) {
          return this.setFieldValue(field, string);
        }
        throw new Error(`Value is not a decimal. Field ${field.name} with type is ${field.type}, but got value: ${value} with type ${typeof value}`);
      }
      // Accept Decimal-like objects (e.g., decimal.js) by using toString()
      if (value && typeof value === "object" && typeof (value as any).toString === "function") {
        const s = (value as any).toString();
        if (typeof s === "string" && s.trim() !== "" && Number.isFinite(Number(s))) {
          return this.setFieldValue(field, s);
        }
      }

      throw new Error(`Value is not a decimal. Field ${field.name} with type is ${field.type}, but got value: ${String(value)} with type ${typeof value}`);
    }

    // Date


    // DateTime
    if (field.type === AdminForthDataTypes.DATETIME) {
      if (value === "" || value === null) {
        return this.setFieldValue(field, null);
      }
      if (!dayjs(value).isValid()) {
        throw new Error(`Value is not a valid datetime. Field ${field.name} with type is ${field.type}, but got value: ${value} with type ${typeof value}`);
      }
      return this.setFieldValue(field, value);
    }

    // Time

    // Boolean
    if (field.type === AdminForthDataTypes.BOOLEAN) {
      if (value === "" || value === null) {
        return this.setFieldValue(field, null);
      }
      if (typeof value !== 'boolean') {
        const errorMessage = `Value is not a boolean. Field ${field.name} with type is ${field.type}, but got value: ${value} with type ${typeof value}`;
        if (value !== 1 && value !== 0) {
          throw new Error(errorMessage);
        } else {
          afLogger.warn(errorMessage);
          afLogger.warn(`Ignore this warn, if you are using an sqlite database`);
        }
      }
      return this.setFieldValue(field, value);
    }
    
    // String, JSON, Date, Time
    if ([AdminForthDataTypes.STRING, AdminForthDataTypes.JSON, AdminForthDataTypes.DATE, AdminForthDataTypes.TIME].includes(field.type)) {
      if (value === "" || value === null){
        return this.setFieldValue(field, null);
      }
    }
    return this.setFieldValue(field, value);
  }

  getMinMaxForColumnsWithOriginalTypes({ resource, columns }: { resource: AdminForthResource; columns: AdminForthResourceColumn[]; }): Promise<{ [key: string]: { min: any; max: any; }; }> {
    throw new Error('Method not implemented.');
  }

  createRecordOriginalValues({ resource, record }: { resource: AdminForthResource; record: any; }): Promise<string> {
    throw new Error('Method not implemented.');
  }

  async checkUnique(resource: AdminForthResource, column: AdminForthResourceColumn, value: any, record?: any): Promise<boolean> {
    afLogger.trace(`☝️🪲🪲🪲🪲 checkUnique||| ${column.name}, ${value}`);
    if (value === undefined || value === null) {
      return false; // SQL unique indexes accept many rows without a value
    }

    const primaryKeyField = this.getPrimaryKey(resource);
    const existingRecord = await this.getData({
      resource,
      filters: { 
        operator: AdminForthFilterOperators.AND, 
        subFilters: [
          { field: column.name, operator: AdminForthFilterOperators.EQ, value },
          ...(record ? (isCompositePrimaryKey(resource)
            // composite: record differs from given one if at least one of primary key columns differs
            ? [this.compositeOtherRecordFilter(resource, record)]
            : [{ field: primaryKeyField, operator: AdminForthFilterOperators.NE as AdminForthFilterOperators.NE, value: record[primaryKeyField] }]) : [])
        ]
      },
      limit: 1,
      sort: [],
      offset: 0,
      getTotals: false
    });

    return existingRecord.data.length > 0;
  }

  async createRecord({ resource, record, adminUser }: { 
    resource: AdminForthResource; record: any; adminUser: any;
  }): Promise<{ error?: string; ok: boolean; createdRecord?: any; }> {
    // transform value using setFieldValue and call createRecordOriginalValues
    
    const filledRecord = {...record};
    const recordWithOriginalValues = {...record};

    for (const col of resource.dataSourceColumns) {
      if (col.fillOnCreate) {
        if (filledRecord[col.name] === undefined || (Array.isArray(filledRecord[col.name]) && filledRecord[col.name].length === 0)) {
          filledRecord[col.name] = col.fillOnCreate({
            initialRecord: record, 
            adminUser
          });
        }
      }
      if (filledRecord[col.name] !== undefined) {
        // no sense to set value if it is not defined
        recordWithOriginalValues[col.name] = this.validateAndSetFieldValue(col, filledRecord[col.name]);
      }
    }
    const pk = this.getPrimaryKey(resource);
    if (!isCompositePrimaryKey(resource) && recordWithOriginalValues[pk] === null && Object.keys(recordWithOriginalValues).length > 1
      && resource.dataSourceColumns.find((c) => c.name === pk)?.type === AdminForthDataTypes.INTEGER) {
      delete recordWithOriginalValues[pk];
    }

    let error: string | null = null;
    await Promise.all(
      resource.dataSourceColumns.map(async (col) => {
        if (col.isUnique && !col.virtual && !error) {
          const exists = await this.checkUnique(resource, col, recordWithOriginalValues[col.name]);
          if (exists) {
            error = `Record with ${col.name} ${recordWithOriginalValues[col.name]} already exists`;
          }
        }
      })
    );
    if (error) {
      afLogger.trace(`🪲🆕 check unique error, ${error}`);
      return { error, ok: false };
    }

    afLogger.trace(`🪲🆕 creating record, ${JSON.stringify(recordWithOriginalValues)}`);
    let pkValue: string;
    while (true) {
      try {
        pkValue = await this.createRecordOriginalValues({ resource, record: recordWithOriginalValues });
        break;
      } catch (e) {
        // only after the database refuses the null: a trigger of the table may fill it
        const name = e?.column ?? String(e?.message).match(REFUSED_NULL)?.slice(1).find(Boolean);
        const col: any = resource.dataSourceColumns.find((c) => c.name === name);
        if (!col || col.primaryKey || col.default == null || recordWithOriginalValues[name] !== null || Object.keys(recordWithOriginalValues).length < 2) {
          throw e;
        }
        delete recordWithOriginalValues[name]; // the database default applies
      }
    }
    if (isCompositePrimaryKey(resource)) {
      // composite key is never auto generated, so all its columns must be filled by caller
      const missingPks = this.getPrimaryKeys(resource).filter((pk) => recordWithOriginalValues[pk] === undefined);
      if (missingPks.length) {
        throw new Error(
          `Resource '${resource.resourceId}' has composite primary key (${this.getPrimaryKeys(resource).join(', ')}), ` +
          `so all primary key columns must have values on record creation, got no value for: ${missingPks.join(', ')}`
        );
      }
      pkValue = encodeRecordId(resource, recordWithOriginalValues);
    } else if (recordWithOriginalValues[this.getPrimaryKey(resource)] !== undefined) {
      // some data sources always return some value for pk, even if it is was not auto generated
      // this check prevents wrong value from being used later in get request
      pkValue = recordWithOriginalValues[this.getPrimaryKey(resource)];
    }

    let createdRecord = recordWithOriginalValues;
    if (pkValue) {
      createdRecord = await this.getRecordByPrimaryKey(resource, pkValue);
    }

    return {
      ok: true,
      createdRecord,
    }
  }

  updateRecordOriginalValues({ resource, recordId, newValues, pkValues }: { resource: AdminForthResource; recordId: string; newValues: any; pkValues?: Record<string, any>; }): Promise<void> {
    throw new Error('Method not implemented.');
  }

  async updateRecord({ resource, recordId, newValues }: { resource: AdminForthResource; recordId: string; newValues: any; }): Promise<{ error?: string; ok: boolean; }> {
    // transform value using setFieldValue and call updateRecordOriginalValues
    const recordWithOriginalValues = {...newValues};
    
    for (const field of Object.keys(newValues)) {
      const col = resource.dataSourceColumns.find((col) => col.name == field);
      // todo instead of throwing error, we can just not use setFieldValue here, and pass original value to updateRecordOriginalValues
      // we might consider this because some users might not want to define all columns in resource with showIn:{}, but still want to use them in hooks
      if (!col) {
        const similar = suggestIfTypo(resource.dataSourceColumns.map((col) => col.name), field);
        throw new Error(`
          Update record received field '${field}' (with value ${newValues[field]}), but such column not found in resource '${resource.resourceId}'. ${similar ? `Did you mean '${similar}'?` : ''}
        `);
      }
      recordWithOriginalValues[col.name] = this.validateAndSetFieldValue(col, newValues[col.name]);
    }
    const record = await this.getRecordByPrimaryKey(resource, recordId);
    let error: string | null = null;
     await Promise.all(
      resource.dataSourceColumns.map(async (col) => {
        if (col.isUnique && !col.virtual && !error && Object.prototype.hasOwnProperty.call(recordWithOriginalValues, col.name)) {
          const exists = await this.checkUnique(resource, col, recordWithOriginalValues[col.name], record);
          if (exists) {
            error = `Record with ${col.name} ${recordWithOriginalValues[col.name]} already exists`;
          }
        }
      })
    );
    if (error) {
      afLogger.trace(`🪲🆕 check unique error, ${error}`);
      return { error, ok: false };
    }


    afLogger.trace(`🪲✏️ updating record id:${recordId}, values: ${JSON.stringify(recordWithOriginalValues)}`);

    if (isCompositePrimaryKey(resource)) {
      this.assertCompositePrimaryKeySupported(resource);
      await this.updateRecordOriginalValues({
        resource,
        recordId,
        newValues: recordWithOriginalValues,
        pkValues: this.getPrimaryKeyValues(resource, recordId),
      });
    } else {
      await this.updateRecordOriginalValues({ resource, recordId, newValues: recordWithOriginalValues });
    }
    await publishShowPageUpdate(resource, recordId, newValues);

    return { ok: true };
  }

  deleteRecord({ resource, recordId, pkValues }: { resource: AdminForthResource; recordId: string; pkValues?: Record<string, any>; }): Promise<boolean> {
    throw new Error('Method not implemented.');
  }

  /**
   * Throws readable error if resource uses composite primary key but connector can't handle it
   */
  assertCompositePrimaryKeySupported(resource: AdminForthResource): void {
    if (isCompositePrimaryKey(resource) && !this.supportsCompositePrimaryKey) {
      throw new Error(
        `Resource '${resource.resourceId}' has composite primary key (${this.getPrimaryKeys(resource).join(', ')}), ` +
        `but data source connector '${this.constructor.name}' does not support composite primary keys. ` +
        `Please update connector package to version which sets supportsCompositePrimaryKey = true`
      );
    }
  }

  async getData({ resource, limit, offset, sort, filters, getTotals, columns }: { 
    resource: AdminForthResource, 
    limit: number, 
    offset: number, 
    sort: { field: string, direction: AdminForthSortDirections }[], 
    filters: IAdminForthAndOrFilter,
    getTotals: boolean,
    columns?: AdminForthResourceColumn[],
  }): Promise<{ data: any[], total: number }> {
    let normalizedFilters = filters;

    if (filters) {
      const filterValidation = this.validateAndNormalizeFilters(filters, resource);
      if (!filterValidation.ok) {
        throw new Error(filterValidation.error);
      }
      normalizedFilters = filterValidation.normalizedFilters as IAdminForthAndOrFilter;
    }

    const dataSourceColumns = columns ?? resource.dataSourceColumns;
    const promises: Promise<any>[] = [this.getDataWithOriginalTypes({ resource, limit, offset, sort, filters: normalizedFilters, columns: dataSourceColumns })];
    if (getTotals) {
      promises.push(this.getCount({ resource, filters }));
    } else {
      promises.push(Promise.resolve(undefined));
    }

    const [data, total] = await Promise.all(promises);

    // call getFieldValue for each field
    data.map((record) => {
      for (const col of dataSourceColumns) {
        record[col.name] = this.getFieldValue(col, record[col.name]);
      }
    });

    return { data, total };
  }

  async getMinMaxForColumns({ resource, columns }: { resource: AdminForthResource; columns: AdminForthResourceColumn[]; }): Promise<{ [key: string]: { min: any; max: any; }; }> {
    const mm = await this.getMinMaxForColumnsWithOriginalTypes({ resource, columns });
    const result = {};
    for (const col of columns) {
        result[col.name] = {
            min: this.getFieldValue(col, mm[col.name].min),
            max: this.getFieldValue(col, mm[col.name].max),
        };
    }
    return result;
  }

  getRecordByPrimaryKey(resource: AdminForthResource, recordId: string): Promise<any> {
    return this.getRecordByPrimaryKeyWithOriginalTypes(resource, recordId).then((record) => {
        const newRecord = {};
        if (!record) {
            return null;
        }
        for (const col of resource.dataSourceColumns) {
            newRecord[col.name] = this.getFieldValue(col, record[col.name]);
        }
        return newRecord;
    });
  }
  async getAllTables(): Promise<string[]> {
    throw new Error('getAllTables() must be implemented in subclass');
  }

  async getAllColumnsInTable(tableName: string): Promise<Array<{ name: string; type?: string; isPrimaryKey?: boolean; sampleValue?: any; }>> {
    throw new Error('getAllColumnsInTable() must be implemented in subclass');
  }

  async isDatabaseEmpty(): Promise<boolean> {
    throw new Error('isDatabaseEmpty() must be implemented in subclass');
  }


}
