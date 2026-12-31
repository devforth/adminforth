---
description: "Guide to defining virtual columns for list, show, filter, edit, and create flows, including raw SQL and raw NoSQL query examples."
---

# Virtual columns

## Virtual column for show and list

Sometimes you need to visualize custom columns which do not exist in database. 
For doing this you can use `virtual` columns.

```ts title='./resources/apartments.ts'

//diff-add
import { AdminForthResourcePages } from 'adminforth';

...
resourceId: 'aparts',
columns: [
  ...
//diff-add
  {
//diff-add
    name: 'Country Flag',
//diff-add
    label: 'Country Flag',
//diff-add
    type: AdminForthDataTypes.STRING,
//diff-add
    virtual: true,
//diff-add
    showIn: {
//diff-add
      [AdminForthResourcePages.edit]: false,
//diff-add
      [AdminForthResourcePages.create]: false,
//diff-add
      [AdminForthResourcePages.filter]: false,
//diff-add
    },
//diff-add
    components: {
//diff-add
      show: '@@/CountryFlag.vue',
//diff-add
      list: '@@/CountryFlag.vue',
//diff-add
    },
//diff-add
  }
  ...
]
```
 
 This field will be displayed in show and list views with custom component `CountryFlag.vue`.

The database does not have a virtual column, so it can not filter by it. This is why the filter is `false` in this example. In SQL databases AdminForth also switches the filter off itself when the resource has no `hooks.list.beforeDatasourceRequest` and the column has no own `filter` component. If you have such a hook, keep `false` here unless the hook replaces the filter, as in [Virtual columns for filtering](#virtual-columns-for-filtering).

:::tip Enriching a virtual column from a hook
If you fill a virtual column from a hook (e.g. [`afterDatasourceResponse`](./04-hooks.md#modify-record-after-it-is-returned-from-database)) instead of a custom component, write the enriched value into a field with **the same name as the virtual column**. This keeps the value addressable by column name everywhere — most importantly, the [Agent plugin](/docs/tutorial/Plugins/agent/) selects records by column name, so a mismatched field name makes it select the (empty) virtual column and miss your enriched data.
:::
 Create file `CountryFlag.vue` in `custom` folder of your project:
 
 ```html title="./custom/CountryFlag.vue"
 <template>
    {{ getFlagEmojiFromIso(record.country) }}
</template>
   
<script setup lang="ts">
  import type { AdminForthResourceColumnCommon, AdminForthResourceCommon, AdminUser } from '@/types/Common';

  const props = defineProps<{
      column: AdminForthResourceColumnCommon;
      record: any;
      meta: any;
      resource: AdminForthResourceCommon;
      adminUser: AdminUser
  }>();
    
   function getFlagEmojiFromIso(iso) {
      return iso?.toUpperCase()?.replace(/./g, (char) => String.fromCodePoint(char.charCodeAt(0) + 127397));
   }
</script>
```

Here is how it looks:

![alt text](<Virtual columns.png>)

## Virtual columns for filtering.

Virtual column can also be used as a shorthand for a complex filtering.
Lets say we want to divide apartments into two types: "base" ones and "luxury" and then allow admins to filter apartments by this category. Condition for being a "luxury" apartment is either having more then 80 sq.m area or costing more then 100k.
One way to do it is to actually add a real column to a table and then fill it every time new apartment is added. A more simple way is to add a virtual column and then use `list.beforeDatasourceRequest` hook to replace filtering on this column with desired one.
For this purpose following changes will be required for apartments config:

```ts title='./resources/apartments.ts'
import { Filters } from "adminforth";
...
resourceId: 'aparts',
...
hooks: {
...
  list: {
    beforeDatasourceRequest: async ({ query }: { query: any }) => {
      let error = "";
      const replaceTypeFilter = (filter: any): any => {
        // requests of the API and of agents can put the filter into AND / OR groups
        if (filter.subFilters) {
          return { ...filter, subFilters: filter.subFilters.map(replaceTypeFilter) };
        }
        if (filter.field !== 'apartment_type') {
          return filter;
        }
        // they can also use other operators, for example "ne" or "in"
        if (filter.operator !== 'eq') {
          error = 'Apartment type can be filtered only with "eq"';
        }

        // replace apartment_type filter with complex one
        if (filter.value === 'luxury') {
          return Filters.OR(Filters.GTE('square_meter', 80), Filters.GTE('price', 100000));
        }

        // filter for "base" apartment as default
        return Filters.AND(Filters.LT('square_meter', 80), Filters.LT('price', 100000));
      };
      query.filters = query.filters.map(replaceTypeFilter);
      return { ok: !error, error };
    },
    ...
  },
...
},
...
columns: [
  ...
  {
    name: "apartment_type",
    virtual: true,
    showIn: { all: false, filter: true }, // hide it from display everywhere, except filter page
    enum: [
      {
        value: 'base',
        label: 'Base',
      },
      {
        value: 'luxury',
        label: 'Luxury'
      },
    ],
    filterOptions: {
      multiselect: false, // allow to only select one category when filtering
    },
  },
  ...
]
```

This way, when admin selects, for example, "Luxury" option for "Apartment Type" filter, it will be replaced with a more complex "or" filter.

### Custom SQL queries with `insecureRawSQL`

Rarely the set of Filters supported by AdminForth is not enough for your needs.
In this case you can use `insecureRawSQL` to write your own part of where clause.

The SQL is passed to the DB as is, nothing in it is escaped. Put a value from a request, like `filter.value`, into the SQL only after you have checked that it is one of the values you know:

```ts title='./resources/apartments.ts'
const knownValues = ['new', 'used'];
...

  beforeDatasourceRequest: async ({ query }: { query: any }) => {
    const filters = query.filters ?? [];
    if (filters.some((f: any) => f.field === 'some_json_b_field' && (f.operator !== 'eq' || !knownValues.includes(f.value)))) {
      return { ok: false, error: 'This filter value is not supported' };
    }
    query.filters = filters.map((filter: any) => {
      if (filter.field === 'some_json_b_field') {
        return {
          // check if some_field inside of some_json_b_field is equal to filter.value
          insecureRawSQL: `some_json_b_field->>'some_field' = '${filter.value}'`,
        }
      }

      return filter;
    });
    return { ok: true, error: "" };
  }
```

This example will allow to search for some nested field in JSONB column, however you can use any SQL query here. Put a condition with `OR` into parentheses, because it is joined with the other filters by `AND`.

The hook above accepts only the operator `eq`. The filter panel sends `eq` for a text filter only when the column has `filterOptions: { substringSearch: false }`, otherwise it sends `ilike`.

If users may search for any text, do not build SQL from it. Run your own query with bound parameters, collect the ids and pass them with `Filters.IN('id', ids)`. When nothing is found, pass `{ insecureRawSQL: '1 = 0' }` instead, because `Filters.IN` does not accept an empty list for number columns.

JSON syntax differs between databases:

- PostgreSQL: `column->>'some_field'`. The result is always text, so cast it before you compare it with a number: `(column->>'age')::int < 18`.
- SQLite: `column->>'some_field'`.
- MySQL: `column->>'$.some_field'`.


### Custom Mongo queries with `insecureRawNoSQL`

For MongoDB data sources, you can inject a raw Mongo filter object via `insecureRawNoSQL`. This is useful when the built-in filters are not enough or you need dot-notation and operators not covered by AdminForth helpers.

Important: The object you provide is sent directly to MongoDB. Validate and sanitize any user inputs to prevent abuse of operators like `$where`, `$regex`, etc.

Example — filter by nested field using dot-notation:

```ts title='./resources/apartments.ts'
...
hooks: {
  list: {
    beforeDatasourceRequest: async ({ query }: { query: any }) => {
      // Add raw Mongo filter: meta.is_active must be true
      query.filters.push({
        insecureRawNoSQL: { 'meta.is_active': true },
      });
      return { ok: true, error: '' };
    },
  },
},
```

The hook gets the request body as `extra.body`. Check the type of a value from it before you use it in the filter, for example `extra.body.is_active === true`.

You can combine it with other AdminForth filters using AND/OR:

```ts
import { Filters } from 'adminforth';

query.filters = [
  Filters.AND(
    { insecureRawNoSQL: { 'meta.is_active': true } },
    Filters.EQ('status', 'active'),
  )
];
```

Notes:
- `insecureRawNoSQL` is Mongo-only. For SQL databases, use `insecureRawSQL`.
- If both `field`/`operator`/`value` and `insecureRawNoSQL` are present in one filter object, validation will fail.
- `insecureRawSQL` is ignored by the Mongo connector. With [strictFilters](../02-glossary.md#strictfilters) it is an error.



## Virtual columns for editing.

Another usecase of `virtual` columns is to add new fields in edit and create view. In the [Getting started](/docs/tutorial/001-gettingStarted.md) we used this feature to add `password` field to the `adminuser` resource. 
Thing is that password itself can't be stored in the database, but instead their hash is stored. 
So we need to add `password` field to the `adminuser` resource and make it `virtual` so it will not be stored in the database.

```ts title="./resources/adminuser.ts"
...
resourceId: 'adminuser',
...
columns: [
  ...
  {
    name: 'password',
    virtual: true,  // field will not be persisted into db
    required: { create: true }, // make required only on create page
    editingNote: { edit: 'Leave empty to keep password unchanged' },
    minLength: 8,
    type: AdminForthDataTypes.STRING,
    showIn: { // to show field only on create and edit pages
      show: false,
      list: false,
      filter: false,
    },
    masked: true, // to show stars in input field
  }
  ...
]
 ```

Now to handle virtual `password` field we use hooks:
 

```ts title="./resources/adminuser.ts"
  hooks: {
    create: {
      beforeSave: async ({ record, adminUser, resource }: { record: any, adminUser: AdminUser, resource: AdminForthResource }) => {
        record.password_hash = await AdminForth.Utils.generatePasswordHash(record.password);
        return { ok: true };
      }
    },
    edit: {
      beforeSave: async ({ updates, adminUser, resource }: { updates: any, adminUser: AdminUser, resource: AdminForthResource }) => {
        if (updates.password) {
          updates.password_hash = await AdminForth.Utils.generatePasswordHash(updates.password);
        }
        return { ok: true }
      },
    },
  },
```

Hook still has access to the virtual field `updates.password`, and we use built-in AdminForth hasher to hash password and write it into
`password_hash` field which exists in database.

After hook is executed, `updates.password` will be removed from the record since it is virtual, so password itself will not be saved to the database.


  