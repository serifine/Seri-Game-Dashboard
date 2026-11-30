import { COOKIE, deny, resolveAccess, type Access, type BunServer, type Listener } from "./auth";
import { config } from "./config";
import {
  getImage, getServer, getSetting, listImages, listServers, migrate, saveImage, setSetting, sql,
  type Server, type ShareLink,
} from "./db";
import { configuredPorts, listContainers, readEnv, statusOf, type ContainerInfo } from "./docker";
import { publicAddress } from "./publicip";
import { adminPage, dashboardPage, serverFormPage, type Card, type TodoItem } from "./views";

const PUBLIC_DIR = new URL("../public/", import.meta.url).pathname;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  // Never send our URLs (which can hold share keys) to other sites. Not
  // "no-referrer": that makes browsers send "Origin: null" on our own forms.
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cache-control": "no-store",
};

function page(body: string, status = 200, extra: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: { ...SECURITY_HEADERS, "content-type": "text/html; charset=utf-8", ...extra },
  });
}

function redirect(to: string, extra: Record<string, string> = {}) {
  return new Response(null, { status: 303, headers: { ...SECURITY_HEADERS, location: to, ...extra } });
}

function notFound() {
  return new Response("Not found\n", { status: 404, headers: SECURITY_HEADERS });
}

// ---- helpers that combine database rows with live Docker info ---------------

function parseEnvKeys(spec: string): { label: string; key: string }[] {
  return spec
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const eq = p.indexOf("=");
      return eq > 0 ? { label: p.slice(0, eq).trim(), key: p.slice(eq + 1).trim() } : { label: p, key: p };
    });
}

/** The port players join on: set by hand, from a seri.port label, or the container's only published port. */
function resolvePort(s: Server, c: ContainerInfo | undefined): number | null {
  if (s.port) return s.port;
  const labelPort = Number(c?.labels["seri.port"]);
  if (labelPort) return labelPort;
  const distinct = [...new Set(c?.ports.map((p) => p.hostPort) ?? [])];
  return distinct.length === 1 ? distinct[0] : null;
}

async function buildCards(servers: Server[]) {
  const snap = await listContainers();
  const containers = snap.ok ? snap.containers : [];
  const byName = new Map(containers.map((c) => [c.name, c]));
  const cards: Card[] = await Promise.all(
    servers.map(async (s) => {
      let c = s.container_name ? byName.get(s.container_name) : undefined;
      if (c && c.state !== "running" && c.ports.length === 0) {
        try {
          c = { ...c, ports: await configuredPorts(c.id) };
        } catch {
          /* ignore */
        }
      }
      const port = resolvePort(s, c);
      let envDetails: Card["envDetails"] = [];
      const wanted = parseEnvKeys(s.env_keys);
      if (c && wanted.length) {
        try {
          const env = await readEnv(c.id, wanted.map((w) => w.key));
          envDetails = wanted.filter((w) => env[w.key] !== undefined).map((w) => ({ label: w.label, value: env[w.key] }));
        } catch {
          /* container vanished between calls; just skip */
        }
      }
      return { server: s, status: statusOf(c, !!s.container_name, snap.ok), container: c, port, envDetails };
    }),
  );
  return { cards, snap, containers };
}

// ---- route handlers ----------------------------------------------------------

async function dashboard(access: Access) {
  const admin = access.role === "admin";
  const servers = await listServers(!admin);
  const [{ cards, snap, containers }, { address }] = await Promise.all([buildCards(servers), publicAddress()]);
  const todos: TodoItem[] = [];
  if (admin) {
    const linked = new Set(servers.map((s) => s.container_name).filter(Boolean));
    for (const c of containers) {
      if (!linked.has(c.name)) todos.push({ text: `Set up container “${c.name}”`, href: `/admin/servers/new?container=${encodeURIComponent(c.name)}` });
    }
    for (const card of cards) {
      const s = card.server;
      if (card.status === "missing") todos.push({ text: `${s.name}: container “${s.container_name}” no longer exists`, href: `/admin/servers/${s.id}` });
      if (!card.port) todos.push({ text: `${s.name}: pick the port people join on`, href: `/admin/servers/${s.id}` });
      if (s.todo) todos.push({ text: `${s.name}: ${s.todo}`, href: `/admin/servers/${s.id}` });
    }
  }
  return page(dashboardPage({ cards, address, admin, todos, dockerError: snap.ok ? null : snap.error }));
}

async function adminHome(req: Request, flash: string | null = null) {
  const [servers, snap, links, images, addr, addressOverride, publicUrl] = await Promise.all([
    listServers(),
    listContainers(),
    sql`SELECT * FROM share_links ORDER BY (revoked_at IS NULL) DESC, created_at DESC` as Promise<ShareLink[]>,
    listImages(),
    publicAddress(),
    getSetting("address_override"),
    getSetting("public_url"),
  ]);
  const linked = new Set(servers.map((s) => s.container_name));
  const unlinked = snap.ok ? snap.containers.filter((c) => !linked.has(c.name)) : [];
  const baseUrl = (publicUrl || new URL(req.url).origin).replace(/\/$/, "");
  return page(
    adminPage({
      servers, unlinked, links, images, baseUrl,
      addressOverride: addressOverride ?? "", publicUrl: publicUrl ?? "",
      address: addr.address, addressSource: addr.source, stealth: config.stealth, flash,
    }),
  );
}

async function storeUpload(file: unknown): Promise<number | null | string> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > config.maxUploadBytes) return `That image is too big (limit ${config.maxUploadBytes / 1048576} MB).`;
  if (!IMAGE_TYPES.includes(file.type)) return "Please upload a PNG, JPEG, WebP or GIF image.";
  const name = file.name.slice(0, 120) || "banner";
  return await saveImage(name, file.type, new Uint8Array(await file.arrayBuffer()));
}

async function serverForm(id: number | null, url: URL, error: string | null = null, draft?: Partial<Server>) {
  const [snap, images] = await Promise.all([listContainers(), listImages()]);
  const containers = snap.ok ? snap.containers : [];
  let server: Partial<Server> = draft ?? {};
  let hint: string | null = snap.ok ? null : `Docker isn't reachable right now (${snap.error}), so the container list is empty.`;
  if (id !== null && !draft) {
    const s = await getServer(id);
    if (!s) return notFound();
    server = s;
  } else if (id === null && !draft) {
    // Prefill from a discovered container and its seri.* labels.
    const name = url.searchParams.get("container");
    const c = containers.find((x) => x.name === name);
    if (c) {
      server = {
        container_name: c.name,
        name: c.labels["seri.name"] ?? c.name,
        game: c.labels["seri.game"] ?? "",
        port: Number(c.labels["seri.port"]) || null,
        env_keys: c.labels["seri.env"] ?? "",
      };
      if (c.networkMode === "host") hint = "This container uses host networking, so Docker can't tell us its port. Please enter the join port.";
      else if (new Set(c.ports.map((p) => p.hostPort)).size > 1) hint = "This container publishes several ports. Enter the one people join on.";
    }
  }
  return page(serverFormPage({ server, containers, images, hint, error }), error ? 400 : 200);
}

async function saveServer(req: Request, id: number | null, url: URL) {
  const form = await req.formData();
  const str = (k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
  const portRaw = str("port", 6);
  const port = portRaw ? Number(portRaw) : null;
  const bannerChoice = str("banner_image_id", 10);
  const data = {
    name: str("name", 80),
    game: str("game", 80),
    container_name: str("container_name", 200) || null,
    port: port && Number.isInteger(port) && port > 0 && port < 65536 ? port : null,
    password: str("password", 200),
    show_password: form.get("show_password") !== null,
    details: str("details", 2000),
    todo: str("todo", 1000),
    env_keys: str("env_keys", 500),
    banner_image_id: bannerChoice ? Number(bannerChoice) : null,
    visible: form.get("visible") !== null,
    sort: Number(str("sort", 6)) || 0,
  };
  if (!data.name) return serverForm(id, url, "Please give the server a name.", { ...data, id: id ?? undefined });
  const uploaded = await storeUpload(form.get("banner_file"));
  if (typeof uploaded === "string") return serverForm(id, url, uploaded, { ...data, id: id ?? undefined });
  if (uploaded !== null) data.banner_image_id = uploaded;

  if (id === null) {
    await sql`INSERT INTO servers ${sql(data)}`;
  } else {
    await sql`UPDATE servers SET ${sql(data)} WHERE id = ${id}`;
  }
  return redirect("/");
}

/**
 * True when a POST came from one of our own pages. Origin is checked first;
 * some browsers send "Origin: null" (privacy settings, extensions), so we then
 * fall back to Sec-Fetch-Site, which pages can't forge. Anything else is refused.
 */
function isSameOriginPost(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  }
  return req.headers.get("sec-fetch-site") === "same-origin";
}

// ---- request entry point -----------------------------------------------------

async function handle(req: Request, server: BunServer, listener: Listener): Promise<Response> {
  const access = await resolveAccess(req, server, listener);
  if (!access) return deny(req, server, listener);

  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  // A friend arrived via ?key=: remember the key in a cookie, then drop it
  // from the address bar so it isn't copied around by accident.
  if (access.role === "friend" && access.fromQuery && method === "GET") {
    url.searchParams.delete("key");
    const secure = listener === "tunnel" || url.protocol === "https:" ? "; Secure" : "";
    return redirect(url.pathname + url.search, {
      "set-cookie": `${COOKIE}=${encodeURIComponent(access.key)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}${secure}`,
    });
  }

  if (method === "GET" && (path === "/style.css" || path === "/app.js")) {
    const file = Bun.file(PUBLIC_DIR + path.slice(1));
    return new Response(file, { headers: { ...SECURITY_HEADERS, "cache-control": "max-age=300" } });
  }
  if (method === "GET" && path === "/healthz") return new Response("ok\n");
  if (method === "GET" && path === "/") return dashboard(access);

  const img = /^\/img\/(\d+)$/.exec(path);
  if (method === "GET" && img) {
    const image = await getImage(Number(img[1]));
    if (!image) return notFound();
    return new Response(image.data as Uint8Array<ArrayBuffer>, {
      headers: { ...SECURITY_HEADERS, "content-type": image.mime, "cache-control": "private, max-age=86400" },
    });
  }

  // Everything below is admin-only, which means LAN-only.
  if (!path.startsWith("/admin")) return notFound();
  if (access.role !== "admin") return notFound();

  if (method === "POST") {
    // Admin rights come from your IP address, not a login, so a malicious web
    // page you visit could try to post forms here. Browsers always send Origin
    // on cross-site POSTs, so require it to match this site.
    if (!isSameOriginPost(req, url)) {
      return new Response("Cross-site request blocked\n", { status: 403, headers: SECURITY_HEADERS });
    }
  }

  let m: RegExpExecArray | null;
  if (path === "/admin" && method === "GET") return adminHome(req);
  if (path === "/admin/servers/new" && method === "GET") return serverForm(null, url);
  if (path === "/admin/servers" && method === "POST") return saveServer(req, null, url);
  if ((m = /^\/admin\/servers\/(\d+)$/.exec(path))) {
    const id = Number(m[1]);
    if (method === "GET") return serverForm(id, url);
    if (method === "POST") return saveServer(req, id, url);
  }
  if ((m = /^\/admin\/servers\/(\d+)\/delete$/.exec(path)) && method === "POST") {
    await sql`DELETE FROM servers WHERE id = ${Number(m[1])}`;
    return redirect("/admin");
  }
  if (path === "/admin/links" && method === "POST") {
    const form = await req.formData();
    const label = String(form.get("label") ?? "").trim().slice(0, 80) || "Friend";
    const days = Number(form.get("days") ?? "");
    const key = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
    const expires = days > 0 ? new Date(Date.now() + days * 86_400_000) : null;
    await sql`INSERT INTO share_links (key, label, expires_at) VALUES (${key}, ${label}, ${expires})`;
    return redirect("/admin");
  }
  if ((m = /^\/admin\/links\/(\d+)\/revoke$/.exec(path)) && method === "POST") {
    await sql`UPDATE share_links SET revoked_at = now() WHERE id = ${Number(m[1])} AND revoked_at IS NULL`;
    return redirect("/admin");
  }
  if (path === "/admin/images" && method === "POST") {
    const result = await storeUpload((await req.formData()).get("file"));
    if (typeof result === "string") return adminHome(req, result);
    return redirect("/admin");
  }
  if ((m = /^\/admin\/images\/(\d+)\/delete$/.exec(path)) && method === "POST") {
    await sql`DELETE FROM images WHERE id = ${Number(m[1])}`;
    return redirect("/admin");
  }
  if (path === "/admin/settings" && method === "POST") {
    const form = await req.formData();
    const override = String(form.get("address_override") ?? "").trim().slice(0, 253);
    const publicUrl = String(form.get("public_url") ?? "").trim().slice(0, 200);
    if (override && !/^[a-z0-9.:\-\[\]]+$/i.test(override)) return adminHome(req, "The address override should be an IP or hostname only.");
    if (publicUrl && !/^https?:\/\/[^\s/]+\/?$/i.test(publicUrl)) return adminHome(req, "The public URL should look like https://games.example.com");
    await setSetting("address_override", override);
    await setSetting("public_url", publicUrl);
    return redirect("/admin");
  }
  return notFound();
}

function makeFetch(listener: Listener) {
  return async (req: Request, server: BunServer) => {
    try {
      return await handle(req, server, listener);
    } catch (err) {
      console.error(err);
      return new Response("Something went wrong\n", { status: 500, headers: SECURITY_HEADERS });
    }
  };
}

await migrate();
const maxRequestBodySize = config.maxUploadBytes + 1024 * 1024;
Bun.serve({ port: config.lanPort, fetch: makeFetch("lan"), maxRequestBodySize });
Bun.serve({ port: config.tunnelPort, fetch: makeFetch("tunnel"), maxRequestBodySize });
console.log(
  `Seri Games dashboard: LAN port ${config.lanPort}, tunnel port ${config.tunnelPort}, stealth ${config.stealth ? "on" : "off"}`,
);
