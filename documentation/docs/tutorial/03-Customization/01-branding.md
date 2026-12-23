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

AdminForth uses TailwindCSS for styling. You set a few colors, and AdminForth generates the palette of the whole UI from them, for the light and for the dark theme.

Let's say your brand has a primary purple color and you wish to make side bar purple with white text.

In `index.ts` file set the `styles` property in the configuration:

```ts title='./index.ts'

const admin = new AdminForth({
  ...
  customization: {
    styles: {
      colors: {
//diff-remove
        primary: '#1a56db',
//diff-add
        primary: '#b400b8', // main buttons, links, focus rings, checkboxes and other accents
//diff-add
        light: { sidebar: { main: '#571e58', text: 'white' } },
      }
    } 
  },
  ...
});
```
Here is how it looks:
![AdminForth Themes](image-10.png)

### Seed colors

These colors can be set right in `colors`. Only `primary` is required, the app does not start without it.

| Seed | Default | What it colors |
|---|---|---|
| `primary` | required, `#1a56db` in a new app | main buttons, links, focus rings, checkboxes, badges and other accents |
| `neutral` | `#71717A` | the tint of every gray: pages, surfaces, borders, text |
| `success` | `#067647` | successful statuses |
| `warning` | `#B54708` | warnings |
| `danger` | `#D92D20` | errors and destructive actions |
| `info` | same as `primary` | informational messages |

A seed is an opaque CSS color: a hex, `rgb()`, `hsl()`, `oklch()` or a color name, but not `var()`.

A seed made for a light page is too dark for a dark one, so the dark theme gets a lighter version of it. If you don't like the generated one, set your own in `dark`:

```ts title='./index.ts'
styles: {
  colors: {
    primary: '#16537e',
//diff-add
    dark: { primary: '#E5E5E5' },
  },
}
```

A seed inside `light` changes the light theme only.

### Colors of one part of the UI

`light` and `dark` also accept a color of one part of the UI, for example the page background or the sidebar. The value is any CSS color, `var(--color-<name>)` takes another color of the theme:

```ts title='./index.ts'
styles: {
  colors: {
    primary: '#16537e',
//diff-add
    light: { sidebar: { main: '#232323', text: 'white' } },
//diff-add
    dark: { page: '#0A0A0A', surface: 'var(--color-neutral-1)' },
  },
}
```

| Name | Where it is used |
|---|---|
| `page` | background of the page, of the header and, by default, of the sidebar |
| `surface` | tables, forms, cards, inputs |
| `text`, `textMuted` | the main text; hints and icons |
| `border` | edges of cards, tables and rows |
| `button`, `buttonHover`, `onButton` | the main action button and its text |
| `sidebar`, `sidebarText` | the sidebar and its items |

All the other colors of the UI are generated from the seeds and can't be set one by one.

Nested keys are joined, so `sidebar: { main, text }` is the same as `sidebar` and `sidebarText`. The exact defaults are in [styles.ts](https://github.com/devforth/adminforth/blob/main/adminforth/modules/styles.ts). A misspelled name stops the app at start with an error which names it.

### Colors in custom components

Your components can use the whole palette as Tailwind colors. A color switches with the theme on its own, so no `dark:` pair is needed:

| Colors | Where they are used |
|---|---|
| `page`, `surface`, `surface-raised` | the page; cards and inputs; menus and toasts |
| `surface-hover`, `surface-active` | hovered and picked parts of them |
| `text`, `text-strong`, `text-secondary`, `text-muted`, `text-faint`, `icon` | text, from the main one to placeholders and close icons |
| `border`, `border-control`, `border-control-hover` | edges of cards and rows; of inputs and buttons |
| `button`, `button-hover`, `on-button` | the main action button and its text |
| `ink`, `on-ink` | tooltips, the current page of a pagination, the selected day, the bulk actions bar |
| `sidebar`, `sidebar-text`, `sidebar-text-strong` | the sidebar, its items, the active item |
| `primary`, `primary-text`, `primary-soft`, `on-primary`, `ring` | fill, text, tinted background, text on top of the fill, focus rings |
| `success`, `success-soft`, the same for `warning`, `danger` and `info` | text and background of a status |
| `on-danger` | text of the danger button |
| `scrim` | dimming of the page behind dialogs |

```html title='./custom/MyCard.vue'
<div class="rounded-lg border border-border bg-surface p-4 text-text">
  <p class="text-sm text-text-muted">Total</p>
  <a class="text-primary-text" href="#">Details</a>
</div>
```

Use `text-primary-text` for text in the brand color and `bg-primary` for a fill: the text stays readable even when the brand color is a light one.

Every seed also has 12 numbered tones, from a page background to a strong text: `bg-primary-3`, `border-success-6`, `text-warning-11`. Tone 9 is the seed itself, 10 its hover, 1-5 suit backgrounds, 6-8 borders, 11 and 12 text. In CSS and in charts use the variables: `var(--color-primary-9)`.

### Main button in another color

The main action button of a screen (Save, Create, every AFCL `Button` of the `primary` variant) takes the `primary` color, its text is black or white, whichever reads better. If you want a neutral button and keep `primary` for links, focus rings and checkboxes, set the button colors:

```ts title='./index.ts'
styles: {
  colors: {
    primary: '#b400b8',
//diff-add
    light: { button: 'var(--color-ink)', buttonHover: 'var(--color-neutral-11)', onButton: 'var(--color-on-ink)' },
//diff-add
    dark: { button: 'var(--color-ink)', buttonHover: 'var(--color-neutral-12)', onButton: 'var(--color-on-ink)' },
  },
}
```

## Single theme

If you want to enforce a consistent theme and disable the theme switcher, you can configure AdminForth to use only one theme variant. 

```ts title='./index.ts'

const admin = new AdminForth({
  ...
  customization: {
  //diff-add
    singleTheme: "light",
    styles: {
      ...
      }
    } 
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

Not an issue, just change:

```ts title='./index.ts'
styles: {
//diff-add
  borderRadius: {
//diff-add
    "default": "0px"
//diff-add
  }
}
```

## Login background

To make login interface less boring background image matters.

For example you might want to get [free sweet background](https://unsplash.com/s/photos/secure?license=free) from Unsplash like
[Nate Watson's apartments view](https://images.unsplash.com/photo-1516501312919-d0cb0b7b60b8?q=80&w=3404&auto=format&fit=crop&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D).

Download it to `custom` directory, and just set it in the configuration:


```ts title='./index.ts'
const admin = new AdminForth({
  ...
  auth: {
    ...
//diff-add
    loginBackgroundImage: '@@/photo-1516501312919-d0cb0b7b60b8.jpeg',
  },
  ...
});
```
Here is how it looks:
![AdminForth Login Background](demo_adminforth_login.png)

You can also set background position and size:

```ts title='./index.ts'

auth: {
  ...
  loginBackgroundImage: '@@/photo-1516501312919-d0cb0b7b60b8.jpeg',
//diff-add
  loginBackgroundPosition: 'over',
}
```

`loginBackgroundPosition` accepts values:

- `over` - image will be over the whole login page with cover mode
- `1/2`(default), `3/4`, `2/5`, `3/5` etc. - image will be in the left side of the login page with cover mode

### Disabling background blend mode

When using `loginBackgroundPosition: 'over'`, AdminForth applies a background blend mode by default to ensure text readability over the background image. If you want to disable this blend mode and display the background image without any overlay effects, you can add:

```ts title='./index.ts'
auth: {
  ...
  loginBackgroundImage: '@@/photo-1516501312919-d0cb0b7b60b8.jpeg',
  loginBackgroundPosition: 'over',
//diff-add
  removeBackgroundBlendMode: true,
}

```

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