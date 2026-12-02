# How the Seri Games dashboard works

Background for the curious. To get it running, see the [README](../README.md).

## How access works

| Who | How they get in | What they see |
| --- | --- | --- |
| You | A copy you run yourself with `ENABLE_ADMIN=true` | Everything, plus the Admin pages and a "Still to do" list |
| Friends | A share link like `https://games.example.com/?key=…` | The server cards only |
| Anyone else | — | Nothing. The connection closes without a reply. |

The dashboard listens on one port (9550), which is where your Cloudflare
tunnel points. The copy Cloudflare serves runs without `ENABLE_ADMIN`, so it
has no admin pages at all: everyone needs a share link, and `/api/admin/*`
answers "not found".

To manage things, you run a second copy yourself (for example `bun run dev` on
your Mac) with `ENABLE_ADMIN=true`, pointed at the same database. On that copy
every visitor is an admin, so keep it to yourself: Docker Compose publishes it
on `127.0.0.1` only. As a safety net, a request that came through Cloudflare
(`CF-Connecting-IP`, `CF-Ray` and similar headers) is never an admin, even
with `ENABLE_ADMIN` on.

**Share links.** When a friend opens their link, the server checks the key and
replies with a cookie holding that same key. It then redirects them to the same
page without `?key=` in the address. After that the browser sends the cookie on
its own, for up to 90 days. Revoking or expiring a link stops the cookie
working too.

**Strangers.** A request without a valid share key (and without admin) gets a
`404 Not found`, the same as any page that doesn't exist. Only `/healthz` and
the built `/assets/` files (which hold no data) answer without a key.

## Reading servers from AMP

The dashboard reads your servers from the AMP 3 panel API. Friends' browsers
never talk to AMP: the dashboard calls it from the server, and AMP itself can
stay LAN-only.

AMP 3 has no API keys, so the dashboard signs in with a view-only account
(`POST /api/Auth/login`), keeps the session token, and renews it before it
expires. If signing in fails, it waits a minute before trying again, because AMP
blocks an address after too many failed sign-ins. Everything it reads is cached
for 15 seconds, so friends reloading the page don't add load on the panel.

- **Which servers.** Every server the account can see (`GET /api/Shards`) gets a
  card. Hide one, or add details, from the Admin page with *Customise*.
- **Up/down status** (`GET /api/Shards/{id}/state`). AMP reports a state
  number; the dashboard shows *Running* once the server is ready for players,
  *Starting* from launch until then (AMP's "running, not ready yet" included),
  *Stopping*, *Updating*, *Asleep* (AMP's sleep mode: it wakes when someone
  joins), *Waiting for Seri* (AMP needs someone to act, such as accepting a
  licence), *Failed to start*, *Stopped* and *Suspended*.
- **Connect address** (`GET /api/Shards/endpoints`). The public address AMP
  reports. Your address override (a DDNS name) replaces the host, and a port set
  on the server replaces the port. If AMP reports no public address, the
  dashboard falls back to looking up your public IP.
- **Players** (`GET /api/Shards/{id}/metrics`). How many people are on right
  now, out of the maximum, while the server is online. Names are never shown.
- **AMP settings** (`GET /api/Shards/{id}/settings`). Each game has a
  profile (Admin → Games) that picks which settings become badges on the card
  and which are listed in the details window. Password settings are never
  shown, except the one a profile names as the join password, and AMP masks
  most of those with asterisks. When it does, the password typed on the
  server's Edit page is used instead. Valheim and Project Zomboid have built-in
  profiles; saving your own replaces it.
- **Mods.** A profile can read mods from a folder (`GET /api/shards/{id}/files`,
  which needs files.read on that folder) or from a setting of Steam Workshop
  IDs. Workshop names come from Steam's public API, fetched by the dashboard
  and cached for a day, so friends' IPs aren't sent to Steam. A second setting
  (Zomboid's Load Mods) says which mods are switched on.
- **Request start** (`POST /api/Shards/{id}/start`). Anyone who can see a
  stopped server can ask AMP to start it from its details window. The request
  must come from the dashboard's own page, each server can only be asked once
  every two minutes, and the log records who asked (by share link name).
  Needs power.start; without it, people are told to ask you instead.
- **Artwork.** For Steam games, the dashboard fetches the game's Steam header
  image itself and serves it, so friends' IPs aren't sent to Steam.

If AMP can't be reached, no servers are shown until it's back.

## Live status

Pages update by themselves, without reloading:

- **Every 20 seconds** the page asks the dashboard for every server's status
  (`GET /api/status`). That answer comes from the 15-second snapshot above.
- **Every 2 seconds**, for each server that's starting, stopping or updating,
  or that someone has just asked to start, it asks
  `GET /api/servers/:id/status`. That route asks AMP every time and is never
  cached, so a starting server's card changes as soon as AMP says so.
  Requests that arrive while one is already in flight for the same server
  share its answer, so many people watching cost AMP one request at a time.

## How it's built

- **Server:** NestJS on Fastify, running on Bun (`server/`). It renders each
  page of the Vue app to HTML on the server, with the page's data embedded, and
  serves the JSON API the pages use afterwards. It follows the usual Nest
  layout:
  - `modules/<feature>/` holds one Nest module per feature (servers, admin,
    pages, ssr, games, media, health), each with its controller and service.
  - `providers/` holds the clients for the outside world (Postgres, AMP,
    Steam, the public-IP lookup). They are shared by every module.
  - `guards/` decides who may make each request. `AccessGuard` (global) works
    out who the request comes from and gives strangers a 404. `SameOriginGuard`
    (global) blocks changes sent from other sites. `AdminGuard`, added to a
    route with `@AdminOnly()`, gives a 404 to anyone who isn't an admin, and to
    everyone when `ENABLE_ADMIN` is off. `@Public()` skips the access check
    (only `/healthz` uses it).
  - `middleware/response-hooks.ts` adds security headers and logs each request.
  - `config.ts` reads the environment variables.

  Logging goes through Nest's `Logger`. `LOG_LEVEL` can be `error`, `warn`,
  `info` (the default), `debug` or `verbose`.
- **Pages:** a Vue app with Vue Router (`client/`), built by Vite. The browser
  takes over the server-rendered HTML (hydration) and fetches
  `/api/pages/:page` as you move between pages.
- **Shared types** (`shared/`) are used by both, so they can't disagree about
  what a card looks like.
- **The image** holds only `dist/`: the browser files, the server-rendering
  bundle and the server bundle, each with its dependencies built in.

## Banner images

Steam games get their Steam artwork automatically. To use your own banner instead, upload images on the Admin page to build a small
library, then pick one in a server's form, or upload a new one right there. PNG,
JPEG, WebP and GIF are accepted (no SVG), up to `MAX_UPLOAD_MB` (default 5).
Images are stored in your Postgres database, so backing it up covers them too.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | none, required | Your Postgres connection string |
| `AMP_URL` | none, required | Your AMP 3 panel, e.g. `http://192.168.1.10:8443` |
| `AMP_USERNAME` / `AMP_PASSWORD` | none, required | The view-only AMP account |
| `ENABLE_ADMIN` | `false` | Admin pages on, every visitor an admin (except through Cloudflare). Only on a copy you run yourself |
| `PORT` | `9550` | The port to listen on |
| `IP_LOOKUP_URL` | `https://api.ipify.org` | Fallback public IP lookup when AMP reports no public address (cached 5 min) |
| `MAX_UPLOAD_MB` | `5` | Banner upload limit |

The connection address can be overridden on the Admin page, for example with a
DDNS hostname.

## Security notes

- Admin rights come from `ENABLE_ADMIN`, not a login. To stop other websites
  from sending requests on your behalf, every request that changes something
  must come from the dashboard's own pages (a matching `Origin` header, or
  `Sec-Fetch-Site: same-origin`).
- Pages are sent with a strict Content-Security-Policy (scripts, styles,
  images and requests only from the dashboard itself; no inline scripts: the
  page data is embedded as non-executable JSON), `Referrer-Policy: same-origin`
  (keys live in URLs, so they're never sent to other sites), and `noindex`.
- Share keys are 192-bit random values. They're stored in plain text so you can
  copy a link again later.
