---
description: "Guide to AdminForth WebSocket usage, including client subscriptions, publish authorization, initial loading, and real-time updates for custom pages or components."
---

# Websocket

AdminForth provide own build-in websocket interface which allows to stream some data to frontend from backend.

If in production you run through a reverse proxy such as Nginx, ensure websocket upgrade is enabled on the `/afws` path under your AdminForth base URL, otherwise websocket will not work. See [Deploy in Docker > Nginx version](/docs/tutorial/deploy#nginx-version).

Websocket connections and subscriptions live in the memory of one process, so `admin.websocket.publish` reaches only the browsers connected to the process which calls it. If you run several AdminForth instances behind a load balancer:

- Pin each browser to one instance for all requests, your own API endpoints included, and for the `/afws` socket (cookie-based sticky sessions), otherwise 2FA prompts of the two-factor auth plugin fail.
- Live updates, such as show page changes and menu badges, still reach only the browsers on the instance which made the change. Other users see it after a page reload.
- The [Background Jobs plugin](/docs/tutorial/Plugins/background-jobs/) needs a single instance even with sticky sessions.

In two words, to subscribe to a topic from any frontend component you need to do next

```javascript
import websocket from '@/websocket';

const unsubscribe = websocket.subscribe('/topic-name', (data) => {
  // this callback called when we receive publish in topic from the websocket
  console.log(data);
});

// later, for example when the component is unmounted
unsubscribe();
```

On server you can publish data to the topic by calling

```javascript
admin.websocket.publish('/topic-name', {some: 'data'});
```

If you need to unsubscribe from a whole family of topics, for example when route changes can leave old dynamic subscriptions behind, you can use `unsubscribeByPrefix`:

```javascript
import websocket from '@/websocket';

websocket.unsubscribeByPrefix('/topic-name/');
```

This will unsubscribe from all topics whose name starts with the prefix.

It is useful for dynamic topics like `/topic-name/<resourceId>/<recordId>` where a stale subscription can update the wrong page if component unmount does not happen exactly when you expect.

Let's consider a real-world example.

## Usage example

Let's say we want to show realtor sum of all his properties in the AdminForth in header.

Create a component `PropertyCost.vue`:

```html title="./custom/PropertyCost.vue"
<template>
  <div v-show="totalCost !== null" 
    class="flex items-center justify-center w-full h-full bg-gray-100 text-gray-800 text-xs font-medium p-1 rounded 
      dark:bg-gray-700 dark:text-gray-300">
      <Tooltip>
        <template #tooltip>
          <div class="text-sm">Your total property cost</div>
        </template>
        <IconDollarSign class="text-2xl opacity-50" />
        <div class="text-2xl text-gray-900 dark:text-white"> {{totalCost}}</div>
      </Tooltip>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, Ref } from 'vue';
import { ref } from 'vue';
import websocket from '@/websocket';
import { IconDollarSign } from '@iconify-prerendered/vue-lucide';
import { Tooltip } from '@/afcl';

import type { AdminUser } from '@/types/Common';

const props = defineProps<{
  adminUser: AdminUser,
}>();

const totalCost: Ref<number|null> = ref(null);
let unsubscribePropertyCost: (() => void) | undefined;

onMounted(() => {
  unsubscribePropertyCost = websocket.subscribe(`/property-cost/${props.adminUser!.pk}`, (data: any) => {
    // this callback called when we receive publish in topic from the websocket
    totalCost.value = data.totalCost;
  });
});

onUnmounted(() => {
  unsubscribePropertyCost?.();
});

</script>
```


Add this component into the header of the AdminForth:

```javascript title="./index.ts"
...
const admin = new AdminForth({
  ...
  customization: {
    ...
//diff-add      
    globalInjections: {
//diff-add
      header: '@@/PropertyCost.vue',
//diff-add
    }
  }
});
```

Now, in after-save hook on apartments we will calculate the sum price of all apartments for the realtor and send it to the frontend.


```javascript title="./resources/apartment.ts"
hooks: {
//diff-add
  edit: {
//diff-add
    afterSave: async ({ updates, adminUser, resource, adminforth }) => {
//diff-add
      //  if realtor id is set, recalculate total cost of all apartments
//diff-add
      if (updates.realtor_id) {
//diff-add
        const totalCost = (await adminforth.resource('aparts').list(Filters.EQ('realtor_id', updates.realtor_id)))
//diff-add
          .map((r) => Number(r.price)).reduce((a, b) => a + b, 0);
//diff-add
        adminforth.websocket.publish(`/property-cost/${updates.realtor_id}`, { type: 'message', totalCost });
//diff-add
      }
//diff-add
      return { ok: true }
//diff-add
    }
//diff-add
  },
}
```

### Initial loading

If you will try to load the page now it would not show up initial cost, but should show it once you re-save apartment.

To fix this we can do 2 ways:
- Create a dedicated API to load initial cost on PropertyCost component mount
- Catch connection to websocket, parse `realtor_id` from the topic and stream initial cost

Second way is more elegant and we will use it.

```javascript title="./index.ts"
...

const admin = new AdminForth({
  ...
  auth: {
//diff-add
    websocketSubscribed: async (topic, adminUser) => {
//diff-add
      const [, subject, param] = /^\/(.+?)\/(.+)/.exec(topic) ?? [];
//diff-add
      if (subject === 'property-cost') {
//diff-add
        const userId = param;
//diff-add
        const totalCost = (await admin.resource('aparts').list(Filters.EQ('realtor_id', userId)))
//diff-add
          .map((r) => Number(r.price)).reduce((a, b) => a + b, 0);
//diff-add
        admin.websocket.publish(topic, { type: 'message', totalCost });
//diff-add
      }
//diff-add
    }
  }
  ...
});

```

> 👆 Please not that `adminUser` might be undefined in `websocketSubscribed` callback if unauthorized client subscribes to `/opentopic/` (see authorization section below)

### Subscribing authorization

Currently, any user can subscribe to the any topic and receive published messages.

However you can prevent some users from subscribing to some topics and prevent them to get data streamed to the topic. Or vise-versa you can prevent all users and allow only some users to subscribe to the topic.

In our example though topic already has user id in it, we should explicitly check that user can subscribe to his own topic using `config.auth.websocketTopicAuth`


```javascript title="./index.ts"
...

const admin = new AdminForth({
  ...
  auth: {
//diff-add
    websocketTopicAuth: async (topic: string, adminUser: AdminUser) => {
//diff-add
      if (!adminUser) {
//diff-add
        // don't allow anonymous users to subscribe
//diff-add
        return false;
//diff-add
      }
//diff-add
      const [, subject, param] = /^\/(.+?)\/(.+)/.exec(topic) ?? [];
//diff-add
      logger.info(`Websocket user ${adminUser.username} tries to subscribe to topic ${subject} with param ${param}`);
//diff-add
      if (subject === 'property-cost') {
//diff-add
        return param === String(adminUser.dbUser.id);
//diff-add
      }
//diff-add
      // the panel and the plugins use topics too, keep them open for signed-in users
//diff-add
      return true;
//diff-add
    },
    websocketSubscribed:...
  }
  ...
});
  
``` 

> ☝️ This function is also asked about the topics of AdminForth itself and of its plugins: `/showPage/...` (live updates of an opened record), `/background-jobs-...` (progress of background jobs), `/translation_progress` (i18n) and `/user2fa/...` (the 2FA prompt which the backend opens). If you refuse them, these features stop working and the user sees no reason why. If you prefer to refuse all unknown topics, allow these ones first.

There is still method to bypass this websocketTopicAuth check by using special topic `/opentopic/`. In other words if topic starts with `/opentopic/` it will be allowed to subscribe by any user bypassing `websocketTopicAuth` call at all.
Internally AdminForth uses `/opentopic/` for menu badges and possibly for other internal purposes.

`adminUser` passed to `websocketTopicAuth` is authorized in the same way as for HTTP requests: auth cookie is verified and [auth.adminUserAuthorize](/docs/api/Back/type-aliases/AdminUserAuthorizeFunction) hooks are called. If some hook denies the user, the connection is anonymous, same as without auth cookie, and `adminUser` is `null`.
Established connections are authorized again every 10 seconds, so connection of a user who lost access (e.g. session was revoked, user was deactivated or deleted, or auth token expired) is closed and stops receiving messages.

### Publish authorization

Best way to secure the data published to websoket is use websocketTopicAuth method. It will be called once on subscription and if it will not allow access it will completely prevent user from subscribing to the topic.

However you can move auth check to publish call. It has a third parameter of publish function. Imagine you rewrite `websocketTopicAuth` to allow all users to subscribe to any topic:

```typescript title="./index.ts"
...
websocketTopicAuth: async (topic: string, adminUser: AdminUser) => {
  return true;
},
...
```

(Or you are using `/opentopic/`)

Now you can move the check to publish call:

```typescript title="./index.ts"

admin.websocket.publish(topic, { type: 'message', totalCost }, async (adminUser: AdminUser | null): Promise<boolean> => {
  return !!adminUser && adminUser.dbUser.id === record.realtor_id;
});

```

`adminUser` is `null` when the listener is not signed in, so check it first, as above. A client for which the function fails gets no message.

In this case during publish call it will check all users who subscribed to the topic and do actual publish to only those who are allowed to receive the message. This method requires more CPU resources and generally is not recommended.
