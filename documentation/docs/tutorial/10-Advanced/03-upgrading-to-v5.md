---
description: "How to upgrade an AdminForth app to v5: colors generated from a few seeds, Tailwind CSS 4, the browsers it needs, and what to change in custom components."
---

# Upgrading to v5

## Tailwind CSS 4

AdminForth v5 builds its SPA with Tailwind CSS 4 instead of 3. The components in your `custom` folder are built by the same Tailwind, so some of them need small changes.

### Browsers

Tailwind CSS 4 relies on modern CSS (cascade layers, `@property`, `color-mix()`), so the admin panel needs Safari 16.4+, Chrome 111+ or Firefox 128+. Older browsers lose part of the styles.

### What keeps working

- Shadows, fonts and radii in `customization.styles`. Colors are set in a new way, see [Colors](#colors).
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

## Colors

v4 had about 570 color tokens, each for one component in one theme. v5 generates the palette from a few seed colors, and the tokens are named by role: `surface`, `text-muted`, `border`. The old token names are gone, both in the config and in classes.

### Config

The app does not start with an old color name in `customization.styles.colors`, the error lists all of them. It does not start without `primary` either, even if you had no `styles` in v4. Usually the new config is just the brand color:

```ts title='./index.ts'
styles: {
  colors: {
//diff-remove
    light: {
//diff-remove
      primary: '#1a56db',
//diff-remove
      sidebar: { main: '#f9fafb', text: '#213045' },
//diff-remove
    },
//diff-remove
    dark: {
//diff-remove
      primary: '#82ACFF',
//diff-remove
      sidebar: { main: '#1f2937', text: '#9ca3af' },
//diff-remove
    },
//diff-add
    primary: '#1a56db',
  },
},
```

The `light` and `dark` blocks are still there for exceptions: `primary` and `sidebar: { main, text }` in them work as before. Besides the seeds they accept only 10 names, listed in [Branding and Theming](/docs/tutorial/Customization/branding/#theming).

The main button (Save, Create) was near-black in v4, now it takes `primary`. To keep it near-black, see [Main button in another color](/docs/tutorial/Customization/branding/#main-button-in-another-color).

`alias:` is replaced with CSS variables:

| v4 | v5 |
|---|---|
| `alias:lightPrimary` | `var(--color-primary)` |
| `alias:lightPrimary darken`, `alias:darkPrimary lighten` | `var(--color-primary-10)` |
| `alias:lightPrimary inverse` | `var(--color-on-primary)` |
| `alias:lightPrimary opacity:0.3` | `color-mix(in oklab, var(--color-primary) 30%, transparent)` |

### Classes in custom components

An old class such as `bg-lightListTable` produces no CSS now, and the build does not warn about it. Find them all in your `custom` folder and in `listCssClass` of columns:

```bash
grep -rnE -- "-(light|dark)[A-Z]" custom resources --include=*.vue --include=*.ts --include=*.css --exclude-dir=node_modules
```

A pair of old classes becomes one new class without `dark:`. For example, `text-lightCardDescription dark:text-darkCardDescription` is now `text-text-muted`.

Shadow classes (`shadow-popover dark:shadow-darkPopover`) did not change. `text-lightPrimary dark:text-darkPrimary` becomes `text-primary-text`, any other use of `Primary` becomes `primary`.

| New token | Old tokens, each with the prefix `light` or `dark` |
|---|---|
| `primary` | `AnnouncementBG`, `CheckboxBgChecked`, `DropzoneBorderDragging`, `InputFocusBorder`, `Primary`, `ProgressBarFilledColor`, `ToggleBgActive`, `ToggleBorderActive` |
| `success` | `Success` |
| `warning` | `Warning` |
| `danger` | `AcceptModalWarningIcon`, `Danger`, `InputErrorColor`, `RequiredIconColor` |
| `page` | `Html`, `List`, `Navbar` |
| `surface` | `AcceptModalBackground`, `AcceptModalCancelButtonBackground`, `ButtonGroupBackground`, `CardBackground`, `CheckboxBgUnchecked`, `CreateViewButtonBackground`, `DatePickerButtonBackground`, `DialogBackgorund`, `DropdownButtonsBackground`, `EditViewButtonBackground`, `FiltersBackgroung`, `FiltersClearAllButtonBackground`, `Form`, `InputBackground`, `InputBackgroundHover`, `InputHover`, `ListTable`, `ListTableHeading`, `ListTablePaginationBackgoround`, `ListViewButtonBackground`, `LoginViewBackground`, `RangePickerButtonBackground`, `RangePickerInputBackground`, `Secondary`, `ShowTablesBodyBackground`, `ShowViewButtonBackground`, `TableBackground`, `TableHeadingBackground`, `TableOddBackground`, `TablePaginationInputBackground`, `ThreeDotsMenuIconBackground`, `UnactivePaginationButtonBackground` |
| `surface-raised` | `DatePickerCalendarArrowButtonBackground`, `DatePickerCalendarBackground`, `DropdownOptionsBackground`, `ThreeDotsMenuBodyBackground`, `ToastBackground`, `ToastCloseIconBackground`, `UserMenuBackground`, `UserMenuItemBackground` |
| `surface-hover/50` | `DropzoneBackground`, `FormHeading`, `ListTableRowHover`, `LoginViewPromptBackground`, `ShowTableHeadingBackground`, `ShowTableUnderHeadingBackground`, `TableEvenBackground`, `VerticalTabsBackground` |
| `surface-hover` | `AcceptModalCancelButtonBackgroundHover`, `ButtonGroupBackgroundHover`, `CardBackgroundHover`, `CreateViewButtonBackgroundHover`, `DropzoneBackgroundHover`, `EditViewButtonBackgroundHover`, `FiltersClearAllButtonBackgroundHover`, `ListTablePaginationBackgoroundHover`, `ListViewButtonBackgroundHover`, `RangePickerButtonBackgroundHover`, `SecondaryDarken`, `SecondaryLighten`, `ShowViewButtonBackgroundHover`, `ThreeDotsMenuIconBackgroundHover`, `UnactivePaginationButtonHoverBackground`, `VerticalTabsBackgroundHover` |
| `surface-active` | `AcceptModalCloseIconHoverBackground`, `ButtonGroupActiveBackground`, `DatePickerCalendarArrowButtonBackgroundHover`, `DatePickerCalendarDateButtonBackgroundHover`, `DialogCloseButtonHoverBackground`, `DropdownMultipleSelectBackground`, `DropdownOptionsHoverBackground`, `DropdownPicked`, `FiltersCloseIconHoverBackground`, `ListSkeletLoader`, `ProgressBarUnfilledColor`, `SkeletonBackgroundColor`, `ThreeDotsMenuBodyBackgroundHover`, `ToastCloseIconBackgroundHover`, `UserMenuItemBackgroundHover`, `VerticalTabsBackgroundActive` |
| `text` | `AcceptModalCancelButtonText`, `BreadcrumbsText`, `CardTitle`, `CreateViewButtonText`, `DatePickerButtonText`, `DatePickerCalendarMainText`, `DatePickerCalendarText`, `DialogHeaderText`, `DropdownButtonsText`, `DropdownMultipleSelectText`, `EditViewButtonText`, `FiltersClearAllButtonText`, `FiltersHeaderText`, `FormFieldTextColor`, `InputTextHover`, `InputText`, `ListTablePaginationCurrentPageText`, `ListViewButtonText`, `LoginViewTextColor`, `RangePickerButtonText`, `RangePickerInputText`, `SecondaryContrast`, `ShowTableBodyText`, `ShowTableHeadingText`, `ShowViewButtonText`, `TablePaginationInputText`, `TablePaginationNumeration`, `TextLabel`, `ToggleText`, `UserMenuItemText`, `UserMenuText`, `VerticalTabsTextHover` |
| `text-strong` | `AcceptModalCancelButtonTextHover`, `AcceptModalCloseIconHover`, `BreadcrumbsHomepageTextHover`, `ButtonGroupActiveText`, `ButtonGroupTextHover`, `DialogCloseButtonHover`, `FiltersClearAllButtonTextHover`, `FiltersCloseIconHover`, `ListTablePaginationTextHover`, `NavbarTextActive`, `NavbarTextHover`, `RangePickerButtonTextHover`, `ThreeDotsMenuBodyTextHover`, `ThreeDotsMenuIconDotsHover`, `ToastCloseIconHover`, `UnactivePaginationButtonHoverText`, `UserMenuItemTextHover`, `VerticalTabsTextActive` |
| `text-secondary` | `ButtonGroupText`, `DatePickerCalendarDateButtonText`, `DropdownMultipleSelectIconFocus`, `DropdownMultipleSelectIconHover`, `DropdownOptionsText`, `ListTableHeadingText`, `ListTablePaginationText`, `ListTableText`, `LoginViewPromptText`, `NavbarText`, `TableHeadingText`, `TableText`, `ThreeDotsMenuBodyText`, `ThreeDotsMenuIconDots`, `ToastText`, `UnactivePaginationButtonText`, `VerticalTabsSlotText` |
| `text-secondary/70` | `NavbarIcons` |
| `text-muted` | `AcceptModalText`, `BreadcrumbsHomepageText`, `CardDescription`, `DatePickerCalendarDaysOfWeekText`, `DatePickerIcon`, `DialogBodyText`, `DropzoneIcon`, `DropzoneText`, `FiltersCloseIcon`, `InputIconColor`, `ListTablePaginationHelpText`, `LoginViewSubTextColor`, `ProgressBarText`, `ShowTableUnderHeadingText`, `TablePaginationText`, `VerticalTabsText` |
| `text-faint` | `BreadcrumbsArrowIcon`, `DatePickerPlaceHolder`, `DropdownButtonsPlaceholderText`, `InputPlaceholderText`, `RangePickerInputPlaceholder` |
| `icon` | `AcceptModalCloseIcon`, `DialogCloseButton`, `DropdownMultipleSelectIcon`, `ToastCloseIcon` |
| `border` | `AcceptModalCancelButtonFocus`, `CardBorder`, `CreateViewButtonFocusRing`, `DatePickerCalendarArrowButtonFocusRing`, `DialogBreakLine`, `DropdownMultipleSelectIconFocusBackground`, `EditViewButtonFocusRing`, `FiltersClearAllButtonFocus`, `FormBorder`, `ListBorder`, `ListViewButtonFocusRing`, `NavbarBorder`, `ShowTableBodyBorder`, `ShowViewButtonFocusRing`, `TableBorder`, `ThreeDotsMenuIconFocus`, `ToastCloseIconFocusRing`, `UserMenuBorder` |
| `border-control` | `AcceptModalCancelButtonBorder`, `ButtonGroupBorder`, `CheckboxBorderColor`, `CreateViewButtonBorder`, `DatePickerButtonBorder`, `DropdownButtonsBorder`, `DropownButtonsBorder`, `DropzoneBorder`, `EditViewButtonBorder`, `FiltersClearAllButtonBorder`, `InputBorder`, `ListTablePaginationBorder`, `ListViewButtonBorder`, `RangePickerButtonBorder`, `RangePickerInputBorder`, `ShowViewButtonBorder`, `SkeletonIconColor`, `TablePaginationInputBorder`, `ThreeDotsMenuIconBackgroundBorder`, `ToggleBgUnactive`, `ToggleBorderUnactive`, `UnactivePaginationButtonBorder` |
| `border-control-hover` | `DropzoneBorderHover`, `InputBorderHover` |
| `ink` | `ActivePaginationButtonBackground`, `DatePickerCalendarDateActiveButtonBackground`, `TooltipBackground` |
| `on-ink` | `ActivePaginationButtonText`, `DatePickerCalendarDateActiveButtonText`, `TooltipText` |
| `button` | `ButtonsBackground`, `ButtonsBorder` |
| `button-hover` | `ButtonsBorderHover`, `ButtonsHover` |
| `on-button` | `ButtonsText`, `CreateViewSaveButtonText`, `CreateViewSaveButtonTextHover`, `EditViewSaveButtonText`, `EditViewSaveButtonTextHover` |
| `sidebar` | `Sidebar` |
| `sidebar-text` | `SidebarIconsHover`, `SidebarText` |
| `sidebar-text/10` | `SidebarItemActive` |
| `sidebar-text/12` | `SidebarBorder`, `SidebarDevider` |
| `sidebar-text/5` | `SidebarItemHover` |
| `sidebar-text/60` | `SidebarHeading` |
| `sidebar-text/75` | `SidebarIcons` |
| `sidebar-text-strong` | `SidebarTextActive`, `SidebarTextHover` |
| `primary-text` | `CreateViewButtonTextHover`, `DatePickerExpandText`, `EditViewButtonTextHover`, `ListViewButtonTextHover`, `ShowViewButtonTextHover` |
| `primary-soft` | `DropzoneBackgroundDragging`, `PrimaryOpacity` |
| `ring` | `ButtonFocusRing`, `ButtonGroupActiveFocusRing`, `ButtonGroupFocusRing`, `FocusRing`, `InputFocusRing`, `ListTablePaginationFocusRing`, `RangePickerFocusRing`, `ToggleRing` |
| `danger-9` | `AcceptModalConfirmButtonBackground` |
| `danger-10` | `AcceptModalConfirmButtonBackgroundHover` |
| `scrim` | `Scrim` |
| `danger-6` | `AcceptModalConfirmButtonFocus`, `DangerBorder` |
| `danger-soft` | `DangerSoft` |
| `on-danger` | `AcceptModalConfirmButtonText` |
| `on-primary` | `AnnouncementText`, `CheckboxIconColor`, `PrimaryContrast` |
| `success-6` | `SuccessBorder` |
| `success-soft` | `SuccessSoft` |
| `warning-6` | `WarningBorder` |
| `warning-soft` | `WarningSoft` |
| `white` | `ToggleCircleActive`, `ToggleCircleUnactive` |

A suffix like `/70` is the opacity of the color: `text-lightNavbarIcons` becomes `text-text-secondary/70`.
