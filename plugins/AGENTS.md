# AGENTS.md — AdminForth plugins

Shared guidance for every plugin in this folder (`plugins/adminforth-*`). It
applies to all of them; individual plugins should not need their own copy. The
root `AGENTS.md` holds repo-wide rules (pnpm, package naming, trust-the-contract,
no speculative coding) and still applies — this file only adds plugin-level
conventions.

Throughout this file, `<slug>` means a plugin's directory name minus the
`adminforth-` prefix (e.g. `adminforth-oauth` → `oauth`).

## What a plugin is

- A standalone package published to npm as `@adminforth/<slug>`.
- Its own git repository: `https://github.com/devforth/adminforth-<slug>`.
- Entry point `index.ts` with a **default export** class extending
  `AdminForthPlugin` from `adminforth`.
- Documented at `https://adminforth.dev/docs/tutorial/Plugins/<slug>/`.

## Docs

Docs live in `docs/` of the plugin repository. The site is built from core: `documentation/sync-plugin-docs.mjs` copies them to
`documentation/docs/tutorial/09-Plugins/<slug>/`. Never edit that copy, it is ignored by git and overwritten.

- `docs/index.md` is the main page, images are next to it. Frontmatter: `title`, `description`, `slug: /tutorial/Plugins/<slug>`,
  `sidebar_position` (the place in the menu, a new plugin takes the next free number).
- Link to pages of core and other plugins by URL (`/docs/tutorial/Plugins/upload/`), a relative path to them breaks the build of the site.
- `docs/.npmignore` with one line, `*`, keeps docs out of the npm package.
- A second page needs its own `slug`, and `docs/_category_.json` with a `description` for the card on the list of plugins.
- The site takes docs from `main` once a day. To publish at once: `gh workflow run deploy_documentation.yaml -R devforth/adminforth`.
- A new plugin must be in the `PLUGINS` list of `dev-demo/Taskfile.yaml`, the deploy clones plugins from it.

## package.json conventions

Every plugin's `package.json` follows the same field conventions so its npm
page, docs link, and repository link stay correct. After editing one, validate:


Enforced values, for a plugin in directory `adminforth-<slug>`:

| Field | Expected |
|-------|----------|
| `name` | `@adminforth/<slug>` |
| `homepage` | `https://adminforth.dev/docs/tutorial/Plugins/<slug>/` |
| `repository.url` | `https://github.com/devforth/adminforth-<slug>` (`.git` optional) |
| `main` | `dist/index.js` |
| `types` | `dist/index.d.ts` |
| `type` | `module` |
| `license` | `MIT` |
| `author` | `DevForth (https://devforth.io)` |
| `publishConfig.access` | `public` |
| `peerDependencies.adminforth` | present |
| `version`, `description` | present and non-empty |
