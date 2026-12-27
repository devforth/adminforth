---
title: Two-Factor Authentication Plugin
description: "Guide to the Two-Factor Authentication plugin, including installation, TOTP or passkey setup, rollout rules, and per-user exceptions for stronger admin login security."
slug: /tutorial/Plugins/two-factors-auth
---
import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# Two-Factor Authentication Plugin

The Two-Factor Authentication Plugin provides an additional layer of security to the application by requiring users to provide a second form of authentication in addition to their password. This plugin supports  authenticator apps.

Plugin supports next 2FA methods:
- TOTP (Time-based One-Time Password) via authenticator apps (Google Authenticator, Authy, Microsoft Authenticator, etc)
- Upgrade to Passkeys (WebAuthn) alongside TOTP (with TOTP as alternative method)

Also it supports both:

- Multi-Factor Authentication (MFA): asking for 2FA on every login (or single WebAuthn passkey login)
- Step-Up MFA: asking for 2FA again on critical operations (custom actions, secure save etc)


## Installation

``` bash
pnpm add @adminforth/two-factors-auth --save
```

To import:

```ts title="/adminuser.ts"
import TwoFactorsAuthPlugin from '@adminforth/two-factors-auth';
```

Plugin required some additional setup, to make it work properly. It should be added to the resource auth resource. In our example we will add it to the user resource .

```ts title='./schema.prisma'
model adminuser {
  id            String     @id
  created_at    DateTime
  email         String   @unique
  role          String
  password_hash String
//diff-add
  secret2fa     String?
}
```

Then:

```bash
pnpm makemigration --name add-2fa-secret ; pnpm migrate:local
```

And add it to `adminuser.ts`

```ts tittle="./resources/adminuser.ts"
{
    table: 'adminuser',
//diff-add
    plugins: [
//diff-add
        new TwoFactorsAuthPlugin ({ twoFaSecretFieldName: 'secret2fa', timeStepWindow: 1 }),
//diff-add
    ],
    columns: [
        ...
//diff-add
        {
//diff-add
            name: 'secret2fa',
//diff-add
            type: AdminForthDataTypes.STRING,
//diff-add
            showIn: { all: false },
//diff-add
            backendOnly: true,
//diff-add
        }
    ],
  }
```

> 💡 **Note**: Time-Step Size
>
> By default, `timeStepWindow` is set to `1`, which means the Two-Factor Authentication Plugin will check the current 30-second time-step, as well as one step before and after, to validate a TOTP code. This aligns with [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) best practices to accommodate slight clock drift between the server and the user's device.
>
> For example, if a code is generated between **12:00:00** and **12:00:30**, it will typically expire at **12:00:30**. However, with a `timeStepWindow` of `1`, the plugin will continue to accept it up to **12:00:59** (the “next” 30-second step), preventing users from being locked out if their device clock is a few seconds off. Once the clock hits **12:01:00**, that previous code will be treated as expired.
>
> If you find users frequently encountering code mismatches due to clock drift, you can increase `timeStepWindow` to `2`. **However, be cautious: larger windows can reduce overall security!**
>
> ❗ With `timeStepWindow` set to `0`, the plugin accepts only the code of the current 30-second step: a code entered just after the step changes, or generated on a device whose clock is a few seconds off, is rejected.

Thats it! Two-Factor Authentication is now enabled:
![alt text](image-1.png)

## Disabling Two-Factor Authentication locally

If it is not convenient to enter the code every time during local development, you can disable Two-Factor Authentication for the dev environment using `usersFilterToApply` option:

```ts title='./index.ts'

    plugins: [
        new TwoFactorsAuthPlugin ({
          twoFaSecretFieldName: 'secret2fa',
//diff-add
          usersFilterToApply: (adminUser: AdminUser) => {
//diff-add
            // if this method returns true, 2FA will be enforced for this user, if returns false - 2FA will be disabled
//diff-add
            if (process.env.NODE_ENV === 'development') {
//diff-add
              return false;
//diff-add
            }
//diff-add
            return true;
//diff-add
          },
        }),
    ],
```

> Note: you can enable it temporarey while testing two-factor authentication flow locally and then disable.

## Select which users should use Two-Factor Authentication

By default plugin enforces Two-Factor Authentication for all users.

If you wish to enforce 2FA only for specific users, you can again use `usersFilterToApply` option:

```ts title='./adminuser.ts'
  usersFilterToApply: (adminUser: AdminUser) => {
    // disable 2FA for users which email is 'adminforth' or 'adminguest'
    return !(['adminforth', 'adminguest'].includes(adminUser.dbUser.email));
  },
```

Other users (for whom this function returns false) will not be even suggested to setup 2FA and it will be not requested for them, nor on login, nor on step-up MFA requests (such requests will be automatically passed for them without any popups)

### Control 2FA per-user via DB field

You can even add a boolean column to the user table to store whether the user should use 2FA or not:

In `schema.prisma`:

```ts title='./schema.prisma'
model adminuser {
  id            String     @id
  created_at    DateTime
  email         String   @unique
  role          String
  password_hash String
  secret2fa     String?
  //diff-add
  use2fa        Boolean?  @default(false)
}
```

Then run:

```bash
pnpm makemigration --name add-use2fa ; pnpm migrate:local
```

Then in `adminuser.ts`:


```ts title='./adminuser.ts'
import { ActionCheckSource, type AdminUser } from 'adminforth';

{
    resourceId: 'adminuser',
    ...
    columns: [
        ...
        {
            name: 'use2fa',
            type: AdminForthDataTypes.BOOLEAN,
        }
        ...
    ],
    options: {
      allowedActions: {
        delete: async ({ adminUser }: { adminUser: AdminUser }) => {
          // only superadmin can delete users
          return adminUser.dbUser.role === 'superadmin';
        },
        create: async ({ adminUser }: { adminUser: AdminUser }) => {
          // only superadmin can create users
          return adminUser.dbUser.role === 'superadmin';
        },
        edit: async ({ adminUser, source, meta }: { adminUser: AdminUser, source: ActionCheckSource, meta: any }) => {
          if (source === ActionCheckSource.DisplayButtons) {
            // a page asks which buttons to show, there is no record yet
            return true;
          }
          // user can modify only his own record, except the role
          return adminUser.dbUser.id === meta.oldRecord?.id && !('role' in (meta.newRecord ?? {}));
        },
      }
    },
    plugins: [
        new TwoFactorsAuthPlugin ({
          twoFaSecretFieldName: 'secret2fa',
          usersFilterToApply: (adminUser: AdminUser) => {
            return adminUser.dbUser.use2fa;
          },
        }),
    ],
}
```

## Allow Specific Users to Skip Two-Factor Authentication Setup

By default, all users are required to setup Two-Factor Authentication if it is enabled (enforced).

If you want to allow specific users to **skip** the 2FA setup (but still suggest it as optional possibility), you can use the `usersFilterToAllowSkipSetup` option:

```ts title='./adminuser.ts'
...
plugins: [
  new TwoFactorsAuthPlugin ({
    twoFaSecretFieldName: 'secret2fa',
    ...
  //diff-add
    usersFilterToAllowSkipSetup: (adminUser: AdminUser) => {
      //diff-add
      // allow skip setup 2FA for users which email is 'adminforth' or 'adminguest'
      //diff-add
      return (['adminforth', 'adminguest'].includes(adminUser.dbUser.email));
      //diff-add
    },
  }),
],
...
```

So such users will have suggestion to setup 2FA, but will be able to skip it with "Skip for now" button.

## Calling 2FA modal from backend
If you wan't to call 2FA verification modal from the backend for verification, you can use

```ts
t2fa.verifyAuto(adminUser);
```
This method opens 2FA verification modal at the frontend and then returns verification result.
The modal is shown only in the same browser tab/window which made the backend request.
`verifyAuto` calls that reach the tab within a second, for example when an action runs for several selected records, share one modal: it lists up to 20 actions, and one verification confirms all of them. The next actions wait for another modal.
Because of this, `verifyAuto` must be called from a browser-initiated request handled by AdminForth request context, for example from an endpoint wrapped with `admin.express.authorize`.
 
Here is an example:

```ts title="./api.ts"
  //diff-add
  app.get(`${admin.config.baseUrl}/api/test2faCall/`,
  //diff-add
    admin.express.authorize(
      //diff-add
      async (_req: IAdminUserExpressRequest, res: Response) => {
        //diff-add
        const { adminUser } = _req;
        //diff-add
        //diff-add
        const t2fa = admin.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
        //diff-add
        const verifyResult = await t2fa.verifyAuto(adminUser);
        //diff-add
        if (verifyResult.ok) {
          //diff-add
          //some critical action
          //diff-add
          return res.json({ ok: "true" });
        //diff-add
        }
        //diff-add
        res.json({ok: "false", message: "Verification failed"})
      //diff-add
      }
    //diff-add
    )
  //diff-add
  );
```

Under the hood, this metod uses websocket.

To tell the user what they confirm, pass a short description of the action as the second argument:

```ts
const verifyResult = await t2fa.verifyAuto(adminUser, `Approve a $${amount} bonus for ${employee.name}`);
```

The 2FA modal lists the description under **You are approving**. When an AI agent runs the action through the [MCP server](/docs/tutorial/Plugins/mcp/), the modal opened from the agent's confirmation link shows the description instead of the raw arguments of the agent's call.

`verifyAuto` also works in a tool call of the MCP server. There is no browser tab to show the modal in, so a missing verification stops the whole call, and the agent gets a link to [confirm the action in the admin panel](/docs/tutorial/Plugins/mcp/#actions-that-require-2fa), where the action runs again. Call `verifyAuto` before the action changes anything, otherwise the changes made before it happen twice.

## Manual Step-Up MFA (Two-Factor re-authentication on critical operations)
But if you websocket doesn't work in you application, or you wan't to perform verification manually, here are manual verification examples

### Request 2FA on custom Actions

You might want to to allow to call some custom critical/money related actions with additional 2FA approval. This eliminates risks caused by user cookies theft by some virous/doorway software after login.

To do it, first, create frontend custom component which wraps and intercepts click event to menu item, and in click handler do a call to `get2FaConfirmationResult` frontend API exposed by this plugin. This is awaitable call wich shows 2FA popup with the passed title and a **Cancel** button, and asks user to authenticate with 2nd factor: a user with a passkey clicks **Use passkey** to start the passkey prompt, with ability to fallback to TOTP, other users enter a TOTP code. During the [grace period](#step-up-authentication-grace-period) the popup only asks to **Approve** the action. Pass `{ details }` as the third argument, `get2FaConfirmationResult(title, undefined, { details })`, to show a text under the title, or `{ items }` to list several actions that one verification confirms. The popup checks the TOTP code and stays open until the user enters a correct code or cancels it. Instead of the code, it returns a token that confirms the checked code for 1 minute, so `verify` does not check the code a second time.

```ts title='/custom/RequireTwoFaGate.vue'
<template>
  <div class="contents" @click.stop.prevent="onClick">
    <slot />  <!-- render action default content - button/icon -->
  </div>
</template>

<script setup lang="ts">
  import { useTwoFactorsAuth } from '@/custom/plugins/TwoFactorsAuthPlugin/use2faApi.ts';

  const { get2FaConfirmationResult } = useTwoFactorsAuth();
  const emit = defineEmits<{ (e: 'callAction', payload?: any): void }>();
  const props = defineProps<{ disabled?: boolean; meta?: Record<string, any> }>();

  async function onClick() {
    if (props.disabled) {
      return;
    }
  
    const verificationResult = await get2FaConfirmationResult(); // this will ask user to enter code
    emit('callAction', { verificationResult }); // then we pass this verification result to action (from fronted to backend)
  }
</script>
```

Now we need to use verification result which we got from user on frontend, inside of backend action handler and verify that it is valid (and not expired):

```ts title='/adminuser.ts'
options: {
  actions: [
    {
      name: 'Auto submit',
      icon: 'lucide:play',
      allowed: () => true,
      action: async ({ recordId, adminUser, adminforth, response, extra }) => {
        //diff-add
        const t2fa = adminforth.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
        //diff-add
        const result = await t2fa.verify((extra as any)?.verificationResult, {
        //diff-add
          adminUser: adminUser,
        //diff-add
          userPk: adminUser.pk as string,
        //diff-add
          extra: extra,
        //diff-add
        });

        //diff-add
        if ('error' in result) {
          //diff-add
          return { ok: false, error: result.error, code: result.code };
          //diff-add
        }
        //diff-add
        await adminforth
        //diff-add
          .getPluginByClassName<AuditLogPlugin>('AuditLogPlugin')
          //diff-add
          .logCustomAction({
            //diff-add
            resourceId: 'aparts',
            //diff-add
            recordId: null,
            //diff-add
            actionId: 'visitedDashboard',
            //diff-add
            oldData: null,
            //diff-add
            data: { dashboard: 'main' },
            //diff-add
            user: adminUser,
            //diff-add
          });

          //your critical action logic 
      
        return { ok: true, successMessage: 'Auto submitted' };
      },
      showIn: { showButton: true, showThreeDotsMenu: true, list: true },
      //diff-add
      customComponent: '@@/RequireTwoFaGate.vue',
    },
  ],
}
```

Pass the verification result to `t2fa.verify` as is, even when the action was called without it, and return the `code` of a failed verification together with the error. `verify` lets users excluded by `usersFilterToApply` and users in the [grace period](#step-up-authentication-grace-period) through without a verification result, and returns the `TWO_FACTOR_REQUIRED` code for everyone else, so callers such as AI agents can tell that the action needs a second factor. The [MCP server](/docs/tutorial/Plugins/mcp/#actions-that-require-2fa) then lets the user confirm the action in the admin panel.

### Verification error codes

A failed `verify` returns `{ error, code }`, and a failed `verifyAuto` returns `{ ok: false, error, code }`. In a tool call of the MCP server a failed `verifyAuto` does not return: it stops the call, and the agent gets the error. The `code` is one of `TwoFactorErrorCode`, exported by the plugin:

| Code | Meaning |
|------|---------|
| `TWO_FACTOR_REQUIRED` | No verification result was passed, and the user is not excluded from 2FA or in the grace period. |
| `TWO_FACTOR_INVALID` | The TOTP code is wrong or expired, the code confirmation returned by the popup expired, or the passkey is invalid. |
| `TWO_FACTOR_RATE_LIMITED` | The user entered wrong TOTP codes too often, or the `beforeOtpCheck` hook rejected the attempt. Only wrong and reused codes count as attempts, at login and for step-up verification, and by default a user gets 30 attempts per minute, 300 per hour and 1000 per day. See [TOTP code rate limit](#totp-code-rate-limit) and [Limit TOTP attempts by IP](#limit-totp-attempts-by-ip). |
| `TWO_FACTOR_NOT_SET_UP` | The user has not set up 2FA yet. |
| `USER_NOT_FOUND` | The user no longer exists. |
| `UNSUPPORTED_CONFIRMATION_MODE` | The verification result has an unknown `mode`. |
| `BROWSER_CONTEXT_REQUIRED` | `verifyAuto` was called outside a browser request and outside a tool call of the MCP server, so there is no browser tab to show the modal in. |
| `VERIFICATION_CANCELLED` | The user closed the modal opened by `verifyAuto`. |
| `VERIFICATION_TIMEOUT` | The user did not answer the modal opened by `verifyAuto` within 5 minutes. |
| `VERIFICATION_DELIVERY_FAILED` | The browser tab that sent the request has no live websocket connection, so `verifyAuto` could not show the modal. Reload the page and try again. |
| `INVALID_VERIFICATION_SESSION` | The modal answered a `verifyAuto` session that is invalid or belongs to another user. |
| `INTERNAL_ERROR` | The verification failed with an unexpected error. |

### Request 2FA for create/edit (secure save gating)

To protect create and edit operations, use a Save Interceptor injected on the page to gate the save with 2FA, and forward the result to the backend for verification. This avoids wrapping the Save button and works with the default UI.

Frontend (Save Interceptor component injected via pageInjections):

```vue title='/custom/SaveInterceptor.vue'
<script setup>
import { useAdminforth } from '@/adminforth';
import { useTwoFactorsAuth } from '@/custom/plugins/TwoFactorsAuthPlugin/use2faApi.ts';

const { get2FaConfirmationResult } = useTwoFactorsAuth();
const { registerSaveInterceptor } = useAdminforth();

registerSaveInterceptor(async ({ action, values, resource }) => {
  // action is 'create' or 'edit'
  const confirmationResult = await get2FaConfirmationResult('Confirm to save changes');
  if (!confirmationResult) {
    return { ok: false, error: 'Two-factor authentication cancelled' };
  }
  // Pass data to backend; the view will forward extra.confirmationResult to meta.confirmationResult
  return { ok: true, extra: { confirmationResult } };
});
</script>

<template></template>
```

Resource injection (edit/create):

```ts
options: {
  pageInjections: {
    edit: { bottom: [{ file: '@@/SaveInterceptor.vue' }] },
    create: { bottom: [{ file: '@@/SaveInterceptor.vue' }] },
  }
}
```
Note: You can use any injection which executes JS on a page where Save bottom is rendered, not only bottom

Backend (resource hook verification):

```ts
// Inside resource config
hooks: {
  edit: {
    beforeSave: async ({ adminUser, adminforth, extra }) => {
      const t2fa = adminforth.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
      if (!t2fa) {
        return { ok: false, error: 'TwoFactorsAuthPlugin is not configured' };
      }

      const confirmationResult = extra?.body?.meta?.confirmationResult;
      if (!confirmationResult) {
        return { ok: false, error: 'Two-factor authentication confirmation result is missing' };
      }

      const verifyRes = await t2fa.verify(confirmationResult, {
        adminUser,
        userPk: adminUser.pk as string,
        extra
      });
      if (!verifyRes || 'error' in verifyRes) {
        return { ok: false, error: verifyRes?.error || 'Two-factor verification failed' };
      }
      return { ok: true };
    },
  },
  create: {
    beforeSave: async ({ adminUser, adminforth, extra }) => {
      const t2fa = adminforth.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
      if (!t2fa) {
        return { ok: false, error: 'TwoFactorsAuthPlugin is not configured' };
      }

      const confirmationResult = extra?.body?.meta?.confirmationResult;
      if (!confirmationResult) {
        return { ok: false, error: 'Two-factor authentication confirmation result is missing' };
      }

      const verifyRes = await t2fa.verify(confirmationResult, {
        adminUser,
        userPk: adminUser.pk as string,
        extra
      });
      if (!verifyRes || 'error' in verifyRes) {
        return { ok: false, error: verifyRes?.error || 'Two-factor verification failed' };
      }
      return { ok: true };
    },
  },
}
```

This approach ensures 2FA cannot be bypassed by calling the API directly:
- The client collects verification via the Save Interceptor and forwards it under `meta.confirmationResult`.
- The server validates it in `beforeSave` with access to `extra.cookies` and the `adminUser`.

### Request 2FA from custom components

Imagine you have some button which does some API call

```ts
<template>
  <Button @click="callAdminAPI">Call critical API</Button>
</template>
  

<script setup lang="ts">
import { callApi } from '@/utils';
import { useTwoFactorsAuth } from '@/custom/plugins/TwoFactorsAuthPlugin/use2faApi.ts';

const { get2FaConfirmationResult } = useTwoFactorsAuth();

async function callAdminAPI() {
  const verificationResult = await get2FaConfirmationResult();

  const res = await callApi({
    path: '/myCriticalAction',
    method: 'POST',
    body: {
      param: 1
    },
  });
}
</script>
```

On backend you have simple express api

```ts
app.post(`${ADMIN_BASE_URL}/myCriticalAction`,
  admin.express.authorize(
    async (req: any, res: any) => {

      // ... your critical logic ...

      return res.json({ ok: true, successMessage: 'Action executed' });
    }
  )
);
```

You might want to protect this call with a second factor also. To do it, we need to make this change

```ts
<template>
  <Button @click="callAdminAPI">Call critical API</Button>
</template>
  

<script setup lang="ts">
import { callApi } from '@/utils';
import { useAdminforth } from '@/adminforth';
import { useTwoFactorsAuth } from '@/custom/plugins/TwoFactorsAuthPlugin/use2faApi.ts';

const { get2FaConfirmationResult } = useTwoFactorsAuth();
const { alert } = useAdminforth();

async function callAdminAPI() {
  // diff-add
  const verificationResult = await get2FaConfirmationResult();

  const res = await callApi({
    path: '/myCriticalAction',
    method: 'POST',
    body: {
      param: 1,
  // diff-add
      verificationResult
    },
  });

  // diff-add
  if (!res?.ok) {
  // diff-add
    alert({ message: res.error, variant: 'danger' });
  // diff-add
  }
}
</script>

```

And on API call we need to verify it:


```ts
app.post(`${ADMIN_BASE_URL}/myCriticalAction`,
  admin.express.authorize(
    async (req: any, res: any) => {

      // diff-add
      const { adminUser } = req;
      // diff-add
      const { param, verificationResult } = req.body ?? {};
      // diff-add
      const t2fa = admin.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
      // diff-add
      const verifyRes = await t2fa.verify(verificationResult, {
      // diff-add
        adminUser: adminUser,
      // diff-add
        userPk: adminUser.pk,
      //diff-add
        extra: {
      //diff-add
          headers: req.headers,
      //diff-add
          cookies: (req.headers.cookie ?? '').split('; ').map((cookie: string) => { const [key, value] = cookie.split(/=(.*)/); return { key, value }; }),
      //diff-add
          body: req.body, query: req.query, requestUrl: req.url, response: res,
      //diff-add
        },
      //diff-add
      });
      // diff-add
      if (!('ok' in verifyRes)) {
      // diff-add
        return res.status(400).json({ ok: false, error: verifyRes.error || 'Verification failed' });
      // diff-add
      }
      // diff-add
      await admin.getPluginByClassName<AuditLogPlugin>('AuditLogPlugin').logCustomAction({
      // diff-add
        resourceId: 'aparts',
      // diff-add
        recordId: null,
      // diff-add
        actionId: 'myCriticalAction',
      // diff-add
        oldData: null,
      // diff-add
        data: { param },
      // diff-add
        user: adminUser,
      // diff-add
      });

      // ... your critical logic ...

      return res.json({ ok: true, successMessage: 'Action executed' });
    }
  )
);
```

### Step-Up Authentication Grace Period

By default, step-up authentication is required every time the user performs a critical operation.

Most of critical operation should not be often and should be carefully prefiltered. For example small money transfers should be confirmed without 2FA request (you implement it in logics), while big ones e.g. > threshold should require 2FA every time.

If it is still inconvenient for admins who perform multiple critical actions in a short period to confirm 2FA often. To reduce the issue (by lowering security level), you can enable grace period between step-up authentication requests:


```ts title='./adminuser.ts'
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
      ...
      //diff-add
      stepUpMfaGracePeriodSeconds: 300, // 5 minutes grace period
      ...
    }),
```

This configuration still remembers user browser fingerprint and IP address, and if at least one of them changes, it will ask for 2FA again, ignoring grace period. 


Popups asking for 2FA do not ask for a second factor during grace period if both browser fingerprint and IP address are the same as during last successful 2FA and time since last 2FA is less than grace period: the user only clicks **Approve** to confirm the operation, or **Cancel**.

> 💡** Note ** We strongly do not recommend using this feature because it increases blast radius for MitB, Cookie parsing/decoding Stealer malwares and Remote Browser Control (device controlling attacks). None of these attacks are fixed compleately by 2FA when you are not using grace period, but using grace period makes these attacks easier to perform.
> Instead we recommend to reducing number of critical operations requiring 2FA by carefully prefiltering them.

> For example when user upgraded to Webauthn (Passkey) and uses Passkey to confirm operation, any of device-controlling attacks has blast radius of single operation only, because Passkey is used per one operation and cannot be reused later without a new user guesture, but when grace period is used, attacker might wait for user to confirm operation once and then perform multiple operations during grace period without 2FA.



## Custom label prefix in authenticator app

By default label prefix in Authenticator app is formed from Adminforth [brandName setting](/docs/tutorial/Customization/branding/) which is best behaviour for most admin apps (always remember to configure brandName correctly e.g. "RoyalFinTech Admin") 
If you want to have custom label prefix for some reason: 

```ts label="./adminuser"
  plugins: [
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
        ...
      customBrandPrefix: "TechStore",
    }),
  ],
```

## TOTP setup / login validity period

When a user logs in with password, the plugin issues a short-lived temporary login session (stored in a cookie) during which the user must either complete the initial 2FA setup (scan the QR code and enter the code) or enter the OTP code. By default this session lives only **1 minute**.

If your users don't have enough time to scan the QR code and enter the code (or you simply want a more relaxed flow), you can increase it with the `totpSetupValidityPeriod` option:

```ts title='./adminuser.ts'
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
      ...
      //diff-add
      totpSetupValidityPeriod: '5m', // e.g. '5m', '10m', '15m'. Default is '1m'
      ...
    }),
```

This value controls both the lifetime of the temporary login JWT and the expiry of the temporary cookie, so they stay in sync.

## TOTP code rate limit

The plugin limits how often each user can enter TOTP codes, to stop brute force of the code. The limit is counted by user, not by IP, so attempts from all IPs add up. Only wrong and reused codes count as attempts, at login and for step-up verification: a correct code does not use up the limit. When the limit is reached, the check fails with the `TWO_FACTOR_RATE_LIMITED` code.

By default a user gets 30 attempts per minute, 300 per hour and 1000 per day. You can change it with the `totpRateLimit` option:

```ts title='./adminuser.ts'
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
      ...
      //diff-add
      totpRateLimit: ['10/1m', '100/1h', '300/1d'], // Default is ['30/1m', '300/1h', '1000/1d']
      ...
    }),
```

Each limit has the format `attempts/period`, where period is `s`, `m`, `h` or `d`. An attempt is allowed only while all limits are not reached.

The limit by user works together with the login [rate limit by IP](/docs/tutorial/Customization/security#login-rate-limits) from `auth.rateLimit`, which also applies to entering the TOTP code at login. To limit TOTP attempts by IP for step-up verification too, see [Limit TOTP attempts by IP](#limit-totp-attempts-by-ip).

## Hooks on TOTP check

The plugin calls `beforeOtpCheck` before a TOTP code is checked, `onOtpFailed` after a user entered a wrong code and `onOtpSucceeded` after a correct one. All of them are called at login and for step-up verification, and receive:

- `pk`: primary key of the user who entered the code
- `dbUser`: record of the user from the users resource
- `adminforth`: AdminForth instance
- `extra`: HTTP information of the request, e.g. to get the client IP with `adminforth.auth.getClientIp(extra!.headers)`. Not passed when `verify` is called without `extra`.

`onOtpFailed` is not called for attempts rejected by the [rate limit](#totp-code-rate-limit) or by [`beforeOtpCheck`](#limit-totp-attempts-by-ip), because the code is not checked then, and for a code which was already used. The code entered while setting up 2FA does not call the hooks either.

The plugin does not block users by itself, so you can do it in your app. For example, to block a user after 10 wrong codes in a row, counted from all IPs, add columns for the counter and the block flag to the users table:

```prisma title='./schema.prisma'
model adminuser {
  ...
  //diff-add
  failed_otp_attempts Int     @default(0)
  //diff-add
  is_blocked          Boolean @default(false)
}
```

Count failures in the hooks:

```ts title='./adminuser.ts'
const MAX_FAILED_OTP_ATTEMPTS = 10;

...
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
      ...
      //diff-add
      onOtpFailed: async ({ pk, adminforth }) => {
      //diff-add
        const { failed_otp_attempts } = adminforth.resource('adminuser').dataConnector.client.prepare(
      //diff-add
          'UPDATE adminuser SET failed_otp_attempts = failed_otp_attempts + 1 WHERE id = ? RETURNING failed_otp_attempts'
      //diff-add
        ).get(pk);
      //diff-add
        if (failed_otp_attempts >= MAX_FAILED_OTP_ATTEMPTS) {
      //diff-add
          await adminforth.resource('adminuser').update(pk, { is_blocked: true });
      //diff-add
        }
      //diff-add
      },
      //diff-add
      onOtpSucceeded: async ({ pk, dbUser, adminforth }) => {
      //diff-add
        if (dbUser.failed_otp_attempts > 0) {
      //diff-add
          await adminforth.resource('adminuser').update(pk, { failed_otp_attempts: 0 });
      //diff-add
        }
      //diff-add
      },
    }),
```

The counter is increased by one `UPDATE` in the database. The example is for SQLite. With PostgreSQL, write `$1` instead of `?` and run the query with `(await adminforth.resource('adminuser').dataConnector.client.query(sql, [pk])).rows[0]`, which returns the row the same way.

And deny blocked users in `auth.adminUserAuthorize`, which runs on every request with a fresh user record:

```ts title='./index.ts'
  auth: {
    ...
    //diff-add
    adminUserAuthorize: async ({ adminUser }) => {
    //diff-add
      if (adminUser.dbUser.is_blocked) {
    //diff-add
        return { allowed: false, error: 'Your account is blocked, contact an administrator' };
    //diff-add
      }
    //diff-add
      return { allowed: true };
    //diff-add
    },
  },
```

Check the block in `adminUserAuthorize` and not only in `beforeLoginConfirmation`: a user who passed the password step before the block can still enter a correct code on the 2FA page and get a session. `adminUserAuthorize` also denies requests of sessions which were open before the block.

To unblock the user, another admin sets `is_blocked` to `false` and `failed_otp_attempts` to `0`, e.g. with a custom action on the users resource.

## Limit TOTP attempts by IP

The [rate limit](#totp-code-rate-limit) of the plugin is counted by user. To limit attempts by IP, or by any other rule of your app, return `{ allowed: false }` from the `beforeOtpCheck` hook. The plugin calls it before every TOTP check, at login and for step-up verification, with the same params as [`onOtpFailed`](#hooks-on-totp-check). A rejected attempt fails with the `TWO_FACTOR_RATE_LIMITED` code and the `error` you return, or a default message when you return none. The code is not checked then, so `onOtpFailed` is not called.

An attempt rejected by `beforeOtpCheck` does not count towards `totpRateLimit` of the user. So an attacker whose IP you blocked can't use up the limit of the user they attack and lock the real user out.

For example, to block an IP for 15 minutes after 20 wrong codes from it, counted for all users together, keep the counter in Redis, which all processes of the app share (`pnpm add redis`):

```ts title='./adminuser.ts'
import { createClient } from 'redis';

const MAX_FAILED_OTP_ATTEMPTS_PER_IP = 20;
const FAILED_OTP_ATTEMPTS_TTL_SECONDS = 15 * 60;
const redis = createClient({ url: process.env.REDIS_URL }).on('error', (err) => console.error('Redis error', err));

...
    new TwoFactorsAuthPlugin ({
      twoFaSecretFieldName: 'secret2fa',
      ...
      //diff-add
      beforeOtpCheck: async ({ adminforth, extra }) => {
      //diff-add
        const ip = adminforth.auth.getClientIp(extra!.headers);
      //diff-add
        if (!ip) {
      //diff-add
          return { allowed: true };
      //diff-add
        }
      //diff-add
        if (!redis.isOpen) await redis.connect();
      //diff-add
        const failedAttempts = Number(await redis.get(`failed-otp:${ip}`));
      //diff-add
        if (failedAttempts >= MAX_FAILED_OTP_ATTEMPTS_PER_IP) {
      //diff-add
          return { allowed: false, error: 'Too many wrong codes from your IP, try again later' };
      //diff-add
        }
      //diff-add
        return { allowed: true };
      //diff-add
      },
      //diff-add
      onOtpFailed: async ({ adminforth, extra }) => {
      //diff-add
        const ip = adminforth.auth.getClientIp(extra!.headers);
      //diff-add
        if (!ip) {
      //diff-add
          return;
      //diff-add
        }
      //diff-add
        if (!redis.isOpen) await redis.connect();
      //diff-add
        await redis.multi().incr(`failed-otp:${ip}`).expire(`failed-otp:${ip}`, FAILED_OTP_ATTEMPTS_TTL_SECONDS).exec();
      //diff-add
      },
    }),
```

Redis `INCR` increases the counter in one step, also when the app runs in several processes. Each wrong code sets the TTL again, so the counter of an IP expires 15 minutes after its last wrong code. A blocked IP gets no more wrong codes counted, so it is let in again 15 minutes after the block. If you already count failures by user in `onOtpFailed`, as in [Hooks on TOTP check](#hooks-on-totp-check), add the counter by IP to the same hook.

`getClientIp` returns `null` when the client IP is a private address, e.g. when the app runs behind a proxy which does not send `X-Forwarded-For`. The example then does not count the attempt, because all such clients would share one counter. The limit by user still applies.

The example reads the IP from `extra`. The plugin passes `extra` at login, to the popup verification and to `verifyAuto`; pass it to `t2fa.verify` too when you call it yourself.

## Passkeys setup (WebAuthn) alongside TOTP

If you want to use both passkeys and TOTP simultaneously, you can set them up as follows:

First, you need to create a passkeys table in your schema.prisma file:
<Tabs
  defaultValue="sqlite"
  values={[
    {label: 'SQlite', value: 'sqlite'},
    {label: 'Postgres', value: 'postgres'},
    {label: 'MySql', value: 'mysql'},
    {label: 'Clickhouse', value: 'clickhouse'},
  ]}>
  <TabItem value="sqlite">
    ```ts title='./schema.prisma'
      //diff-add
      model passkeys {
        //diff-add
        id                      String @id
        //diff-add
        credential_id           String  
        //diff-add
        user_id                 String
        //diff-add
        meta                    String
        //diff-add
        @@index([user_id])
        //diff-add
        @@index([credential_id])
        //diff-add
      }
    ```
  </TabItem>
  <TabItem value="postgres">
    ```ts title='./schema.prisma'
      //diff-add
      model passkeys {
        //diff-add
        id                      String @id
        //diff-add
        credential_id           String  
        //diff-add
        user_id                 String
        //diff-add
        meta                    Json
        //diff-add
        @@index([user_id])
        //diff-add
        @@index([credential_id])
        //diff-add
      }
    ```
  </TabItem>
  <TabItem value="mysql">
    ```ts title='./schema.prisma'
      //diff-add
      model passkeys {
        //diff-add
        id                      String @id
        //diff-add
        credential_id           String  
        //diff-add
        user_id                 String
        //diff-add
        meta                    Json
        //diff-add
        @@index([user_id])
        //diff-add
        @@index([credential_id])
        //diff-add
      }
    ```
  </TabItem>
  <TabItem value="clickhouse">
    ```ts title='./schema.prisma'
      //diff-add
      model passkeys {
        //diff-add
        id                      String @id
        //diff-add
        credential_id           String  
        //diff-add
        user_id                 String
        //diff-add
        meta                    Json
        //diff-add
        @@index([user_id])
        //diff-add
        @@index([credential_id])
        //diff-add
      }
    ```
  </TabItem>
</Tabs>

>☝️Use Json data type, if it's possible for the meta field
And make migration:

```bash
pnpm makemigration --name add-passkeys ; pnpm migrate:local
```

Next, you need to create a new resource for passkeys:

```ts title='./resources/passkeys.ts'
  import { AdminForthDataTypes, AdminForthResourceInput } from "adminforth";
  import { randomUUID } from "crypto";

  export default {
    dataSource: 'maindb',
    table: 'passkeys',
    resourceId: 'passkeys',
    label: 'Passkeys',
    columns: [
      {
        name: 'id',
        type: AdminForthDataTypes.STRING,
        label: 'ID',
        primaryKey: true,
        showIn: { all: false},
        fillOnCreate: () => randomUUID(),
      },
      {
        name: 'credential_id',
        type: AdminForthDataTypes.STRING,
        label: 'Credential ID',
      },
      {
        name: 'user_id',
        type: AdminForthDataTypes.STRING,
        label: 'User ID',
      },
      {
        name: "meta",
        type: AdminForthDataTypes.JSON,
        label: "Meta",
      }
    ],
    plugins: [],
    options: {
      // The passkey table holds login credentials, not business data: the plugin manages every
      // row through its own endpoints, so nobody should reach it through the resource API.
      allowedActions: { all: false },
    },
  } as AdminForthResourceInput;
```

Add the new resource to index.ts:

```ts title='./index.ts'
    ...
  //diff-add
  import passkeysResource from './resources/passkeys.js';
    ...

  resources: [
    ...
    //diff-add
    passkeysResource,
    ...
  ],
```
To use passkey you need to use Key-Value adapter. For example:
```bash
pnpm add @adminforth/key-value-adapter-ram
```


Now, update the settings of the Two-Factor Authentication plugin:

```ts tittle='./resources/adminuser.ts'

  //diff-add
  import RamKeyValueAdapter from '@adminforth/key-value-adapter-ram'

  ...

  plugins: [
    new TwoFactorsAuthPlugin ({ 
      twoFaSecretFieldName: 'secret2fa', 
      timeStepWindow: 1,       
      //diff-add
      passkeys: {
        //diff-add
        keyValueAdapter: new RamKeyValueAdapter(),
        //diff-add
        credentialResourceID: "passkeys",
        //diff-add
        credentialIdFieldName: "credential_id",
        //diff-add
        credentialMetaFieldName: "meta",
        //diff-add
        credentialUserIdFieldName: "user_id",
        //diff-add
        settings: {
          // diff-add
          expectedOrigin: "http://localhost:3500",   // important, set it to your backoffice origin (starts from scheme, no slash at the end)
          //diff-add
          // relying party config
          //diff-add
          rp: {
              //diff-add
              name: "New Reality",
              
              //diff-add
              // optionaly you can set expected id explicitly if you need to:
              //diff-add
              // id: "localhost",
              //diff-add
            },
            //diff-add
            user: {
              //diff-add
                nameField: "email",
                //diff-add
                displayNameField: "email",
                //diff-add
            },
            //diff-add
            authenticatorSelection: {
              // diff-add
              // impacts a way how passkey will be created
              // diff-add
              // - platform - using browser internal authenticator (e.g. Google Chrome passkey / Google Password Manager )
              // diff-add
              // - cross-platform - using external authenticator (e.g. Yubikey, Google Titan etc)
              // diff-add
              // - both - plging will show both options to the user
              // diff-add
              // Can be "platform", "cross-platform" or "both"
              // diff-add
                authenticatorAttachment: "both",
                //diff-add
                requireResidentKey: true,
                //diff-add
                userVerification: "required",
                //diff-add
            },
            //diff-add
        },
        //diff-add
      } 
    }),
  ],
```

> ☝️ most likely you should set `passkeys.settings.expectedOrigin` from your process.env depending on your env (e.g. http://localhost:3500 for local dev, https://admin.yourproduct.com for production etc)


> 💡**Note** By default `passkeys.settings.rp.id` is generated from the expectedOrigin so you don't need to set it
> unless you know what you are doing. Manual setting might be needed for sub-domains isolation.
> By default, if you set expected origin to https://localhost:3500 it will use "localhost" as rpid
> If you set origin to https://myadmin.myproduct.com -> it will use  "myadmin.myproduct.com"  as rpid 

The setup is complete. To create a passkey:

> 1) Go to the user menu
> 2) Click settings
> 3) Select "passkeys"

 ![alt text](Passkeys1.png)

> 4) Add passkey

 ![alt text](Passkeys2.png)


After adding passkey you can use passkey, instead of TOTP:

 ![alt text](Passkeys3.png)

> 💡 **Note**: Adding a passkey does not remove the option to use TOTP. If you lose access to your passkey, you can log in using TOTP and reset your passkey.



