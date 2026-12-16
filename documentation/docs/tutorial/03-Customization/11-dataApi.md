---
description: "Guide to the AdminForth Data API for querying, creating, updating, and deleting records programmatically, including filters, sorting, aggregations, and raw queries."
---

# Data API

AdminForth Data API is a minimal set of methods to manipulate the data in the database. 
With Data API you can make very basic operations like `get`, `list`, `create`, `update`, `delete`, `count` on the resources.

## Motivation

Since AdminForth has internal DataSource Connectors with unified & secure interface to work with different databases, we decided
why not to expose this interface to you. 

This allows you to make basic operations on the data with AdminForth without using 3rd party ORMs or writing manual SQL queries.

> ☝️ For advanced operations like generating aggregations, joins and other complex queries you should use your own ORM or query builder.

## Usage

Basically you just import `Filters`, `Sorts` from the `adminforth` package and call the awaitable methods on the `admin.resource('adminuser')`.

```ts
import { Filters, Sorts } from 'adminforth';
...

const admin = new AdminForth({
  ...
});

// get the resource object
await admin.resource('adminuser').get(Filters.EQ('id', '1234'));
```

Here we will show you how to use the Data API with simple examples.

## Access levels

Resource data can be reached at three levels, and the difference is who asked for
the operation.

```ts
const users = admin.resource('adminuser');

// a user asked for this
await users.asUser(adminUser, { meta }).create(record);

// the system writes on its own, but hooks still have to run
await users.asSystem({ adminUser }).create(record);

// plain data access the user did not ask for
await users.create(record);
```

`asUser()` is the level for anything that came from a request. It enforces the
resource ACL, applies the column access rules (`backendOnly`, `editReadonly`,
`showIn` and its `allowModifyWhenNotShowIn*` escapes), strips
columns the user may not read out of results, and runs the resource lifecycle
hooks — including the row-scoping `beforeDatasourceRequest` hooks that express
multi-tenancy. Use it in plugin endpoints: you do not have to remember the
individual checks, and you cannot forget one.

`asSystem()` is the level for writes no user asked for, which still have to run
the resource lifecycle: validation, save hooks and the `onDelete` strategy. It
skips the ACL, the column access rules and the row scope. A typical case is an
audit log entry written after a user changed a record. `adminUser` is optional;
when it is set, hooks receive it as the user the write is done on behalf of.
It has only `create`, `update` and `delete`: read hooks scope and shape data for
a user, so a system read is a plain read with the bare methods.

The bare methods are plain data access for internal bookkeeping: no permission
checks, no column access rules, no hooks. Writes are still normalized; the
connector remains responsible for its own constraints.

`admin.createResourceRecord`, `admin.updateResourceRecord` and
`admin.deleteResourceRecord` are the older entry points which this API replaces.
They still work and still run hooks, but they are deprecated: move calls to
`asUser()` when a user asked for the operation, to `asSystem()` when hooks have
to run without permission checks, and to the bare methods when nothing did.

`asSystem({ adminUser }).delete()` also applies the `onDelete` strategy of child
resources, which `admin.deleteResourceRecord` did not.

A denied or failed operation is always visible. `get`, `list`, `count`,
`aggregate` and `delete` throw, since their return value carries no room for an
error; `create` and `update` resolve to `{ ok: false, error }`. `delete` returns
`false` when the record simply did not exist:

```ts
const { ok, error } = await users.asUser(adminUser, { meta }).update(id, updates);

try {
  const deleted = await users.asUser(adminUser, { meta }).delete('1234');
  // deleted === false means there was no such record
} catch (e) {
  // ACL denial, cascade failure, or a hook rejection
}
```

When the caller has already loaded the record, pass it so it is not loaded
again. Permission callbacks and save hooks receive it; `asUser()` still checks
the row scope against the current data before mutating it:

```ts
await users.asUser(adminUser, { meta, oldRecord }).update(recordId, updates);
await users.asUser(adminUser, { meta, record }).delete(recordId);
await users.asSystem({ adminUser, oldRecord }).update(recordId, updates);
```


## Get one item from database


Signature:

```ts
.get(
  filters: <AdminForthFilterObject>,
): Promise<any>
```

Get item by ID:

```ts
const user = await admin.resource('adminuser').get(
  [Filters.EQ('id', '1234')]
);
```

Check School with name 'Hawkins Elementary' exits in DB

```ts
const schoolExists = !!(await admin.resource('schools').get(
  [Filters.EQ('name', 'Hawkins Elementary')]
));
```


Get user with name 'John' and role not 'SuperAdmin'

```ts
const user = await admin.resource('adminuser').get(
  Filters.EQ('name', 'John'), 
  Filters.NEQ('role', 'SuperAdmin')
);
```

## Get list of items from database


Signature:

```ts
.list(
  filters: <AdminForthFilterObject>,
  limit: number | null
  offset: number | null
  sort: []
): Promise<any[]>
```

Get 15 latest users which role is not Admin:

```ts
const users = await admin.resource('adminuser').list(
  [Filters.NEQ('role', 'Admin')], 15, 0, Sorts.DESC('createdAt')
);
```

Get 10 oldest users (with highest age):

```ts
const users = await admin.resource('adminuser').list([], 10, 0, Sorts.ASC('age'));
```

Get next page of oldest users:

```ts
const users = await admin.resource('adminuser').list([], 10, 10, Sorts.ASC('age'));
```

Get 10 schools, sort by rating first, then oldest by founded year:

```ts
const schools = await admin.resource('schools').list(
  [], 10, 0, [Sorts.DESC('rating'), Sorts.ASC('foundedYear')]
);
```

Get all users that have gmail address AND the ones created not in 2024

```ts
const users = await admin.resource('adminuser').list(
  Filters.AND(
    Filters.LIKE('email', '@gmail.com'),
    Filters.OR(
      Filters.LT('createdAt', '2024-01-01T00:00:00.000Z'),
      Filters.GTE('createdAt', '2025-01-01T00:00:00.000Z'),
    ),
  )
);
```

## Filter operator contract

What each filter operator means. Connectors which declare the filter contract (`filterCapabilities.contract: 1`, see
[custom connectors](../10-Advanced/02-working-without-direct-database-connection.md#filters-and-the-filter-contract)) follow it exactly and are tested against it.

| Operator | Helper | Meaning |
|---|---|---|
| `eq` | `Filters.EQ(field, value)` | With `null`: the field is NULL (or missing). Otherwise equal; case and accents follow the database collation. `''` on a STRING column is compared literally, it is not NULL, and a number on a STRING or TEXT column is compared as text. |
| `ne` | `Filters.NEQ(field, value)` | With `null`: the field is not NULL. Otherwise not equal **or NULL**: NULL rows are included. |
| `gt`, `gte`, `lt`, `lte` | `Filters.GT(field, value)`, ... | Ordinary comparison; strings are ordered by the database collation. NULL rows never match, a `null` value matches nothing. |
| `in` | `Filters.IN(field, values)` | Equal to one of the values. `null` in the list also matches NULL rows. An empty list matches nothing. |
| `nin` | `Filters.NOT_IN(field, values)` | Equal to none of the values. NULL rows are included unless the list contains `null`. An empty list matches every row. |
| `like` | `Filters.LIKE(field, value)` | Contains the value as a literal substring: `%`, `_` and `\` are not wildcards, so pass the plain text. Case follows the database collation. A `null` value is an error. |
| `ilike` | `Filters.ILIKE(field, value)` | Contains the value as a literal substring, ignoring case. `%`, `_` and `\` are not wildcards, as in `like`. Case folding of non-ASCII letters needs a Unicode-aware database locale (for PostgreSQL, not `C`). A `null` value is an error. |
| `isEmpty`, `isNotEmpty` | `Filters.IS_EMPTY(field)`, `Filters.IS_NOT_EMPTY(field)` | The field is NULL (or missing), or it is not. `''` and `[]` are not empty. |
| `and`, `or` | `Filters.AND(...)`, `Filters.OR(...)` | Nested groups keep their grouping (they are parenthesised in SQL). An empty `and` matches every row, an empty `or` matches none. |

- **Field-to-field comparison**: pass `rightField` instead of `value`, for example `Filters.GT_FIELD('updatedAt', 'createdAt')`
  or `{ field: 'billingCity', operator: AdminForthFilterOperators.NE, rightField: 'shippingCity' }`. Only `eq`, `ne`, `gt`, `gte`, `lt`
  and `lte` take it. `eq` needs both values equal and not NULL. `ne` matches when the values differ, where one NULL and the other not counts as
  different (`IS DISTINCT FROM`), and two NULLs do not. The other comparisons never match NULL.
- **`like` and `ilike`** are defined for STRING and TEXT columns only. On other column types the result depends on the database.
- **Scope filters in hooks**: `ne`, `nin` and `in` with `null` include NULL rows. A row-level scope such as
  `Filters.IN('tenantId', [adminUser.dbUser.tenantId])` also matches rows without a tenant when the user's `tenantId` is `null`, and
  `Filters.NOT_IN('status', ['hidden'])` keeps rows whose `status` is NULL. Check for `null` before building such a filter, or add `Filters.IS_NOT_EMPTY`.
- **Array columns** ([`isArray`](./13-standardPagesTuning.md#filling-an-array-of-values)): `in` matches records whose array contains any of the values (whole items,
  not substrings), `nin` matches records whose array contains none of them, NULL arrays included.
- **Columns the data source does not have**: a filter on a [virtual column](./03-virtualColumns.md) must be replaced in a
  `beforeDatasourceRequest` hook. A contract connector rejects it with an error which names the column.
- A connector which declares its filter capabilities rejects with an error the field operators and filter kinds it does not support,
  for example `insecureRawSQL` on a NoSQL database. `and` and `or` groups work on every connector.

Connectors which do not declare the contract can differ in edge cases: `nin` may drop NULL rows, `like` may treat `%` and `_` as wildcards,
`eq ''` on a string column may match NULL rows, and a connector without SQL may ignore `insecureRawSQL`. On connectors which declare no
filter capabilities at all, `in` on an array column with `enum` or `foreignResource` is a substring match of the stored value.

Some checks apply to every connector, with or without the contract. Core rejects with an error a filter node which has `subFilters`
together with `field`, `insecureRawSQL` or `insecureRawNoSQL` (such `subFilters` used to be ignored), `subFilters` which is not an array,
a `field` or `rightField` which is not a string, a `rightField` which is not a column of the resource, and a filter node with a
`__proto__` key. `count()` validates its filters the same way before the connector runs them.

## Using a raw SQL in queries.

Rarely you might want to add condition for some exotic SQL but still want to keep the rest of API.
Technically it happened that AdminForth allows you to do this also

```js
const minUgcAge = 18;
const usersWithNoUgcAccess = await admin.resource('adminuser').list(
  [
    Filters.NEQ('role', 'Admin'), 
    {
       insecureRawSQL: `(user_meta->>'age') < ${sqlstring.escape(minUgcAge)}`
    }

  ], 15, 0, Sorts.DESC('createdAt')
);
```
With a connector which follows the [filter contract](#filter-operator-contract) this produces the next SQL query
(values are sent as query parameters, they are inlined here for reading):

```
SELECT *
FROM "adminuser"
WHERE ("role" <> 'Admin' OR "role" IS NULL)
  AND ((user_meta->>'age') < 18)
ORDER BY "createdAt" DESC
LIMIT 15 OFFSET 0;
```

Finds users with age less then 18 from meta field which should be a JSONB field in Postgress.
The raw fragment is put in parentheses, so an `OR` inside it can't widen the other conditions.
Connectors without SQL reject `insecureRawSQL` with an error once they declare their filter capabilities.

## Create a new item in database

Signature:

```ts
.create({
  <resource fields>
}): Promise<any>
```

Returns value representing created item with all fields, including fields which were populated with `fillOnCreate`.

Create a new school:

```ts
await admin.resource('schools').create({
  name: 'Hawkins Elementary',
  rating: 5,
  foundedYear: 1950,
});
```

## Count items in database

Signature:

```ts
.count(
  filters: <AdminForthFilterObject>,
): Promise<any>
```

Returns number of items in database which match the filters.

Count number of schools with rating above 4:

```ts
const schoolsCount = await admin.resource('schools').count(Filters.GT('rating', 4));
```

Create data for daily report with number of users signed up daily for last 7 days:

Note: while this is not the most efficient way to do this, it's a good example of how you can use `count` method to get the data for the report.
Plus it still should be fast enough while you have index on `createdAt` field.

```ts
const dailyReports = await Promise.all(
  Array.from({ length: 7 }, (_, i) => {
    const dateStart = new Date();
    dateStart.setDate(dateStart.getDate() - i);
    dateStart.setHours(0, 0, 0, 0);
    const dateEnd = new Date(dateStart);
    dateEnd.setDate(dateEnd.getDate() + 1);

    return admin.resource('adminuser').count(
      [Filters.GTE('createdAt', dateStart.toISOString()), Filters.LT('createdAt', dateEnd.toISOString())]
    );
  })
);
```

## Update item in database

Signature:

```ts
.update(
  primaryKey: string, // value of field marked as primaryKey in resource configuration
  {
    <resource fields which you want to update>
  }
): Promise<any>
```

Update school rating to 4.8

```ts
await admin.resource('schools').update('1234', { rating: 4.8 });
```

## Delete item from database

Signature:

```ts
.delete(
  primaryKey: string, // value of field marked as primaryKey in resource configuration
): Promise<boolean>
```

Delete school with ID '1234'

```ts
await admin.resource('schools').delete('1234');
```


## Performance considerations

Remember that AdminForth never creates an indexes on the database, so it is your responsibility to create them whether you need to speed up
the queries created from this Data API or to make AdminForth UI faster.

On low data volumes you will not notice the difference in performance with or without indexes, but on high data volumes it might be very and  very crucial.

Golden rule: create one index per query you are going to use often or where you see the performance issues.

For example if you have two queries:

```ts
const users = await admin.resource('adminuser').list(
  [Filters.NEQ('role', 'Admin')], 15, 0, Sorts.DESC('createdAt')
);
const users = await admin.resource('adminuser').list(
  [Filters.EQ('name', 'John'), Filters.NEQ('role', 'SuperAdmin')]
);
```
You have to create two different indexes:

```sql
CREATE INDEX idx_users_role ON users(role, createdAt);
CREATE INDEX idx_users_name_role ON users(name, role);
```

Create INDEX is just for example, you have to use your migrator / ORM to create indexes in your database.

First one covers performance for the first query, second one for the second query. 
If you did not understand how indexes are created: **get sorted tuple of all fields in filters + all fields in sort,
in order they appear in filters and sort**.

## Get aggregated data from database
The aggregate method allows you to compute statistical summaries over database records instead of returning raw rows. It is useful for building analytics, dashboards, charts, and reporting endpoints.

You can combine:
- filters (to narrow down dataset)
- aggregates (to compute metrics like count, average, sum, median)
- grouping (to split results by field or time periods)
This lets you answer questions like:
- How many apartments are listed per day?
- What is the average price per country?
- What is the total revenue per category?

### Available aggregates
- Aggregates.count()
- Aggregates.countDistinct(field)
- Aggregates.avg(field)
- Aggregates.sum(field)
- Aggregates.min(field)
- Aggregates.max(field)
- Aggregates.median(field)

### Available grouping
- GroupBy.Field(field, as?)
- GroupBy.DateTrunc(field, unit, timezone?, as?)

You can pass either one grouping rule or an array of grouping rules.
When you use a single grouping rule, the grouping value is returned in `group`.
When you use several grouping rules, the values are returned in `group1`, `group2`, etc.

To use explicit response keys that differ from source field names, pass the optional `as` argument to the grouping constructor.
For example, if you want the country group to be returned as `country_name` instead of `country`, pass it as the second `Field` argument.
For `DateTrunc`, pass the explicit response key as the fourth argument:

```ts
GroupBy.Field('country', 'country_name')
GroupBy.DateTrunc('created_at', 'month', 'Europe/Kyiv', 'month_name')
```

Example:
```ts
GroupBy.DateTrunc('created_at', 'month', 'Europe/Kyiv')
```

### Response format
Without grouping, each row contains only requested aggregate aliases:

```ts
[
  {
    count: number | string,
    avgPrice?: number | null,
    sum?: number | null,
    medianPrice?: number | null,
  }
]
```

With one grouping rule:

```ts
[
  {
    group: string,
    count?: number | string,
    avgPrice?: number | null,
    sum?: number | null,
    medianPrice?: number | null,
  }
]
```

With several grouping rules:

```ts
[
  {
    group1: string,
    group2: string,
    count: number | string,
    avgPrice?: number | null,
  }
]
```

With explicit grouping aliases:

```ts
[
  {
    country_name: string,
    month_name: string,
    count: number | string,
    uniqueOwners?: number | string,
    minPrice?: number | null,
    maxPrice?: number | null,
    avgPrice?: number | null,
  }
]
```

### Get daily apartment stats (count, avg, sum, median) for listed apartments
```ts
const rows = await admin.resource('apartments').aggregate(
  Filters.EQ('listed', true),
  {
    count: Aggregates.count(),
    avgPrice: Aggregates.avg('price'),
    sum: Aggregates.sum('price'),
    medianPrice: Aggregates.median('price'),
  },
  GroupBy.DateTrunc('created_at', 'day', 'Europe/Kyiv'),
);
```

What’s happening here:
- Filters.EQ('listed', true)
→ only apartments that are listed (listed = true)
- aggregates:
count() → number of records in each group
avg('price') → average price
sum('price') → total price
median('price') → median price
- GroupBy.DateTrunc('created_at', 'day', 'Europe/Kyiv')
→ groups data by day (with timezone applied)

### Get apartment stats grouped by country
```ts
const rows = await admin.resource('apartments').aggregate(
  [],
  {
    count: Aggregates.count(),
    avgPrice: Aggregates.avg('price'),
    sum: Aggregates.sum('price'),
    medianPrice: Aggregates.median('price'),
  },
  GroupBy.Field('country'),
);
```

What is happening here:
- [] → no filters (all records)
- GroupBy.Field('country')
→ grouping by country
- same aggregates (count, avg, sum, median)

### Get apartment stats grouped by country and month
```ts
const rows = await admin.resource('apartments').aggregate(
  [],
  {
    count: Aggregates.count(),
    uniqueOwners: Aggregates.countDistinct('owner_id'),
    minPrice: Aggregates.min('price'),
    maxPrice: Aggregates.max('price'),
    avgPrice: Aggregates.avg('price'),
  },
  [
    GroupBy.Field('country', 'country_name'),
    GroupBy.DateTrunc('created_at', 'month', 'Europe/Kyiv', 'month_name'),
  ],
);
```

What is happening here:
- [] → no filters (all records)
- GroupBy.Field('country', 'country_name')
→ groups by the `country` field and returns the value in the `country_name` key
- GroupBy.DateTrunc('created_at', 'month', 'Europe/Kyiv', 'month_name')
→ groups by month and returns the value in the `month_name` key
- countDistinct('owner_id') → number of unique owners in each group
- min('price') and max('price') → price range in each group
- the result has one row per country and month combination
