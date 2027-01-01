---
description: "Guide to AdminForth security settings, including session lifetime, password policies, trusted proxy configuration, HTTPS, CSRF scope, and hardening recommendations."
---

# Security

Security and privacy if adminforth users is one of the most important aspects of AdminForth.

## How long does user login last?

By default after authentication user session lasts for 24 hours. After that user is redirected to login page.
You can tweak login cookie expiration time by setting environment `ADMINFORTH_AUTH_EXPIRESIN`. For example to set it to 1 hour:

```bash
ADMINFORTH_AUTH_EXPIRESIN=1h
```

Also you can set `auth.rememberMeDuration` in the config to set how long "remember me" logins will last.
For example to set it to 7 days:

```ts ./index.ts
new AdminForth({
  ...
  auth: {
    rememberMeDuration: '7d' // '7d' for 7 days, '24h' for 24 hours, '30m' for 30 minutes, etc.
  }
})
```

In this case users who will check "Remember me" checkbox will be logged in for 7 days instead of 24 hours.


## Login rate limits

AdminForth rate-limits login attempts by client IP using `auth.rateLimit`. Password login, OAuth login, and passkey login use the same configured limits, but each login method has its own independent rate-limit bucket.

The attempts are counted in the memory of each process, and the count starts again after a restart. If you run several instances of the app, divide the numbers by the count of instances or set the limit in your reverse proxy.

By default AdminForth uses:

```ts
['500/5m', '5000/1h', '10000/1d']
```

You can override it in the app config:

```ts ./index.ts
new AdminForth({
  ...
  auth: {
    rateLimit: ['10/5m', '100/1h', '500/1d']
  }
})
```

The format is `requests/period`, where period can use `s`, `m`, `h`, or `d`. A sign-in with the OAuth plugin counts as two requests.
Because rate limits are keyed by client IP, configure `auth.clientIpHeader` when AdminForth runs behind a trusted CDN or reverse proxy. See [Trusting client IP addresses](#trusting-client-ip-addresses).
> Without `auth.clientIpHeader` AdminForth trusts `X-Forwarded-For` and similar headers only from proxies on private addresses. If such a proxy passes the client's `x-forwarded-for: 1.1.1.1` through unchanged, the client can still change its IP and skip the rate limit.


## Password strength

AdminForth allows to set validation RegExp based rules for any field. This can be reused for password strength validation.
[Getting started](../001-gettingStarted.md) guide suggests you to set next parameters for password field:

```ts ./index.ts
  minLength: 8,
  validation: [
    AdminForth.Utils.PASSWORD_VALIDATORS.UP_LOW_NUM,
  ],
```

So when admin user will create another user, password will be validated against next rules:
- At least 8 characters
- At least one uppercase letter
- At least one lowercase letter
- At least one number

For improving requirement you might also request special character:

```ts ./index.ts
  minLength: 8,
  validation: [
    AdminForth.Utils.PASSWORD_VALIDATORS.UP_LOW_NUM_SPECIAL
  ],
```

Also you can add custom rules. For example to prevent popular words:

```ts ./index.ts
  minLength: 8,
  validation: [
    {
      regExp: '^(?!.*(?:qwerty|password|user|login|qwerty|123456)).*$',
      message: 'Password cannot contain easily guessed words'
    },
    AdminForth.Utils.PASSWORD_VALIDATORS.UP_LOW_NUM_SPECIAL,
  ],
```

All rules defined in password column will be also delivered to [password reset plugin](/docs/tutorial/Plugins/email-password-reset/) if you are using it to ensure that password reset will also respect same rules.

## Normalizing identity columns

Use the optional column-level `normalize` callback to store an identity value in one canonical form. Email addresses are a common example:

```ts title="./resources/adminuser.ts"
{
  name: 'email',
  required: true,
  isUnique: true,
  type: AdminForthDataTypes.STRING,
  normalize: (value: string) => value.trim().toLowerCase(),
}
```

This is opt-in. It is especially important for the column configured as `auth.usernameField`: without it, password login compares the submitted username exactly as written. That makes login case-sensitive and lets `User@example.com` and `user@example.com` be created as separate accounts when the database treats them as distinct values.

> `isUnique` checks the value with a separate query before the write, so two requests at the same time can both pass the check and save duplicates. To guarantee uniqueness, also create a unique index in the database, for example `@unique` in the Prisma schema.

`normalize` is deliberately a write-time feature, except for the core password-login lookup:

| Path | When `normalize` runs |
| --- | --- |
| User-scoped and system Data API (`admin.resource(...).asUser(...)`, `admin.resource(...).asSystem(...)`) | Before validation and `beforeSave` hooks |
| Bare Data API (`admin.resource(...).create(...)` and siblings) | Before the connector operation |
| Deprecated AdminForth CRUD (`createResourceRecord`, `updateResourceRecord`) | Before validation and `beforeSave` hooks |
| Core password login | On the submitted value of `auth.usernameField`, before the user lookup |
| Reads and filters | Never — this includes `get`, `list`, `count`, search, and `Filters.EQ` |

Plugins that create or update records through the Data API use the same normalization. Code that calls a data connector's `createRecord` or `updateRecord` directly bypasses it, so those callers must normalize the value themselves or use the Data API instead.

### Enabling it on an existing table

`normalize` affects **new writes only**. It never rewrites stored user data automatically. Existing rows keep their current casing, so migrating them is the operator's responsibility.

> Warning: if a stored email is `User@example.com`, enabling this normalizer changes a submitted `User@example.com` to `user@example.com` before login looks it up. The existing row does not become lowercase on its own, so existing identity data must be migrated.

Before enabling it, check for values that would collide after normalization. For an `adminuser.email` column, run this query with your normalizer's equivalent SQL expression:

```sql
SELECT LOWER(TRIM(email)) AS normalized_email, COUNT(*) AS account_count
FROM adminuser
GROUP BY LOWER(TRIM(email))
HAVING COUNT(*) > 1;
```

Resolve every reported collision before continuing. For example, `User@example.com` and `user@example.com` remain different rows until you explicitly merge, rename, or remove one of them. Enabling the callback does not make reads case-insensitive; a future normalized lookup could match both rows and choose an arbitrary account.

After taking a backup and confirming the query returns no rows, add `normalize` to the resource and run a database migration such as:

```sql
UPDATE adminuser
SET email = LOWER(TRIM(email))
WHERE email <> LOWER(TRIM(email));
```

Replace `adminuser`, `email`, and `LOWER(TRIM(...))` with the table, column, and database expression that match your configuration. Run this as a tested migration in a maintenance window when identity data is sensitive. The migration and the callback together ensure both existing records and future writes use the same canonical value.

For the complete CRUD behavior, see [Normalize values before saving](./13-standardPagesTuning.md#normalize-values-before-saving).


## Trusting client IP addresses

Adminforth provides `admin.auth.getClientIp(headers)` function to get client IP address. 

This function is used for:
- Rate limiting in some standard plugins like those who are using OpenAI to protect against abuse
- Securely logging user actions e.g. in Audit Log plugin
- Can be used by your own code e.g. hooks to write first login/last login IP address to db

By default it takes the last IP address from `X-Forwarded-For` header, but only when the request comes from a private address, which means a proxy in your network sent it. Proxies append the address of their client to the end of this header and keep everything the client sent before it, so the last address is the one added by your nearest proxy.
When the request comes from a public address, the client is connected directly, so AdminForth ignores the headers and uses the address of the TCP connection. It also uses this address when the header has no valid IP or has a private one.
AdminForth cannot check how your proxy fills the header. If the proxy passes `X-Forwarded-For` from the client unchanged, the client can spoof it like this:

```
curl -H "X-Forwarded-For: <made-out IP>" http://your-server/api...
```

So you should take additional care to make sure that this header is not spoofed (see below for examples and  best practices depending on your setup).

### Using proxing CDNs

If you are using proxying CDN like Cloudflare in front of your app, which is probably best approach for security and performance, you should do 3 things:

1) Make sure you see "orange cloud icon" in Cloudflare on domain serving app to proxy all traffic through Cloudflare.

2) Set config auth.clientIpHeader to the header that CDN uses to pass client IP address. Without it AdminForth ignores the headers that come from the public addresses of the CDN and sees every user as the CDN itself.
For Cloudflare it is `CF-Connecting-IP`: 

```ts ./index.ts
new AdminForth({
  ...
  auth: {
    clientIpHeader: 'CF-Connecting-IP'
  }
})
```

3) Adittionally ensure that your server is only accepting requests from CDN IP addresses (& ranges) and block all other IPs. For Cloudflare this info is here: https://www.cloudflare.com/ips/ . You can set it in firewall e.g. in AWS security group, or in software firewall like UFW. There is even a script which you can use in cron https://github.com/Paul-Reed/cloudflare-ufw (just in case if list of IPs will change in future).


### Using reverse proxy

If first client-facing point is reverse proxy like Nginx or Traefik and there is no more proxies like CDN behind it, you should take care of reliably setting `X-Forwarded-For` header to the client IP address. 
Proxy should either append client IP address coming from TCP connection to the end of the header (nginx `$proxy_add_x_forwarded_for`), or strip any `X-Forwarded-For` headers that are already present in the request and overwrite it with this address (so it can't be spoofed by client).

If there are several proxies in a chain (e.g. Cloudflare in front of nginx), the last address in `X-Forwarded-For` belongs to the previous proxy, not to the client, so use `auth.clientIpHeader` as described above.


In Traefik to set `X-Forwarded-For` header you should set `forwardedHeaders` in traefik config:

```yaml

 adminforth:
    build: ./app
    environment:
      - NODE_ENV=production
      ...
    labels:
//diff-add
    - "traefik.http.middlewares.sanitize-headers.headers.customRequestHeaders.X-Forwarded-For=$remote_addr"
//diff-add
    # enable middleware
//diff-add
    - "traefik.http.routers.adminforth.middlewares=sanitize-headers"
```

For nginx you should set `proxy_set_header X-Forwarded-For $remote_addr;` in your nginx config:

```nginx
server {
    ...
    location / {
        proxy_pass http://localhost:3000;
//diff-add
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```


### Backend-only fields

Some fields should never be accessed on frontend. For example, `hashed_password` field which is always created using CLI initial app, should never be passed to frontend due to security reasons.
If any user of system can read `hashed_password` of another user, it can lead to account compromise.

To eliminate it, define such field in `columns` and set `backendOnly`. This allows AdminForth to provide full support for this field in backend but will never pass it to frontend, and it can't be used in filters, sorting or writes coming from frontend.
CLI-bootstrapped projects define `password_hash` in this way:

```ts
{
  name: 'password_hash',
  type: AdminForthDataTypes.STRING,
  showIn: { all: false },
  backendOnly: true,  // will never go to frontend
}
```

> ☝️ The column set in `auth.passwordHashField` is always `backendOnly: true`: AdminForth sets it even if the column is declared without it, and declares the column itself if it is missing in the users resource.

#### Dynamically hide fields depending on user ACL / role

You can use `column.showIn` to show or hide column for user depending on his role.

However even if `showIn` value (or value returned by showIn function) is `false`, record value will still go to frontend and will be visible in the Network tab, so advanced user can still access field value. We did it in this way to provide AdminForth developers with ability to quickly use any record field in custom components.

However if you need securely hide only certain fields depending on role, you should use `column.backendOnly` and pass function there.

Let's consider example:

```ts
{
  name: 'email',
  type: AdminForthDataTypes.STRING,
  showIn: { 
//diff-add
    all: false, 
//diff-add
    list: ({ adminUser }: { adminUser: AdminUser }) => adminUser.dbUser.role === 'superadmin',
  },
}
```

So if you will configure the email column in user resource like this, only superadmin will be able to see emails, and only in the list view.
However, the email will still be present in the record and can be accessed by advanced users through the Network tab.

So to completely hide the email field from all users apart superadmins, you should use `column.backendOnly` and pass a function there. When the function returns `true`, the value never leaves the server, so it must return `true` for everyone except superadmins.

```ts
{
  name: 'email',
  type: AdminForthDataTypes.STRING,
//diff-add
  backendOnly: ({ adminUser }: { adminUser: AdminUser }) => adminUser.dbUser.role !== 'superadmin',
  showIn: { 
    all: false, 
    list: ({ adminUser }: { adminUser: AdminUser }) => adminUser.dbUser.role === 'superadmin',
  },
}
```

So if you will configure the email column in user resource like this, only superadmin will be able to see emails, and only in the list view.

> ☝️ `backendOnly` cannot be set on a primary key column (neither `true` nor a function): frontend needs primary key values to build record links, so AdminForth refuses such config on startup.

## Blocking login attempts before credentials check

`auth.beforeLoginAttempt` hooks are called on every request to the login endpoint, before AdminForth looks the user up in the database.
Each hook gets the username which user tries to log in with and can reject the attempt:

```ts title="./index.ts"
export const admin = new AdminForth({

  ...

  auth: {
    beforeLoginAttempt: [
      async ({ username, adminforth, extra, tr }) => {
        if (!await captchaIsValid(extra)) {
          return { ok: false, error: await tr("Captcha verification failed", "errors") };
        }
        return { ok: true };
      }
    ]
  }

  ...

})
```

When a hook returns `{ ok: false }`, AdminForth answers with status `401` and `{ error }`, and never touches the database.
This is what makes the hook a right place for captcha and other anti-bruteforce checks: the response is the same for existing and
non-existing users, so an attacker can't use it to find out whether credentials were correct.

If your check needs the user record itself (like two-factor authentication does), use [auth.beforeLoginConfirmation](/docs/api/Back/type-aliases/BeforeLoginConfirmationFunction) instead: it is called after credentials are verified.

## Tracking failed login attempts

`auth.afterLoginFailed` hooks are called after password login attempt failed, right before AdminForth answers with `401`:

```ts title="./index.ts"
export const admin = new AdminForth({

  ...

  auth: {
    afterLoginFailed: [
      async ({ username, pk, reason, adminforth, extra }) => {
        if (reason === 'invalid_password') {
          await notifyUser(pk, adminforth.auth.getClientIp(extra.headers));
        }
      }
    ]
  }

  ...

})
```

`reason` tells why the attempt failed:

- `rejected`: one of `auth.beforeLoginAttempt` hooks rejected the attempt, credentials were not checked
- `user_not_found`: there is no user with such username
- `invalid_password`: user exists, but password is wrong

`pk` is the primary key of the user and is `null` when reason is `rejected` or `user_not_found`.

Attempts blocked by `auth.rateLimit` don't call the hook, so the number of hook calls per IP is never higher than the rate limit.
Still, every call happens while the client waits for the response, so keep the hook cheap: for example, aggregate attempts in memory and write them to the database in batches.

Hooks can't change the response: error thrown from the hook is logged and login still answers with `401`.

## Tracking created sessions

`auth.afterSessionCreated` hooks are called right after auth cookie with a new session was issued. They are called for
every login method: password login, OAuth, passkey, two-factor confirmation, and any plugin which issues auth cookie itself.

Together with [auth.beforeLogout](/docs/api/Back/type-aliases/BeforeLogoutFunction) and
[auth.adminUserAuthorize](/docs/api/Back/type-aliases/AdminUserAuthorizeFunction) this allows to store list of active sessions
and revoke them before their tokens expire:

```ts title="./index.ts"
export const admin = new AdminForth({

  ...

  auth: {
    afterSessionCreated: [
      async ({ pk, sessionId, expiresInSeconds, adminforth, extra }) => {
        await sessionsStore.set(
          `${pk}:${sessionId}`,
          JSON.stringify({ ip: extra && adminforth.auth.getClientIp(extra.headers), loggedInAt: new Date().toISOString() }),
          expiresInSeconds,
        );
      }
    ],

    adminUserAuthorize: [
      async ({ adminUser }) => {
        // agents that use an MCP secret and users of a chat bot have no session
        if (!adminUser.sessionId || await sessionsStore.get(`${adminUser.pk}:${adminUser.sessionId}`)) {
          return { allowed: true };
        }
        return { allowed: false, error: "Session was revoked" };
      }
    ],
  }

  ...

})
```

`sessionId` is the same value which is put into auth JWT, so it is available as `adminUser.sessionId` on every request
done with this session. Requests without a login in the browser have no `adminUser.sessionId`: agents connected with the
[MCP plugin](/docs/tutorial/Plugins/mcp/) and users who write to a chat bot of the [agent plugin](/docs/tutorial/Plugins/agent/).
Let them pass here and stop them in another place: revoke the agent in **Settings › MCP**, delete the connected account of a chat user.

Error thrown from the hook is not caught and aborts response of the login request, so login fails loudly when the session
can't be stored.

## Doing cleanup on logout

`auth.beforeLogout` hooks are called when user logs out, before AdminForth removes auth cookie:

```ts title="./index.ts"
export const admin = new AdminForth({

  ...

  auth: {
    beforeLogout: [
      async ({ adminUser, adminforth, extra }) => {
        // null when the session had already expired
        if (adminUser) await revokeExternalSession(adminUser.sessionId);
      }
    ]
  }

  ...

})
```

## Custom user authorization hook

Default user authorization checks that cookie with JWT token is valid, signed and not expired. 
You can use custom hook to decide whether to allow exections of all default and cusotm API endpoints (wraped by authorize middleware) based on user fields.

```ts title="./index.ts"
export const admin = new AdminForth({

  ...

  auth: {
    adminUserAuthorize: [
      async ({adminUser, adminforth, extra}) => {
        if (adminUser.dbUser.status === 'banned') {
          return { allowed: false, error: "User is banned" };
        }
        return { allowed: true };
      }
    ]
  }

  ...

})

```

Now, if a user’s field `status` is changed to "banned", they won’t be able to perform any actions and moreover  will be automatically logged out upon accessing the page.

## RateLimiter for API

### Import
```ts 
import { RateLimiter } from "adminforth";
```

### Usage
```ts 
import { RateLimiter } from "adminforth";

const UserRateLimiter = new RateLimiter("20/1d");

app.post(
  `${ADMIN_BASE_URL}/api/some-api/`,
  admin.express.authorize(async (req: any, res: any) => {

    const allowed = await UserRateLimiter.consume(String(req.adminUser.pk));

    if (!allowed) {
      res.status(429).json({
        error: "Rate limit exceeded"
      });
      return;
    }

    // your API logic here
  })
);
```

### Limit format
"20/1d"
This means that a user is allowed to make up to 20 requests within one day, and once this limit is reached, any further requests will be blocked until the 24-hour period resets.

### Supported time units
- s → seconds (10s)
- m → minutes (5m)
- h → hours (1h)
- d → days (1d)

> ☝ Сonsume(key) is used to check whether a specific key such as a userId, IP address, or any other identifier has exceeded its allowed request limit. If the limit has not been reached, it returns true, meaning the request is allowed to proceed.
