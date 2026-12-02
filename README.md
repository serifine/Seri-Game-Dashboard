# Seri Games dashboard

Shows the game servers you run in AMP 3, whether they're up, and how to join. Friends get in
with a share link. Curious how it works? See [docs/how-it-works.md](docs/how-it-works.md).

## Settings you need

| Variable | Required | Example |
| --- | --- | --- |
| `DATABASE_URL` | Yes | `postgres://dashboard_app:PASSWORD@192.168.1.10:5432/game-dashboard` |
| `AMP_URL` | Yes | `http://192.168.1.10:8443` (your AMP panel) |
| `AMP_USERNAME` / `AMP_PASSWORD` | Yes | The view-only AMP account from step 2 |
| `ENABLE_ADMIN` | No (default `false`) | `true` only on a copy you run yourself, to manage things (see step 5) |

These are **never committed**. On your Mac they live in `.env`, which git
ignores. On HexOS you type them into the TrueNAS YAML editor, which stores them
on the box. The repository only holds placeholders, and the image build needs
no secrets.

## 1. Create the database (once)

Run as your Postgres admin (`psql -U postgres`). Make a password with
`openssl rand -base64 32 | tr -d '/+='`.

```sql
CREATE DATABASE "game-dashboard";
CREATE ROLE dashboard_app WITH LOGIN PASSWORD 'PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 10;
REVOKE ALL ON DATABASE "game-dashboard" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE "game-dashboard" TO dashboard_app;
\connect "game-dashboard"
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO dashboard_app;
```

## 2. Create a view-only AMP account (once)

AMP 3 has no API keys, so the dashboard signs in like a person would. Give it
its own account that can only look:

1. In AMP, create a role (e.g. *Dashboard*) that grants only **view** on
   servers. Add **settings.read** so cards can show settings (world preset,
   map) and read workshop mod lists. To count mods kept in a folder (like
   Valheim's `BepInEx/plugins`), also grant **files.read** on just that
   folder. For the "Request start" button, add **power.start**: anyone with a
   share link can then start a stopped server, but not stop or change one.
   Give it nothing else.
2. Create a user (e.g. `dashboard`) with only that role and a long random
   password. Don't require a passkey or a password change for it, or the
   dashboard can't sign in.
3. Sign in to the panel as it once, to check it works and sees your servers.

Every server that account can see shows up on the dashboard automatically.

## 3. Run it on your Mac

You need [Bun](https://bun.sh) (`curl -fsSL https://bun.sh/install | bash`).

```sh
cp .env.example .env      # then fill in the database and AMP settings
bun install
bun run dev
```

Open <http://localhost:9550>. `bun run dev` turns admin on and runs Vite's
dev server inside the app, so changes to the Vue pages show up straight away
and changes under `server/` restart it. Bun reads `.env` itself.

If a value in `.env` contains `$`, write it in double quotes with each `$`
escaped: `AMP_PASSWORD="abc\$def"`. Both Bun and Docker Compose read that
correctly; otherwise they treat `$def` as a variable and drop it.

### How it's built

The app is NestJS (on Fastify) running on Bun, and the pages are a Vue app
that's rendered on the server and then taken over in the browser.

| Command | What it does |
| --- | --- |
| `bun run dev` | Development: compiles on the fly, with admin on |
| `bun run typecheck` | Checks the `.ts` files with TypeScript 7 (`.vue` files are compiled by Vite, not type-checked) |
| `bun run build` | Builds `dist/client` (browser files), `dist/ssr` (the Vue app for server rendering) and `dist/server` (the server, with all its dependencies bundled in) |
| `bun run start` | Runs the built `dist/` in production mode |

Only `dist/` goes into the image: no `node_modules`, no source. The
Dockerfile type-checks and builds in a first stage and copies `dist/` into a
small second one. To try the image locally: `docker compose up --build`
(it's only reachable from your own computer).

## 4. Put it on HexOS

1. **Push to GitHub.** On each push to `main`, the *Build image* action
   (`.github/workflows/build-image.yml`) publishes
   `ghcr.io/serifine/seri-game-dashboard:latest`. Check the Actions tab until it's green.
2. **Let the box pull the image.** Open [your packages](https://github.com/serifine?tab=packages) →
   `seri-game-dashboard` → Package settings → change visibility to **Public**.
   The image holds no secrets. Or keep it private and add a GitHub token under
   TrueNAS **Apps → Configuration → Manage Container Image Registries**.
3. **Install the app.** In the TrueNAS screens on your box, go to **Apps →
   Discover Apps → ⋮ → Install via YAML**. Paste `deploy/hexos.yaml`, then
   replace every `CHANGE_ME_…` value *in the TrueNAS editor*.
   Don't save real values back into the repo file.
   For the database host, use the LAN IP of the machine running Postgres (your
   box's own IP if Postgres runs there). `localhost` and `host.docker.internal`
   only work on your Mac. If the log keeps saying `waiting for database`, check
   that Postgres publishes port 5432 and that its `pg_hba.conf` allows
   password logins from Docker's network (`172.16.0.0/12`) or your LAN.
4. **Point your existing tunnel at it.** In Cloudflare Zero Trust → Tunnels →
   your tunnel → Public hostnames, add a hostname whose service is
   `http://<box-ip>:9550`. Don't port-forward 9550 on your router.
5. **Manage it from your Mac.** The copy on the box has no admin pages:
   everyone needs a share link. To manage things, run a copy on your Mac with
   `ENABLE_ADMIN=true` and the box's `DATABASE_URL` in `.env`, then open
   <http://localhost:9550/admin>. Set *Public dashboard URL* to your tunnel
   hostname (so share links point there, not at localhost), then use
   *Customise* on a server to add its join password, notes or banner, and
   create share links. Changes show up on the box straight away, because both
   copies use the same database.

   Both copies set up the database tables when they start. If an update
   changes the tables, update the box too before using it, or the box's copy
   can start failing with database errors until it restarts.

To update later: push to GitHub, wait for the build, then open the app in
TrueNAS and choose **Update** (or redeploy) to pull the new image.
