---
title: Foreign Inline Show
description: "Guide to the Foreign Inline Show plugin, which embeds a related record show view inside another resource's show page using foreign-key relationships."
slug: /tutorial/Plugins/foreign-inline-show
---

Allows to add an inline show of connected foreign resource records on a adminforth show page.

Foreign inline show plugin allows to display a show of items from a foreign table in the show view.

## Usage


Import plugin:

```bash
pnpm add @adminforth/foreign-inline-show --save
```

```ts title="./resources/apartments.ts"
import { AdminForthDataTypes, AdminForthResourceInput } from 'adminforth';
import ForeignInlineShowPlugin from '@adminforth/foreign-inline-show';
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

This means that we can display a show of user in the apartments show view.

Add to your `'apartments'` resource configuration the plugin instance:

```ts title="./resources/apartments.ts"
{ 
    ...
    resourceId: 'aparts',
    ...
//diff-add
    plugins: [
//diff-add
      new ForeignInlineShowPlugin({
//diff-add
        foreignResourceId: 'adminuser',
//diff-add
      }),
//diff-add
    ],
}
```

![alt text](ForeignInlineShow.png)

> 👆 To make plugin work, the resource on which you add a plugin should have one (and only one) column that refers to the specified resource (defined with `foreignResourceId`).
> In our case we add plugin to `aparts` resource, so it should have one column with `foreignResource.resourceId` equal to `adminuser` resourceId.

## Place the record in a field group

By default the record is shown after the other fields of the show page. If the resource has [field groups](<../03-Customization/13-standardPagesTuning.md#fields-grouping>), set `placeInGroup` to show the record in one of them:

```ts title="./resources/apartments.ts"
{
    ...
    resourceId: 'aparts',
    options: {
      showFieldGroups: [
        { groupName: 'Apartment', columns: ['title', 'price', 'square_meter'] },
        { groupName: 'Realtor', columns: ['realtor_id'] },
      ],
    },
    plugins: [
      new ForeignInlineShowPlugin({
        foreignResourceId: 'adminuser',
//diff-add
        placeInGroup: {
//diff-add
          name: 'Realtor',
//diff-add
          position: 1,
//diff-add
        },
      }),
    ],
}
```

- `name` is the `groupName` of the group.
- `position` is the place of the record among the `columns` of the group. `0` puts it first. The number of columns in the group (here `1`) puts it last.
