---
description: "Guide to deploying AdminForth in Docker or on Floo, including Dockerfile setup, image builds, CI automation, SSL termination, and SQLite-specific notes."
---

# Deploy in Docker

In general you can already run your `index.ts` file which we created in [Getting Started](/docs/tutorial/001-gettingStarted.md)
with `ts-node` command in any node environment.

It will start the server on configured HTTP port and you can use any proxy like Traefik/Nginx to expose it to the internet and add SSL Layer.

## Dockerfile

If you created your AdminForth application with `adminforth create-app` command you already have a `Dockerfile` in your project.

You can use it to build your AdminForth application in Docker container.

> ⚠️ Please note that `Dockerfile` has `npx adminforth bundle` command which pre-bundles your AdminForth SPA
> at build time. If you will remove it, your AdminForth application will still work, but will cause some downtime during app restart/redeploy because bundling will happen at runtime after you start the `index.ts` file. When `npx adminforth bundle` command is executed at build time, the call do `bundleNow()` inside of `index.ts` file will actually do nothing.



## Building the image

> Make sure that you have database url in your .env.prod file

Now you can build your image:

```bash
docker build -t myadminapp .
```

And run container with:

```bash
# Generate a signing key once and keep it in your secret store (never commit it).
# On Windows without openssl: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
export ADMINFORTH_SECRET="$(openssl rand -hex 32)"

docker run -p 3500:3500 \
  -e ADMINFORTH_SECRET="$ADMINFORTH_SECRET" \
  -v $(pwd)/db:/code/db \
  myadminapp
```

> `-v $(pwd)/db:/code/db` is needed only if you are using SQLite database.
> Pay attention, that ADMINFORTH_SECRET environment should be in deployed app as well

Now open your browser and go to `http://localhost:3500` to see your AdminForth application running in Docker container.


## Reducing docker image build time

By default `Dockerfile` created by adminforth CLI is configured in a way to rebuild adminforth SPA from scratch on every build:

```
RUN pnpm/npm adminforth bundle
```

If you want to speed up your build, you can use Docker cache for /tmp folder and change this line to:

```
RUN --mount=type=cache,target=/tmp,sharing=locked pnpm/npm adminforth bundle
```

This will cache all /tmp folder between builds and speed up the build process significantly. However you need to ensure that your build daemon persists cache from `--mount=type=cache` mounts. Most of vendor CI build daemons like Github actions Default runner will not persist cache between builds so adding `--mount=type=cache` will not help in such case and you need to use dedicated caching solutions.

Content of a cache mount does not get into the image, so /tmp is empty when container starts. This is fine: on start AdminForth prepares SPA sources in /tmp again, finds out that the bundled SPA was built from the same sources and dependencies and neither installs SPA dependencies nor builds SPA. `sharing=locked` makes parallel builds on the same daemon wait for each other instead of preparing SPA in the same cached folder at the same time.

To verify build performance locally you can do next:
1) Modify any custom vue file
2) Run `docker build -t myadminapp .`. This populates docker cache with bundled SPA
3) Modify same cusom vue file again
4) Run `time docker build -t myadminapp .` and check resulting time.

First we recommend repeat steps 1-4 without `--mount=type=cache` on your docker daemon to see how much time it takes to build without cache and then add `--mount=type=cache` and repeat steps 1-4 again to see the difference in build times. Then experiment with your CI caching solution to achieve similar build times.

## Custom SPA build and serve directories

By default AdminForth builds SPA in `<os.tmpdir()>/adminforth/<brandNameSlug>` and serves built SPA from `dist` folder inside of installed `adminforth` package. You can move both directories, e.g. when `/tmp` is cleaned between releases, build and runtime do not share `/tmp`, or `node_modules` is read-only:

```ts title='./index.ts'
export const admin = new AdminForth({
  ...
  customization: {
    ...
    spaBuildDir: '/var/cache/myapp/adminforth',
    spaServeDir: '/var/lib/myapp/adminforth/dist',
  },
});
```

- `spaBuildDir` - directory where AdminForth copies SPA sources, installs SPA dependencies and runs the build. AdminForth creates `spa_tmp` folder inside of it.
- `spaServeDir` - directory to which built SPA is copied and from which it is served. Its content is removed on every rebuild, so use a dedicated directory: AdminForth refuses to use a non-empty directory which it did not create.

Relative paths are resolved against the current working directory. Neither directory can be inside of `customComponentsDir`. `npx adminforth bundle` reads the same config as your application, so when it runs in the same working directory, build time and runtime use identical paths.

> ☝️ On start `bundleNow()` prepares sources in `spaBuildDir` again to check whether build in `spaServeDir` is up to date, so `spaBuildDir` must be writable at runtime, but it may be empty: SPA dependencies are installed there only when the build is outdated. Keep `spaServeDir` with the build made by `adminforth bundle` available at runtime, otherwise SPA is built again on startup.



## Automating deployments with CI

If you are looking for a professional way to deploy your AdminForth application, you can follow our blog post [how to deploy your AdminForth application with Terraform From GitHub actions](https://adminforth.dev/blog/compose-aws-ec2-ecr-terraform-github-actions/)

## Deploy on Floo

[Floo](https://getfloo.com) is a managed platform for running production web
applications, with managed Postgres, secrets, logs, and scheduled jobs. Your
agent manages the deployment through Floo's MCP server or API, so there is no
server, Traefik compose stack, or SSL certificate to maintain yourself.

1. Use Postgres instead of SQLite, so no persistent volume is needed. Install
   the connector (see [Connectors](/docs/tutorial/04-connectors.md)):

   ```bash
   pnpm add @adminforth/connector-postgres
   ```

   and point your datasource at the `DATABASE_URL` environment variable, as in
   [Hello World](/docs/tutorial/01-helloWorld.md):

   ```ts title='./index.ts'
   dataSources: [
     {
       id: 'maindb',
       url: `${process.env.DATABASE_URL}`,
     },
   ],
   ```

2. Listen on the port Floo assigns to your app, falling back to `3500` locally:

   ```ts title='./index.ts'
   const port = Number(process.env.PORT) || 3500;
   ```

3. Connect your agent to the Floo MCP server
   (`https://api.getfloo.com/mcp`, Streamable HTTP, authenticated with OAuth or
   an `Authorization: Bearer` header carrying your Floo API key from the
   `FLOO_KEY` environment variable; see the
   [Floo MCP guide](https://getfloo.com/docs/guides/mcp)), then ask it to
   deploy this application on Floo with a managed Postgres database. Keep
   `npx adminforth bundle` in the build step, as in the Dockerfile above, so
   the SPA is pre-bundled and redeploys have no bundling downtime.

4. Set the production environment variables as Floo secrets:

   - `DATABASE_URL` - the connection string of the Floo managed Postgres
     database (`postgresql://...`)
   - `ADMINFORTH_SECRET` - the signing key from the Docker example above;
     generate it once and keep it stable across deploys
   - `NODE_ENV=production`

Floo then serves the application over HTTPS at its Floo URL, and redeploys,
logs, and database access are managed through the same MCP server or API.

## Adding SSL (https) to AdminForth

There are lots of ways today to put your application behind SSL gateway. You might simply put AdminForth instance behind free Cloudflare CDN, change 3500 port to 80 and Cloudflare will automatically add SSL layer and faster CDN for your application.

However as a bonus here we will give you independent way to add free LetsEncrypt SSL layer to your AdminForth application.

In a folder which contains folder of your AdminForth application (e.g. `adminforth-app`) create a file `compose.yml`:

```yaml title='./compose.yml'
version: '3.8'

services:
  traefik:
    image: "traefik:v2.5"
    command:
      - "--api.insecure=true"
      - "--providers.docker=true"
      - "--entrypoints.web.address=:80"
      - "--entrypoints.websecure.address=:443"
      - "--certificatesresolvers.myresolver.acme.httpchallenge=true"
      - "--certificatesresolvers.myresolver.acme.httpchallenge.entrypoint=web"
      - "--certificatesresolvers.myresolver.acme.email=demo@devforth.io" #  ☝️ replace with your email
      - "--certificatesresolvers.myresolver.acme.storage=/letsencrypt/acme.json"
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - "/var/run/docker.sock:/var/run/docker.sock:ro"
      - "./letsencrypt:/letsencrypt"
    labels:
      - "traefik.http.middlewares.redirect-to-https.redirectscheme.scheme=https"
      - "traefik.http.routers.http-catchall.rule=hostregexp(`{host:.+}`)"
      - "traefik.http.routers.http-catchall.entrypoints=web"
      - "traefik.http.routers.http-catchall.middlewares=redirect-to-https"
      - "traefik.http.routers.http-catchall.tls=false"

  adminforth:
    build: ./adminforth-app
    environment:
      - NODE_ENV=production
      - ADMINFORTH_SECRET=${ADMINFORTH_SECRET:?generate one with openssl rand -hex 32} # ☝️ export it in the shell or put it in a gitignored .env next to this compose file; compose refuses to start when it is unset
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.adminforth.tls=true"
      - "traefik.http.routers.adminforth.tls.certresolver=myresolver"
      - "traefik.http.routers.adminforth.rule=PathPrefix(`/`)"
      - "traefik.http.services.adminforth.loadbalancer.server.port=3500"
      - "traefik.http.routers.adminforth.priority=1"
    # needed only if you are using SQLite
    volumes:
      - db:/code/db

# needed only if you are using SQLite
volumes:
  db:

networks:
  default:
    driver: bridge
```

Now pull this compose file and all directories to your server and run:

```bash
docker compose -p stack-my-app -f compose.yml up -d --build --remove-orphans --wait
```

> ☝️ You can also test this compose stack locally on your machine but SSL will not work,
> so locally you can ignore Chrome warning about SSL and test your AdminForth application.

## Subpath deployment

If you want to deploy your AdminForth application to a sub-folder like `https://mydomain.com/admin` you
should do the following:

1) Open `index.ts` file and set the same subpath in `ADMIN_BASE_URL` and `baseUrl`:

```ts title='./index.ts'
//diff-remove
const ADMIN_BASE_URL = '';
//diff-add
const ADMIN_BASE_URL = '/admin/';

export const admin = new AdminForth({
  baseUrl: ADMIN_BASE_URL,
  ...
});
```

2) Open `compose.yml` file and change `traefik.http.routers.adminforth.rule` to your subpath:

```yml title='./compose.yml'
      ...
       - "traefik.http.routers.adminforth.tls.certresolver=myresolver"
//diff-remove
      - "traefik.http.routers.adminforth.rule=PathPrefix(`/`)"
//diff-add
      - "traefik.http.routers.adminforth.rule=PathPrefix(`/admin/`)"
```

Redeploy compose.

Now you can access your AdminForth application by going to `https://mydomain.com/admin`.

If you want to automate the deployment process with CI follow [our docker - traefik guide](https://devforth.io/insights/onlogs-open-source-simplified-web-logs-viewer-for-dockers/)

## Nginx version

If you are using Nginx instead of traefik, proxy both regular HTTP traffic and AdminForth websocket endpoint.

AdminForth websocket always uses `<baseUrl>/afws`, where `<baseUrl>` is the same value you pass to `baseUrl: ADMIN_BASE_URL` in `index.ts`.

- If `ADMIN_BASE_URL = ''`, use `/afws`.
- If `ADMIN_BASE_URL = '/admin/'`, use `/admin/afws`.

For root deployment, the config can look like this:

```nginx
server {
  listen 80;
  server_name demo.adminforth.dev;

  charset utf-8;
  client_max_body_size 75M;

  gzip on;
  gzip_disable "msie6";
  gzip_vary on;
  gzip_proxied any;
  gzip_comp_level 8;
  gzip_buffers 16 8k;
  gzip_http_version 1.1;
  gzip_min_length 2000;
  gzip_types text/plain text/css application/json application/x-javascript text/xml application/xml application/xml+rss text/javascript application/vnd.ms-fontobject application/x-font-ttf font/opentype image/svg+xml image/x-icon;

  location /afws {
    proxy_http_version 1.1;
    proxy_read_timeout 220s;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Host $http_host;
    proxy_redirect off;
    proxy_pass http://127.0.0.1:3500;
  }

  location / {
      proxy_read_timeout 220s;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header Host $http_host;
      proxy_redirect off;
      proxy_pass http://127.0.0.1:3500;
  }
}
```

If you deploy AdminForth under a subpath, use the same prefix in Nginx locations. For example, when `ADMIN_BASE_URL = '/admin/'`, the websocket path becomes `/admin/afws`:

```nginx
server {
  ...

  location /admin/afws {
      proxy_http_version 1.1;
      proxy_read_timeout 220s;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade";
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header Host $http_host;
      proxy_redirect off;
      proxy_pass http://127.0.0.1:3500;
  }

  location /admin/ {
      proxy_read_timeout 220s;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header Host $http_host;
      proxy_redirect off;
      proxy_pass http://127.0.0.1:3500;
  }
}
```

If websocket upgrade is not configured on the correct `<baseUrl>/afws` path, realtime AdminForth features will not work behind Nginx.

## Hiding from search engines

By default AdminForth asks Google and other search engines not to show your admin panel in search results, because we think most admin panels should not be indexed. Every admin page, public custom pages included, gets the `X-Robots-Tag: noindex` header.

If you want pages to be found in search, e.g. for a public demo, turn the root `hideFromSearchEngines` option off:

```ts title='./index.ts'
export const admin = new AdminForth({
  baseUrl: ADMIN_BASE_URL,
//diff-add
  hideFromSearchEngines: false,
  ...
});
```

Then you can still hide single custom pages, see [Hiding custom pages from search engines](/docs/tutorial/Customization/customPages/#hiding-custom-pages-from-search-engines).

# Environment variables best practices

Use `.env` file for sensitive variables like `OPENAI_API_KEY` locally.

Use `.env.prod` and `.env.local` for non-sensitive variables which are different for production and local environemnts (like NODE_ENV, SOME_EXTERNAL_API_BASE, etc).

Sensitive variables like `OPENAI_API_KEY` in production should be passed directly to docker container or use secrets from your vault.


# If you are not using Docker

You can actually ship your AdminForth application without Docker as well. 

Most important thing is remember in such case is to use `npx adminforth bundle` command after you installed node modules and before you do actual restart of your application to avoid downtimes.