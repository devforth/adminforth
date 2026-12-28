# Website

This website is built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

### Installation

```
$ pnpm install
```

### Local Development

```
$ pnpm start
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

`start` and `build` first run `pnpm build:afcl`: it installs `../adminforth` dependencies and builds the live AFCL examples of the docs (`<AfclPreview>`, see `afcl-preview/`) into `static/afcl-preview`.

Docs of plugins live in `docs/` of their repositories in `../plugins`. `start` and `build` copy them to `docs/tutorial/09-Plugins/<plugin>/`, `start` also copies every later change. Edit them in the plugin repository, not in the copy. Without the plugins the build fails with broken links, clone them with `pnpm pull-plugins` in `../dev-demo`.

### Build

```
$ pnpm build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

### Deployment

Using SSH:

```
$ USE_SSH=true pnpm run deploy
```

Not using SSH:

```
$ GIT_USER=<Your GitHub username> pnpm run deploy
```

If you are using GitHub pages for hosting, this command is a convenient way to build the website and push to the `gh-pages` branch.
