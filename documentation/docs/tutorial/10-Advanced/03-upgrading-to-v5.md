---
description: "How to upgrade an AdminForth app to v5: the theme in a CSS file, Tailwind CSS 4, the browsers it needs, what to change in custom components, the new rules of filters, and the removed CRUD methods, DatePicker props, protectAgainstXSS import and icon packs."
sidebar_class_name: hidden-sidebar
---

# Upgrading to v5

This is the migration guide from AdminForth v4 to v5. What changed:

- [Theme colors and the login background](#theme-in-css) are set in a CSS file, not in `index.ts`.
- [Tailwind CSS 4](#tailwind-css-4) builds the SPA, so some classes and `<style>` blocks need changes.
- [Filters](#strict-filters) follow the same rules on every database, so some of them find other records.
- APIs deprecated in v4 are removed: [CRUD methods](#removed-crud-methods), [`DatePicker` props](#removed-datepicker-props) and the old [`protectAgainstXSS` import](#protectagainstxss-import).
- Only [Lucide icons](#icon-packs) are installed with AdminForth, other icon packs and [Flowbite](#flowbite) are not.

## Upgrade with a coding agent

Commit your app and give this prompt to your agent:

```text
Upgrade this AdminForth app from v4 to v5 by the migration guide:
https://adminforth.dev/docs/tutorial/Advanced/upgrading-to-v5/

1. Read the whole guide and run its search commands on this project.
2. Before you edit anything, tell me in plain words what will break,
   what will look different and which files you are going to change.
3. After I agree, update adminforth together with every @adminforth/* plugin
   and make the changes from the guide.
4. Start the app, fix the errors, and check the login page, a list and
   my custom components in the light and dark themes.
5. Tell me what you changed and what you could not check.
```

## Find what to change

Run these commands in the root of your app or plugin. Each one finds the code for one section of this guide:

```bash
# removed theme options: "Theme in CSS"
grep -rnE --exclude-dir=node_modules --include="*.ts" "loginBackground(Image|Position)|removeBackgroundBlendMode|styles:" .

# old color and shadow classes: "Color classes in custom components"
grep -rnE --exclude-dir=node_modules -e "-(light|dark)[A-Z]|customLight" .

# styles which may need @reference: "@apply and theme() in styles"
grep -rnE --exclude-dir=node_modules --include="*.vue" --include="*.css" --include="*.scss" "@apply|theme\(" .

# removed methods, props and import
grep -rnE --exclude-dir=node_modules --include="*.ts" --include="*.vue" "(create|update|delete)ResourceRecord|cascadeChildrenDelete|<DatePicker|protectAgainstXSS" .

# filters which can find other records: "Strict filters"
grep -rnE --exclude-dir=node_modules --include="*.ts" "Filters\.(NOT_IN|IN|I?LIKE|OR)\(|Operators\.(NIN|IN|I?LIKE|OR)|operator: *['\"](nin|in|i?like|or)|insecureRawSQL" .

# icon packs which are no longer installed: "Icon packs"
grep -rnE --exclude-dir=node_modules --include="*.ts" --include="*.vue" "vue-(flowbite|heroicons|humbleicons)" .
```

Classes renamed by Tailwind are not in this list, a codemod [finds and renames them](#renamed-classes).

## Theme in CSS

Colors and the login background moved from `index.ts` to `custom/theme.css`, a plain CSS file loaded after all built-in styles. AdminForth stops on start with an error if one of the removed options is still set:

| Removed option | What to do |
|---|---|
| `customization.styles` | set the [variables](/docs/tutorial/Customization/branding/#variables) in `custom/theme.css` |
| `auth.loginBackgroundImage`, `auth.loginBackgroundPosition`, `auth.removeBackgroundBlendMode` | a CSS rule for `.af-login-page`, see [Login background](/docs/tutorial/Customization/branding/#login-background) |

The three login options are gone from `coreStore.config` as well. If your app has [its own login page](/docs/tutorial/Customization/pageInjections/#writing-a-login-page-from-scratch) which reads them, set the background in the styles of that page.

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

### Values of the `styles` option

A color key of `customization.styles` is an old color name split into parts: `light.buttons.background` is `lightButtonsBackground`, `dark.sidebar.main` is `darkSidebar`. Find the name without `light` or `dark` in the [table below](#color-classes-in-custom-components), it gives you the variable: `ButtonsBackground` is `--button`. Set it in `:root` for the light theme and in `.dark` for the dark one. Several old names share one variable now, so they can no longer have different colors.

Everything else:

| Value in v4 | In `custom/theme.css` |
|---|---|
| `fontFamily.sans`, `fontFamily.mono` | `--font-family`, `--font-family-mono` |
| `borderRadius.default` | `--radius` |
| `boxShadow.customLight` | `--control-shadow` |
| `boxShadow.popover`, `boxShadow.darkPopover` | `--popover-shadow` in `:root` and in `.dark` |
| `'alias:lightPrimary'` | `var(--primary)` |
| `'alias:lightPrimary opacity:0.3'` | `color-mix(in srgb, var(--primary) 30%, transparent)` |
| `'alias:lightPrimary darken'` | `color-mix(in srgb, var(--primary) 80%, black)` |
| `'alias:darkPrimary lighten'` | `color-mix(in srgb, var(--primary) 80%, white)`, a close color |
| `'alias:lightPrimary inverse'` | `black` or `white`, whichever reads better |

If you added Tailwind values of your own through `styles`, declare them with `@theme inline`. This gives you the classes `bg-brand`, `text-brand` and so on:

```css title='./custom/theme.css'
:root {
  --brand: #b400b8;
}

.dark {
  --brand: #f0abfc;
}

@theme inline {
  --color-brand: var(--brand);
}
```

Names for spacing, breakpoints and the rest are in the [Tailwind docs](https://tailwindcss.com/docs/theme#theme-variable-namespaces).

### Color classes in custom components

About 290 names became 43 variables, one name for both themes. A pair of classes becomes one class:

```html
//diff-remove
<div class="bg-lightCardBackground dark:bg-darkCardBackground text-lightTextLabel dark:text-darkTextLabel">
//diff-add
<div class="bg-surface text-text">
```

| New name | Old names, each with the prefix `light` or `dark` |
|---|---|
| `border` | `AcceptModalCancelButtonFocus`, `CardBorder`, `DialogBreakLine`, `DropdownMultipleSelectIconFocusBackground`, `FiltersClearAllButtonFocus`, `FormBorder`, `ListBorder`, `NavbarBorder`, `ShowTableBodyBorder`, `TableBorder`, `ThreeDotsMenuIconFocus`, `ToastCloseIconFocusRing`, `UserMenuBorder` |
| `border-control` | `AcceptModalCancelButtonBorder`, `ButtonGroupBorder`, `CheckboxBorderColor`, `CreateViewButtonBorder`, `DatePickerButtonBorder`, `DropdownButtonsBorder`, `DropownButtonsBorder`, `DropzoneBorder`, `EditViewButtonBorder`, `FiltersClearAllButtonBorder`, `InputBorder`, `ListTablePaginationBorder`, `ListViewButtonBorder`, `RangePickerButtonBorder`, `RangePickerInputBorder`, `ShowViewButtonBorder`, `SkeletonIconColor`, `TablePaginationInputBorder`, `ThreeDotsMenuIconBackgroundBorder`, `ToggleBgUnactive`, `ToggleBorderUnactive`, `UnactivePaginationButtonBorder` |
| `border-control-hover` | `DropzoneBorderHover`, `InputBorderHover` |
| `button` | `ButtonsBackground`, `ButtonsBorder` |
| `button-hover` | `ButtonsBorderHover`, `ButtonsHover` |
| `danger` | `AcceptModalWarningIcon`, `Danger`, `InputErrorColor`, `RequiredIconColor` |
| `danger-border` | `AcceptModalConfirmButtonFocus`, `DangerBorder` |
| `danger-fill` | `AcceptModalConfirmButtonBackground` |
| `danger-fill-hover` | `AcceptModalConfirmButtonBackgroundHover` |
| `danger-soft` | `DangerSoft` |
| `icon` | `AcceptModalCloseIcon`, `DialogCloseButton`, `DropdownMultipleSelectIcon`, `ToastCloseIcon` |
| `ink` | `ActivePaginationButtonBackground`, `DatePickerCalendarDateActiveButtonBackground`, `TooltipBackground` |
| `on-button` | `ButtonsText`, `CreateViewSaveButtonText`, `CreateViewSaveButtonTextHover`, `EditViewSaveButtonText`, `EditViewSaveButtonTextHover` |
| `on-ink` | `ActivePaginationButtonText`, `DatePickerCalendarDateActiveButtonText`, `TooltipText` |
| `on-primary` | `AnnouncementText`, `PrimaryContrast` |
| `page` | `CardBackgroundHover`, `DropzoneBackground`, `FormHeading`, `Html`, `List`, `LoginViewPromptBackground`, `Navbar`, `ShowTableHeadingBackground`, `ShowTableUnderHeadingBackground`, `TableEvenBackground`, `VerticalTabsBackground` |
| `primary` | `AnnouncementBG`, `CheckboxBgChecked`, `CreateViewButtonTextHover`, `DatePickerExpandText`, `DropzoneBorderDragging`, `EditViewButtonTextHover`, `InputFocusBorder`, `ListViewButtonTextHover`, `Primary`, `ProgressBarFilledColor`, `ShowViewButtonTextHover`, `ToggleBgActive`, `ToggleBorderActive` |
| `primary-soft` | `DropzoneBackgroundDragging`, `PrimaryOpacity` |
| `ring` | `ButtonFocusRing`, `ButtonGroupActiveFocusRing`, `ButtonGroupFocusRing`, `CreateViewButtonFocusRing`, `DatePickerCalendarArrowButtonFocusRing`, `EditViewButtonFocusRing`, `FocusRing`, `InputFocusRing`, `ListTablePaginationFocusRing`, `ListViewButtonFocusRing`, `RangePickerFocusRing`, `ShowViewButtonFocusRing`, `ToggleRing` |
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
| `surface` | `AcceptModalBackground`, `AcceptModalCancelButtonBackground`, `ButtonGroupBackground`, `CardBackground`, `CheckboxBgUnchecked`, `CreateViewButtonBackground`, `DatePickerButtonBackground`, `DialogBackgorund`, `DropdownButtonsBackground`, `EditViewButtonBackground`, `FiltersBackgroung`, `FiltersClearAllButtonBackground`, `Form`, `InputBackground`, `InputBackgroundHover`, `InputHover`, `ListTable`, `ListTableHeading`, `ListTablePaginationBackgoround`, `ListViewButtonBackground`, `LoginViewBackground`, `RangePickerButtonBackground`, `RangePickerInputBackground`, `Secondary`, `ShowTablesBodyBackground`, `ShowViewButtonBackground`, `TableBackground`, `TableHeadingBackground`, `TableOddBackground`, `TablePaginationInputBackground`, `ThreeDotsMenuIconBackground`, `UnactivePaginationButtonBackground` |
| `surface-active` | `AcceptModalCloseIconHoverBackground`, `ButtonGroupActiveBackground`, `DatePickerCalendarArrowButtonBackgroundHover`, `DatePickerCalendarDateButtonBackgroundHover`, `DialogCloseButtonHoverBackground`, `DropdownMultipleSelectBackground`, `DropdownOptionsHoverBackground`, `DropdownPicked`, `FiltersCloseIconHoverBackground`, `ListSkeletLoader`, `ProgressBarUnfilledColor`, `SkeletonBackgroundColor`, `ThreeDotsMenuBodyBackgroundHover`, `ToastCloseIconBackgroundHover`, `UserMenuItemBackgroundHover`, `VerticalTabsBackgroundActive` |
| `surface-hover` | `AcceptModalCancelButtonBackgroundHover`, `ButtonGroupBackgroundHover`, `CreateViewButtonBackgroundHover`, `DropzoneBackgroundHover`, `EditViewButtonBackgroundHover`, `FiltersClearAllButtonBackgroundHover`, `ListTablePaginationBackgoroundHover`, `ListTableRowHover`, `ListViewButtonBackgroundHover`, `RangePickerButtonBackgroundHover`, `SecondaryDarken`, `SecondaryLighten`, `ShowViewButtonBackgroundHover`, `ThreeDotsMenuIconBackgroundHover`, `UnactivePaginationButtonHoverBackground`, `VerticalTabsBackgroundHover` |
| `surface-raised` | `DatePickerCalendarArrowButtonBackground`, `DatePickerCalendarBackground`, `DropdownOptionsBackground`, `ThreeDotsMenuBodyBackground`, `ToastBackground`, `ToastCloseIconBackground`, `UserMenuBackground`, `UserMenuItemBackground` |
| `text` | `AcceptModalCancelButtonText`, `BreadcrumbsText`, `CardTitle`, `CreateViewButtonText`, `DatePickerButtonText`, `DatePickerCalendarMainText`, `DatePickerCalendarText`, `DialogHeaderText`, `DropdownButtonsText`, `DropdownMultipleSelectText`, `EditViewButtonText`, `FiltersClearAllButtonText`, `FiltersHeaderText`, `FormFieldTextColor`, `InputText`, `InputTextHover`, `ListTablePaginationCurrentPageText`, `ListViewButtonText`, `LoginViewTextColor`, `RangePickerButtonText`, `RangePickerInputText`, `ShowTableBodyText`, `ShowTableHeadingText`, `ShowViewButtonText`, `TablePaginationInputText`, `TablePaginationNumeration`, `TextLabel`, `ToggleText`, `UserMenuItemText`, `UserMenuText`, `VerticalTabsTextHover` |
| `text-faint` | `BreadcrumbsArrowIcon`, `DatePickerPlaceHolder`, `DropdownButtonsPlaceholderText`, `InputPlaceholderText`, `RangePickerInputPlaceholder` |
| `text-muted` | `AcceptModalText`, `BreadcrumbsHomepageText`, `CardDescription`, `DatePickerCalendarDaysOfWeekText`, `DatePickerIcon`, `DialogBodyText`, `DropdownMultipleSelectIconFocus`, `DropdownMultipleSelectIconHover`, `DropzoneIcon`, `DropzoneText`, `FiltersCloseIcon`, `InputIconColor`, `ListTablePaginationHelpText`, `LoginViewSubTextColor`, `ProgressBarText`, `ShowTableUnderHeadingText`, `TablePaginationText` |
| `text-secondary` | `ButtonGroupText`, `DatePickerCalendarDateButtonText`, `DropdownOptionsText`, `ListTableHeadingText`, `ListTablePaginationText`, `ListTableText`, `LoginViewPromptText`, `NavbarText`, `TableHeadingText`, `TableText`, `ThreeDotsMenuBodyText`, `ThreeDotsMenuIconDots`, `ToastText`, `UnactivePaginationButtonText`, `VerticalTabsSlotText`, `VerticalTabsText` |
| `text-secondary/70` | `NavbarIcons` |
| `text-strong` | `AcceptModalCancelButtonTextHover`, `AcceptModalCloseIconHover`, `BreadcrumbsHomepageTextHover`, `ButtonGroupActiveText`, `ButtonGroupTextHover`, `DialogCloseButtonHover`, `FiltersClearAllButtonTextHover`, `FiltersCloseIconHover`, `ListTablePaginationTextHover`, `NavbarTextActive`, `NavbarTextHover`, `RangePickerButtonTextHover`, `SecondaryContrast`, `ThreeDotsMenuBodyTextHover`, `ThreeDotsMenuIconDotsHover`, `ToastCloseIconHover`, `UnactivePaginationButtonHoverText`, `UserMenuItemTextHover`, `VerticalTabsTextActive` |
| `warning` | `Warning` |
| `warning-border` | `WarningBorder` |
| `warning-soft` | `WarningSoft` |
| `white` | `AcceptModalConfirmButtonText`, `CheckboxIconColor`, `ToggleCircleActive`, `ToggleCircleUnactive` |

`shadow-customLight` became `shadow-control`, `shadow-popover dark:shadow-darkPopover` became `shadow-popover`. The classes `shadow-headerShadow`, `shadow-listTableShadow` and `shadow-resourseFormShadow` drew nothing by default and are removed, with their `dark` pairs. In your own CSS use the variable itself: `var(--border)`.

A class that you pass to an AFCL component now works in both themes. Before, `<Select classesForInput="bg-white">`, an example from the v4 docs, was white only in the light theme, because the component had a separate class for the dark one. Now it is white in the dark theme too, and its light text is not readable there. Remove such a class, pass a theme class such as `bg-surface`, or a pair `bg-white dark:bg-black`.

### What looks different

The default theme keeps the colors of v4, except for these elements:

| Element | Theme | v4 | v5 |
|---|---|---|---|
| Text of the sidebar announcement | both | white in the light theme, black in the dark one (gray before 4.30.6) | the same colors at 80% |
| Lists in rendered markdown | dark | `#18181b`, almost invisible | light, readable |
| Page size select under a list | dark | bluish: `#1f2937`, text `#9ca3af`, border `#4b5563` | neutral: `#151517`, text `#f4f4f5`, border `#3a3a41` |
| Text of secondary buttons | dark | white at 80% | `#f4f4f5` |
| Inactive vertical tabs | dark | `#a1a1aa` | `#d4d4d8` |
| Mark of a required field | dark | `#f97066` | `#ff9592` |
| "Clear all" button of filters | dark | `#d4d4d8` | `#f4f4f5` |
| Lines in the user menu | light | `#f0f0f2` | `#e4e4e7` |
| Background of a dialog icon | light | `--primary` at 10% | `--primary` at 5% |

## Tailwind CSS 4

AdminForth v5 builds its SPA with Tailwind CSS 4 instead of 3. The components in your `custom` folder are built by the same Tailwind, so some of them need small changes.

### Browsers

Tailwind CSS 4 relies on modern CSS (cascade layers, `@property`, `color-mix()`), so the admin panel needs Safari 16.4+, Chrome 111+ or Firefox 128+. Older browsers lose part of the styles.

### What keeps working

- `listCssClass` of columns, but the classes in it may need [new names](#renamed-classes).
- The `dark:` variant and container queries (`@container`, `@4xl:`).
- The Tailwind 3 defaults which Tailwind 4 dropped: AdminForth keeps the gray default border color, the gray placeholder color and the pointer cursor on buttons.

### Update all plugins together with AdminForth

The components of plugins are built by the Tailwind of your app as well. Update `adminforth` and every `@adminforth/*` plugin to their v5 versions at the same time: some plugin versions made for v4 fail the build on v5, and plugin versions made for v5 need `adminforth` v5. Update the `@adminforth/*` adapters to their latest versions too.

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

The codemod sees only the `custom` folder. Check the classes in `listCssClass` of your resources by hand:

```bash
grep -rn --exclude-dir=node_modules "listCssClass" .
```

Delete the `tw-upgrade` folder when you are done. Plugin authors can run the same steps for the `custom` folder of a plugin.

### Hover on touch screens

`hover:` and `group-hover:` classes now work only on devices which can hover, so a tap no longer turns them on. A button which shows up on hover stays invisible on a phone. Show it there all the time with `pointer-coarse:`:

```html
//diff-remove
<button class="opacity-0 group-hover:opacity-100">
//diff-add
<button class="opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100">
```

To bring the old behavior back in the whole admin panel, add one line to `custom/theme.css`:

```css title='./custom/theme.css'
@custom-variant hover (&:hover);
```

### Your own CSS wins over Tailwind classes

Tailwind 4 keeps its classes in CSS cascade layers, and CSS outside of layers always wins over them. In v4 a rule like `button { padding: 0; }` lost to the class `px-4`, now it wins, on every page of the admin panel. Check `<style>` blocks without `scoped`, `.css` files and styles of the libraries you import.

Make the selector narrower, or put the rule into the `base` layer, where Tailwind classes win again:

```css
@import 'some-library/style.css' layer(base);

@layer base {
  button {
    padding: 0;
  }
}
```

## Strict filters

`strictFilters` of a data source is on by default now: the same filter finds the same records on every database. AdminForth reports no error for a filter which finds other records than in v4, so check your filters before the upgrade, first of all those which limit access. The most common differences on SQL databases:

| Filter | v4 | v5 |
|---|---|---|
| `Filters.NOT_IN('status', ['hidden'])` | skips records without a status | finds them too |
| `Filters.LIKE('name', '5%')` | `%` and `_` are wildcards | searches the text `5%` |
| `Filters.LIKE('name', 'a')` on SQLite and MySQL | finds `A` too | finds only `a`, use `Filters.ILIKE` |
| `Filters.IN` on a list column | can find a part of an item, `5` finds `15` | compares whole items |
| `Filters.OR()` without filters | finds all records | finds nothing |

All rules are in [Filter operators](/docs/tutorial/Customization/dataApi/#filter-operators).

1. Update every `@adminforth/connector-*` package to its latest version. With a connector which does not support strict filters the app stops on start with an error.
2. Still on AdminForth 4.31 or later, open the pages of your admin panel and change the filters from the warnings `Filter on resource ... will find other records` in the log. In v5 you see these warnings only with `strictFilters: false`.
3. If you need more time, set [`strictFilters: false`](/docs/tutorial/Customization/dataApi/#keep-the-filters-of-v4) on the data source. The Qdrant connector and [your own connectors](/docs/tutorial/connectors/#strict-filters-in-connectors) without the support need it too. The option will be removed in v6.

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

Components which import icons from these packs need a change. Either switch them to `@iconify-prerendered/vue-lucide`, which is always available, or install the pack in your `custom` folder:

```bash
cd custom
pnpm i @iconify-prerendered/vue-flowbite
```

## Flowbite

`flowbite-datepicker`, and `flowbite` which came with it, are no longer installed. Find the components which import them:

```bash
grep -rnE --exclude-dir=node_modules -e "['\"]flowbite(-datepicker)?['\"/]" custom
```

Use the AFCL [`DatePicker`](/docs/tutorial/Customization/afcl/buttonsAndInputs/#date-picker) and other [AFCL components](/docs/tutorial/Customization/afcl/) instead, or install the package in your `custom` folder.

## `baseUrl` in `custom/tsconfig.json`

Remove this line if your app or plugin has it. TypeScript 6 reports `baseUrl` as deprecated and TypeScript 7 does not support it. `paths` work without it:

```json title='./custom/tsconfig.json'
{
  "compilerOptions": {
//diff-remove
    "baseUrl": ".",
    "paths": {
      "@/*": ["../node_modules/adminforth/dist/spa/src/*"],
      "@@/*": ["./*"]
    }
  }
}
```

## Skill for AI agents

The CLI puts skills for AI agents into a new app. If yours has `.agents/skills/adminforth-custom-vue/SKILL.md`, it still teaches agents the color names of v4. After you update `adminforth`, replace it with the new version. If you changed the file, move your changes over:

```bash
sed -e 's/{{packageManager}}/pnpm/g' -e 's/\\{{/{{/g' \
  node_modules/adminforth/commands/createApp/templates/.agents/skills/adminforth-custom-vue/SKILL.md.hbs \
  > .agents/skills/adminforth-custom-vue/SKILL.md
```

## Removed theme helpers

This one is mostly for plugin authors. `adminforth` no longer exports the helpers of the old theme: `createRGBA`, `darkenRGBA`, `lightenRGBA`, `inverseRGBA`, `parseColorForAliases`, `transformObject` and `deepMerge`. Use `color-mix()` in CSS for colors.
