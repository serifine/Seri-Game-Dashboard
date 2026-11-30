# Seri Games dashboard

Shows your game servers, whether they're up, and how to join. Friends get in
with a share link. Curious how it works? See [docs/how-it-works.md](docs/how-it-works.md).

## Settings you need

| Variable | Required | Example |
| --- | --- | --- |
| `DATABASE_URL` | Yes | `postgres://dashboard_app:PASSWORD@192.168.1.10:5432/game-dashboard` |
| `STEALTH` | No (default `true`) | `false` while developing |
| `TRUST_LAN_PORT` | No (default `false`) | `true` on your Mac only, because Docker Desktop hides your real IP |

These are **never committed**. Locally they live in `.env`, which git ignores.
On HexOS you type them into the app's YAML. The GitHub repository only holds
`.env.example` as a template, and the image build needs no secrets.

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

Open <http://localhost:8080>.

## 3. Put it on HexOS

1. **Push this folder to GitHub.** First move the build workflow into place
   (I couldn't write into `.github` on your Mac):
   ```sh
   mkdir -p .github/workflows && mv deploy/build-image.yml .github/workflows/
   ```
   On each push to `main`, the *Build image* action publishes
   `ghcr.io/serifine/seri-game-dashboard:latest`. Check the Actions tab until it's green.
2. **Let the box pull the image.** Open [your packages](https://github.com/serifine?tab=packages) →
   `seri-game-dashboard` → Package settings → change visibility to **Public**.
   The image holds no secrets. Or keep it private and add a GitHub token under
   TrueNAS **Apps → Configuration → Manage Container Image Registries**.
3. **Install the app.** In the TrueNAS screens on your box, go to **Apps →
   Discover Apps → ⋮ → Install via YAML**. Paste `deploy/hexos.yaml`, replace
   every `CHANGE_ME`, and save.
4. **Connect Cloudflare.** In Cloudflare Zero Trust → Tunnels, copy your tunnel
   token into `TUNNEL_TOKEN`. Set the public hostname's service to
   `http://dashboard:8081`. Never use port 8080 here.
5. **Finish setup from home.** Open `http://<box-ip>:8080/admin`. Set *Public
   dashboard URL* to your tunnel hostname, add your servers, and create share links.

To update later: push to GitHub, wait for the build, then open the app in
TrueNAS and choose **Update** (or redeploy) to pull the new image.
