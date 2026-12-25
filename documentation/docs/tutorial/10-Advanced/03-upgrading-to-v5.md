---
description: "How to upgrade an AdminForth app to v5: the theme in a CSS file, Tailwind CSS 4, the browsers it needs, what to change in custom components, and the removed CRUD methods, DatePicker props, protectAgainstXSS import and icon packs."
---

# Upgrading to v5

## Theme in CSS

Colors and the login background moved from `index.ts` to `custom/theme.css`, a plain CSS file loaded after all built-in styles. AdminForth stops on start with an error if one of the removed options is still set:

| Removed option | What to do |
|---|---|
| `customization.styles` | set the [variables](/docs/tutorial/Customization/branding/#variables) in `custom/theme.css` |
| `auth.loginBackgroundImage`, `auth.loginBackgroundPosition`, `auth.removeBackgroundBlendMode` | a CSS rule for `.af-login-page`, see [Login background](/docs/tutorial/Customization/branding/#login-background) |

`customization.singleTheme` works as before.

Create `custom/theme.css`, move your colors there and restart the app. This file keeps the look of an app made by the CLI:

```css title='./custom/theme.css'
:root {
  --primary: #1a56db;
  --sidebar: #f9fafb;
  --sidebar-text: #213045;
}

.dark {
  --primary: #82acff;
  --sidebar: #1f2937;
  --sidebar-text: #9ca3af;
  --sidebar-text-strong: #bbc4d2; /* hovered and active items */
}

/* background of the left half of the login page, hidden on phones */
@media (width >= 48rem) {
  .af-login-page::before {
    content: '';
    width: 50%;
    height: 100vh;
    background: url('https://images.unsplash.com/photo-1534239697798-120952b76f2b?q=80&w=3389&auto=format&fit=crop&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D') center / cover;
  }
}
```

If you had your own colors:

- A variable set only in `:root` changes both themes, so set it in `.dark` as well if you had a separate dark color.
- v4 picked black or white text for the `primary` color by itself. Now set `--on-primary` together with `--primary`: `black` for a bright color such as yellow or light green, `white` for a dark one.
- v4 made the color of hovered and active sidebar items from the sidebar text. In the dark theme set it yourself: `--sidebar-text-strong`.

### Color classes in custom components

About 240 pairs of names became 43 variables, one name for both themes. A pair of classes becomes one class:

```html
//diff-remove
<div class="bg-lightCardBackground dark:bg-darkCardBackground text-lightTextLabel dark:text-darkTextLabel">
//diff-add
<div class="bg-surface text-text">
```

Find the old names in your app:

```bash
grep -rnE --exclude-dir=node_modules -e "-(light|dark)[A-Z]" .
```

| New name | Old names, each with the prefix `light` or `dark` |
|---|---|
| `border` | `CardBorder`, `DialogBreakLine`, `DropdownMultipleSelectIconFocusBackground`, `FiltersClearAllButtonFocus`, `FormBorder`, `ListBorder`, `NavbarBorder`, `ShowTableBodyBorder`, `TableBorder`, `ToastCloseIconFocusRing`, `UserMenuBorder` |
| `border-control` | `ButtonGroupBorder`, `CheckboxBorderColor`, `DatePickerButtonBorder`, `DropdownButtonsBorder`, `DropownButtonsBorder`, `DropzoneBorder`, `FiltersClearAllButtonBorder`, `InputBorder`, `ListTablePaginationBorder`, `ListViewButtonBorder`, `RangePickerInputBorder`, `SkeletonIconColor`, `TablePaginationInputBorder`, `ToggleBgUnactive`, `ToggleBorderUnactive`, `UnactivePaginationButtonBorder` |
| `border-control-hover` | `DropzoneBorderHover`, `InputBorderHover` |
| `button` | `ButtonsBackground`, `ButtonsBorder` |
| `button-hover` | `ButtonsBorderHover`, `ButtonsHover` |
| `danger` | `Danger`, `InputErrorColor`, `RequiredIconColor` |
| `danger-border` | `AcceptModalConfirmButtonFocus`, `DangerBorder` |
| `danger-fill` | `AcceptModalConfirmButtonBackground` |
| `danger-fill-hover` | `AcceptModalConfirmButtonBackgroundHover` |
| `danger-soft` | `DangerSoft` |
| `icon` | `DialogCloseButton`, `DropdownMultipleSelectIcon`, `ToastCloseIcon` |
| `ink` | `ActivePaginationButtonBackground`, `DatePickerCalendarDateActiveButtonBackground`, `TooltipBackground` |
| `on-button` | `ButtonsText`, `CreateViewSaveButtonText`, `CreateViewSaveButtonTextHover`, `EditViewSaveButtonText`, `EditViewSaveButtonTextHover` |
| `on-ink` | `ActivePaginationButtonText`, `DatePickerCalendarDateActiveButtonText`, `TooltipText` |
| `on-primary` | `AnnouncementText`, `PrimaryContrast` |
| `page` | `CardBackgroundHover`, `DropzoneBackground`, `FormHeading`, `Html`, `LoginViewPromptBackground`, `Navbar`, `TableEvenBackground`, `VerticalTabsBackground` |
| `primary` | `AnnouncementBG`, `CheckboxBgChecked`, `DatePickerExpandText`, `DropzoneBorderDragging`, `InputFocusBorder`, `ListViewButtonTextHover`, `Primary`, `ToggleBgActive`, `ToggleBorderActive` |
| `primary-soft` | `DropzoneBackgroundDragging`, `PrimaryOpacity` |
| `ring` | `ButtonFocusRing`, `ButtonGroupActiveFocusRing`, `ButtonGroupFocusRing`, `FocusRing`, `InputFocusRing`, `ListTablePaginationFocusRing`, `ToggleRing` |
| `scrim` | `Scrim` |
| `sidebar` | `Sidebar` |
| `sidebar-active` | `SidebarItemActive` |
| `sidebar-border` | `SidebarBorder`, `SidebarDevider` |
| `sidebar-heading` | `SidebarHeading` |
| `sidebar-hover` | `SidebarItemHover` |
| `sidebar-icon` | `SidebarIcons` |
| `sidebar-text` | `SidebarIconsHover`, `SidebarText` |
| `sidebar-text-strong` | `SidebarTextActive`, `SidebarTextHover` |
| `success` | `Success` |
| `success-border` | `SuccessBorder` |
| `success-soft` | `SuccessSoft` |
| `surface` | `ButtonGroupBackground`, `CardBackground`, `CheckboxBgUnchecked`, `DatePickerButtonBackground`, `DialogBackgorund`, `DropdownButtonsBackground`, `EditViewButtonBackground`, `FiltersBackgroung`, `FiltersClearAllButtonBackground`, `Form`, `InputBackground`, `ListTable`, `ListTableHeading`, `ListTablePaginationBackgoround`, `ListViewButtonBackground`, `LoginViewBackground`, `RangePickerInputBackground`, `Secondary`, `ShowTablesBodyBackground`, `TableBackground`, `TableHeadingBackground`, `TableOddBackground`, `TablePaginationInputBackground`, `UnactivePaginationButtonBackground` |
| `surface-active` | `ButtonGroupActiveBackground`, `DatePickerCalendarArrowButtonBackgroundHover`, `DatePickerCalendarDateButtonBackgroundHover`, `DialogCloseButtonHoverBackground`, `DropdownMultipleSelectBackground`, `DropdownOptionsHoverBackground`, `DropdownPicked`, `FiltersCloseIconHoverBackground`, `ProgressBarUnfilledColor`, `SkeletonBackgroundColor`, `ThreeDotsMenuBodyBackgroundHover`, `ToastCloseIconBackgroundHover`, `UserMenuItemBackgroundHover`, `VerticalTabsBackgroundActive` |
| `surface-hover` | `ButtonGroupBackgroundHover`, `DropzoneBackgroundHover`, `EditViewButtonBackgroundHover`, `FiltersClearAllButtonBackgroundHover`, `ListTablePaginationBackgoroundHover`, `ListTableRowHover`, `ListViewButtonBackgroundHover`, `SecondaryDarken`, `SecondaryLighten`, `UnactivePaginationButtonHoverBackground`, `VerticalTabsBackgroundHover` |
| `surface-raised` | `DatePickerCalendarArrowButtonBackground`, `DatePickerCalendarBackground`, `DropdownOptionsBackground`, `ThreeDotsMenuBodyBackground`, `ToastBackground`, `ToastCloseIconBackground`, `UserMenuBackground`, `UserMenuItemBackground` |
| `text` | `BreadcrumbsText`, `CardTitle`, `DatePickerButtonText`, `DatePickerCalendarMainText`, `DatePickerCalendarText`, `DialogHeaderText`, `DropdownButtonsText`, `DropdownMultipleSelectText`, `EditViewButtonText`, `FiltersClearAllButtonText`, `FiltersHeaderText`, `FormFieldTextColor`, `InputText`, `ListTablePaginationCurrentPageText`, `ListViewButtonText`, `LoginViewTextColor`, `RangePickerInputText`, `ShowTableBodyText`, `ShowTableHeadingText`, `TablePaginationInputText`, `TablePaginationNumeration`, `TextLabel`, `ToggleText`, `UserMenuItemText`, `UserMenuText`, `VerticalTabsTextHover` |
| `text-faint` | `BreadcrumbsArrowIcon`, `DatePickerPlaceHolder`, `DropdownButtonsPlaceholderText`, `InputPlaceholderText`, `RangePickerInputPlaceholder` |
| `text-muted` | `BreadcrumbsHomepageText`, `CardDescription`, `DatePickerCalendarDaysOfWeekText`, `DatePickerIcon`, `DialogBodyText`, `DropdownMultipleSelectIconFocus`, `DropdownMultipleSelectIconHover`, `DropzoneIcon`, `DropzoneText`, `FiltersCloseIcon`, `InputIconColor`, `ListTablePaginationHelpText`, `LoginViewSubTextColor`, `ProgressBarText`, `ShowTableUnderHeadingText`, `TablePaginationText` |
| `text-secondary` | `ButtonGroupText`, `DatePickerCalendarDateButtonText`, `DropdownOptionsText`, `ListTableHeadingText`, `ListTablePaginationText`, `ListTableText`, `LoginViewPromptText`, `NavbarText`, `TableHeadingText`, `TableText`, `ThreeDotsMenuBodyText`, `ThreeDotsMenuIconDots`, `ToastText`, `UnactivePaginationButtonText`, `VerticalTabsSlotText`, `VerticalTabsText` |
| `text-secondary/70` | `NavbarIcons` |
| `text-strong` | `BreadcrumbsHomepageTextHover`, `ButtonGroupActiveText`, `ButtonGroupTextHover`, `DialogCloseButtonHover`, `FiltersClearAllButtonTextHover`, `FiltersCloseIconHover`, `ListTablePaginationTextHover`, `SecondaryContrast`, `ThreeDotsMenuBodyTextHover`, `ThreeDotsMenuIconDotsHover`, `ToastCloseIconHover`, `UnactivePaginationButtonHoverText`, `VerticalTabsTextActive` |
| `warning` | `Warning` |
| `warning-border` | `WarningBorder` |
| `warning-soft` | `WarningSoft` |
| `white` | `AcceptModalConfirmButtonText`, `CheckboxIconColor`, `ToggleCircleActive`, `ToggleCircleUnactive` |

`shadow-customLight` became `shadow-control`, `shadow-popover dark:shadow-darkPopover` became `shadow-popover`. In your own CSS use the variable itself: `var(--border)`.

A class that you pass to an AFCL component now works in both themes. Before, `<Select classesForInput="bg-white">`, an example from the v4 docs, was white only in the light theme, because the component had a separate class for the dark one. Now it is white in the dark theme too, and its light text is not readable there. Remove such a class, pass a theme class such as `bg-surface`, or a pair `bg-white dark:bg-black`.

## Tailwind CSS 4

AdminForth v5 builds its SPA with Tailwind CSS 4 instead of 3. The components in your `custom` folder are built by the same Tailwind, so some of them need small changes.

### Browsers

Tailwind CSS 4 relies on modern CSS (cascade layers, `@property`, `color-mix()`), so the admin panel needs Safari 16.4+, Chrome 111+ or Firefox 128+. Older browsers lose part of the styles.

### What keeps working

- `listCssClass` of columns.
- The `dark:` variant and container queries (`@container`, `@4xl:`).
- The Tailwind 3 defaults which Tailwind 4 dropped: AdminForth keeps the gray default border color, the gray placeholder color and the pointer cursor on buttons.

### Update all plugins together with AdminForth

The components of plugins are built by the Tailwind of your app as well. Update `adminforth` and every `@adminforth/*` plugin to their v5 versions at the same time: some plugin versions made for v4 fail the build on v5, and plugin versions made for v5 need `adminforth` v5.

### `@apply` and `theme()` in styles

Tailwind 4 builds every `<style>` block of a component and every `.css` file on its own. If one of them uses `@apply` or `theme()`, its first line has to bring in the theme of the app:

```html title='./custom/MyCard.vue'
<style scoped>
@reference "@/index.css";

.my-card {
  @apply rounded-lg border border-border;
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

## Removed CRUD methods

`admin.createResourceRecord`, `admin.updateResourceRecord` and `admin.deleteResourceRecord`, deprecated in v4, are removed. Use the [Data API](/docs/tutorial/Customization/dataApi/#access-levels) instead. `asSystem()` is the direct replacement: it runs validation and save hooks without permission checks. If a user asked for the operation, use `asUser(adminUser, { meta })`, which checks permissions as well.

```ts
//diff-remove
await admin.createResourceRecord({ resource, record, adminUser, extra });
//diff-add
await admin.resource('apartments').asSystem({ adminUser, extra }).create(record);

//diff-remove
await admin.updateResourceRecord({ resource, recordId, updates, oldRecord, adminUser, extra });
//diff-add
await admin.resource('apartments').asSystem({ adminUser, extra, oldRecord }).update(recordId, updates);

//diff-remove
await admin.deleteResourceRecord({ resource, recordId, record, adminUser, extra });
//diff-add
await admin.resource('apartments').asSystem({ adminUser, extra, record }).delete(recordId);
```

`oldRecord` and `record` are optional now: without them AdminForth loads the record itself.

`delete` works differently from `deleteResourceRecord`:

- It throws when a hook rejects the deletion, instead of returning `{ error }`. It returns `true` when the record was deleted and `false` when there was no such record.
- It applies the `onDelete` strategy to the child records, so remove your own `cascadeChildrenDelete` call before it.

If you call `cascadeChildrenDelete` yourself, its last parameter, the function which deletes a child record, is now required.

## Removed DatePicker props

The `column` and `valueStart` props of the AFCL [`DatePicker`](/docs/tutorial/Customization/afcl/buttonsAndInputs/#date-picker), deprecated in v4, are removed. Pass `type` (`date`, `datetime` or `time`) and use `v-model`:

```html
//diff-remove
<DatePicker v-model:valueStart="start" :column="{ type: 'datetime' }" />
//diff-add
<DatePicker v-model="start" type="datetime" />
```

Check every `<DatePicker` in your `custom` folder: Vue does not report unknown props, so with the old ones the picker shows only a date, stays empty and does not return the picked value.

## `protectAgainstXSS` import

`@/utils` no longer exports `protectAgainstXSS`, deprecated there in v4. The function itself stays, import it from its own module:

```ts
//diff-remove
import { callApi, protectAgainstXSS } from '@/utils';
//diff-add
import { callApi } from '@/utils';
//diff-add
import { protectAgainstXSS } from '@/utils/protectAgainstXSS';
```

With the old import the build of the SPA fails.

## Icon packs

AdminForth itself uses only [Lucide](https://icon-sets.iconify.design/lucide/) icons, so `@iconify-prerendered/vue-flowbite`, `@iconify-prerendered/vue-heroicons` and `@iconify-prerendered/vue-humbleicons` are no longer installed with it.

Icons in the config, such as `icon: 'flowbite:user-solid'` of a menu item, work as before: AdminForth installs the pack by itself.

Components which import icons from these packs need a change. Find them:

```bash
grep -rnE --exclude-dir=node_modules -e "vue-(flowbite|heroicons|humbleicons)" custom
```

Either switch them to `@iconify-prerendered/vue-lucide`, which is always available, or install the pack in your `custom` folder:

```bash
cd custom
pnpm i @iconify-prerendered/vue-flowbite
```
