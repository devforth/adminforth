## Starting the application

Build AdminForth, install the plugins, adapters, connectors and dependencies, and start the databases (needs Docker and [Task](https://taskfile.dev/)):

```bash
pnpm setup-dev-demo
```

Migrate the database:

```bash
pnpm migrate:all
```

Start the server:

```bash
pnpm run dev
```

## Changing schema

Open the `.prisma` file of the database in `migrations/prisma/` and change schema as needed: add new tables, columns, etc (See [Prisma schema reference](https://www.prisma.io/docs/reference/tools-and-interfaces/prisma-schema)).

Run the following command to generate a new migration and apply it in local database (`:sqlite`, `:mysql` or `:postgres`):

```bash
pnpm makemigration:sqlite --name <name_of_changes>
pnpm migrate:sqlite
```

Your colleagues will need to pull the changes and run `pnpm migrate:all` to apply the migration in their local database.

## Deployment tips

You have Dockerfile ready for production deployment. You can test the build with:

```bash
# Generate a signing key once and keep it in your secret store (never commit it).
# On Windows without openssl: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
export ADMINFORTH_SECRET="$(openssl rand -hex 32)"

docker build -t dev-demo-image .
docker run -p 3500:3500 -e ADMINFORTH_SECRET="$ADMINFORTH_SECRET" -v $(pwd)/db:/code/db dev-demo-image
```

To set non-sensitive environment variables in production, use `.env.prod` file.
For sensitive variables, use direct docker environment variables or secrets from your vault.

## Documentation

- [Customizing AdminForth Branding](https://adminforth.dev/docs/tutorial/Customization/branding/)
- [Custom Field Rendering](https://adminforth.dev/docs/tutorial/Customization/customFieldRendering/)
- [Hooks](https://adminforth.dev/docs/tutorial/Customization/hooks/)
- [Custom Pages](https://adminforth.dev/docs/tutorial/Customization/customPages/)
