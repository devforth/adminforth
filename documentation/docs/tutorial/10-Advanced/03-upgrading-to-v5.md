---
description: "How to upgrade an AdminForth app to v5: Tailwind CSS 4, the browsers it needs, and what to change in custom components."
---

# Upgrading to v5

## Tailwind CSS 4

AdminForth v5 builds its SPA with Tailwind CSS 4 instead of 3. The components in your `custom` folder are built by the same Tailwind, so some of them need small changes.

### Browsers

Tailwind CSS 4 relies on modern CSS (cascade layers, `@property`, `color-mix()`), so the admin panel needs Safari 16.4+, Chrome 111+ or Firefox 128+. Older browsers lose part of the styles.

### What keeps working

- `customization.styles`: colors, shadows, fonts and radii are set as before.
- `listCssClass` of columns.
- Theme classes such as `bg-lightPrimary dark:bg-darkPrimary`, the `dark:` variant and container queries (`@container`, `@4xl:`).
- The Tailwind 3 defaults which Tailwind 4 dropped: AdminForth keeps the gray default border color, the gray placeholder color and the pointer cursor on buttons.

### Update all plugins together with AdminForth

The components of plugins are built by the Tailwind of your app as well. Update `adminforth` and every `@adminforth/*` plugin to their v5 versions at the same time: some plugin versions made for v4 fail the build on v5, and plugin versions made for v5 need `adminforth` v5.

### `@apply` and `theme()` in styles

Tailwind 4 builds every `<style>` block of a component and every `.css` file on its own. If one of them uses `@apply` or `theme()`, its first line has to bring in the theme of the app:

```html title='./custom/MyCard.vue'
<style scoped>
@reference "@/index.css";

.my-card {
  @apply rounded-lg border border-lightFormBorder dark:border-darkFormBorder;
}
</style>
```

Without it the build fails with `Cannot apply unknown utility class` or `Could not resolve value for theme function`.

Write such a block as plain CSS, `<style>` and not `<style lang="scss">`: Tailwind 4 does not process Sass blocks, so an `@apply` in one stays in the CSS as it is, without any error. Plain CSS supports nesting, so most Sass blocks only need their `//` comments turned into `/* */`. Sass blocks without `@apply` and `theme()` keep working.

### Renamed classes

Tailwind 4 renamed or removed some classes, for example `outline-none` → `outline-hidden`, `shadow-sm` → `shadow-xs`, `rounded-sm` → `rounded-xs`, `flex-shrink-0` → `shrink-0`. The full list is in the official [upgrade guide](https://tailwindcss.com/docs/upgrade-guide).

The official codemod renames them for you. It needs Tailwind 3 to run, so run it from an empty folder outside of your project. Commit your app first, so that the diff shows only what the codemod changed.

```bash
mkdir tw-upgrade && cd tw-upgrade
pnpm init
pnpm add -D tailwindcss@3
printf '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' > index.css
```

Create `tailwind.config.js` in this folder and point it at the `custom` folder of your app. The path is absolute, and the second pattern skips `custom/node_modules`:

```js title='./tw-upgrade/tailwind.config.js'
const custom = '/absolute/path/to/your-app/custom';

module.exports = {
  content: [`${custom}/*.{vue,js,ts}`, `${custom}/!(node_modules)/**/*.{vue,js,ts}`],
};
```

Then run the codemod. It edits the files of your `custom` folder in place:

```bash
pnpm dlx @tailwindcss/upgrade@4 --force
```

Review the diff of your app before you commit it. The codemod recognizes classes by their names, so now and then it changes a JS string which only looks like a class, for example the event name in `addEventListener('blur', ...)` becomes `'blur-sm'`. Revert such changes. It also shortens some arbitrary values, for example `w-[28rem]` becomes `w-112`: these are the same classes. The codemod does not add `@reference` lines, see the section above.

Delete the `tw-upgrade` folder when you are done. Plugin authors can run the same steps for the `custom` folder of a plugin.
