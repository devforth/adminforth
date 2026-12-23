---
title: Email Password Reset
description: "Guide to the Email Password Reset plugin, including SES or Mailgun setup, reset-flow wiring, and password reset page customization."
slug: /tutorial/Plugins/email-password-reset
---

# Email password reset

Plugin allows to reset password for admin users who forgot their password by sending email with reset link signed with secured JWT token.

> ⚠️ if users created manually in backoffice, ensuring that email is valid is responsibility of the admin which might be a security risk
> (if email is mistyped then, person who owns mistyped email can reset password and get access)

> ⚠️ If user with email does not exist, plugin will still show to user success message to prevent email enumeration.

## Email normalization

The plugin applies the column's [`normalize`](/docs/tutorial/Customization/standardPagesTuning/#normalize-values-before-saving) callback before validating and looking up the submitted email. It uses the normalized value in the reset token, for token confirmation, and as the email delivery address.

For example, configure the email column to make password reset and login insensitive to surrounding whitespace and letter case:

```typescript title="./resources/adminuser.ts"
{
  name: 'email',
  required: true,
  isUnique: true,
  normalize: (value: string) => value.trim().toLowerCase(),
}
```

Installation:

```bash
pnpm add @adminforth/email-password-reset
pnpm add @adminforth/email-adapter-aws-ses
```


Import plugin:

```typescript
import EmailResetPasswordPlugin from '@adminforth/email-password-reset';
```


## SES

To Setup SES, you need to have an AWS account and SES service enabled. You can follow the steps below to setup SES.

1. Go to the AWS Management Console and open the Amazon SES console at [https://console.aws.amazon.com/ses/](https://console.aws.amazon.com/ses/).
2. Make sure you are in the correct region. You can change the region from the top right corner. For example, if you are in the `us-east-1` region, you can see the region name US East (N. Virginia) in the top right corner.

3. Add your email address (any email), and verify it.
4. Add some domain you own and verify it by creating DNS records which AWS suggests. This will be used as the domain for sending emails. e.g. if you want to send from no-reply@devforth.io you need to verify `devforth.io`. 

Add plugin to user resource:

```typescript ./resources/adminuser.ts
import EmailResetPasswordPlugin from '@adminforth/email-password-reset';
import EmailAdapterAwsSes from '@adminforth/email-adapter-aws-ses';

...
plugins: [
  ...
  new EmailResetPasswordPlugin({
    // field in user resource which contains email
    emailField: 'email',

    // field in user resource which contains password constrains. Should be virtual field
    passwordField: 'password',

    // domain part should be verified in SES
    sendFrom: 'no-reply@devforth.io',

    // origin(s) of your admin panel that reset links are allowed to point to.
    // Required: the origin is never taken from the request, so an attacker
    // cannot make the plugin email a valid reset link to a host they control.
    // Pass an array if the panel is served on multiple origins.
    expectedOrigin: 'https://admin.example.com',

    adapter: new EmailAdapterAwsSes({
      // region where SES is setup
      region: "eu-central-1",
      accessKeyId: process.env.AWS_ACCESS_KEY_ID as string,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string,
    }),
  }),
]
```

Make sure to place your AWS credentials in `.env` file/environment.

```bash /.env
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key
```


## Mailgun

To Setup Mailgun, you need to have an account and Mailgun service enabled. You can follow the steps below to setup Mailgun.

1. Go to [https://www.mailgun.com/](https://www.mailgun.com/) and create an account.
2. Add your email address (any email), and verify it.
3. Add your domain (any domain) and verify it.
4. Add your API key.

Add plugin to user resource:

```typescript ./resources/adminuser.ts
import EmailResetPasswordPlugin from '@adminforth/email-password-reset';
import EmailAdapterMailgun from '@adminforth/email-adapter-mailgun';
...
plugins: [
  ...
  new EmailResetPasswordPlugin({
    // field in user resource which contains email
    emailField: 'email',

    // field in user resource which contains password constrains. Should be virtual field
    passwordField: 'password',

    // domain part should be verified in Mailgun
    sendFrom: 'no-reply@devforth.io',

    // origin(s) of your admin panel that reset links are allowed to point to.
    // Required: the origin is never taken from the request, so an attacker
    // cannot make the plugin email a valid reset link to a host they control.
    // Pass an array if the panel is served on multiple origins.
    expectedOrigin: 'https://admin.example.com',

    adapter: new EmailAdapterMailgun({
      apiKey: process.env.MAILGUN_API_KEY as string,
      domain: process.env.MAILGUN_DOMAIN as string,
      //baseUrl is optional, if not provided, will default to "https://api.mailgun.net" but if you are using Mailgun EU, you should use "https://api.eu.mailgun.net" instead
      baseUrl: process.env.MAILGUN_REGION_URL as string,
    }),
  }),
]
```

Make sure to place your Mailgun credentials in `.env` file/environment.

```bash /.env
MAILGUN_API_KEY=your-api-key
MAILGUN_DOMAIN=your-domain
MAILGUN_REGION_URL=your-region-url # optional
```

## Password reset page injection
If you want create custom header, or want to add some data under input, you can add:

``` ts title='./resources/users'
  new EmailResetPasswordPlugin({
    ...
  //diff-add
    pageInjection: {
    //diff-add  
      panelHeader: "@@/YourCustomHeader.vue",
    //diff-add
      underInputs: "@@/YourUnderInput.vue",
    //diff-add
    }
    ...
  })
```
