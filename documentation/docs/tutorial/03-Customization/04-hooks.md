---
description: "Guide to AdminForth lifecycle hooks for list, show, create, edit, and delete flows, including request interception, response shaping, and save-time side effects."
image: "/ogs/hooks.png"  # Path to the OG image
---



# Hooks

Hooks are used to:

- modify the data before it is saved to the database on create or update
- execute something after data were saved or deleted
- change the query before fetching items from the database
- modify the fetched data before it is displayed in the list and show
- prevent the request to db depending on some condition (Better use [allowedActions](./05-limitingAccess.md) for this)

Every hook is executed when AdminForth frontend (Vue SPA) makes some internal API HTTP request to the backend. Every hook function is always executed only on backend side (Node.js) from the HTTP request handler and allows you to perform some actions before or after the actual request to datasource (database) is made. This is most flexible way to control flow and extend it with custom logic.


Every hook must return one of two objects:
1) If everything is fine and request flow should be continued hook should return `{ ok: true }`
2) If for some reason you need to interrupt request flow in hook you should return `{ ok: false, error: 'some error message for user' }`. This is
handy for access-related tasks, though most of such tasks should be solved with [allowedActions](./05-limitingAccess.md) and not hooks.

Every hook is array of async functions, so you can have multiple hooks for one event. 
For simplicity of course you can specify hook as scalar async function and not as array, but internally it will be anyway converted to array with single element just after app start. Plugins can push new own hooks in front of yours (using `unshift`) or after yours (using `push`). For example audit log plugin adds hooks for registration of all changes in the database.

Here we will consider possible flows one by one


### Performance notice

Every hook function is async, so you can use `await` inside it to perform some async operations like fetching data from another service or database, but please remember that while hook will not finish its execution, the request flow will be waiting for it. So every delay awaited in hook will delay the whole request. That is why we encourage you to use parallel async operations in hooks (like Promise.all) to make them faster. 

If multiple hooks are defined (e.g. plugin might add own hook to `list.beforeDatasourceRequest` after you will already add one in your config), then hooks will be executed one by one, and can't be parallelized. This ensures that different hooks will not interfere with each other, but also means that if you have bootleneck in one hook, all other hooks will wait for it and whole request will be slower. 


## Initial data for edit page flow

When user opens edit page, AdminForth makes a request to the backend to get the initial data for the form.

![Initial data for edit page flow](get_resource_data.png)

Practically you can use `show.afterDatasourceResponse` to modify or add some data before it is displayed on the edit page. In other words, at this stage you can enrich the data with some additional metadata which might be handy on edit page for custom Vue fields.

For example [upload plugin](/docs/tutorial/Plugins/upload/) uses this hook to generate signed preview URL so user can see existing uploaded file preview in form, and at the same time database stores only original file path which might be not accessible without presigned URL.

## Saving data on edit page

When user clicks the "Save" button on edit page, AdminForth makes a request to the backend to save the data.

![Saving data on edit page](image-27.png)

Practically you can use `hooks.edit.beforeSave` hook to modify the data or populate new fields before it is saved to the database.

> 👆 Note: according to diagram you should understand that interrupting flow from `hooks.edit.afterSave` does not prevent data modification in DB

## Saving data on create page

When user clicks the "Save" button from create page, AdminForth makes a request to the backend to create new record.

![Saving data on create page](image-26.png)

### Example: modify the created object before it is saved to the database

Let's add reference to `adminUser` when user creates a new apartment:

```ts title='./resources/apartments.ts'
// diff-add
import type { AdminUser } from  'adminforth';

{
  ...
  resourceId: 'aparts',
  columns: [
    ...
    {
      name: 'realtor_id',
      ...
//diff-add
      showIn: { // don't even show this field in create
//diff-add
        create: false,
//diff-add
        filter: false,
//diff-add
      },
      ...
    },
    ...
  ],
  ...
//diff-add
  hooks: {
//diff-add
    create: {
//diff-add
      beforeSave: async ({ adminUser, record }: { adminUser: AdminUser, record: any }) => {
//diff-add
        record.realtor_id = adminUser.dbUser.id;
//diff-add
        return { ok: true };
//diff-add
      }
//diff-add
    }
//diff-add
  }
}
```

In this way user who creates the apartment will be assigned as a realtor. Also user can't set other realtor then himself, even if he will make request using curl/devtools because hook will override the value.

## List page flow

When user opens the list page, AdminForth makes a request to the backend to get the list of items.

![List page flow](image-31.png)

### Example: limit access in list to user-related records

For example we can prevent the user to see Apartments created by other users. Superadmin user still can see all:

```ts title='./resources/apartments.ts'
{
  ...
  hooks: {
    list: {
      beforeDatasourceRequest: async ({
        query, adminUser, resource,
      }: {
        query: any; adminUser: AdminUser; resource: AdminForthResource;
      }) => {
        if (adminUser.dbUser.role === "superadmin") {
          return { ok: true };
        }

        // this function will skip existing realtor_id filter if it supplied already from UI or previous hook, and will add new one for realtor_id
        query.filtersTools.replaceOrAddTopFilter(Filters.EQ('realtor_id', adminUser.dbUser.id))
       
        return { ok: true };
      },
    },
  },
}
```

This hook will prevent the user to see Apartments created by other users in list, however if user will be able to discover
the apartment id, he will be able to use show page to see the apartment details, that is why separate limiting for show page is required as well. Below we will discover how to limit access to show page.

### Modify record after it is returned from database

You can also change resource data after it was loaded.

For example, you can change the way columns value is displayed by changing the value itself:

```ts title='./resources/apartments.ts'
{
  ...
  hooks: {
    list: {
//diff-add
      afterDatasourceResponse: async ({ response }: { response: any }) => {
//diff-add
        response.forEach((r: any) => {
//diff-add
          r.price = `$${r.price}`;
//diff-add
        });
//diff-add
        return { ok: true, error: "" };
//diff-add
      },
    },
  },
}
```

Also you can use this hook to enrich the returned records list with some additional data fields which might be handy for custom Vue components defined in `components.list` or `components.show` for this resource. For example you can use [key-value adapter](/docs/tutorial/Adapters/key-value-adapters/) to get some global configuration values and add them to each record in the list:

```ts title='./resources/apartments.ts'

{
  ...
  hooks: {
    list: {
//diff-add
      afterDatasourceResponse: async ({ response }: { response: any }) => {
//diff-add
        const taxRate = Number(await kvAdapter.get('taxRate') ?? 0);
//diff-add
        response.forEach((r: any) => {
          r.priceWithTax = r.price * (1 + taxRate);
        });
        return { ok: true, error: "" };
      },
    },
  },
}
```

:::tip Name enriched fields after the virtual column
When you enrich records with extra fields for display, declare a matching [virtual column](./03-virtualColumns.md) and use **the same name** for the field you add in the hook (e.g. add a `priceWithTax` virtual column and write `r.priceWithTax` in the hook). 

Reusing the same name keeps the enriched value tied to a column the rest of AdminForth knows about. In particular, the [Agent plugin](/docs/tutorial/Plugins/agent/) selects records by column name when answering questions — if the hook writes to a different field than the virtual column, the agent selects the (empty) virtual column and never sees your enriched value.
:::

### Aggregations

The `aggregate` API, which agents and [MCP clients](/docs/tutorial/Plugins/mcp/) use for counts, sums and other statistics, reads the same records as the list, so it runs the same `list.beforeDatasourceRequest` and `list.afterDatasourceResponse` hooks. Filters added in `list.beforeDatasourceRequest`, like the `realtor_id` filter above, limit aggregations too, so a user can't count or sum records the list hides from them.

`list.afterDatasourceResponse` gets aggregation rows in `response` instead of records, for example `[{ group: 'Kyiv', total: 12 }]`. If your hook changes record fields, skip aggregation requests, they are the only ones with `query.aggregations`:

```ts title='./resources/apartments.ts'
{
  ...
  hooks: {
    list: {
      afterDatasourceResponse: async ({ query, response }: { query: any, response: any }) => {
//diff-add
        if (query.aggregations) {
//diff-add
          return { ok: true };
//diff-add
        }
        response.forEach((r: any) => {
          r.price = `$${r.price}`;
        });
        return { ok: true };
      },
    },
  },
}
```

### Range filters

For resources with `allowMinMaxQuery` columns, the list page also requests each column's min and max to build range sliders in the filter panel. That request runs `list.beforeDatasourceRequest` and then `list.afterDatasourceResponse` (with an empty `response`). The hook gets `query.source` set to `'list'` and empty `query.filters` and `query.sort`: filters the user picked in the UI are ignored. Filters your hook adds, like the `realtor_id` filter above, limit the range, so a user can't see the extremes of records the list hides from them. If either hook returns an error, the request returns that error and the filter shows plain From/To inputs without a slider. Resources without `allowMinMaxQuery` columns don't run these hooks for this request. Only filters added in `list.beforeDatasourceRequest` narrow the range: rows an `afterDatasourceResponse` hook drops from `response` still count, so add row scope as filters.

### Dropdown list of foreignResource

By default if there is `foreignResource` like we use for demo on `realtor_id` column, the filter will suggest a
select dropdown with list of all Realtors. 

This might bring us a leak where explorer will get id's of other users in the system which might be not desired 

Let's limit it:

```ts title='./resources/apartments.ts'
{
  ...

  foreignResource: { 
    
    ...

    hooks: {
      dropdownList: {
        beforeDatasourceRequest: async ({ adminUser, query }: { adminUser: AdminUser, query: any }) => {
          if (adminUser.dbUser.role !== "superadmin") {
            query.filtersTools.replaceOrAddTopFilter(Filters.EQ("id", adminUser.dbUser.id));
          };
          return {
            "ok": true,
          };
        }
      },
    },
  }
}
```

> ☝️☝️☝️ This hooks should be written only inside column. If you'll add it in resource hooks - it won't work

In our case we limit the dropdown list to show only the current user, however you can use same sample to list only objects who are related to the current user in case if you will have relation configurations which require to show related objects which belongs to the current user.

Flow diagram for dropdown list:

![Flow diagram for dropdown list](image-30.png)

## Show page flow

When user opens the show page, AdminForth makes a request to the backend to get the item. This request ia absolutely the same as one for edit initial data, because naturally for most of cases data for show page are the same as initial data for edit page.

However if you still need to distinguish between these two cases you can use `query.source` parameter in hook (we do not mentioned it in diagram for simplicity and rare demand).

Here is show request flow:

![Here is show request](image-29.png)


### Example show limiting:

```ts title='./resources/apartments.ts'
{
  ...
  hooks: {
    show: {
      afterDatasourceResponse: async ({
        adminUser, response,
      }: {
        adminUser: AdminUser; response: any;
      }) => {
        if (adminUser.dbUser.role === "superadmin") {
          return { ok: true, response };
        }
        const realtor = response[0]?.realtor_id; // null when the apartment has no realtor
        if ((realtor?.pk ?? realtor) !== adminUser.dbUser.id) {
          return { ok: false, error: "You are not allowed to see this record" };
        }
        return { ok: true, response };
      }
    }
  }
}
```

> 👆 Please note that `realtor_id` has `foreignResource` in its column options, so the panel gets an object `{ pk, label }` here.
> In `adminforth.resource('aparts').asUser(adminUser).get(...)` the same field is a plain id, that is why the hook handles both.

Important notice: Using hook to filter out list of items for list page or list of items for dropdown makes a lot of sense because gives ability to change filter of database request. However using hook for show page is not reasonable:

First of all it semantically better aligns with using `allowedActions` interface. For this particular case you must use [allowedActions.show](./05-limitingAccess.md#disable-showing-the-resource-based-on-owner)

Secondly limiting access from this hook will not prevent executing other hooks (e.g. `beforeDatasourceRequest`), when allowedActions check
always performed before any hooks and any database requests. 

## All hooks

Check all hooks in the [API reference](/docs/api/Back/interfaces/AdminForthResource).
