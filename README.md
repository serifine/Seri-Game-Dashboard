# Seri Games dashboard

Shows your game servers, whether they're up, and how to join. Friends get in
with a share link. Curious how it works? See [docs/how-it-works.md](docs/how-it-works.md).

## Settings you need

| Variable | Required | Example |
| --- | --- | --- |
| `DATABASE_URL` | Yes | `postgres://dashboard_app:PASSWORD@192.168.1.10:5432/game-dashboard` |
| `STEALTH` | No (default `true`) | `false` while developing |
| `TRUST_LAN_PORT` | No (default `false`) | `true` on your Mac only, because Docker Desktop hides your real IP |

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

## 2. Run it on your Mac

```sh
cp .env.example .env      # then put your password and DB host in .env
docker compose up --build
```

Open <http://localhost:9550>.

## 3. Put it on HexOS

1. **Push to GitHub.** On each push to `main`, the *Build image* action
   (`.github/workflows/build-image.yml`) publishes
   `ghcr.io/serifine/seri-game-dashboard:latest`. Check the Actions tab until it's green.
2. **Let the box pull the image.** Open [your packages](https://github.com/serifine?tab=packages) →
   `seri-game-dashboard` → Package settings → change visibility to **Public**.
   The image holds no secrets. Or keep it private and add a GitHub token under
   TrueNAS **Apps → Configuration → Manage Container Image Registries**.
3. **Install the app.** In the TrueNAS screens on your box, go to **Apps →
   Discover Apps → ⋮ → Install via YAML**. Paste `deploy/hexos.yaml`, then
   replace `CHANGE_ME_PASSWORD` and `CHANGE_ME_DB_HOST` *in the TrueNAS editor*.
   Don't save real values back into the repo file.
   For the database host, use the LAN IP of the machine running Postgres (your
   box's own IP if Postgres runs there). `localhost` and `host.docker.internal`
   only work on your Mac. If the log keeps saying `waiting for database`, check
   that Postgres publishes port 5432 and that its `pg_hba.conf` allows
   password logins from Docker's network (`172.16.0.0/12`) or your LAN.
4. **Point your existing tunnel at it.** In Cloudflare Zero Trust → Tunnels →
   your tunnel → Public hostnames, add a hostname whose service is
   `http://<box-ip>:9551`. Always use 9551, never 9550.
5. **Finish setup from home.** Open `http://<box-ip>:9550/admin`. Set *Public
   dashboard URL* to your tunnel hostname, add your servers, and create share links.

To update later: push to GitHub, wait for the build, then open the app in
TrueNAS and choose **Update** (or redeploy) to pull the new image.
