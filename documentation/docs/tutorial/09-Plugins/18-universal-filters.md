---
title: Universal Search (Legacy)
description: "Guide to the legacy Universal Search plugin, including installation, options, debounce behavior, and how it searches across configured fields."
slug: /tutorial/Plugins/universal-search
---

# Universal Search (legacy)
> **Deprecated:** Prefer the [**Quick Filters**](/docs/tutorial/Plugins/quick-filters) plugin. It provides the same functionality and more.

Debounced multi‑column search for List pages. A lightweight input (injected at `beforeActionButtons`) sets a filter on a hidden virtual column; a hook expands it server‑side into a single `OR` filter group over your configured columns. The column is hidden, so there is:

- No extra badge count
- No UI filter chips to manage

> The term is part of the page address (`filter___universal_search__eq`), like any other filter. It stays after a reload, in the browser history and in links that users share.

Ideal for quick, multi‑field lookup without opening the filter panel.

## Installation

```bash
pnpm add @adminforth/universal-search --save
```

## Basic Usage

Add the plugin to any resource. Place it inside the `plugins` array. It injects a component at the `beforeActionButtons` list page injection point (already available in AdminForth if you are on a recent version).

```ts title="./resources/apartments.ts"
// diff-add
import UniversalSearchPlugin from '@adminforth/universal-search';

export const admin = new AdminForth({
  ...,
  resources: [
    {
      resourceId: 'aparts',
      table: 'apartments',
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'title' },
        { name: 'description' },
        { name: 'country' },
        { name: 'price' },
      ],
      plugins: [
        // diff-add
        new UniversalSearchPlugin({
        // diff-add
          columns: [
        // diff-add
            { name: 'title' },
        // diff-add
            { name: 'description' },
        // diff-add
            { name: 'country', caseSensitive: true },
        // diff-add
            { name: 'price', exact: true },
        // diff-add
          ],
        // diff-add
          debounceMs: 400,          // optional (default 500)
        // diff-add
          placeholder: 'Search apartments…' // optional (default empty string)
        // diff-add
        }),
      ]
    }
  ]
});
```

Type into the input and (after debounce) the backend receives the term as a filter on the virtual column and the plugin hook rewrites it into a single composite filter like this:

```json
{
  "operator": "or",
  "subFilters": [
    { "field": "title",       "operator": "ilike", "value": "pent" },
    { "field": "description", "operator": "ilike", "value": "pent" },
    { "field": "country",     "operator": "like",  "value": "pent" }
  ]
}
```

`price` (marked `exact`) will be compared for exact match (no wildcards). Numeric heuristics may be applied in future versions (current implementation sends the same OR group regardless of numeric content — adjust logic in hook if you need number detection).

Press Enter to apply immediately without waiting for the debounce delay. Clearing the input removes the universal filter group entirely.

## Options

```ts
new UniversalSearchPlugin({
  columns: [
    {
      name: string;            // required column name
      caseSensitive?: boolean; // default false
      exact?: boolean;         // exact match (no wildcards)
      searchBy?: 'valueOnly' | 'keyOnly' | 'both'  (reserved; not exposed yet in public docs)
    }
  ],
  debounceMs?: number;         // default 500
  placeholder?: string;        // input placeholder (default "")
});
```

Notes:
- The virtual field name (`_universal_search`) is fixed and not configurable.
- The input does not create visible filters; clearing it removes the filter.
- On MySQL and MariaDB `caseSensitive` and `exact` follow the collation of the column. The default collation ignores the letter case, so a search for `US` also finds `us`. Use a `_bin` or `_cs` collation for the column when the case matters.

## Debounce Behavior

- Default delay: 500 ms (configurable via `debounceMs`).
- Enter key: applies immediately.
- Input cleared: universal OR filter group removed.

## How It Works Internally

1. Component sets a filter on the virtual column `_universal_search` in the filter store.
2. List page writes this filter to the address and sends it in `filters` of the list request.
3. Plugin `beforeDatasourceRequest` hook replaces it with an `OR` group across configured columns.
4. The expanded group is executed; the filter is not shown in the UI.

This means the UI stays clean while the backend still receives a standard filter structure.

## Roadmap / Future Enhancements

- Optional multi-term splitting (turn "foo bar" into two groups)
- Enum label / foreign key label search exposure
- Loading indicator & progress feedback
- Optional persistence of the last term per resource

## License

MIT
