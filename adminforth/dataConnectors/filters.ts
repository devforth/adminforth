import type { AdminForthResource, AdminForthResourceColumn, IAdminForthAndOrFilter, IAdminForthSingleFilter } from '../types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators } from '../types/Common.js';
import { afLogger } from '../modules/logger.js';

type FilterNode = IAdminForthSingleFilter | IAdminForthAndOrFilter;

const SQL_COMPARISON = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

const columnOf = (resource: AdminForthResource, name: string) => resource.dataSourceColumns.find((column) => column.name === name);

/** One handler for each kind of filter. Leave out `rawSql` or `rawNoSql` when the database can't run it, such a filter is an error then. */
export interface FilterHandlers<R> {
  /** All records when there are no children. */
  and(children: R[]): R;
  /** No records when there are no children. */
  or(children: R[]): R;
  /** eq, ne, gt, gte, lt, lte, the value is never null */
  compare(column: AdminForthResourceColumn, operator: AdminForthFilterOperators, value: any): R;
  /** The same operators with `rightField`. Finds records with a value in both columns, `ne` also those with a value in only one of them. */
  compareFields(column: AdminForthResourceColumn, operator: AdminForthFilterOperators, rightColumn: AdminForthResourceColumn): R;
  /** At least one value, no null. A list column has at least one of the items, `'1'` and `1` are different items. */
  in(column: AdminForthResourceColumn, values: any[]): R;
  nin(column: AdminForthResourceColumn, values: any[]): R;
  like(column: AdminForthResourceColumn, value: any): R;
  ilike(column: AdminForthResourceColumn, value: any): R;
  isEmpty(column: AdminForthResourceColumn): R;
  isNotEmpty(column: AdminForthResourceColumn): R;
  rawSql?(sql: string): R;
  rawNoSql?(query: any): R;
}

/** `strictFilters`: turns a filter tree from `validateAndNormalizeFilters` into a query, children first. */
export function walkFilter<R>(filter: FilterNode, resource: AdminForthResource, handlers: FilterHandlers<R>): R {
  const { field, rightField, operator, value, insecureRawSQL, insecureRawNoSQL } = filter as IAdminForthSingleFilter;
  if (field) {
    const [column, rightColumn] = [field, rightField ?? field].map((name) => {
      const found = columnOf(resource, name);
      if (!found && resource.columns.some((column) => column.name === name)) {
        throw new Error(`Filter on resource '${resource.resourceId}': '${name}' is not a column of the data source, replace this filter in a beforeDatasourceRequest hook`);
      }
      // validateAndNormalizeFilters lets columns of polymorphic siblings through, MongoDB reads them as empty
      return found ?? { name } as AdminForthResourceColumn;
    });
    if (rightField != null) {
      if (!(operator in SQL_COMPARISON)) {
        throw new Error(`Filter on resource '${resource.resourceId}', column '${field}': operator '${operator}' does not work with rightField`);
      }
      return handlers.compareFields(column, operator, rightColumn);
    }
    switch (operator) {
      case AdminForthFilterOperators.IS_EMPTY:
      case AdminForthFilterOperators.IS_NOT_EMPTY:
        return handlers[operator](column);
      case AdminForthFilterOperators.IN: {
        const values = value.filter((item: any) => item != null);
        return handlers.or([
          ...(values.length ? [handlers.in(column, values)] : []),
          ...(values.length < value.length ? [handlers.isEmpty(column)] : []),
        ]);
      }
      case AdminForthFilterOperators.NIN:
        return value.length ? handlers.or([handlers.nin(column, value), handlers.isEmpty(column)]) : handlers.and([]);
      case AdminForthFilterOperators.EQ:
        return value === null ? handlers.isEmpty(column) : handlers.compare(column, operator, value);
      case AdminForthFilterOperators.NE:
        return value === null ? handlers.isNotEmpty(column) : handlers.or([handlers.compare(column, operator, value), handlers.isEmpty(column)]);
    }
    if (value === null) {
      return handlers.or([]);
    }
    return operator in SQL_COMPARISON ? handlers.compare(column, operator, value) : handlers[operator as 'like' | 'ilike'](column, value);
  }
  if (insecureRawSQL || insecureRawNoSQL) {
    const raw = insecureRawSQL ? handlers.rawSql : handlers.rawNoSql;
    if (!raw) {
      throw new Error(`Filter on resource '${resource.resourceId}': ${insecureRawSQL ? 'insecureRawSQL' : 'insecureRawNoSQL'} does not work with this database`);
    }
    return raw(insecureRawSQL || insecureRawNoSQL);
  }
  const { subFilters } = filter as { subFilters: IAdminForthAndOrFilter[] };
  if (subFilters.some((child) => child.operator === AdminForthFilterOperators.AND && !child.subFilters.length)) {
    throw new Error(`Filter on resource '${resource.resourceId}': an empty AND group inside another group would find all records, leave the group out`);
  }
  return handlers[operator as 'and' | 'or'](subFilters.map((child) => walkFilter(child, resource, handlers)));
}

// a list in an array type of Postgres, DuckDB or ClickHouse has its items as they are, other lists are kept as one JSON text
const isJsonList = (column: any) => column.isArray?.enabled && !column._isPgArray && column._underlineType !== 'array' && !column._underlineType?.startsWith('Array(');
const insideJson = (text: string) => JSON.stringify(text).slice(1, -1);

/** Without `strictFilters`: the texts for LIKE on a list column, as typed and as stored inside JSON. `normalized` is what the connector made of the typed text. */
export function listLikeTexts(column: AdminForthResourceColumn, typed: any, normalized: any, databaseType?: string): any[] {
  const backslashEscapes = ['mysql', 'postgres', 'postgresql', 'clickhouse'].includes(databaseType);
  if (typeof typed !== 'string' || typeof normalized !== 'string' || !isJsonList(column) || !(backslashEscapes || databaseType === 'duckdb')) {
    return [normalized];
  }
  const text = normalized === typed ? insideJson(typed) : normalized;
  return [...new Set([normalized, backslashEscapes ? text.replace(/\\/g, '\\\\') : text])];
}

/** What differs between SQL databases in {@link compileSqlFilter}. `field` is a quoted name or an expression with it. */
export interface SqlDialect {
  /** `?`, `$1` or a typed one. `role` is what gets bound: a value of the column, a text for `like` and `ilike` or what `containsAny` binds. */
  placeholder(index: number, column: AdminForthResourceColumn, role: 'value' | 'text' | 'items'): string;
  /** Escape the quote character inside the name. */
  quoteIdentifier(name: string): string;
  /**
   * The column contains the text, letter case matters. `pattern()` binds a LIKE pattern and returns its placeholder: `%`, `_` and `\` of the
   * text are escaped with a backslash there, so add an ESCAPE clause if the database has one. `text()` binds the text as typed.
   */
  like(field: string, pattern: () => string, text: () => string, column: AdminForthResourceColumn): string;
  /** The same, but letter case does not matter. */
  ilike(field: string, pattern: () => string, text: () => string, column: AdminForthResourceColumn): string;
  /** The list column has at least one of the items, `'1'` and `1` are different items. `bind` adds a param and returns its placeholder. */
  containsAny(field: string, items: any[], column: AdminForthResourceColumn, bind: (value: any) => string): string;
  /** For JSON columns: the connector saves an empty value as the text `null`. */
  savesNullAsText?(column: AdminForthResourceColumn): boolean;
}

/** `strictFilters`: compiles a filter tree from `validateAndNormalizeFilters` into a condition for WHERE and its params. */
export function compileSqlFilter(filter: FilterNode, resource: AdminForthResource, dialect: SqlDialect): { sql: string, params: any[] } {
  const params: any[] = [];
  const quote = (column: AdminForthResourceColumn) => {
    const name = dialect.quoteIdentifier(column.name);
    return column.type === AdminForthDataTypes.JSON && dialect.savesNullAsText?.(column) ? `NULLIF(${name}, 'null')` : name;
  };
  const bind = (value: any, column: AdminForthResourceColumn, role: 'value' | 'text' | 'items') => {
    params.push(value);
    return dialect.placeholder(params.length - 1, column, role);
  };
  const list = (column: AdminForthResourceColumn, values: any[]) => `(${values.map((value) => bind(value, column, 'value')).join(', ')})`;
  const containsAny = (column: AdminForthResourceColumn, items: any[]) =>
    dialect.containsAny(quote(column), items, column, (value) => bind(value, column, 'items'));
  const like = (operator: 'like' | 'ilike') => (column: AdminForthResourceColumn, value: any) => {
    const texts = new Set([String(value), ...(isJsonList(column) ? [insideJson(String(value))] : [])]);
    const conditions = [...texts].map((text) => dialect[operator](
      quote(column),
      () => bind(`%${text.replace(/[\\%_]/g, '\\$&')}%`, column, 'text'),
      () => bind(text, column, 'text'),
      column,
    ));
    return conditions.length > 1 ? `(${conditions.join(' OR ')})` : conditions[0];
  };

  const sql = walkFilter<string>(filter, resource, {
    and: (children) => children.length ? `(${children.join(' AND ')})` : '1=1',
    or: (children) => children.length ? `(${children.join(' OR ')})` : '1=0',
    compare: (column, operator, value) => `${quote(column)} ${SQL_COMPARISON[operator]} ${bind(value, column, 'value')}`,
    compareFields: (column, operator, rightColumn) => {
      const [left, right] = [quote(column), quote(rightColumn)];
      const compared = `${left} ${SQL_COMPARISON[operator]} ${right}`;
      return operator === AdminForthFilterOperators.NE ? `(${compared} OR (${left} IS NULL) <> (${right} IS NULL))` : compared;
    },
    in: (column, values) => column.isArray?.enabled ? containsAny(column, values) : `${quote(column)} IN ${list(column, values)}`,
    nin: (column, values) => column.isArray?.enabled ? `NOT (${containsAny(column, values)})` : `${quote(column)} NOT IN ${list(column, values)}`,
    like: like('like'),
    ilike: like('ilike'),
    isEmpty: (column) => `${quote(column)} IS NULL`,
    isNotEmpty: (column) => `${quote(column)} IS NOT NULL`,
    // the new line ends a comment at the end of the raw SQL
    rawSql: (rawSql) => `(${rawSql}\n)`,
  });
  return { sql, params };
}

const warned = new Set<string>();

function outsideBrackets(sql: string): string {
  const rest = sql.replace(/\([^()]*\)/g, ' ');
  return rest === sql ? sql : outsideBrackets(rest);
}

/**
 * Without `strictFilters`: one warning for each resource, column and kind of filter which finds other records with it. Changes nothing.
 * `normalized` has the filters of the group after `validateAndNormalizeFilters`.
 */
export function warnAboutStrictFilters(group: IAdminForthAndOrFilter, normalized: FilterNode[], resource: AdminForthResource, databaseType?: string) {
  const warn = (text: string, column?: string) => {
    const message = `Filter on resource '${resource.resourceId}'${column ? `, column '${column}'` : ''} will find other records in AdminForth v5, where strictFilters is on by default: ${text}`;
    if (!warned.has(message)) {
      warned.add(message);
      afLogger.warn(message);
    }
  };
  const { EQ, NE, GT, GTE, LTE, IN, NIN, LIKE, ILIKE, AND, IS_EMPTY, IS_NOT_EMPTY } = AdminForthFilterOperators;
  const isMongo = databaseType?.startsWith('mongodb');
  const isAnd = group.operator === AND;
  const filters = group.subFilters as IAdminForthSingleFilter[];
  if (!isAnd && !filters.length) {
    warn('an empty OR group finds nothing. Leave the group out to get all records');
  }
  // NOT_IN next to one of these finds the same records
  const checked = new Set(filters.filter(({ operator }) => operator === (isAnd ? IS_NOT_EMPTY : IS_EMPTY)).map(({ field }) => field));
  filters.forEach(({ field, rightField, operator, value: rawValue, insecureRawSQL }, index) => {
    if (insecureRawSQL && isMongo) {
      warn('insecureRawSQL is an error on MongoDB. Use insecureRawNoSQL');
    } else if (typeof insecureRawSQL === 'string' && isAnd && filters.length > 1 && (databaseType === 'mysql' ? /\bx?or\b|\|\|/i : /\bor\b/i).test(outsideBrackets(insecureRawSQL))) {
      warn('insecureRawSQL is put in brackets, so OR in it can not turn off the filters next to it. Add the brackets yourself: (a OR b)');
    }
    const column = columnOf(resource, field);
    if (!column) {
      if (isMongo && resource.columns.some(({ name }) => name === field)) {
        warn('a filter on a virtual column is an error. Replace it in a beforeDatasourceRequest hook', field);
      }
      return;
    }
    if (rightField != null) {
      if (!(operator in SQL_COMPARISON)) {
        warn(`operator '${operator}' is an error with rightField`, field);
      } else if (isMongo && operator !== NE) {
        warn('rightField finds only records with a value in both columns', field);
      } else if (operator === NE && ['sqlite', 'mysql', 'clickhouse'].includes(databaseType)) {
        warn('NE with rightField finds records with a value in only one of the columns too', field);
      }
      return;
    }
    const isList = column.isArray?.enabled;
    // an empty string is null for most column types after the normalization, a group made of one filter has no value
    const value = !isList && 'value' in normalized[index] ? normalized[index].value : rawValue === '' ? null : rawValue;
    // the connector saves an empty JSON value as the text null
    const hasNullText = column.type === AdminForthDataTypes.JSON
      && ((databaseType === 'mysql' && column._underlineType !== 'json') || (databaseType === 'clickhouse' && column._underlineType?.includes('String') && !column._underlineType.startsWith('Array(')));
    const isNull = (item: any) => item == null || (hasNullText && item === 'null');
    const hasNull = isNull(value) || (Array.isArray(value) && value.some(isNull));
    // discoverFields of ClickHouse does not know NOT NULL
    const canBeNull = !column.primaryKey && !column._notNull && (databaseType !== 'clickhouse' || column._underlineType?.includes('Nullable('));
    // MongoDB splits only IN on a list with a choice of values into parts of the text
    if (isList && (operator === IN || (operator === NIN && !isMongo)) && (!isMongo || column.enum || column.foreignResource)) {
      warn(`IN and NOT_IN compare whole items of a list, 1 and '1' are different items. For a part of an item use Filters.LIKE together with strictFilters`, field);
    }
    if (isList && (operator === EQ || operator === NE) && !hasNull && !Array.isArray(value) && !String(value).startsWith('[') && ['postgres', 'postgresql', 'duckdb'].includes(databaseType)) {
      warn('EQ and NE compare the whole list. For one item of it use Filters.IN and Filters.NOT_IN together with strictFilters', field);
    }
    if (hasNullText && (operator === IS_EMPTY || operator === IS_NOT_EMPTY || (hasNull && (operator === EQ || operator === NE)))) {
      warn('the text null, which is saved for an empty JSON value, counts as a record without a value', field);
    }
    if (databaseType === 'clickhouse' && column.type === AdminForthDataTypes.DECIMAL && (operator === IN || operator === NIN)) {
      warn('IN and NOT_IN compare the numbers of a Decimal column and not their text', field);
    }
    if (operator === NIN && hasNull) {
      warn(`null and '' in the list of NOT_IN are an error. Use Filters.AND(Filters.NOT_IN(...), Filters.IS_NOT_EMPTY('${field}'))`, field);
    } else if (operator === NIN && !isMongo && canBeNull && !checked.has(field)) {
      warn(`NOT_IN finds records without a value too. To leave them out use Filters.AND(Filters.NOT_IN(...), Filters.IS_NOT_EMPTY('${field}'))`, field);
    } else if (operator === IN && hasNull && databaseType === 'clickhouse' && !canBeNull) {
      warn(`null and '' in the list of IN find nothing in a column which is not Nullable. Use insecureRawSQL to find ''`, field);
    } else if (operator === IN && hasNull && !isMongo && canBeNull) {
      warn(`null and '' in the list of IN find records without a value. Leave them out if you do not need these records`, field);
    } else if (hasNull && isMongo && (operator === IN || operator in SQL_COMPARISON) && [AdminForthDataTypes.INTEGER, AdminForthDataTypes.FLOAT].includes(column.type)) {
      warn('null means a record without a value and not 0', field);
    } else if (hasNull && (isMongo || (databaseType === 'clickhouse' && !canBeNull)) && [GT, GTE, LTE].includes(operator)) {
      warn('a comparison with null finds nothing', field);
    } else if (operator === EQ && hasNull && databaseType === 'sqlite' && canBeNull) {
      warn('EQ with null finds records without a value', field);
    }
    if (!isMongo && (operator === LIKE || operator === ILIKE) && isNull(value)) {
      warn('LIKE with null or an empty text finds nothing. Leave the filter out to get all records', field);
    } else if (!isMongo && (operator === LIKE || operator === ILIKE) && rawValue && typeof rawValue === 'string') {
      if (/[\\%_]/.test(rawValue)) {
        warn('%, _ and \\ in LIKE are searched as typed. For a part of the text leave % out, for a pattern use insecureRawSQL', field);
      }
      if (operator === LIKE && ['sqlite', 'mysql'].includes(databaseType) && /\p{L}/u.test(rawValue)) {
        warn('LIKE sees the difference between a and A. Use Filters.ILIKE to ignore it', field);
      }
      if ((normalized[index] as IAdminForthSingleFilter).value != rawValue) {
        warn('LIKE searches the text as typed, also in lists, dates and numbers', field);
      }
    }
  });
}
