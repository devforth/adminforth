---
title: JSON Editor
description: "Guide to the JSON Editor plugin, which edits a JSON object as key-value rows instead of raw JSON, with an optional fixed set of keys."
slug: /tutorial/Plugins/json-editor
---

# JSON Editor

The JSON Editor plugin replaces the default input of a JSON column with key-value rows. Users add, edit and delete single pairs without writing the whole JSON.

Use it for a plain object whose keys users choose themselves, or for a short fixed list of keys. For nested data with its own field types and validation use the [JSON Form](/docs/tutorial/Plugins/json-form/) plugin.

## Installation

```bash
pnpm add @adminforth/json-editor
```

## Setting up

The plugin works with columns of type `JSON`, `STRING` or `TEXT`. The stored value must be a JSON object: an array or a single value at the top level is not supported.

```ts title="./resources/apartments.ts"
//diff-add
import JsonEditorPlugin from '@adminforth/json-editor';

export default {
  ...
  columns: [
    ...
    {
      name: 'details',
      type: AdminForthDataTypes.JSON,
    },
  ],
  plugins: [
    ...
//diff-add
    new JsonEditorPlugin({
//diff-add
      fieldName: 'details',
//diff-add
    }),
  ],
}
```

Values are JSON: `42` is a number, `true` a boolean, `null` is null, `[1, "x"]` a list and `{"key": 1}` an object. Everything that is not valid JSON, for example `hello`, is saved as a text. Put quotes around a text that looks like a number or a word like `true`: `"42"`. For an empty text type `""`.

The form shows a saved text without its quotes. When you change another row later, type the quotes of such a text again, otherwise `"42"` becomes the number `42`, and an empty text blocks saving.

The form can not be saved while two rows have the same key, a row has no key or a value is empty.

## Fixed keys

With `fixedKeys` users can only fill in values: the keys are read-only, in the order of the list, and rows can not be added or removed. The server checks the keys too when a record is created or this field is changed.

```ts title="./resources/apartments.ts"
    new JsonEditorPlugin({
      fieldName: 'details',
//diff-add
      fixedKeys: [
//diff-add
        'heating', // required
//diff-add
        { name: 'parking', optional: true }, // left out of the saved object when it is empty
//diff-add
      ],
    }),
```
