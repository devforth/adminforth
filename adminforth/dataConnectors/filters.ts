import dayjs from 'dayjs';
import type { AdminForthResource, AdminForthResourceColumn, IAdminForthAndOrFilter, IAdminForthSingleFilter } from '../types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators } from '../types/Common.js';

type FilterNode = IAdminForthSingleFilter | IAdminForthAndOrFilter;

export type ComparisonOperator = AdminForthFilterOperators.EQ | AdminForthFilterOperators.NE
  | AdminForthFilterOperators.GT | AdminForthFilterOperators.GTE
  | AdminForthFilterOperators.LT | AdminForthFilterOperators.LTE;

/**
 * Operators which compare a field with a value or, through `rightField`, with another field.
 */
export const COMPARISON_OPERATORS: AdminForthFilterOperators[] = [
  AdminForthFilterOperators.EQ, AdminForthFilterOperators.NE,
  AdminForthFilterOperators.GT, AdminForthFilterOperators.GTE,
  AdminForthFilterOperators.LT, AdminForthFilterOperators.LTE,
];

const SQL_COMPARISON: Record<ComparisonOperator, string> = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

const JS_COMPARISON: Record<ComparisonOperator, (left: any, right: any) => boolean> = {
  eq: (left, right) => left === right,
  ne: (left, right) => left !== right,
  gt: (left, right) => left > right,
  gte: (left, right) => left >= right,
  lt: (left, right) => left < right,
  lte: (left, right) => left <= right,
};

const LIKE_SPECIAL_CHARS_RE = /[\\%_]/g;
const SQL_PARAM_TYPES = new Set(['string', 'number', 'boolean', 'bigint']);
const SQL_TRUE = '1=1';
const SQL_FALSE = '1=0';

/**
 * Handlers of {@link walkFilter}, one per filter node kind. `and` and `or` get the results of their children.
 * Raw handlers are needed only by connectors which declare the matching filter capability.
 */
export interface FilterHandlers<R> {
  and(children: R[]): R;
  or(children: R[]): R;
  /** eq, ne, gt, gte, lt, lte against a value */
  compare(field: string, operator: ComparisonOperator, value: any): R;
  in(field: string, values: any[]): R;
  nin(field: string, values: any[]): R;
  like(field: string, value: any): R;
  ilike(field: string, value: any): R;
  isEmpty(field: string): R;
  isNotEmpty(field: string): R;
  /** eq, ne, gt, gte, lt, lte against `rightField` */
  fieldCompare(field: string, operator: ComparisonOperator, rightField: string): R;
  rawSql?(sql: string): R;
  rawNoSql?(query: any): R;
}

const GROUP_OPERATORS = [AdminForthFilterOperators.AND, AdminForthFilterOperators.OR] as const;

const SINGLE_OPERATORS: AdminForthFilterOperators[] = [
  ...COMPARISON_OPERATORS,
  AdminForthFilterOperators.IN, AdminForthFilterOperators.NIN,
  AdminForthFilterOperators.LIKE, AdminForthFilterOperators.ILIKE,
  AdminForthFilterOperators.IS_EMPTY, AdminForthFilterOperators.IS_NOT_EMPTY,
];

function allowedOperator<T extends AdminForthFilterOperators>(node: FilterNode, allowed: readonly T[]): T {
  if (!allowed.includes(node.operator as T)) {
    throw new Error(`Unknown filter operator ${JSON.stringify(node.operator)} in filter: ${JSON.stringify(node)}`);
  }
  return node.operator as T;
}

/**
 * Walks a filter tree depth first, children left to right, and folds it with the handlers.
 * Decides the kind of a node in the same order as `validateAndNormalizeFilters` (field, raw, subFilters) and
 * throws on nodes which no handler can take: unknown operators, non-string field names, mixed nodes, non-array subFilters.
 */
export function walkFilter<R>(node: FilterNode, handlers: FilterHandlers<R>): R {
  const { field, rightField, value, insecureRawSQL, insecureRawNoSQL } = node as IAdminForthSingleFilter;
  const { subFilters } = node as IAdminForthAndOrFilter;
  if (subFilters && (field || insecureRawSQL || insecureRawNoSQL)) {
    throw new Error(`Filter can't have "subFilters" together with "field", "insecureRawSQL" or "insecureRawNoSQL": ${JSON.stringify(node)}`);
  }
  if (field) {
    if (typeof field !== 'string' || (rightField != null && typeof rightField !== 'string')) {
      throw new Error(`Filter "field" and "rightField" must be strings: ${JSON.stringify(node)}`);
    }
    if (rightField != null) {
      return handlers.fieldCompare(field, allowedOperator(node, COMPARISON_OPERATORS) as ComparisonOperator, rightField);
    }
    const operator = allowedOperator(node, SINGLE_OPERATORS);
    if (COMPARISON_OPERATORS.includes(operator)) {
      return handlers.compare(field, operator as ComparisonOperator, value);
    }
    return (handlers[operator] as (field: string, value: any) => R)(field, value);
  }
  if (insecureRawSQL) {
    if (!handlers.rawSql) {
      throw new Error(`insecureRawSQL filters are not supported here: ${JSON.stringify(node)}`);
    }
    return handlers.rawSql(insecureRawSQL);
  }
  if (insecureRawNoSQL) {
    if (!handlers.rawNoSql) {
      throw new Error(`insecureRawNoSQL filters are not supported here: ${JSON.stringify(node)}`);
    }
    return handlers.rawNoSql(insecureRawNoSQL);
  }
  if (subFilters) {
    if (!Array.isArray(subFilters)) {
      throw new Error(`Filter "subFilters" must be an array: ${JSON.stringify(node)}`);
    }
    return handlers[allowedOperator(node, GROUP_OPERATORS)](subFilters.map((child) => walkFilter(child, handlers)));
  }
  throw new Error(`Filter has no "field", "subFilters", "insecureRawSQL" or "insecureRawNoSQL": ${JSON.stringify(node)}`);
}

function comparable(column: AdminForthResourceColumn | undefined, value: any): any {
  if (value == null) {
    return null;
  }
  if (column?.type === AdminForthDataTypes.DATETIME) {
    return dayjs(value).valueOf();
  }
  if (column?.type === AdminForthDataTypes.DECIMAL) {
    return Number(value);
  }
  return value;
}

/**
 * Reference evaluator of the filter contract: tells whether a record (column name to value, in AdminForth
 * representation) matches the filter. Pass the resource to compare DATETIME and DECIMAL columns by value.
 * Throws on raw SQL and NoSQL filters, which can't be evaluated.
 */
export function matchesFilter(record: Record<string, any>, filter: FilterNode, resource?: AdminForthResource): boolean {
  const stored = (field: string) => Object.prototype.hasOwnProperty.call(record, field) ? record[field] : null;
  const read = (field: string, value: any) => comparable(resource?.dataSourceColumns.find((column) => column.name === field), value);
  const isIn = (field: string, values: any[]) => {
    const actual = stored(field);
    if (actual == null) {
      return values.includes(null);
    }
    if (Array.isArray(actual)) {
      return values.some((value) => value !== null && actual.includes(value));
    }
    const comparableActual = read(field, actual);
    return values.some((value) => read(field, value) === comparableActual);
  };
  const contains = (field: string, value: any, fold: (text: string) => string) =>
    stored(field) != null && fold(String(stored(field))).includes(fold(String(value)));

  return walkFilter<boolean>(filter, {
    and: (children) => children.every(Boolean),
    or: (children) => children.some(Boolean),
    compare: (field, operator, value) => {
      const actual = read(field, stored(field));
      const expected = read(field, value);
      if (expected === null) {
        return operator === AdminForthFilterOperators.EQ ? actual === null
          : operator === AdminForthFilterOperators.NE ? actual !== null
          : false;
      }
      return actual === null ? operator === AdminForthFilterOperators.NE : JS_COMPARISON[operator](actual, expected);
    },
    in: isIn,
    nin: (field, values) => !isIn(field, values),
    like: (field, value) => contains(field, value, (text) => text),
    ilike: (field, value) => contains(field, value, (text) => text.toLowerCase()),
    isEmpty: (field) => stored(field) == null,
    isNotEmpty: (field) => stored(field) != null,
    fieldCompare: (field, operator, rightField) => {
      const left = read(field, stored(field));
      const right = read(rightField, stored(rightField));
      if (left === null || right === null) {
        return operator === AdminForthFilterOperators.NE && left !== right;
      }
      return JS_COMPARISON[operator](left, right);
    },
  });
}

/**
 * What a bound value is, for dialects with typed placeholders: `value` has the type of the column,
 * `item` is an item of an array column, `pattern` is a LIKE pattern (always a string).
 */
export type SqlParamRole = 'value' | 'item' | 'pattern';

/**
 * Database specific parts of {@link compileSqlFilter}.
 */
export interface SqlDialect {
  /**
   * Placeholder of `params[index]` (0-based): `?`, `$${index + 1}`, or a named typed one such as
   * ClickHouse `{p${index}:${type}}`, where the type comes from `column` and `role`.
   */
  placeholder(index: number, column: AdminForthResourceColumn, role: SqlParamRole): string;
  /**
   * Quotes a column name. Must escape the quote character inside the name (`"a""b"`), and also the backslash where
   * the database reads it as an escape in identifiers (ClickHouse), so a name can never end the identifier early.
   */
  quoteIdentifier(name: string): string;
  /**
   * LIKE of the quoted `field` with a pattern placeholder, casting non-text columns if needed. The pattern escapes
   * `\`, `%` and `_` with a backslash, so emit an explicit `ESCAPE '\'` where the database supports it, written in
   * a form which does not depend on the session: MySQL with `NO_BACKSLASH_ESCAPES` reads the literal `'\\'` as two
   * characters, so use `ESCAPE CHAR(92)` there. ClickHouse has no ESCAPE clause and always escapes with a backslash.
   */
  like(field: string, pattern: string, column: AdminForthResourceColumn): string;
  /** Case-insensitive variant of {@link SqlDialect.like}. */
  ilike(field: string, pattern: string, column: AdminForthResourceColumn): string;
  /** Condition that the array column `field` contains at least one of the item placeholders (never empty). */
  containsAny(field: string, items: string[], column: AdminForthResourceColumn): string;
}

/**
 * Compiles a validated and normalized filter tree into a WHERE condition (without the WHERE keyword) and
 * its params, in placeholder order. Values are bound as they are, since core normalization already converted them,
 * and must be strings, numbers, booleans, bigints, `null`, `Date` or `Buffer`/`Uint8Array`: anything else throws an
 * error which names the field.
 */
export function compileSqlFilter(filter: FilterNode, resource: AdminForthResource, dialect: SqlDialect): { sql: string, params: any[] } {
  const params: any[] = [];
  const columnOf = (field: string) => resource.dataSourceColumns.find((column) => column.name === field);
  const quote = (field: string) => {
    if (!columnOf(field)) {
      throw new Error(`Filter on '${field}': resource '${resource.resourceId}' has no such data source column`);
    }
    return dialect.quoteIdentifier(field);
  };
  const bind = (value: any, field: string, role: SqlParamRole) => {
    if (!(value === null || SQL_PARAM_TYPES.has(typeof value) || value instanceof Date || value instanceof Uint8Array)) {
      throw new Error(
        `Filter on '${field}': a value of type ${value?.constructor?.name ?? typeof value} can't be a query parameter, ` +
        `only a string, number, boolean, bigint, null, Date or Buffer`
      );
    }
    params.push(value);
    return dialect.placeholder(params.length - 1, columnOf(field), role);
  };
  const group = (children: string[], joiner: string, empty: string) => children.length ? `(${children.join(joiner)})` : empty;
  const matchesAny = (field: string, items: any[]) => {
    const quoted = quote(field);
    const column = columnOf(field);
    return column.isArray?.enabled
      ? dialect.containsAny(quoted, items.map((item) => bind(item, field, 'item')), column)
      : `${quoted} IN (${items.map((item) => bind(item, field, 'value')).join(', ')})`;
  };
  const likePattern = (field: string, value: any) =>
    bind(`%${String(value).replace(LIKE_SPECIAL_CHARS_RE, '\\$&')}%`, field, 'pattern');

  const sql = walkFilter<string>(filter, {
    and: (children) => group(children, ' AND ', SQL_TRUE),
    or: (children) => group(children, ' OR ', SQL_FALSE),
    compare: (field, operator, value) => {
      const quoted = quote(field);
      if (value === null) {
        return operator === AdminForthFilterOperators.EQ ? `${quoted} IS NULL`
          : operator === AdminForthFilterOperators.NE ? `${quoted} IS NOT NULL`
          : SQL_FALSE;
      }
      const placeholder = bind(value, field, 'value');
      return operator === AdminForthFilterOperators.NE
        ? `(${quoted} <> ${placeholder} OR ${quoted} IS NULL)`
        : `${quoted} ${SQL_COMPARISON[operator]} ${placeholder}`;
    },
    in: (field, values) => {
      const items = values.filter((value) => value !== null);
      const hasNull = values.includes(null);
      if (!items.length) {
        return hasNull ? `${quote(field)} IS NULL` : SQL_FALSE;
      }
      return hasNull ? `(${matchesAny(field, items)} OR ${quote(field)} IS NULL)` : matchesAny(field, items);
    },
    nin: (field, values) => {
      const items = values.filter((value) => value !== null);
      const hasNull = values.includes(null);
      if (!items.length) {
        return hasNull ? `${quote(field)} IS NOT NULL` : SQL_TRUE;
      }
      return hasNull
        ? `(${quote(field)} IS NOT NULL AND NOT (${matchesAny(field, items)}))`
        : `(${quote(field)} IS NULL OR NOT (${matchesAny(field, items)}))`;
    },
    like: (field, value) => dialect.like(quote(field), likePattern(field, value), columnOf(field)),
    ilike: (field, value) => dialect.ilike(quote(field), likePattern(field, value), columnOf(field)),
    isEmpty: (field) => `${quote(field)} IS NULL`,
    isNotEmpty: (field) => `${quote(field)} IS NOT NULL`,
    fieldCompare: (field, operator, rightField) => {
      const [left, right] = [quote(field), quote(rightField)];
      return operator === AdminForthFilterOperators.NE
        ? `(${left} <> ${right} OR (${left} IS NULL AND ${right} IS NOT NULL) OR (${left} IS NOT NULL AND ${right} IS NULL))`
        : `${left} ${SQL_COMPARISON[operator]} ${right}`;
    },
    rawSql: (rawSql) => `(${rawSql})`,
  });
  return { sql, params };
}
