---
description: "Guide to injecting custom Vue UI into AdminForth login, list, show, edit, and create pages, including dropdown items, custom action icons, and row replacements."
---

# Page Injections

In addition to ability to create custom pages and overwrite how fields are rendered, you can also inject custom components in standard AdminForth page. 

For example let's add a custom pie chart to the `list` page of the `aparts` resource. Pie chart will show the distribution of the rooms count and more over will allow to filter the list by the rooms count.

```ts title="./resources/apartments.ts"
{
  resourceId: 'aparts',
  ...
//diff-add
  options: {
//diff-add
    pageInjections: {
//diff-add
      list: {
//diff-add
        afterBreadcrumbs: '@@/ApartsPie.vue',
//diff-add
      }
//diff-add
    }   
//diff-add
  }
}
```

Now create file `ApartsPie.vue` in the `custom` folder of your project:

```html title="./custom/ApartsPie.vue"
<template>
    <div class="max-w-sm w-full bg-white rounded-lg shadow dark:bg-gray-800 p-4 md:p-4 mb-5">
      <PieChart
        v-if="data.length"
        :data="rooms" 
        :options="{
          chart: {
            height: 250,
            events: {
              dataPointSelection: function (event, chartContext, config) {
                if (config.selectedDataPoints[0].length) {
                  const selectedRoomsCount = data[config.dataPointIndex].rooms;
                  list.setFilter({field: 'number_of_rooms', operator: 'eq', value: selectedRoomsCount});
                } else {
                  // clear filter
                  list.setFilter({field: 'number_of_rooms', operator: 'eq', value: undefined});
                }
              }
            }
          },
          dataLabels: {
            enabled: true,
          },
          plotOptions: {
            pie: {
              dataLabels: {
                offset: -10,
                minAngleToShowLabel: 10,
              },
              expandOnClick: true,
            },
          },
        }"
      />
      <div v-else>Loading...</div>
    </div>
  </template>
  
  
  <script setup lang="ts">
  import { onMounted, ref, Ref, computed } from 'vue';
  import { PieChart } from '@/afcl';
  import { callApi } from '@/utils';
  import { useAdminforth } from '@/adminforth';
  
  
  const data: Ref<any[]> = ref([]);

  const { alert, list } = useAdminforth(); 

  const COLORS = ["#4E79A7", "#F28E2B", "#E15759", "#76B7B2", "#59A14F"]
  const rooms = computed(() => {
    return data.value?.map(
      (item, i) => ({
        label: item.rooms + ' rooms',
        amount: item.percentage,
        color: COLORS[i],
      })
    );
  });

  onMounted(async () => {
    try {
    data.value = await callApi({ path: '/api/aparts-by-room-percentages', method: 'GET' });
    } catch (error) {
      alert({
        message: `Error fetching data: ${error.message}`,
        variant: 'danger',
        timeout: 'unlimited'
      });
      return;
    }
  })
  
  </script>
```


Also we have to add an Api to get percentages:

```ts title="/api.ts"
import type { IAdminUserExpressRequest } from 'adminforth';
import express from 'express';
import * as z from 'zod';

....

  app.get(`${ADMIN_BASE_URL}/api/aparts-by-room-percentages/`,
    admin.express.withSchema(
      {
        description: 'Returns apartment room-count percentages for the page injection chart.',
        response: z.array(z.object({
          rooms: z.number(),
          percentage: z.number(),
        })),
      },
      admin.express.authorize(
        async (req: IAdminUserExpressRequest, res: express.Response) => {
        const roomPercentages = await admin.resource('aparts').dataConnector.client.prepare(
          `SELECT 
            number_of_rooms, 
            COUNT(*) as count 
          FROM apartments 
          GROUP BY number_of_rooms
          ORDER BY number_of_rooms;
          `
        ).all()
        

        const totalAparts = roomPercentages.reduce((acc, { count }) => acc + count, 0);

        res.json(
          roomPercentages.map(
            ({ number_of_rooms, count }) => ({
              rooms: number_of_rooms,
              percentage: Math.round(count / totalAparts * 100),
            })
          )
        );
        }
      )
    )
  );
```

Install and import Zod before using this pattern: `pnpm add zod` or `npm install zod`, then `import * as z from 'zod';`. `admin.express.withSchema(...)` will convert the Zod schema to OpenAPI for you.

> ☝️ Please note that we are using [Frontend API](/docs/api/FrontendAPI/interfaces/FrontendAPIInterface/) `list.setFilter({field: 'number_of_rooms', operator: 'eq', value: selectedRoomsCount});` to set filter when we are located on apartments list page

> ☝️ The outer `admin.express.withSchema(...)` wrapper makes this custom Express route appear in `/api/v1/openapi.json` and `/api-docs`.

Here is how it looks:
![alt text](<Page Injections.png>)


## Login page customization

You can also inject custom components to the login page. 

`loginPageInjections.underInputs` and `loginPageInjections.panelHeader` allows to add one or more panels under or over the login form inputs:

![login Page Injections underInputs](<loginPageInjection.png>)

For example:

```ts title="/index.ts"

new AdminForth({
  ...
  customization: {
    loginPageInjections: {
      underInputs: '@@/CustomLoginFooter.vue',
    }
    ...
  }

  ...
})
```

Now create file `CustomLoginFooter.vue` in the `custom` folder of your project:

```html title="./custom/CustomLoginFooter.vue"
<template>
  <div class="text-center text-gray-500 text-sm mt-4">
    {{$t('By logging in, you agree to our')}} <a href="#" class="text-blue-500">{{$t('Terms of Service')}}</a> {{$t('and')}} <a href="#" class="text-blue-500">{{$t('Privacy Policy')}}</a>
  </div>
</template>
```

Also you can add `panelHeader`

```ts title="/index.ts"

new AdminForth({
  ...
  customization: {
    loginPageInjections: {
      underInputs: '@@/CustomLoginFooter.vue',
//diff-add
      panelHeader: '@@/CustomLoginHeader.vue',
    }
    ...
  }

  ...
})
```

Now create file `CustomLoginHeader.vue` in the `custom` folder of your project:

```html title="./custom/CustomLoginHeader.vue"
<template>
    <div class="flex items-center justify-center gap-2">
        <div class="text-2xl text-black dark:text-white font-bold">
          AdminForth
        </div>
    </div>
</template>
```



### Reacting to rejected login attempts

Components injected into `underInputs` and `underLoginButton` get a `failedLoginAttempts` prop, which is incremented every time
the login endpoint answers with an error or the user presses Enter in the password field while an injection keeps the login button disabled. Use it when your injection has to be refreshed for the next attempt, e.g. a captcha widget
has to issue a new token. Such injections can also disable the login button until they are ready, by emitting `update:disableLoginButton`:

```html title="./custom/CustomLoginFooter.vue"
<script setup lang="ts">
import { watch } from 'vue';

const props = defineProps<{ failedLoginAttempts?: number }>();
const emit = defineEmits(['update:disableLoginButton']);

watch(() => props.failedLoginAttempts, () => {
  emit('update:disableLoginButton', true);
  // prepare the injection for the next attempt, then enable the button back
});
</script>
```

### Passing custom parameters to login hooks

Any login page injection can add a parameter to the built-in `/login` request by emitting
`update:setLoginParam` with a name and value. Emit `undefined` as the value to remove the parameter.
For example, a custom CAPTCHA component can pass its token from the provider callbacks:

```vue title="./custom/CustomCaptcha.vue"
<script setup lang="ts">
const emit = defineEmits<{
  (event: 'update:setLoginParam', name: string, value: string | undefined): void;
}>();

// Call these from your CAPTCHA provider's success and expiry callbacks.
function onCaptchaVerified(token: string) {
  emit('update:setLoginParam', 'captchaToken', token);
}

function onCaptchaExpired() {
  emit('update:setLoginParam', 'captchaToken', undefined);
}
</script>
```

The parameter is sent alongside `username`, `password`, and `rememberMe`. The built-in form
owns those three fields, so custom parameters cannot replace them. Login hooks that receive `extra`
can read the custom value from `extra.body`:

```ts title="./index.ts"
auth: {
  beforeLoginAttempt: async ({ extra }) => {
    const captchaToken = extra.body.captchaToken;
    if (!captchaToken || !await verifyCaptchaToken(captchaToken)) {
      return { ok: false, error: 'CAPTCHA verification failed' };
    }
    return { ok: true };
  },
}
```

Wire the component callbacks to your CAPTCHA widget and implement `verifyCaptchaToken` with
server-side verification from your CAPTCHA provider. The [Login Captcha plugin](/docs/tutorial/Plugins/login-captcha/)
provides a ready-made integration.

`beforeLoginConfirmation` and `afterSessionCreated` also receive the login request body through
`extra.body`. These parameters belong to the login request; AdminForth does not automatically use
them to look up users or store them in the session.

When a user confirms a second factor, for example with the [Two-Factor Authentication plugin](/docs/tutorial/Plugins/two-factors-auth/),
`afterSessionCreated` runs after that step and gets the body of its request, without your parameters.
Read them in `beforeLoginConfirmation`, which gets the login request also for these users, and store
them there if you need them later. The login is not complete at that moment. After a direct sign-in
with a passkey `extra.body` is empty in both hooks.

### Replacing the login page

:::warning
Replacing the login page requires ongoing maintenance.

Prefer CSS customization and login page injections over replacing the entire login page. These extension points let you customize the page while retaining the behavior and compatibility maintained by AdminForth.

When replacing the page, you are responsible for preserving the correct form field types and autocomplete attributes, required plugin injection points, and layouts that accommodate additional authentication methods. Missing or modified elements can interfere with password managers, prevent authentication plugins from working correctly, or cause layout issues when new plugins are installed.

Your custom page will not automatically inherit security-related fixes, compatibility improvements, or new integration points added to the default page. You must review and incorporate relevant changes when upgrading AdminForth.

If the existing injection points do not cover your use case, please [open an issue](https://github.com/devforth/adminforth/issues) describing the customization you need before maintaining a separate login page.
:::

`customization.loginPage` replaces the built-in login page with your own component:

```ts title="/index.ts"
new AdminForth({
  ...
  customization: {
    loginPage: '@@/CustomLoginPage.vue',
  }
  ...
})
```

The route keeps the `/login` path and the `login` name, so redirects to the login page (after logout,
on an expired session, from pages that require authentication) open your component. Like for
[custom pages](/docs/tutorial/Customization/customPages/#passing-meta-attributes-to-the-page), you can pass
`{ file, meta }` instead of a path. `meta` is merged into the route meta, e.g. `meta: { title: 'Sign in' }`
changes the browser tab title.

#### Wrapping the built-in login page

If you only need to add something around the login form, wrap the built-in page instead of re-implementing it.
The form, the injections and the `auth` options (`loginPromptHTML`, `loginBackgroundImage`, `demoCredentials` and others) keep working:

```html title="./custom/CustomLoginPage.vue"
<template>
  <div class="relative">
    <LoginView />
    <a href="https://example.com" class="absolute top-4 left-4 z-50 text-sm text-lightPrimary dark:text-darkPrimary">
      ← {{ $t('Back to website') }}
    </a>
  </div>
</template>

<script setup lang="ts">
import LoginView from '@/views/LoginView.vue';
</script>
```

#### Writing a login page from scratch

A login page written from scratch has to implement the following contract:

1. Send credentials to the `/login` endpoint with `callAdminForthApi`:
   `{ username, password, rememberMe }`, plus parameters emitted by injections via `update:setLoginParam`
   (hooks read them from `extra.body`). Show the "Remember me" checkbox only when `coreStore.config.rememberMeDuration` is set.
2. Handle the response:
   - `error` — the attempt was rejected, show the message and increment `failedLoginAttempts`;
   - `redirectTo` — one more step is required, e.g. a two-factor code: call `userStore.authorize()`,
     `await coreStore.fetchMenuAndResource()` and `router.push(resp.redirectTo)`;
   - otherwise — call `await userStore.finishLogin()`, it opens the page from the `next` query parameter or the home page.
3. Keep `name="username" autocomplete="username"` and `type="password" autocomplete="current-password"` on the inputs,
   otherwise password managers will not fill them.
4. Render `coreStore.config.loginPageInjections` (`panelHeader`, `underInputs`, `underLoginButton`) with the
   `meta` and `failedLoginAttempts` props and the `update:setLoginParam`, `update:disableLoginButton` and
   `update:oauthRedirecting` events. Keep the button disabled while at least one injection disables it. Plugins such as [OAuth](/docs/tutorial/Plugins/oauth/),
   [Two-Factor Authentication](/docs/tutorial/Plugins/two-factors-auth/) passkeys and
   [Login Captcha](/docs/tutorial/Plugins/login-captcha/) add their buttons and widgets through these injections.
5. `loginPromptHTML`, `loginBackgroundImage`, `loginBackgroundPosition`, `removeBackgroundBlendMode` and `demoCredentials`
   are rendered by the built-in page only. Read them from `coreStore.config` if your page should support them
   (`loginPromptHTML` is loaded by `coreStore.getLoginFormConfig()`).

A minimal page which implements the contract:

```html title="./custom/CustomLoginPage.vue"
<template>
  <div class="flex items-center justify-center min-h-screen bg-lightHtml dark:bg-darkHtml">
    <Spinner v-if="oauthRedirecting" class="w-10 h-10" />
    <div v-show="!oauthRedirecting" class="w-full max-w-[400px] p-6 bg-lightLoginViewBackground dark:bg-darkLoginViewBackground rounded-default shadow">
      <component
        v-for="(c, index) in coreStore.config?.loginPageInjections.panelHeader"
        :key="`panel-header-${index}`"
        :is="getCustomComponent(formatComponent(c))"
        :meta="formatComponent(c).meta"
        @update:setLoginParam="setLoginParam"
      />
      <form class="flex flex-col gap-4" @submit.prevent>
        <Input v-model="username" type="text" name="username" autocomplete="username" class="w-full"
          :placeholder="coreStore.config?.usernameFieldName" required />
        <Input v-model="password" type="password" name="password" autocomplete="current-password" class="w-full"
          placeholder="••••••••" required @keydown.enter="login" />
        <Checkbox v-if="coreStore.config?.rememberMeDuration" v-model="rememberMe">
          {{ $t('Remember me') }}
        </Checkbox>
        <component
          v-for="(c, index) in coreStore.config?.loginPageInjections.underInputs"
          :key="`under-inputs-${index}`"
          :is="getCustomComponent(formatComponent(c))"
          :meta="formatComponent(c).meta"
          :failedLoginAttempts="failedLoginAttempts"
          @update:disableLoginButton="setDisableLoginButton(`under-inputs-${index}`, $event)"
          @update:setLoginParam="setLoginParam"
        />
        <Button @click="login" :loader="inProgress" :disabled="inProgress || disableLoginButton">
          {{ $t('Login to your account') }}
        </Button>
        <component
          v-for="(c, index) in coreStore.config?.loginPageInjections.underLoginButton"
          :key="`under-login-button-${index}`"
          :is="getCustomComponent(formatComponent(c))"
          :meta="formatComponent(c).meta"
          :failedLoginAttempts="failedLoginAttempts"
          @update:disableLoginButton="setDisableLoginButton(`under-login-button-${index}`, $event)"
          @update:setLoginParam="setLoginParam"
          @update:oauthRedirecting="oauthRedirecting = $event"
        />
        <p v-if="error" class="text-sm text-red-600 dark:text-red-400">{{ error }}</p>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Button, Checkbox, Input, Spinner } from '@/afcl';
import { useCoreStore } from '@/stores/core';
import { useUserStore } from '@/stores/user';
import { callAdminForthApi, formatComponent, getCustomComponent } from '@/utils';

const coreStore = useCoreStore();
const userStore = useUserStore();
const router = useRouter();

const username = ref('');
const password = ref('');
const rememberMe = ref(false);
const error = ref<string | null>(null);
const inProgress = ref(false);
// injections which keep the login button disabled
const loginButtonDisabledBy = ref(new Set<string>());
const disableLoginButton = computed(() => loginButtonDisabledBy.value.size > 0);
const failedLoginAttempts = ref(0);
// the OAuth plugin hides the form while it redirects to the provider
const oauthRedirecting = ref('start_oauth' in useRoute().query);
const loginParams = new Map<string, unknown>();

function setDisableLoginButton(injection: string, value: boolean) {
  loginButtonDisabledBy.value[value ? 'add' : 'delete'](injection);
}

function setLoginParam(name: string, value: unknown) {
  if (value === undefined) {
    loginParams.delete(name);
  } else {
    loginParams.set(name, value);
  }
}

async function login() {
  inProgress.value = true;
  const resp = await callAdminForthApi({
    path: '/login',
    method: 'POST',
    body: {
      ...Object.fromEntries(loginParams),
      username: username.value,
      password: password.value,
      rememberMe: rememberMe.value,
    },
  });
  if (resp.error) {
    error.value = resp.error;
    failedLoginAttempts.value++;
    inProgress.value = false;
  } else if (resp.redirectTo) {
    // one more step is required, e.g. a two-factor code
    userStore.authorize();
    await coreStore.fetchMenuAndResource();
    await router.push(resp.redirectTo);
  } else {
    await userStore.finishLogin();
  }
}
</script>
```

## List view page injections shrinking: thin enough to shrink?


When none of `bottom`, `beforeBreadcrumbs`, `beforeActionButtons`, `afterBreadcrumbs` injections are set in list table, the table tries to shrink into viewport for better UX. In other words, in this default mode it moves scroll from body to the table itself:

![alt text](<Group 15.png>)


However if one of the above injections is set, the table will not try to shrink it's height into viewport and will have a fixed height. We apply this behavior because generally page injection might take a lot of height and table risks to be too small to be usable. So vertical scroll is moved to the body (horizontal scroll is still on the table):

![alt text](<Group 17.png>)


However, if you intend to use injection as a small panel, you can set `meta.thinEnoughToShrinkTable` to `true` in the injection instantiation:

```ts title="/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      list: {
        bottom: {
          file: '@@/<ComponentForBottomPanel>.vue',
          meta: {
            thinEnoughToShrinkTable: true,
          }
        }
      }
    }
  }
}
```

![alt text](<Group 19.png>)

If at least one injection will not set or will not define `meta.thinEnoughToShrinkTable` as `true`, the table will not try to shrink into viewport.


## Three dots menu customization

You can also inject custom components to the three dots menu on the top right corner of the page.


![alt text](<Group 4.png>)

```ts title="/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      show: {
          threeDotsDropdownItems: [
            '@@/CheckReadingTime.vue',
          ]
      }
    }
  }
}
```

Now create file `CheckReadingTime.vue` in the `custom` folder of your project:

```html title="./custom/CheckReadingTime.vue"
<template>
  <div class="text-gray-500 text-sm">
    <div class="cursor-pointer flex gap-2 items-center">
      Check reading time
    </div>
  </div>
</template>

<script setup>
import { getReadingTime} from "text-analyzer";
import { useAdminforth } from '@/adminforth';

defineExpose({
  click,
});

const { alert } = useAdminforth();

function checkReadingTime() {
  const text = document.querySelector('[data-af-column="description"]')?.innerText;
  if (text) {
    const readingTime = getReadingTime(text);
    alert({
      message: `Reading time: ${readingTime.minutes} minutes`,
      variant: 'success',
    });
  }
}

function click() {
  checkReadingTime();
}

</script>
```

For this demo we will use text-analyzer package:


```bash 
cd custom
pnpm i text-analyzer
```


> ☝️ Expose a `click` method via `defineExpose({ click })` and do **not** add `@click` handlers inside the component template. AdminForth wraps each `threeDotsDropdownItems` component in a menu item that calls the exposed `click()` method on click or keyboard activation and closes the dropdown automatically. Using both `@click` in the template and `defineExpose({ click })` will run your handler twice.

> ☝️ You can also call `list.closeThreeDotsDropdown()` from the AdminForth [Frontend API](/docs/api/FrontendAPI/interfaces/FrontendAPIInterface/) if you need to close the dropdown programmatically.

## List table custom action icons


`customActionIcons` allows to add custom actions to the list page

![alt text](<Group 3.png>)


```ts title="/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      list: {
          customActionIcons: [
            '@@/SearchForApartmentInGoogle.vue',
          ]
      }
    }
  }
}
```


Now create file `SearchForApartmentInGoogle.vue` in the `custom` folder of your project:

```html title="./custom/SearchForApartmentInGoogle.vue"
<template>
    <Tooltip>
        <a :href="`https://google.com?q=${record.title}`">
            <IconCardSearch class="w-5 h-5 me-2"/>
        </a>

        <template #tooltip>
            {{$t('Search for competitive apartments in Google')}}
        </template>
    </Tooltip>
</template>

<script setup lang="ts">
import { IconCardSearch } from '@iconify-prerendered/vue-mdi';
import Tooltip from '@/afcl/Tooltip.vue';
import type { AdminForthResourceColumnCommon, AdminForthResourceCommon, AdminUser } from '@/types/Common';

const props = defineProps<{
  column: AdminForthResourceColumnCommon;
  record: any;
  meta: any;
  resource: AdminForthResourceCommon;
  adminUser: AdminUser
}>();
</script>
```

Install used icon:

```sh
cd custom
pnpm i @iconify-prerendered/vue-mdi
```

## List table row replace injection

`tableRowReplace` lets you fully control how each list table row is rendered. Instead of the default table `<tr>…</tr>` markup, AdminForth will mount your Vue component per record and use its returned DOM to display the row. Use this when you need custom row layouts, extra controls, or conditional styling that goes beyond column-level customization.

Supported forms:
- Single component: `pageInjections.list.tableRowReplace = '@@/MyRowRenderer.vue'`
- Object form with meta: `pageInjections.list.tableRowReplace = { file: '@@/MyRowRenderer.vue', meta: { /* optional */ } }`
- An array may contain only one element, with more AdminForth does not start.

Example configuration:

```ts title="/resources/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      list: {
        tableRowReplace: {
          file: '@@/ApartRowRenderer.vue',
          meta: {
            // You can pass any meta your component may read
          }
        }
      }
    }
  }
}
```

Minimal component example (decorate default row with a border):

```vue title="/custom/ApartRowRenderer.vue"
<template>
  <tr class="border border-gray-200 dark:border-gray-700 rounded-sm">
    <slot />
  </tr>
  
</template>

<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps<{
  record: any
  resource: any
  meta: any
  adminUser: any
}>();
</script>
```

Component contract:
- Inputs
  - `record`: the current record object
  - `resource`: the resource config object
  - `meta`: the meta object passed in the injection config
- Slots
  - Default slot: the table’s standard row content (cells) will be projected here. Your component can wrap or style it.
- Output
  - Render a full `<tr>…</tr>` fragment. For example, to replace the standard set of cells with a single full‑width cell, render:

```vue
<tr>
  <td :colspan="columnsCount">
    <slot />
  </td>
</tr>
```

Notes and tips:
- Requirements:
  - Required `<tr></tr>` structure around `<slot />`

## List table three dots menu injection

`customActionIconsThreeDotsMenuItems` allows to inject component inside three dots menu for each recod in list table.

```ts
  options: {
    pageInjections: {
      list: {
        customActionIconsThreeDotsMenuItems: {
          file: '@@/ApartRowRenderer.vue',
          meta: {
            // You can pass any meta your component may read
          }
        }
      }
    }
  }
```


## List table beforeActionButtons

`beforeActionButtons` allows injecting one or more compact components into the header bar of the list page, next to the default action buttons (`Create`, `Filter`, three‑dots menu). Use it for small inputs (quick search, toggle, status chip) rather than large panels.

![alt text](<Group 5.png>)

```ts title="/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      list: {
        beforeActionButtons: {
          file: '@@/UniversalQuickSearch.vue',
          meta: {
            thinEnoughToShrinkTable: true
          }
        }
      }
    }
  }
}
```

Multiple components:

```ts
beforeActionButtons: [
  {
    file: '@@/UniversalQuickSearch.vue',
    meta: { thinEnoughToShrinkTable: true }
  },
  {
    file: '@@/RecordsSummary.vue',
    meta: { thinEnoughToShrinkTable: true }
  }
]
```

> ☝️ Keep these components visually light; wide or tall content should use `afterBreadcrumbs` or `bottom` instead.

### Narrow screens

The header lays out by its own width, not by the width of the screen, because the sidebar and the agent panel take space too:

- below 896px the injected components take a full row under the title and the buttons;
- from 896px the title, the injected components and the buttons share one row, the components stand to the left of the buttons.

Buttons of bulk actions show up in a floating bar in place of the pagination when rows are checked, so they never push the components, the buttons or the table around.

The header is a Tailwind [size container](https://github.com/tailwindlabs/tailwindcss-container-queries) named `header`, so a component can follow it with `@4xl/header:` variants. For example, a search input fills its row on a narrow header and gets a fixed width in the single row of a wide one:

```html title="./custom/UniversalQuickSearch.vue"
<template>
  <div class="w-full @4xl/header:w-64">
    <Input v-model="term" fullWidth :placeholder="$t('Search')" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Input } from '@/afcl';

const term = ref('');
</script>
```

## Showing injection only to some users

Any resource page injection can have an `isVisible` callback. It is called on the backend every time the resource is loaded, and when it returns `false` the injection is not sent to the frontend, so the user does not see it:

```ts title="/apartments.ts"
{
  resourceId: 'aparts',
  ...
  options: {
    pageInjections: {
      list: {
        threeDotsDropdownItems: [
          {
            file: '@@/GenerateReport.vue',
            //diff-add
            isVisible: ({ adminUser }) => adminUser.dbUser.role === 'superadmin',
          },
        ],
      },
    },
  },
}
```

`isVisible` only hides the component. If the component calls your own endpoint, check the same rule in the endpoint too.

## Global Injections

You have opportunity to inject custom components to the global layout. For example, you can add a custom items into user menu

* `config.customization.globalInjections.userMenu`:

![alt text](<Group 6.png>)

use `closeUserMenuDropdown();` to close the dropdown after the item is clicked.

```ts title="/index.ts"
{
  ...
  customization: {
    globalInjections: {
      userMenu: [
        '@@/CustomUserMenuItem.vue',
      ]
    }
  }
  ...
}
```

Now create file `CustomUserMenuItem.vue` in the `custom` folder of your project:

```html title="./custom/CustomUserMenuItem.vue"
<template>
  <div @click="openCustomPage" class="cursor-pointer flex px-4 py-2 text-sm flex items-center">
    Custom Page
  </div>
</template>

<script setup>
import { useAdminforth } from '@/adminforth';

const { alert, closeUserMenuDropdown } = useAdminforth()

function openCustomPage() {
  alert({
    message: 'Custom page is opened',
    variant: 'success',
  });
  closeUserMenuDropdown();
}
</script>
```


Also there are:

* `config.customization.globalInjections.header`
* `config.customization.globalInjections.sidebar`
* `config.customization.globalInjections.sidebarTop` — renders inline at the very top of the sidebar, on the same row with the logo/brand name. If the logo is hidden via `showBrandLogoInSidebar: false`, this area expands to the whole row width.
* `config.customization.globalInjections.everyPageBottom`

Unlike `userMenu`, `header` and `sidebar` injections, `everyPageBottom` will be added to the bottom of every page even when user is not logged in.
You can use it to execute some piece of code when any page is loaded. For example, you can add welcoming pop up when user visits a page.

```ts title="/index.ts"
{
  ...
  customization: {
    globalInjections: {
      userMenu: [
        '@@/CustomUserMenuItem.vue',
//diff-remove
      ]
//diff-add
      ],
//diff-add
      everyPageBottom: [
//diff-add
        '@@/AnyPageWelcome.vue',
//diff-add
      ]
    }
  }
  ...
}
```

Now create file `AnyPageWelcome.vue` in the `custom` folder of your project:

```html title="./custom/AnyPageWelcome.vue"
<template></template>

<script setup>
import { onMounted } from 'vue';
import { useAdminforth } from '@/adminforth';

const { alert } = useAdminforth();

onMounted(() => {
  alert({
    message: 'Welcome!',
    variant: 'success',
  });
});
</script>
```

## Sidebar Top Injection

You can place compact controls on the very top line of the sidebar, next to the logo/brand name:

```ts title="/index.ts"
new AdminForth({
  ...
  customization: {
    globalInjections: {
      sidebarTop: [
        '@@/QuickSwitch.vue',
      ],
    }
  }
})
```

If you hide the logo with `showBrandLogoInSidebar: false`, components injected via `sidebarTop` will take the whole line width.

## Injection order

Most of injections accept an array of components. By defult the order of components is the same as in the array. You can use standard array methods e.g. `push`, `unshift`, `splice` to put item in desired place.

However, if you want to control the order of injections dynamically, which is very handly for plugins, you can use `meta.afOrder` property in the injection instantiation. The higher the number, the earlier the component will be rendered. For example

```ts title="/index.ts"
{
  ...
  customization: {
    globalInjections: {
      userMenu: [
        {
          file: '@@/CustomUserMenuItem.vue',
          meta: { afOrder: 10 }
        },
        {
          file: '@@/AnotherCustomUserMenuItem.vue',
          meta: { afOrder: 20 }
        },
        {
          file: '@@/LastCustomUserMenuItem.vue',
          meta: { afOrder: 5 }
        },
      ]
    }
  }
  ...
}
```

## Order of components inserted by plugins

For plugins, the plugin developers encouraged to use `meta.afOrder` to control the order of injections and allow to pass it from plugin options.

For example "OAuth2 plugin", when registers a login button component for login page injection, uses `meta.afOrder` and sets it equal to 'YYY' passed in plugin options:

```ts title="/index.ts"
// plugin CODE
adminforth.config.customization.loginPageInjections.underLoginButton.push({
    file: '@@/..vue',
    meta: {
      afOrder: this.pluginOptions.YYY || 0
    }
 })
```

So you can just pass `YYY` option to the plugin to control the order of the injection.

## Custom scripts in head

If you want to inject tags in your html head:

```ts title='./index.ts'

customization: {
  ...
  customHeadItems: [
    {
      tagName: 'script',
      attributes: { async: 'true', defer: 'true' },
      innerCode: "console.log('Hello from HTML head')"
    }
  ],
...
}

```