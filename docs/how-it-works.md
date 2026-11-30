# How the Seri Games dashboard works

Background for the curious. To get it running, see the [README](../README.md).

## How access works

| Who | How they get in | What they see |
| --- | --- | --- |
| You, at home | Open `http://<box-ip>:8080` from your home network | Everything, plus the Admin page and a "Still to do" list |
| Friends | A share link like `https://games.example.com/?key=…` | The server cards only |
| Anyone else | — | Nothing. The connection closes without a reply. |

**Why there are two ports.** Cloudflare Tunnel traffic arrives from the
`cloudflared` container, which has a *private* IP address. A plain "private IP
means local" rule would make every internet visitor an admin. So:

- **8080 (LAN port)** is published on the box. A request here counts as local
  only if its source IP is in `LAN_CIDRS` *and* it carries no Cloudflare headers
  (`CF-Connecting-IP`, `CF-Ray`, and so on).
- **8081 (tunnel port)** is not published, and only cloudflared talks to it.
  Nothing arriving here is ever treated as local, so it needs a share key.

> ⚠️ Never point Cloudflare at 8080, and never port-forward 8080 on your router.
> Docker can rewrite source addresses to its own gateway IP, which would look local.

**Share links.** When a friend opens their link, the server checks the key and
replies with a cookie holding that same key. It then redirects them to the same
page without `?key=` in the address. After that the browser sends the cookie on
its own, for up to 90 days. Revoking or expiring a link stops the cookie
working too.

**Stealth mode** (`STEALTH=true`, the default). A request without access gets
no HTTP response: the socket is closed after about a second. Through the tunnel,
Cloudflare then shows its usual "origin unreachable" page, which is exactly what
visitors would see if the server were off. Set `STEALTH=false` while developing
to get a plain 403 instead.

## Docker access

The dashboard never mounts the Docker socket itself. It talks to
[`tecnativa/docker-socket-proxy`](https://github.com/Tecnativa/docker-socket-proxy),
which allows only `GET` requests to the `/containers` endpoints. Starting or
stopping containers, reading images, or anything else returns 403.

From each container the app reads its name, image, state, health check result,
status text, published ports, network mode, labels and environment variables.

- **Up/down status.** A server is *Online* when its container is running and not
  failing its health check. It shows *Starting* or *Unhealthy* from the health
  check, *Offline* when stopped, and *Container missing* if it was removed.
  Containers without a health check are judged by running or not.
- **Ports.** Ports fill in automatically when a container publishes exactly one
  host port. Otherwise you choose one, or add a `seri.port` label. Containers on
  host networking publish nothing, so you enter their port by hand.
- **Environment variables.** Docker hands over *all* of a container's variables,
  secrets included. The dashboard shows only the ones you list in a server's
  "Show these container variables" box, such as `Password=SERVER_PASS, WORLD_NAME`.

### Optional labels on your game containers

These labels pre-fill the form when you click "Set up":

```yaml
labels:
  seri.name: "Valheim (Seriland)"
  seri.game: "Valheim"
  seri.port: "2456"
  seri.env: "Password=SERVER_PASS, World=WORLD_NAME"
  # seri.ignore: "true"   # hide a container from the dashboard entirely
```

## Banner images

Each server can have a banner. Upload images on the Admin page to build a small
library, then pick one in a server's form, or upload a new one right there. PNG,
JPEG, WebP and GIF are accepted (no SVG), up to `MAX_UPLOAD_MB` (default 5).
Images are stored in your Postgres database, so backing it up covers them too.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | none, required | Your Postgres connection string |
| `DOCKER_HOST` | `tcp://socket-proxy:2375` | Socket proxy, or `unix:///var/run/docker.sock` for dev |
| `STEALTH` | `true` | Drop unauthorized requests without replying |
| `PORT` / `TUNNEL_PORT` | `8080` / `8081` | LAN port / tunnel-only port |
| `LAN_CIDRS` | private ranges | Source IPs that count as home on the LAN port |
| `TRUST_LAN_PORT` | `false` | Skip the source-IP check on the LAN port (Docker Desktop on Mac only) |
| `IP_LOOKUP_URL` | `https://api.ipify.org` | Where your public IP is looked up (cached 5 min) |
| `MAX_UPLOAD_MB` | `5` | Banner upload limit |

The connection address can be overridden on the Admin page, for example with a
DDNS hostname.

## Security notes

- Admin rights come from your IP address, not a login. To stop other websites
  from submitting forms on your behalf, every admin `POST` must carry an
  `Origin` header that matches the dashboard.
- Pages are sent with a strict Content-Security-Policy, `Referrer-Policy: same-origin`
  (keys live in URLs, so they're never sent to other sites), and `noindex`.
- Share keys are 192-bit random values. They're stored in plain text so you can
  copy a link again later.
