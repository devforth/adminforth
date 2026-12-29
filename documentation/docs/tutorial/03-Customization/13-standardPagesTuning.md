---
description: "Guide to tuning standard AdminForth list, show, edit, and create pages with field groups, sorting, sticky columns, conditional display, defaults, and layout options."
---

# Standard pages tuning



## Fields Grouping
 

In some cases, you may want to organize data fields into specific groups for better structure and clarity. For example, you could create a "Main Info" group to include columns like title, description, country, and apartment_image. Another group, "Characteristics," could hold attributes such as price, square_meter, number_of_rooms, and listed. Any values without a specified group will be categorized under "Other.

```typescript title="./resources/apartments.ts"
export default {
      ...
      options: {
        ...
          //diff-add
        fieldGroups: [
          //diff-add
          {
          //diff-add
            groupName: 'Main info',
          //diff-add
            columns: ['id','title', 'description', 'country']
          //diff-add
          },
          //diff-add
          {
          //diff-add
            groupName: 'Characteristics',
          //diff-add
            columns: ['price', 'square_meter', 'number_of_rooms', "listed"]
          //diff-add
          }
          //diff-add
        ],
      }
    }
```

Here is how it looks:
![alt text](<createEditGroups.png>)

You can hide the group title by setting `noTitle` to `true`.

```typescript title="./resources/apartments.ts"
export default {
      ...
      options: {
        ...
        fieldGroups: [
          {
            groupName: 'Main info',
            columns: ['id','title', 'description', 'country'],
          //diff-add
            noTitle: true,
          },
          {
            groupName: 'Characteristics',
            columns: ['price', 'square_meter', 'number_of_rooms', "listed"]
          }
        ],
      }
    }
```

You can also specify on which page you want to create groups.

```typescript title="./resources/apartments.ts"
export default {
      ...
      options: {
        //diff-add
        createFieldGroups: [
          //diff-add
          {
          //diff-add
            groupName: 'Main info',
          //diff-add
            columns: ['id','title']
          //diff-add
          },
          //diff-add
          {
          //diff-add
            groupName: 'Characteristics',
          //diff-add
            columns: ['description', 'country', 'price', 'square_meter', 'number_of_rooms', "listed"]
          //diff-add
          }
          //diff-add
        ],
      }
    }
```
## List


### Default Sorting

```typescript title="./resources/apartments.ts"
import { AdminForthSortDirections } from 'adminforth';

...
export default {
  resourceId: 'aparts',
  options: {
//diff-add
    defaultSort: {
//diff-add
      columnName: 'created_at',
//diff-add
      direction: AdminForthSortDirections.asc, 
//diff-add
    }
  }
}
```

Users can change the sorting with a click on a column header. To sort by several columns, hold Ctrl (Cmd on macOS) and click the next header.

### Default filters

Filters applied when the list opens without filters in the URL:

```typescript title="./resources/apartments.ts"
import { AdminForthFilterOperators } from 'adminforth';

...
export default {
  resourceId: 'aparts',
  options: {
//diff-add
    defaultFilters: [
//diff-add
      { field: 'listed', operator: AdminForthFilterOperators.EQ, value: true },
//diff-add
    ],
  }
}
```

Filters in the URL replace the default ones. If a user clears the filters, the defaults come back on the next page load.

### Sticky column


You can make a column sticky in the list view by setting `listSticky` to `true`. This keeps the column visible when horizontally scrolling through the table, which is particularly useful for important columns like titles or IDs that should always remain in view.

```typescript title="./resources/apartments.ts"
export default {
  resourceId: 'aparts',
  ...
  columns: [
  {
    name: "title",
//diff-add
    listSticky: true,
    ...
  },
  ...
  ]
}
```

>⚠️ Please note that sticky columns can only be applied to one column per resource.

### Custom list column class

You can add a custom CSS class to any list column with `listCssClass`. AdminForth applies it to both the header cell and the data cells for that column.
Static Tailwind utility classes used here are collected into the generated Tailwind safelist during bundling, so you can use normal utility strings in the resource config.

```typescript title="./resources/apartments.ts"
export default {
  resourceId: 'aparts',
  ...
  columns: [
    {
      name: "price",
      listCssClass: "text-right font-semibold min-w-10",
    },
    ...
  ]
}
```

### Conditional display
You can conditionally display columns in forms and views based on the values of other fields in the current record using the `showIf` property. This enables dynamic layouts that automatically adapt to user input, creating more intuitive and context-aware interfaces.

```typescript title="./resources/apartments.ts"
export default {
  resourceId: 'aparts',
  columns: [
    {
      name: 'apartment_type',
      enum: [
        { value: 'studio', label: 'Studio' },
        { value: 'apartment', label: 'Apartment' },
        { value: 'penthouse', label: 'Penthouse' }
      ]
    },
    {
      name: 'number_of_rooms',
      type: AdminForthDataTypes.INTEGER,
//diff-add
      showIf: { apartment_type: { $not: 'studio' } }
    },
    {
      name: 'has_balcony',
      type: AdminForthDataTypes.BOOLEAN,
//diff-add
      showIf: { apartment_type: 'penthouse' }
    }
  ]
}
```

#### Logical Operators

Use `$and` and `$or` operators to create complex conditional logic:

```typescript title="./resources/apartments.ts"
export default {
  columns: [
    {
      name: 'premium_features',
      type: AdminForthDataTypes.JSON,
//diff-add
      showIf: {
//diff-add
        $and: [
//diff-add
          { price: { $gte: 500000 } },
//diff-add
          { apartment_type: { $in: ['penthouse', 'apartment'] } }
//diff-add
        ]
//diff-add
      }
    },
    {
      name: 'discount_reason',
      type: AdminForthDataTypes.STRING,
//diff-add
      showIf: {
//diff-add
        $or: [
//diff-add
          { price: { $lt: 100000 } },
//diff-add
          { listed: false }
//diff-add
        ]
//diff-add
      }
    }
  ]
}
```

#### Comparison Operators

Use various comparison operators for numeric and string fields:

```typescript title="./resources/apartments.ts"
export default {
  columns: [
    {
      name: 'luxury_amenities',
//diff-add
      showIf: { square_meter: { $gt: 100 } }
    },
    {
      name: 'budget_options',
//diff-add
      showIf: { price: { $lte: 200000 } }
    },
    {
      name: 'special_offers',
//diff-add
      showIf: { country: { $nin: ['US', 'GB'] } }
    }
  ]
}
```

#### Array Operators

For fields that contain arrays, use array-specific operators:

```typescript title="./resources/apartments.ts"
export default {
  columns: [
    {
      name: 'pet_policy',
//diff-add
      showIf: { amenities: { $includes: 'pet_friendly' } }
    },
    {
      name: 'security_deposit',
//diff-add
      showIf: { features: { $nincludes: 'furnished' } }
    }
  ]
}
```

#### Available Operators

The following operators are available for use in `showIf` conditions:

**Equality Operators:**
- `$eq` - Equal to (default if no operator specified)
  - `{ price: { $eq: 100000 } }` or `{ price: 100000 }`
- `$not` - Not equal to
  - `{ apartment_type: { $not: 'studio' } }`

**Comparison Operators:**
- `$gt` - Greater than
  - `{ square_meter: { $gt: 100 } }`
- `$gte` - Greater than or equal to
  - `{ price: { $gte: 500000 } }`
- `$lt` - Less than
  - `{ price: { $lt: 100000 } }`
- `$lte` - Less than or equal to
  - `{ price: { $lte: 200000 } }`

**Array Operators:**
- `$in` - Value is in array
  - `{ apartment_type: { $in: ['penthouse', 'apartment'] } }`
- `$nin` - Value is not in array
  - `{ country: { $nin: ['US', 'GB'] } }`
- `$includes` - Array includes value
  - `{ amenities: { $includes: 'pet_friendly' } }`
- `$nincludes` - Array does not include value
  - `{ features: { $nincludes: 'furnished' } }`

**Logical Operators:**
- `$and` - Logical AND operation
  - `{ $and: [{ price: { $gte: 500000 } }, { listed: true }] }`
- `$or` - Logical OR operation
  - `{ $or: [{ price: { $lt: 100000 } }, { listed: false }] }`

> ⚠️ **Warning**: When using `showIf` with complex conditions, ensure that:
> - `$and` and `$or` operators contain arrays of conditions
> - `$in` and `$nin` operators contain arrays of values
> - `$includes` and `$nincludes` operators are only used on columns marked as arrays (`isArray: { enabled: true }`)
### Page size 

use `options.listPageSize` to define how many records will be shown on the page

```typescript title="./resources/apartments.ts"
export default {
      resourceId: 'aparts',
      options: {
        ...
//diff-add
        listPageSize: 10,
      }
    }
```

### List Page Size Options
You can define available pagination sizes using options.listPageSizeOptions. This allows users to choose how many records they want to see per page in the list view.
```typescript title="./resources/apartments.ts"
export default {
      resourceId: 'aparts',
      options: {
        ...
        listPageSize: 10,
        // listPageSizeOptions can be a static array
        //diff-add
        listPageSizeOptions: [10, 20, 50],
        // OR a function for dynamic options based on user role
        //diff-add
        listPageSizeOptions: ({ adminUser }) => {
          //diff-add
          if (adminUser?.dbUser?.role === 'superadmin') {
            //diff-add
            return [50, 100, 500];
            //diff-add
          }
          //diff-add
          return [10, 20, 50];
          //diff-add
        },
      }
    }
```
#### How it works
- listPageSize defines the default number of records per page when the list is opened.
- listPageSizeOptions defines the available page size options shown to the user.

For example: listPageSizeOptions: [10, 20, 50] will allow switching between 10 / 20 / 50 records per page.

#### UI behavior
Page size switching is implemented via a select dropdown (select input) in the table pagination controls.
- User opens the select
- Chooses a value (e.g. 20)
- Table reloads with the new page size
> ☝️Notes 
If `listPageSizeOptions` is not provided (or resolves to an empty array), the page size select is not shown. The selected value updates the table immediately and triggers a data refetch. Use `listPageSize` to define the initial number of records per page, and `listPageSizeOptions` to define which page sizes the user can switch between.

### Virtual scroll

Set `options.listVirtualScrollEnabled` to true to enable virtual scrolling in the table. The default value is false. Enable this option if you need to display a large number of records on a single page.

```typescript title="./resources/apartments.ts"
export default {
      resourceId: 'aparts',
      options: {
        ...
//diff-add
        listVirtualScrollEnabled: true,
      }
    }
```
Additionally, you can configure `options.listBufferSize` to specify the number of rows to buffer for virtual scrolling. The default value is 30 rows.

```typescript title="./resources/apartments.ts"
export default {
      resourceId: 'aparts',
      options: {
        ...
        listVirtualScrollEnabled: true,
//diff-add
        listBufferSize: 20,
      }
    }
```

### Custom row click action

By default, when you click on a record in the list view, the show view will be opened. 

You can change this behavior by using `options.listTableClickUrl`.

To disable any action (don't open show) return null:

```typescript title="./resources/apartments.ts"
export default {
      resourceId: 'aparts',
      options: {
        ...
//diff-add
        listTableClickUrl: async (record, adminUser, resource) => null,
      }
    }
```

To open a custom page, return URL to the custom page (can start with https://, or relative adminforth path):

```typescript title="./resources/apartments.ts"
      options: {
        ...
//diff-add
        listTableClickUrl: async (record, adminUser, resource) => {
//diff-add
          return `https://google.com/search?q=${record.title}`;
//diff-add
        }
      }
```

If you wish to open the page in a new tab, add `target=_blank` get param to the returned URL:

```typescript title="./resources/apartments.ts"
      options: {
        ...
//diff-add
        listTableClickUrl: async (record, adminUser, resource) => {
//diff-add
          return `https://google.com/search?q=${record.name}&target=_blank`;
//diff-add
        }
      }
```

### How to open edit instead of show by click in list table
By using `options.listTableClickUrl` you can open edit view by clicking record, instead of show view:

```ts
      options: {
        ...
        //diff-add
        listTableClickUrl: async (record, adminUser, resource) => {
        //diff-add
          return `/resource/${resource.resourceId}/edit/${record[pkFileldName]}`;
        //diff-add
        }
      }
```

### Auto-refresh records


`options.listRowsAutoRefreshSeconds` might be used to silently refresh records that are loaded (no new records will be fetched if
they appear)
  
```typescript title="./resources/apartments.ts"
export default {
        resourceId: 'aparts',
        hooks: {
//diff-add
          list: {
//diff-add
            afterDatasourceResponse: async ({ response }: { response: any }) => { 
//diff-add
              response.forEach((r: any) => {
//diff-add
                // substitute random country on any load
//diff-add
                const countries = [ 'US', 'DE', 'FR', 'GB', 'NL', 'IT', 'ES', 'DK', 'PL', 'UA', 
//diff-add
                  'CA', 'AU', 'BR', 'JP', 'CN', 'IN', 'KR', 'TR', 'MX', 'ID']
//diff-add
                r.country = countries[Math.floor(Math.random() * countries.length)];
//diff-add
              })
//diff-add
              return { ok: true, error: "" }
//diff-add
            }
//diff-add
          }
        },
        options: {
          ...
//diff-add
          listRowsAutoRefreshSeconds: 1,
        }
      }
  ]
  ```

  ![alt text](<silent refresh.gif>)


### Move base actions out of three dots menu

If you want to move base record actions from the three dots menu, you can add `baseActionsAsQuickIcons`:

```ts
  options: {
    
    ...
    
    baseActionsAsQuickIcons: ['edit'],

    ...

  }
```

And `edit` action will be available as quick action:

![alt text](<threeDotsListMenu.png>)
      

     


## Show

### Next record button

By default, when a user opens a record from the list view, a **Next** button appears on the show page. It allows navigating through records one by one, respecting the current filters and sorting applied in the list. When the user reaches the last record on the current page, AdminForth automatically fetches the next page and continues navigation seamlessly.

To disable the Next button for a resource, set `showNextButton` to `false`:

```typescript title="./resources/apartments.ts"
export default {
  resourceId: 'aparts',
  options: {
//diff-add
    showNextButton: false,
  }
}
```

> ☝️ The Next button is only shown when the user navigates to the show page from the list view. Opening a record directly via URL will not display the button.

## Creating

### Fill with default values

Sometimes you want to generate some field value without asking user to fill it. For example createdAt oftenly store time of creation of the record. You can do this by using `fillOnCreate`:


```typescript title="./resources/apartments.ts" 

export default {
      name: 'apartments',
      fields: [
        ...
        {
          name: 'created_at',
          type: AdminForthDataTypes.DATETIME,
//diff-add
          showIn: {
//diff-add
            all: true,
//diff-add
            create: false,  // don't show field in create form
//diff-add
          },
//diff-add
          fillOnCreate: ({ initialRecord, adminUser }) => (new Date()).toISOString(),
        },
      ],
    },
    ...
  ],
```


Also you can assign adminUser ID by `adminUser.dbUser.id`:

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      fields: [
        ...
        {
          name: 'created_by',
          type: AdminForthDataTypes.STRING,
//diff-add
          showIn: {
//diff-add
            all: true,
//diff-add
            create: false,  // don't show field in create form
//diff-add
          },
//diff-add
          fillOnCreate: ({ initialRecord, adminUser }) => adminUser.dbUser.id,
        },
      ],
    },
    ...
  ],
```

> Same effect can be achieved by using [hooks](/docs/tutorial/Customization/hooks/#example-modify-the-created-object-before-it-is-saved-to-the-database). But `fillOnCreate` might be shorter and more readable.

### Suggest default value in create form

You can suggest a default value for a field in the create form which user can instantly change even before creating record.
This might be used to give user some example value or to suggest some default value.

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      fields: [
        ...
        {
          name: 'description',
//diff-add
          suggestOnCreate: 'Great apartment in the heart of the city',
        },
      ],
    },
    ...
```

A difference between `fillOnCreate` and `suggestOnCreate`:

* `fillOnCreate` is called on the backend when the record is saved to a database. Value returned by `fillOnCreate` will be saved to the database. A create request which passes its own value for the column is rejected, unless the column has `allowModifyWhenNotShowInCreate: true`.
* `suggestOnCreate` is just a single value that will be substituted in create form. User can change it before saving the record.
* `fillOnCreate` should be used when `showIn.create` is a `false` value because if it is `true`, the input will be shown in the create form but then(during actual save to db) it will be overwritten by the value returned by `fillOnCreate`.
* `suggestOnCreate` should be used with `showIn.create` set to true because if it is not set, the input will not be shown in the create form and default suggestion will not make sense.

### Normalize values before saving

Use the column-level `normalize` callback when a value must always be stored in a canonical form. For example, you can trim an email address and make it lowercase:

```typescript title="./resources/adminuser.ts"
export default {
  resourceId: 'adminuser',
  columns: [
    // ...
    {
      name: 'email',
      required: true,
      isUnique: true,
      type: AdminForthDataTypes.STRING,
//diff-add
      normalize: (value: string) => value.trim().toLowerCase(),
    },
  ],
};
```

AdminForth applies `normalize` on the backend whenever the column is present in a create or update payload. This includes records saved from the admin UI and records written with the [Data API](/docs/tutorial/Customization/dataApi). Normalization happens before backend validation and `beforeSave` hooks, so both receive the normalized value.

When `normalize` is configured on the column selected by `auth.usernameField`, AdminForth also normalizes the submitted username before looking up the user. The [Email Password Reset plugin](/docs/tutorial/Plugins/email-password-reset) applies the normalizer configured on its `emailField` throughout the reset flow as well. In the example above, a user saved as `admin@example.com` can therefore sign in or request a password reset with `  ADMIN@EXAMPLE.COM  `.

`normalize` does not transform existing database records or general filter/search values. Migrate existing data first if it is not already stored in the same canonical form.

### Link to create form with preset values

Sometimes you might need to create a link that will open the create form with some fields pre-filled. For example, you might want to create a link that will open the create form with the realtor_id field pre-filled with the current user's ID.

```html title="./resources/Dashboard.vue
<template>
  ...
  <LinkButton
    :to="{
      name: 'resource-create',
      params: {
        resourceId: 'aparts',
      },
      query: {
        values: btoa_function(JSON.stringify({
          realtor_id: coreStore?.adminUser.dbUser.id 
        })),
      },
    }"
  >
    {{$t('Create new apartment')}}
  </LinkButton>
  ...
</template>

<script setup lang="ts">
import { LinkButton } from '@/afcl';
import { useCoreStore } from '@/stores/core';
import { btoa_function } from '@/utils';

const coreStore = useCoreStore();
</script>
```

ALso if you want to disable ability to change such fields (but keep them as readonly) you can add `readonlyColumns` to the link:

```html title="./resources/Dashboard.vue
<template>
  ...
  <LinkButton
    :to="{
      name: 'resource-create',
      params: {
        resourceId: 'aparts',
      },
      query: {
        values: btoa_function(JSON.stringify({
          realtor_id: coreStore?.adminUser.dbUser.id 
        })),
        //diff-add
        readonlyColumns: btoa_function(JSON.stringify(['realtor_id'])),
      },
    }"
  >
    {{$t('Create new apartment')}}
  </LinkButton>
  ...
```

## Editing

You can set a column `editReadonly` so it will be shown in the edit form but will be disabled.  
This might be useful to better identify the record during editing or to show some additional information that should not be changed but can help to edit the record.

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      fields: [
        ...
        {
          name: 'created_at',
          type: AdminForthDataTypes.DATETIME,
//diff-add
          editReadonly: true,
        },
      ],
    },
    ...
  ],
``` 

> `editReadonly` is check enforced both on fronted and backend. So it is safe to use it to make sure that data will be never changes.



### minValue and maxValue

You can add `minValue` and `maxValue` limits to columns, so it will show an error below an input when entered value is out of bounds.

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      columns: [
        ...
        {
          name: 'square_meter',
          label: 'Square',
          minValue: 3,
          maxValue: 1000,
        },
      ],
    },
    ...
  ],
```

> `minValue` and `maxValue` checks are enforced both on frontend and backend.



### Input prefix and suffix

You can add prefix or suffix to inputs by adding `inputPrefix` or `inputSuffix` fields to a column.

```typescript title="./resources/users.ts"
export default {
      name: 'users',
      columns: [
        ...
        {
          name: "price",
          inputSuffix: "USD",
          allowMinMaxQuery: true,
        },
      ],
    },
    ...
  ],
```

These fields can only be used with following `AdminForthDataTypes`: `DECIMAL`, `FLOAT`, `INTEGER`, `STRING` and `JSON` (only if `JSON` column is an array with appropriate `itemType`).

### Editing note

You can add `editingNote` to a column to show a note below the input field.

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "password",
          editingNote: { edit: "Leave empty to keep password unchanged" },
        },
      ],
    },
    ...
  ],
```

### Filling an array of values

Whenever you want to have a column to store not a single value but an array of values you have to set column as `AdminForthDataTypes.JSON`. This way when you are creating or editing a record you can type in a JSON array into a textfield. To simplify this process and allow you to create and edit separate items you can add `isArray` to a column.

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "room_sizes",
          type: AdminForthDataTypes.JSON,
//diff-add
          isArray: {
//diff-add
            enabled: true,
//diff-add
            itemType: AdminForthDataTypes.FLOAT,
//diff-add
          },
        },
      ],
    },
    ...
  ],
```

Doing so, will result in UI displaying each item of the array as a separate input corresponding to `isArray.itemType` on create and edit pages.

`itemType` value can be any of `AdminForthDataTypes` except `JSON`.

By default it is forbidden to store duplicate values in an array column. To change that you can add `allowDuplicateItems: true` to `isArray`, like so:

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "room_sizes",
          type: AdminForthDataTypes.JSON,
          isArray: {
            enabled: true,
            itemType: AdminForthDataTypes.FLOAT,
//diff-add
            allowDuplicateItems: true,
          },
        },
      ],
    },
    ...
  ],
```

All validation rules, such as `minValue`, `maxValue`, `minLength`, `maxLength` and `validation` will be applied not to array itself but instead to each item.

Note: array columns can not be marked as `masked`, be a `primaryKey` or have a polymorphic `foreignResource`. An array column can hold links to records of one other resource: add [`foreignResource`](#foreign-resources) to the column, then each item is the id of a linked record.


### Foreign resources

When you want to create a connection between two resources, you need to add `foreignResource` to a column, like so:

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "realtor_id",
          foreignResource: {
            resourceId: 'adminuser',
          },
        },
      ],
    },
    ...
  ],
```

This way, when creating or editing a record you will be able to choose value for this field from a dropdown selector and on list and show pages this field will be displayed as a link to a foreign resource.

### Unset label

When foreign resource column is not required, selector will have an 'Unset' option that will set field to `null`. You can change label for this option using `unsetLabel`, like so:

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      columns: [
        ...
        {
          name: "realtor_id",
          foreignResource: {
            resourceId: 'adminuser',
//diff-add
            unsetLabel: 'No realtor',
          },
        },
      ],
    },
    ...
  ],
```

### Searchable fields 

Enable search in filter dropdown by specifying which fields to search:

```typescript title="./resources/apartments.ts"
export default {
      name: 'apartments',
      columns: [
        ...
        {
          name: "realtor_id",
          foreignResource: {
            resourceId: 'adminuser',
//diff-add
            searchableFields: ["id", "email"], 
//diff-add
            searchIsCaseSensitive: true, // default false
          },
        },
      ],
    },
    ...
  ],
```

### Polymorphic foreign resources

Sometimes it is needed for one column to be a foreign key for multiple tables. For example, given the following schema:

```prisma title="./schema.prisma"
...
model apartments {
  id                String     @id
  created_at        DateTime?
  title             String
  square_meter      Float?
  price             Decimal
  number_of_rooms   Int?
  realtor_id        String?
}

model houses {
  id                  String     @id
  created_at          DateTime?
  title               String
  house_square_meter  Float?
  land_square_meter   Float?
  price               Decimal
  realtor_id          String?
}

model sold_property {
  id                  String     @id
  created_at          DateTime?
  title               String
  property_id         String
  realtor_id          String?
}

```

Here, in `sold_property` table, column `property_id` can be a foreign key for both `apartments` and `houses` tables. If schema is set like this, the is no way to tell to what table exactly `property_id` links to. Also, if defined like usual, adminforth will link to only one of them. To make sure that `property_id` works as intended we need add one more column to `sold_property` and change the way foreign resource is defined in adminforth resource config.

```prisma title="./schema.prisma"
...

model sold_property {
  id                  String     @id
  created_at          DateTime?
  title               String
//diff-add
  property_type       String
  property_id         String
  realtor_id          String?
}

```

`property_type` column will be used to store what table id in `property_id` refers to. And in adminforth config for `sold_property` table, when describing `property_id` column, foreign resource field should be defined as follows:

```typescript title="./resources/sold_property.ts"
export default {
      name: 'sold_property',
      columns: [
        ...
        {
          name: "property_type",
          showIn: { create: false, edit: false },
        },
        {
          name: "property_id",
          foreignResource: {
            polymorphicResources: [
              {
                resourceId: 'apartments',
                whenValue: 'apartment',
              },
              {
                resourceId: 'houses',
                whenValue: 'house',
              },
            ],
            polymorphicOn: 'property_type',
          },
        },
      ],
    },
    ...
  ],
```

When defined like this, adminforth will use value in `property_type` to figure out to what table does id in `property_id` refers to and properly link them. When creating or editing a record, adminforth will figure out to what table new `property_id` links to and fill `property_type` on its own using corresponding `whenValue`. Note, that `whenValue` does not have to be the same as `resourceId`, it can be any string as long as they do not repeat withing `polymorphicResources` array. Also, since `whenValue` is a string, column designated as `polymorphicOn` must also be string. Another thing to note is that, `polymorphicOn` column (`property_type` in our case) must not be editable by user, so it must include both `create` and `edit` as `false` in `showIn` value. Even though, `polymorphicOn` column is no editable, it can be beneficial to set is as an enumerator. This will have two benefits: first, columns value displayed in table and show page can be changed to a desired one and second, when filtering on this column, user will only able to choose values provided for him.

If `beforeDatasourceRequest` or `afterDatasourceResponse` hooks are set for polymorphic foreign resource, they will be called for each resource in `polymorphicResources` array.

## Validation (create/edit view)
In cases when column values must follow certain format, you can add `validation` to it.
`validation` is an array of rules, each containing `regExp` or `validator function` that defines a format for a value and `message` that will be displayed in case when entered value does not pass the check.

The create and edit forms check `validation`, `required`, `minLength`/`maxLength`, `minValue`/`maxValue`, `enum` values and `isArray` rules while the user types. The server checks all of them again when the record is saved, so a request sent past the form cannot store an invalid value. `required` columns hidden by `showIn` or `showIf` are not required. Records created or updated from code with `admin.resource(...).asUser(...)` or `admin.resource(...).asSystem(...)` go through the same checks except `required`.

### RegExp validation
We recommend to use this validation with regExp, because it validates fields in real time

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: 'email',
          required: true,
          isUnique: true,
          //diff-add
          validation: [
            //diff-add
            {
              //diff-add
              regExp: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$',
              //diff-add
              message: 'Email is not valid, must be in format example@test.com',
              //diff-add
            },
            //diff-add
          ],
        },
      ],
    },
    ...
  ],
```

### Custom validator
There might be rare cases, when you want to have your own validation function. For this you can use `validator` callback. It runs on the server: the form calls it to show the error next to the field, and the server calls it again when the record is saved. `record` is the whole record, on edit it is the stored record with the changed values applied:
```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: 'email',
          required: true,
          isUnique: true,
          //diff-add
          validation: [
            //diff-add
            {
              //diff-add
              async validator(value: any, record: any) {
                //diff-add
                if (value.endsWith("@example.com")) {
                  //diff-add
                  return { isValid: false, message: 'Your email can`t end with `@example.com`' };
                  //diff-add
                }
                //diff-add
                return { isValid: true }
                //diff-add
              }
              //diff-add
            }
            //diff-add
          ],
        },
      ],
    },
    ...
  ],
```

>Avoid using a custom validator because every time you change a field (after a failed first save attempt), it will make an API call.

## Filtering

### Filter Options

You can specify the delay between filtering requests and filtering operator for a column using `filterOptions` field.

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "title",
          required: true,
          maxLength: 255,
          minLength: 3,
//diff-add
          filterOptions: {
//diff-add
            debounceTimeMs: 500,
//diff-add
            substringSearch: false,
//diff-add
          },
        },
      ],
    },
    ...
  ],
```
`debounceTimeMs` field dictates how long (in milliseconds) to wait between inputs to send updated data request. By increasing this value, you can reduce the amount of requests set to backend. Default value for this field is set to 10ms.
`substringSearch` sets what comparison operator to use for text field. By default this field is set to `true`, which results in using case-insensitive `ILIKE` operator, that will look for records that have filter string anywhere inside field value. Setting this `substringSearch` to `false` will result in using more strict `EQ` operator, that will look for exact full-string matches.

You can also disabled multiselect on filter page for enumerator columns or foreign resource columns by adding `multiselect` field:

```typescript title="./resources/adminuser.ts"
export default {
      name: 'adminuser',
      columns: [
        ...
        {
          name: "parentUserId",
          foreignResource: {
            resourceId: "users",
          },
//diff-add
          filterOptions: {
//diff-add
            multiselect: false,
//diff-add
          },
        },
      ],
    },
    ...
  ],
```
This way, multiselect field displayed on filter page will be replaced with a default select field allowing only a single value to be selected.
