---
description: "Reference page for prebuilt key-value adapters created by AdminForth team, including simplest RAM Adapter (in-memory, no dependencies but ephemeral), Redis-based adapter, LevelDB - based (requires a mounted volume DevOps), Resource-based (Works on top of a resource persistable with your native SQL/NoSQL database)"
---

# Key-value Adapters

Key-value adapters are used to store data in a key-value format. They provide a simple and efficient way to manage data where quick access to values based on unique keys is required.

[Key-value adapter source class](https://github.com/devforth/adminforth/blob/86bb9236fed9e844fdb07688318c050641f9eb1c/adminforth/types/adapters/KeyValueAdapter.ts#L6)

## RAM Adapter

```bash
pnpm add @adminforth/key-value-adapter-ram
```

The RAM adapter is a simple in-memory key-value store. It keeps data in process memory, so it is not suitable for multi-process deployments because each process would have its own isolated store. In that case you need a centralized KV adapter such as Redis.

Pros:

- Simplest to use and does not require an external daemon.

Cons:

- Suitable for single-process installations only.

## Redis Adapter

```bash
pnpm add @adminforth/key-value-adapter-redis
```

Redis uses in-memory storage with $O(1)$ get complexity. It is a great fit for lightweight workloads that fit in RAM, and it also works well for multi-process or replica-based installations as a centralized store. If persistence across restarts is important, configure Redis persistence separately.

```ts
import RedisKeyValueAdapter from '@adminforth/key-value-adapter-redis';

const adapter = new RedisKeyValueAdapter({
  redisUrl: 'redis://localhost:6379/0', // where "/0" - is database number from 0 to 15; Redis can have up to 16 databases"
});

adapter.set('test-key', 'test-value', 120);
```

## LevelDB Adapter

```bash
pnpm add @adminforth/key-value-adapter-leveldb
```

> If pnpm stops with `ERR_PNPM_IGNORED_BUILDS`, set `classic-level: false` under `allowBuilds` in `pnpm-workspace.yaml` and run `pnpm install` again. The package works without its install script. New apps made with `create-app` already have this line.

LevelDB uses disk storage with $O(\log n)$ get complexity. It is a good fit for large or persistent KV datasets that still require fast lookups but do not efficiently fit in RAM. This is a single-process adapter only, so multiple admin processes should not point to the same LevelDB directory.

You can use replicas with isolated disks, but in that case the state will also be isolated between replicas.

```ts
import LevelDBKeyValueAdapter from '@adminforth/key-value-adapter-leveldb';

const adapter = new LevelDBKeyValueAdapter({
  dbPath: './testdb',
});

adapter.set('test-key', 'test-value', 120);
```

## Resource-based adapter
```bash
pnpm add @adminforth/key-value-adapter-resource
```

Resource adapter uses adminforth resource to store key/value pairs.

### Setup

1) Add schema in `./schema.prisma` file

```
model key_values {
  key String @id
  value String
  collection String?
  expire_at DateTime? //optional column

  @@index([key])
  @@index([collection])
  @@index([expire_at]) // only with expire_at, every write looks for expired rows
}
```

On MySQL:
- `key` is a reserved word, so give this column another name, for example `entry_key`, in the schema, in the resource and in
  the `keyField` option of the adapter.
- Prisma makes a `String` column `VARCHAR(191)`, and a longer value fails the write. Add `@db.Text` to `value`.

2) Apply migration
```bash
pnpm makemigration --name add-adminforth-key-value-tables ; pnpm migrate:local
```

> ☝️ MySQL and MariaDB usually compare texts without letter case and accents, so `Photo.png` and `photo.png` would be one key and the second one would replace the first. Add this line to the new migration, or run it on a table that already exists. Keep the current length of the column:
>
> ```sql
> ALTER TABLE `key_values` MODIFY `entry_key` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL;
> ```

3) Create resource

```ts title="./resources/key_value_resource.ts"
import AdminForth, { AdminForthDataTypes } from 'adminforth';
import type { AdminForthResourceInput, AdminUser } from 'adminforth';

async function allowedForSuperAdmins({ adminUser }: { adminUser: AdminUser }): Promise<boolean> {
  return adminUser.dbUser.role === 'superadmin';
}

export default {
  dataSource: 'maindb',
  table: 'key_values',
  resourceId: 'key_values',
  label: 'Key values',
  columns: [
    {
      name: 'key',
      primaryKey: true,
      type: AdminForthDataTypes.STRING,
    },
    {
      name: 'value',
      type: AdminForthDataTypes.STRING,
    },
    {
      name: 'collection',
      type: AdminForthDataTypes.STRING,
    },
    {
      name: 'expire_at',
      type: AdminForthDataTypes.DATETIME,
    }
  ],
  options: {
    allowedActions: {
      list: allowedForSuperAdmins,
      show: allowedForSuperAdmins,
      create: false,
      edit: false,
      delete: false,
    },
  },
} as AdminForthResourceInput;
```

4) Register resource

```ts title="./index.ts"
import key_value_resource from './resources/key_value_resource.js';

export const admin = new AdminForth({
  ...
  resources: [
    ...
    key_value_resource,
  ],
  ...
});

```

5) Create instance of adapter

```ts
import ResourceKeyValueAdapter from '@adminforth/key-value-adapter-resource'

const adapter = new ResourceKeyValueAdapter({
  resourceId: 'key_values',
  keyField: 'key',
  valueField: 'value',
  collectionField: 'collection',
  expireField: 'expire_at'
})
```