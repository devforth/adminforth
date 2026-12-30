---
description: "Connectors setup for AdminForth with peer dependency installation and datasource configuration."
---

# Connectors

## General logic
The connectors is distributed as a separate package and loaded by AdminForth automatically.
You do not need to instantiate or import the connector manually in your app config.

AdminForth resolves connectors by datasource URL scheme, so when it sees `sqlite://...` it tries to load `@adminforth/connector-sqlite`.

## Setup
### SQLite
```bash
pnpm add @adminforth/connector-sqlite
```

That is enough for connector wiring because connectors are integrated through the peer dependency system.

### Postgres
```bash
pnpm add @adminforth/connector-postgres
```

### MySQL
```bash
pnpm add @adminforth/connector-mysql
```

Options of the [mysql2](https://sidorares.github.io/node-mysql2/docs) pool can be passed as query parameters of the datasource URL, for example `connectionLimit` (10 by default). `timezone` is always `Z`, because the connector stores and reads dates in UTC.

Before AdminForth 2.58.2 (May 2026) `DATETIME` and `TIMESTAMP` values were saved in the local time of the Node.js process. If yours did not run in UTC, dates that it saved before that update are shown shifted by its UTC offset. Correct them once, after a backup:

```sql
-- must return 10:00:00. NULL means that MySQL has no time zone tables, load them first with mysql_tzinfo_to_sql (mariadb-tzinfo-to-sql on MariaDB)
SELECT CONVERT_TZ('2026-01-01 12:00:00', 'Europe/Kyiv', 'UTC');

UPDATE orders
SET created_at = CONVERT_TZ(created_at, 'Europe/Kyiv', 'UTC'),
    updated_at = CONVERT_TZ(updated_at, 'Europe/Kyiv', 'UTC')
WHERE id <= 1500; -- the last record saved before the update
```

Leave out records that were edited after the update, and columns that MySQL fills itself, for example with `DEFAULT CURRENT_TIMESTAMP`. If such a column also has `ON UPDATE CURRENT_TIMESTAMP`, set it to its own value in the same query (`changed_at = changed_at`), otherwise MySQL replaces it with the current time. Use the name of the time zone and not a fixed offset like `+02:00`, which is wrong for a part of the year with summer time.

Each pooled connection keeps at most 100 prepared statements (`maxPreparedStatements`). The connector prepares one statement per distinct SQL text, and every page offset, sort or filter shape of a list is a distinct text. Without a limit they pile up until the MySQL server refuses new ones for every app on it (`max_prepared_stmt_count`, 16382 by default). To change the limit, set it in the URL:

```
mysql://user:password@host:3306/database?maxPreparedStatements=500
```

MySQL 8+ authenticates with `caching_sha2_password`, which over a connection without TLS needs the server's RSA public key. mysql2 fetches it only with `allowPublicKeyRetrieval=true` in the URL and otherwise fails with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`. The connector sets this option itself for `localhost`, `127.0.0.1` and `[::1]`. Connect to a database on another machine over TLS (`%7B%7D` is an encoded `{}`):

```
mysql://user:password@db.example.com:3306/database?ssl=%7B%7D
```

Node.js must trust the certificate of the server. For the one that MySQL creates for itself, copy `ca.pem` from the data directory of MySQL and start the app with `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. For a database on a private network without TLS, such as a service of the same Docker Compose project, allow fetching the key in the URL:

```
mysql://user:password@db:3306/database?allowPublicKeyRetrieval=true
```

Without one of the two the connector logs a warning at start if `caching_sha2_password` is the default of the server: MySQL remembers a login only until a restart or `FLUSH PRIVILEGES`, so the app can work at first and lose the database later. Users with `mysql_native_password` are not affected and can turn the warning off with `allowPublicKeyRetrieval=false`.

### Clickhouse
```bash
pnpm add @adminforth/connector-clickhouse
```

ClickHouse does not keep the values of a primary key unique, so AdminForth does not discover the key. Set `primaryKey: true` on a column with a unique value for each record in every resource, otherwise the app stops on start with an error:

```ts title="./resources/orders.ts"
columns: [
  { name: 'order_id', primaryKey: true },
  { name: 'user_id' },
]
```

### Mongo
```bash
pnpm add @adminforth/connector-mongo
```

MongoDB has no table schema, so AdminForth can not discover the types. Set `type` on every column that is not `virtual`, also when an example in these docs leaves it out.

```ts title="./resources/apartments.ts"
import { AdminForthDataTypes } from 'adminforth';

...
columns: [
  ...
  { name: 'title', type: AdminForthDataTypes.STRING },
  { name: 'price', type: AdminForthDataTypes.FLOAT },
  { name: 'created_at', type: AdminForthDataTypes.DATETIME },
],
```

Without a type the log shows `Type is not defined for column ...`, and with `NODE_ENV=production` the app exits at start.

When MongoDB stores the key of a record as `ObjectId`, AdminForth returns it as text. `Filters` find the record by this text. Turn it back into an `ObjectId` for your own MongoDB queries, for `insecureRawNoSQL` and to save it as a reference in a new record:

```ts
import { ObjectId } from 'mongodb';

const post = await admin.resource('posts').get(Filters.EQ('slug', 'hello'));
await admin.resource('comments').create({ post_id: new ObjectId(String(post._id)), text: 'Hi' });
```

A reference that is already stored as `ObjectId` stays an `ObjectId` when it is edited, in the admin panel and with `update()`.

### DuckDB
```bash
pnpm add @adminforth/connector-duckdb
```

The datasource URL is `duckdb://` and the path of the file, for example `duckdb://./analytics.duckdb`. A file that does not exist is created. DuckDB lets only one process open the file, so run one instance of the app and close other programs that use it. `create-app` does not offer DuckDB, add it as a data source of an existing app.

## How peer dependency loading works

AdminForth keeps connectors optional and attempts to import only the connector that matches your datasource type.

For SQLite this means:

1. You set datasource URL to `sqlite://...`
2. AdminForth attempts to import `@adminforth/connector-sqlite`
3. Connector is used automatically for schema discovery and CRUD operations

No extra connector registration is required in the usual setup.

## Composite primary keys in connectors

Resources can have several columns marked with `primaryKey: true` (see
[Composite primary keys](/docs/tutorial/Customization/compositePrimaryKeys/)). Core encodes values of all such
columns into single `recordId` string and decodes it back for connectors, but connector still has to build
`WHERE` clause over several columns.

Connector declares support with one field and uses `pkValues` argument which base connector passes to it:

```ts
export default class PostgresConnector extends AdminForthBaseConnector implements IAdminForthDataSourceConnector {

  supportsCompositePrimaryKey = true;

  async updateRecordOriginalValues({ resource, recordId, newValues, pkValues }) {
    const pkEntries = Object.entries(pkValues ?? { [this.getPrimaryKey(resource)]: recordId });
    const setClause = Object.keys(newValues).map((col, i) => `"${col}" = $${i + 1}`).join(', ');
    const whereClause = pkEntries
      .map(([col], i) => `"${col}" = $${Object.keys(newValues).length + i + 1}`)
      .join(' AND ');
    await this.client.query(
      `UPDATE ${resource.table} SET ${setClause} WHERE ${whereClause}`,
      [...Object.values(newValues), ...pkEntries.map(([, value]) => value)],
    );
  }

  async deleteRecord({ resource, recordId, pkValues }): Promise<boolean> {
    const pkEntries = Object.entries(pkValues ?? { [this.getPrimaryKey(resource)]: recordId });
    const whereClause = pkEntries.map(([col], i) => `"${col}" = $${i + 1}`).join(' AND ');
    const res = await this.client.query(
      `DELETE FROM ${resource.table} WHERE ${whereClause}`,
      pkEntries.map(([, value]) => value),
    );
    return res.rowCount > 0;
  }
}
```

Notes:

* `pkValues` is a map of primary key column name to value already casted with `setFieldValue`, and it works for
  single primary key resources too, so the same code path serves both cases.
* `recordId` often is text, also for a numeric key. If your data source compares values by type, take the value from
  `this.getPrimaryKeyValues(resource, recordId)`: a number for a numeric key, exact text for a decimal and for an
  integer past 2^53.
* Optional `deleteMany({ resource, recordIds })` should build `OR` of per-record `AND` conditions for composite
  keys, e.g. `WHERE (a = $1 AND b = $2) OR (a = $3 AND b = $4)`. Use `this.getPrimaryKeyValues(resource, recordId)`
  to split each record id.
* `discoverFields` should mark every column of table primary key with `primaryKey: true` (in Postgres these are
  columns of the `PRIMARY KEY` constraint), otherwise users have to set it manually in resource config. Do not mark
  them if the database allows equal keys, like ClickHouse: an edit or a delete would hit other records too.

If connector does not set `supportsCompositePrimaryKey`, AdminForth logs an error on startup when it meets a resource
with composite primary key, but the app starts. Records of such resource can be listed, shown and created, but every
update and delete in the admin panel and the Data API fails with an error, instead of silently changing wrong rows.

## Strict filters in connectors

With [strictFilters](./03-Customization/11-dataApi.md#filter-operators) on the data source AdminForth builds the condition itself, the connector only has the parts which differ between databases. A connector which does not set `supportsStrictFilters` can't be used with this option.

```ts title="./connectors/adminforth-connector-postgres/index.ts"
import { AdminForthBaseConnector, type SqlDialect } from 'adminforth';

const dialect: SqlDialect = {
  placeholder: (index) => `$${index + 1}`,
  quoteIdentifier: (name) => `"${name.replaceAll('"', '""')}"`,
  like: (field, pattern) => `${field}::text LIKE ${pattern()} ESCAPE '\\'`,
  ilike: (field, pattern) => `${field}::text ILIKE ${pattern()} ESCAPE '\\'`,
  // a list column (JSONB here) has at least one of the items
  containsAny: (field, items, column, bind) => `${field} @> ANY (${bind(items.map((item) => JSON.stringify([item])))}::jsonb[])`,
};

export default class PostgresConnector extends AdminForthBaseConnector {
  supportsStrictFilters = true;

  whereClause(filters, resource) {
    if (this.strictFilters) {
      const { sql, params } = this.compileSqlFilter(filters, resource, dialect);
      return { sql: `WHERE ${sql}`, params };
    }
    // the condition for filters without strictFilters
  }
}
```

* Always add the condition, also when the group has no filters: an empty `or` finds nothing.
* `getCount` gets filters which are not checked yet. Call `this.validateAndNormalizeFilters(filters, resource)` there, throw its `error` when `ok` is false and use its `normalizedFilters`.
* For a database without SQL use `this.walkFilter(filters, resource, handlers)`. It calls one handler for each kind of filter: `and`, `or`, `compare`, `compareFields`, `in`, `nin`, `like`, `ilike`, `isEmpty`, `isNotEmpty` and `rawSql` or `rawNoSql`.
* A connector which extends an official one supports the option too, but `getFilterString` and `getFilterParams` are not called with it. Change the condition in `whereClauseAndValues`, on ClickHouse in `whereClause` and on MongoDB in `getFilterQuery`.

`strictFilters` will be on by default in AdminForth v5, so add it to your own connectors before that.

Test the connector on a real database. Create an empty table `filter_contract` first:

```sql
CREATE TABLE filter_contract (
  id INTEGER PRIMARY KEY, name VARCHAR(100), note TEXT, qty INTEGER, price DOUBLE PRECISION,
  active BOOLEAN, created_at TIMESTAMP, tags JSONB, nums JSONB
)
```

```ts
import { runFilterContract } from 'adminforth';

const connector = new PostgresConnector();
await connector.setupClient(process.env.TEST_DATABASE_URL);
assert.deepEqual(await runFilterContract(connector), []);
```
