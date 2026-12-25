---
description: "Guide to customizing AdminForth branding and theming, including logos, titles, sidebar presentation, colors, fonts, and single-theme setups."
image: "/ogs/branding.png"  # Path to the OG image
---


# Branding and Theming

The first things you would probably like to change are the logo, favicon and the name of the admin application. 

You can place your logo and favicon files into the `custom` directory e.g. replacing existing default `logo.svg` and `favicon.png` files.

Then you can change the branding of the application in the configuration:

```ts title='./index.ts'

const admin = new AdminForth({
  ...
  customization: {
//diff-remove
    brandName: "myadmin",
//diff-add
    brandName: 'My App',  // used in login page and sidebar
//diff-remove
    title: "myadmin",
//diff-add
    title: 'My App Admin',  // used to set HTML title tag
    brandLogo: '@@/assets/logo.svg', // replace with your images in custom/assets  directory
    favicon: '@@/assets/favicon.png',
  },
  ...
});
```

Please note that `@@/` is a special prefix which tells AdminForth to look for the file in the `custom` directory. 
You can use `@@/` prefix for all paths in the configuration and also import images like this in your custom components e.g.:

```ts
<template>
  <img src="@@/myFile.svg" alt="logo">
</template>
```

## Removing brand name from sidebar

If you are using logo image which has branded title inside, you might
want completely remove default text brand name from sidebar:

```ts title='./index.ts'
brandName: 'My App',
//diff-add
showBrandNameInSidebar: false,
```

`brandName` will still be used in the other places e.g. login form.

## Removing brand logo from sidebar

If you want to hide the logo image in the sidebar while keeping the brand name text (or vice versa), disable the logo with:

```ts title='./index.ts'
brandName: 'My App',
//diff-add
showBrandLogoInSidebar: false,
```

By default, the logo is shown when available. This flag controls the sidebar logo only and does not affect the login page.

## Theming

Colors, fonts, shadows and the corner radius are CSS variables. The app sets its own values in `custom/theme.css`: this file is loaded after all built-in styles, so whatever you write there wins. A change shows up without a restart.

Let's say your brand has a primary purple color and you wish to make side bar purple with white text:

```css title='./custom/theme.css'
:root {
//diff-remove
  --primary: #1a56db;
//diff-add
  --primary: #b400b8;
//diff-remove
  --sidebar: #f9fafb;
//diff-add
  --sidebar: #571e58;
//diff-remove
  --sidebar-text: #213045;
//diff-add
  --sidebar-text: white;
}
```

Here is how it looks:
![AdminForth Themes](image-10.png)

`:root` holds the light theme. For the dark theme set the same variables in the `.dark` block below it. If you set a variable only in `:root`, it changes both themes.

Text on the primary color, for example the number in a menu badge, is `--on-primary`: white in the light theme, black in the dark one. If your color is bright, such as yellow or light green, set `--on-primary: black;` next to it.

If your app has no `custom/theme.css`, create it and restart the app.

### Variables

| Variables | What they color |
|---|---|
| `--primary`, `--on-primary` | links, checkboxes, toggles, badges and the text on them |
| `--primary-soft`, `--ring` | light background in the brand color, focus ring; made from `--primary` unless you set them |
| `--button`, `--button-hover`, `--on-button` | main action button and its text |
| `--ink`, `--on-ink` | tooltip, selected page and date, bar of selected rows |
| `--page` | background of the page and the top bar |
| `--surface`, `--surface-raised` | tables, forms, inputs; menus and dropdowns |
| `--surface-hover`, `--surface-active` | hovered button; hovered or picked menu item |
| `--scrim` | shade behind dialogs |
| `--text`, `--text-strong`, `--text-secondary` | main text, hovered text, table cells |
| `--text-muted`, `--text-faint`, `--icon` | hints, placeholders, close icons |
| `--border`, `--border-control`, `--border-control-hover` | borders of cards and tables; borders of inputs |
| `--sidebar`, `--sidebar-text`, `--sidebar-text-strong` | sidebar, its text, hovered and active items |
| `--sidebar-icon`, `--sidebar-heading`, `--sidebar-hover`, `--sidebar-active`, `--sidebar-border` | the rest of the sidebar; made from `--sidebar-text` unless you set them |
| `--danger`, `--danger-soft`, `--danger-border` | errors: text, background, border. The same three exist for `success` and `warning` |
| `--danger-fill`, `--danger-fill-hover` | red button of the delete dialog |
| `--font-family`, `--font-family-mono`, `--radius`, `--control-shadow`, `--popover-shadow` | fonts, corner radius, shadows of controls and of menus |

To use your own font, declare it with `@font-face` in `custom/theme.css`, or add a `<link>` of a font service with [customHeadItems](#custom-items-in-html-head), then set `--font-family`. An `@import url(...)` of an external file does not work in `custom/theme.css`.

The default values are in [theme.css](https://github.com/devforth/adminforth/blob/main/adminforth/spa/src/theme.css) of AdminForth.

Every color is also a Tailwind class for your own components: `bg-primary`, `text-text-muted`, `border-border`. Such a class follows the theme by itself, without a `dark:` pair.

### Action buttons in the brand color

The main action button of a screen (Save, Create, every AFCL `Button` of the `primary` variant) is ink: near-black in the light theme, near-white in the dark one. The `--primary` color goes to the accents around it: links, focus rings, checkboxes, toggles, progress bars. If you want these buttons in your brand color too:

```css title='./custom/theme.css'
:root {
  --primary: #1a56db;
//diff-add
  --button: var(--primary);
//diff-add
  --button-hover: color-mix(in srgb, var(--primary) 80%, black);
//diff-add
  --on-button: white;
  ...
}

.dark {
  --primary: #82acff;
//diff-add
  --button-hover: color-mix(in srgb, var(--primary) 80%, white);
//diff-add
  --on-button: black;
  ...
}
```

`--button` is set once: it follows `--primary` of the current theme. Pick `white` or `black` for `--on-button`, whichever reads better on your color.

## Single theme

If you want to enforce a consistent theme and disable the theme switcher, you can configure AdminForth to use only one theme variant. 

```ts title='./index.ts'

const admin = new AdminForth({
  ...
  customization: {
  //diff-add
    singleTheme: "light",
  },
  ...
});
```

## Icon only sidebar 

AdminForth supports a collapsible sidebar that can be toggled between a full-width view (showing labels) and an icon-only view (showing only icons).

```ts title='./index.ts'

const admin = new AdminForth({
  ...
  customization: {
  //diff-add
    iconOnlySidebar: {
  //diff-add
      enabled: true,  // Optional: Enable the collapsible icon-only sidebar feature
  //diff-add
      logo: '@@/logo.svg',  // Optional: Custom logo to display in icon-only mode
  //diff-add
      expandedSidebarWidth: '18.5rem', // Optional: sets the expanded sidebar width, defaults to 16.5rem
  //diff-add
    }, 
  },
  ...
});
```

## Square vs rounded buttons?

Not an issue. Every AFCL component has a class of its own, so plain CSS changes it everywhere:

```css title='./custom/theme.css'
//diff-add
.afcl-button {
//diff-add
  border-radius: 0;
//diff-add
}
```

The same for inputs:

```css title='./custom/theme.css'
//diff-add
.afcl-input {
//diff-add
  border-radius: 0;
//diff-add
}
```

To change the corners of all controls at once, set `--radius: 0;` in `:root`.

## Login background

To make login interface less boring background image matters.

For example you might want to get [free sweet background](https://unsplash.com/s/photos/secure?license=free) from Unsplash like
[Nate Watson's apartments view](https://images.unsplash.com/photo-1516501312919-d0cb0b7b60b8?q=80&w=3404&auto=format&fit=crop&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D).

Download it to `custom` directory as `login.jpeg` and set it in the block of the login page:

```css title='./custom/theme.css'
/* background of the left half of the login page, hidden on phones */
@media (width >= 48rem) {
  .af-login-page::before {
    content: '';
    width: 50%;
    height: 100vh;
//diff-remove
    background: url('https://images.unsplash.com/...') center / cover;
//diff-add
    background: url('./login.jpeg') center / cover;
  }
}
```

Here is how it looks:
![AdminForth Login Background](demo_adminforth_login.png)

`width` is the part of the page under the image: `33.33%`, `75%` and so on.

### Image over the whole page

Replace the whole `@media` block with one rule:

```css title='./custom/theme.css'
.af-login-page {
  background: url('./login.jpeg') center / cover;
}
```

To darken a bright image, blend it with a half-transparent black:

```css title='./custom/theme.css'
.af-login-page {
  background: rgb(0 0 0 / 0.4) url('./login.jpeg') center / cover;
  background-blend-mode: darken;
}
```

The sign up, reset password and set password pages of plugins have the same `af-login-page` class. The pages of the two-factor authentication plugin have `af-2fa-page`, add it to the selector if you want the image there too.

## Custom items in html head

If you want to add custom elements to the HTML head, you can define them in the configuration:

```ts title='./index.ts'
customization: {
  customHeadItems: [
    {
      tagName: 'link',
      attributes: {
        rel: 'stylesheet',
        href: 'https://example.com/custom.css'
      }
    },
    {
      tagName: 'script',
      attributes: {
        src: 'https://example.com/custom.js',
        defer: true
      }
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'theme-color',
        content: ' #000000'
      }
    }
  ]
}

```