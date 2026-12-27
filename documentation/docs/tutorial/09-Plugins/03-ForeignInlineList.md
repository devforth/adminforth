---
title: Foreign Inline List
description: "Guide to the Foreign Inline List plugin, which embeds related resource lists inside a show page with filters, foreign-key setup, and cascade-delete options."
slug: /tutorial/Plugins/foreign-inline-list
---

Foreign inline list plugin allows to display a list (table) of items from a foreign table in the show view.

## Usage


Import plugin:

```bash
pnpm add @adminforth/foreign-inline-list --save
```

```ts title="./resources/adminuser.ts"
import ForeignInlineListPlugin from '@adminforth/foreign-inline-list';
import { AdminForthResource, AdminForthResourceColumn } from 'adminforth';
```


In [Getting Started](<../001-gettingStarted.md>) we created a `'aparts'` resource which has a field `'realtor_id'`.
This field refers to record from `'adminuser'` resource. To remind you, we configured this relation using `foreignResource` setting in the column configuration:

```typescript title="./resources/apartments.ts"
// 
export default {
  resourceId: 'aparts',
  ...
  columns: [
    ...
    {
      name: 'realtor_id',
      foreignResource: {
        resourceId: 'adminuser',  // this means that aparts.realtor_id refers to primary key of 'adminuser' resource
                              // this is Many-To-One relatin: many aparts can refer to one user
      }
    }
  ],
}
```

This means that we can display a list of apartments in the user's show view.

Add to your `'adminuser'` resource configuration the plugin instance:


```ts title="./resources/adminuser.ts"
{ 
    ...
    resourceId: 'adminuser',
    ...
//diff-add
    plugins: [
//diff-add
      new ForeignInlineListPlugin({
//diff-add
        foreignResourceId: 'aparts',
//diff-add
        modifyTableResourceConfig: (resourceConfig: AdminForthResource) => {
//diff-add
          // hide column 'square_meter' from both 'list' and 'filter'
//diff-add
          Object.assign(resourceConfig.columns.find((c: AdminForthResourceColumn) => c.name === 'square_meter')!.showIn!, { list: false, filter: false });
//diff-add
          resourceConfig.options!.listPageSize = 1;
//diff-add
          // feel free to console.log and edit resourceConfig as you need
//diff-add
        },
//diff-add
      }),
//diff-add
    ],
}
```

You can use the `modifyTableResourceConfig` callback to modify which columns to show in the list and filter of the foreign table.

![alt text](ForeignInlineList.png)

> 👆 To make plugin work, the specified resource (defined with `foreignResourceId`) should have one (and only one) column that refers to the current resource on which you add a plugin.
> In our case we add plugin to `adminuser` resource, so the `aparts` resource should have one column with `foreignResource.resourceId` equal to `adminuser` resourceId.

## Place the table in a field group

By default the table is shown after the other fields of the show page. If the resource has [field groups](<../03-Customization/13-standardPagesTuning.md#fields-grouping>), set `placeInGroup` to show the table in one of them:

```ts title="./resources/adminuser.ts"
{
    ...
    resourceId: 'adminuser',
    options: {
      showFieldGroups: [
        { groupName: 'Account', columns: ['email', 'role'] },
        { groupName: 'Work', columns: ['created_at'] },
      ],
    },
    plugins: [
      new ForeignInlineListPlugin({
        foreignResourceId: 'aparts',
//diff-add
        placeInGroup: {
//diff-add
          name: 'Work',
//diff-add
          position: 1,
//diff-add
        },
      }),
    ],
}
```

- `name` is the `groupName` of the group.
- `position` is the place of the table among the `columns` of the group. `0` puts it first. The number of columns in the group (here `1`) puts it last.

## Default filters

If you need to add default filters for the foreign resource based on your current record (for example show apartment only from Italy, when user have country Italy), you can use defaultFilters callback:
>👆 This example won't work until you'll add counrty field in your adminuser resource and it's only for demonstrating concept of callback

```ts title="./resources/adminuser.ts"

  ...

  new ForeignInlineListPlugin({

    ...
      //diff-add
      defaultFilters: (record: any) => {
        //diff-add
        return [
          //diff-add
          {
            //diff-add
            field: "country",
            //diff-add
            operator: AdminForthFilterOperators.EQ,
            //diff-add
            value: record.country,
            //diff-add
          }
          //diff-add
        ]
        //diff-add
      }

    ...

  })

  ...

```

>👆It also makes sense to modify the table resource and hide the country field from filters, because this value is hardcoded and equals the country from the record:  


```ts title="./resources/adminuser.ts"

  ...

  new ForeignInlineListPlugin({

    ...

    //diff-add
    modifyTableResourceConfig: (resourceConfig: AdminForthResource) => {
      //diff-add
      const column = resourceConfig.columns.find((c: AdminForthResourceColumn) => c.name === 'country')!.showIn = {
        //diff-add
        list: true,
        //diff-add
        show: true,
        //diff-add
        edit: true,
        //diff-add
        create: true,
        //diff-add
        filter: false
        //diff-add
      };
      //diff-add
    },

    defaultFilters: (record: any) => {
      return [
        {
          field: "country",
          operator: AdminForthFilterOperators.EQ,
          value: record.country,
        }
      ]
    }

    ...

  })

  ...
  
```


## Show table from another resource without any filters applied

There might be cases when you want to remove the default filter applied by the plugin and then use the `defaultFilters` callback to apply your own custom filters.

```ts title="./resources/adminuser.ts"

plugins: [
//diff-add
  new ForeignInlineListPlugin({
//diff-add
    foreignResourceId: 'aparts',
//diff-add
    disableForeignListResourceRefColumn: true
//diff-add
  }),
//diff-add
    ],

```

This setup will show, in the show view for each record, the `aparts` resource without any filters. And you don’t have to modify the `aparts` resource.


## Cascade delete for foreign resources

There might be cases when you want to control what happens with child records when a parent record is deleted.
You can configure this behavior in the `foreignResource` section using the `onDelete` option.

```ts title="./resources/apartments.ts"

export default {
  resourceId: 'aparts',
  ...
  columns: [
    ...
    {
      name: 'realtor_id',
      foreignResource: {
        resourceId: 'adminuser', 
        //diff-add
        onDelete: 'cascade' // cascade or setNull
      }
    }
  ],
}

```

#### The onDelete option supports two modes:

- `cascade`: When a parent record is deleted, all related child records will be deleted automatically.
- `setNull`: When a parent record is deleted, child records will remain, but their foreign key will be set to null.
