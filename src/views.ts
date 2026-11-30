import type { ContainerInfo, PortInfo, Status } from "./docker";
import type { ImageMeta, Server, ShareLink } from "./db";
import { html, type SafeHtml } from "./html";

export type Card = {
  server: Server;
  status: Status;
  container?: ContainerInfo;
  port: number | null;
  envDetails: { label: string; value: string }[];
};

export type TodoItem = { text: string; href?: string; action?: string };

const STATUS_LABEL: Record<Status, string> = {
  online: "Online",
  starting: "Starting",
  unhealthy: "Unhealthy",
  offline: "Offline",
  missing: "Container missing",
  unlinked: "Not linked",
  unknown: "Unknown",
};

export function layout(title: string, body: SafeHtml, opts: { admin: boolean }): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body>
${opts.admin
  ? html`<header class="top">
  <a class="brand" href="/">Seri Games</a>
  <nav><a href="/">Servers</a><a href="/admin">Admin</a></nav>
</header>`
  : ""}
<main>
${body}
</main>
</body>
</html>`.value;
}

function details(text: string): { label: string; value: string }[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : { label: "", value: l };
    });
}

function copyable(value: string, secret = false) {
  return html`<span class="copy"><code class="${secret ? "secret" : ""}">${value}</code><button type="button" class="copy-btn" data-copy="${value}">Copy</button></span>`;
}

function serverCard(c: Card, address: string | null, admin: boolean) {
  const s = c.server;
  const connect = address && c.port ? `${address}:${c.port}` : null;
  const banner = s.banner_image_id
    ? html`<img class="banner" src="/img/${s.banner_image_id}" alt="">`
    : html`<div class="banner placeholder" aria-hidden="true">${(s.game || s.name).slice(0, 1).toUpperCase()}</div>`;
  // Env values (passwords, world names, seeds) are things friends paste into
  // the game, so they get a Copy button. Password-like ones stay blurred.
  const rows = [
    ...details(s.details).map((r) => ({ ...r, copy: false })),
    ...c.envDetails.map((r) => ({ ...r, copy: true })),
  ];
  return html`<article class="card status-${c.status}">
  ${banner}
  <div class="card-body">
    <div class="card-head">
      <div>
        <h2>${s.name}</h2>
        ${s.game ? html`<p class="game">${s.game}</p>` : ""}
      </div>
      <span class="pill">${STATUS_LABEL[c.status]}</span>
    </div>
    <dl>
      <dt>Connect</dt>
      <dd>${connect ? copyable(connect) : html`<span class="muted">${address ? "No port set" : "Public IP unavailable"}</span>`}</dd>
      ${s.password && (s.show_password || admin)
        ? html`<dt>Password</dt><dd>${copyable(s.password, true)}</dd>`
        : ""}
      ${rows.map((r) => html`<dt>${r.label || "Note"}</dt><dd>${r.copy ? copyable(r.value, /pass|secret/i.test(r.label)) : r.value}</dd>`)}
    </dl>
    ${admin
      ? html`<div class="admin-row">
          ${c.container ? html`<span class="muted small">${c.container.name} · ${c.container.status}</span>` : ""}
          <a class="small" href="/admin/servers/${s.id}">Edit</a>
        </div>
        ${s.todo ? html`<p class="todo-note"><strong>To do:</strong> ${s.todo}</p>` : ""}`
      : ""}
  </div>
</article>`;
}

export function dashboardPage(p: {
  cards: Card[];
  address: string | null;
  admin: boolean;
  todos: TodoItem[];
  dockerError: string | null;
}) {
  const body = html`
${p.admin && p.dockerError ? html`<p class="alert">Can't reach Docker: ${p.dockerError}. Statuses show as Unknown.</p>` : ""}
${p.admin && p.todos.length
  ? html`<section class="todos"><h2>Still to do</h2><ul>
      ${p.todos.map((t) => html`<li>${t.href ? html`<a href="${t.href}">${t.text}</a>` : t.text}</li>`)}
    </ul></section>`
  : ""}
${p.cards.length
  ? html`<section class="grid">${p.cards.map((c) => serverCard(c, p.address, p.admin))}</section>`
  : html`<p class="empty">${p.admin ? html`No servers yet. <a href="/admin">Set one up</a>.` : "No servers to show right now."}</p>`}
<p class="muted small footer-note">Address: ${p.address ?? "unknown"} · refreshes when you reload</p>`;
  return layout("Seri Games", body, { admin: p.admin });
}

function fmtDate(d: Date | null) {
  return d ? new Date(d).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
}

export function adminPage(p: {
  servers: Server[];
  unlinked: ContainerInfo[];
  links: ShareLink[];
  images: ImageMeta[];
  baseUrl: string;
  addressOverride: string;
  publicUrl: string;
  address: string | null;
  addressSource: string;
  stealth: boolean;
  flash: string | null;
}) {
  const body = html`
${p.flash ? html`<p class="flash">${p.flash}</p>` : ""}
<h1>Admin</h1>
<p class="muted">You're on your home network, so you're an admin here. Stealth mode is <strong>${p.stealth ? "on" : "off"}</strong> (set by the <code>STEALTH</code> variable).</p>

<section class="panel">
  <div class="panel-head"><h2>Servers</h2><a class="button" href="/admin/servers/new">Add server</a></div>
  ${p.servers.length
    ? html`<table><thead><tr><th>Name</th><th>Game</th><th>Container</th><th>Port</th><th>Shown</th><th></th></tr></thead><tbody>
      ${p.servers.map((s) => html`<tr>
        <td>${s.name}</td><td>${s.game}</td><td>${s.container_name ?? html`<span class="muted">none</span>`}</td>
        <td>${s.port ?? html`<span class="muted">auto</span>`}</td><td>${s.visible ? "Yes" : "Hidden"}</td>
        <td><a href="/admin/servers/${s.id}">Edit</a></td></tr>`)}
      </tbody></table>`
    : html`<p class="muted">None yet.</p>`}
</section>

<section class="panel">
  <h2>Containers not set up yet</h2>
  ${p.unlinked.length
    ? html`<table><thead><tr><th>Container</th><th>Image</th><th>State</th><th>Ports</th><th></th></tr></thead><tbody>
      ${p.unlinked.map((c) => html`<tr>
        <td>${c.name}</td><td class="small">${c.image}</td><td>${c.state}${c.health ? ` (${c.health})` : ""}</td>
        <td class="small">${portsText(c.ports, c.networkMode)}</td>
        <td><a href="/admin/servers/new?container=${encodeURIComponent(c.name)}">Set up</a></td></tr>`)}
      </tbody></table>`
    : html`<p class="muted">Every container is either set up or Docker isn't reachable.</p>`}
</section>

<section class="panel">
  <h2>Share links</h2>
  <form method="post" action="/admin/links" class="inline-form">
    <label>Who is it for? <input name="label" required maxlength="80" placeholder="e.g. Sam"></label>
    <label>Expires after <select name="days">
      <option value="">Never</option><option value="1">1 day</option><option value="7">7 days</option>
      <option value="30">30 days</option><option value="90">90 days</option></select></label>
    <button>Create link</button>
  </form>
  ${p.links.length
    ? html`<table><thead><tr><th>For</th><th>Link</th><th>Expires</th><th>Last used</th><th></th></tr></thead><tbody>
      ${p.links.map((l) => {
        const dead = l.revoked_at || (l.expires_at && new Date(l.expires_at) < new Date());
        return html`<tr class="${dead ? "dead" : ""}">
          <td>${l.label}</td>
          <td>${dead ? html`<span class="muted">${l.revoked_at ? "Revoked" : "Expired"}</span>` : copyable(`${p.baseUrl}/?key=${l.key}`)}</td>
          <td class="small">${fmtDate(l.expires_at) || "Never"}</td>
          <td class="small">${fmtDate(l.last_used_at) || "Never"}</td>
          <td>${dead ? "" : html`<form method="post" action="/admin/links/${l.id}/revoke"><button class="link-btn danger">Revoke</button></form>`}</td>
        </tr>`;
      })}
      </tbody></table>`
    : ""}
</section>

<section class="panel">
  <h2>Banner images</h2>
  <form method="post" action="/admin/images" enctype="multipart/form-data" class="inline-form">
    <label>Upload <input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" required></label>
    <button>Upload</button>
  </form>
  <div class="thumbs">
    ${p.images.map((i) => html`<figure>
      <img src="/img/${i.id}" alt="">
      <figcaption class="small">${i.name} · ${Math.ceil(i.size / 1024)} KB
        <form method="post" action="/admin/images/${i.id}/delete"><button class="link-btn danger">Delete</button></form>
      </figcaption></figure>`)}
  </div>
</section>

<section class="panel">
  <h2>Settings</h2>
  <form method="post" action="/admin/settings" class="stack">
    <label>Connection address override
      <input name="address_override" value="${p.addressOverride}" maxlength="253" placeholder="Leave empty to detect your public IP automatically">
      <span class="muted small">Currently: ${p.address ?? "unknown"} (${p.addressSource}). Use a DDNS hostname here if you have one.</span></label>
    <label>Public dashboard URL for share links
      <input name="public_url" value="${p.publicUrl}" maxlength="200" placeholder="https://games.example.com">
      <span class="muted small">Your Cloudflare Tunnel hostname. Leave empty to use the address you're browsing from.</span></label>
    <button>Save settings</button>
  </form>
</section>`;
  return layout("Admin · Seri Games", body, { admin: true });
}

export function portsText(ports: PortInfo[], networkMode: string): string {
  if (networkMode === "host") return "host network (set port manually)";
  if (!ports.length) return "none published";
  return ports.map((p) => `${p.hostPort}/${p.protocol}`).join(", ");
}

export function serverFormPage(p: {
  server: Partial<Server>;
  containers: ContainerInfo[];
  images: ImageMeta[];
  hint: string | null;
  error: string | null;
}) {
  const s = p.server;
  const isNew = !s.id;
  const action = isNew ? "/admin/servers" : `/admin/servers/${s.id}`;
  const body = html`
<p><a href="/admin">← Back to admin</a></p>
<h1>${isNew ? "Add server" : `Edit ${s.name}`}</h1>
${p.error ? html`<p class="alert">${p.error}</p>` : ""}
${p.hint ? html`<p class="muted">${p.hint}</p>` : ""}
<form method="post" action="${action}" enctype="multipart/form-data" class="stack panel">
  <label>Name <input name="name" required maxlength="80" value="${s.name ?? ""}"></label>
  <label>Game <input name="game" maxlength="80" value="${s.game ?? ""}" placeholder="e.g. Valheim"></label>
  <label>Docker container
    <select name="container_name">
      <option value="">None (manual entry only)</option>
      ${p.containers.map((c) => html`<option value="${c.name}" ${c.name === s.container_name ? "selected" : ""}>${c.name} (${c.state}; ${portsText(c.ports, c.networkMode)})</option>`)}
      ${s.container_name && !p.containers.some((c) => c.name === s.container_name)
        ? html`<option value="${s.container_name}" selected>${s.container_name} (not found)</option>` : ""}
    </select>
    <span class="muted small">Online/offline comes from this container's state and health check.</span></label>
  <label>Join port <input name="port" type="number" min="1" max="65535" value="${s.port ?? ""}" placeholder="auto">
      <span class="muted small">Leave empty to use the container's only published port, or its <code>seri.port</code> label.</span></label>
  <label>Password <input name="password" maxlength="200" value="${s.password ?? ""}" autocomplete="off"></label>
  <label class="check"><input type="checkbox" name="show_password" ${s.show_password !== false ? "checked" : ""}> Show password to friends</label>
  <label>Show these container variables
    <input name="env_keys" maxlength="500" value="${s.env_keys ?? ""}" placeholder="e.g. Password=SERVER_PASS, WORLD_NAME">
    <span class="muted small">Comma-separated. Use <code>Label=VARIABLE</code> to rename. Only the ones listed here are ever shown.</span></label>
  <label>Other details <textarea name="details" rows="4" maxlength="2000" placeholder="One per line, like&#10;Mods: none&#10;Version: 1.2">${s.details ?? ""}</textarea></label>
  <label>Still to do (only you see this) <textarea name="todo" rows="2" maxlength="1000">${s.todo ?? ""}</textarea></label>
  <fieldset>
    <legend>Banner</legend>
    <div class="banner-pick">
      <label class="pick"><input type="radio" name="banner_image_id" value="" ${!s.banner_image_id ? "checked" : ""}><span class="banner placeholder small-ph">None</span></label>
      ${p.images.map((i) => html`<label class="pick"><input type="radio" name="banner_image_id" value="${i.id}" ${i.id === s.banner_image_id ? "checked" : ""}><img src="/img/${i.id}" alt="${i.name}"></label>`)}
    </div>
    <label>Or upload a new one <input type="file" name="banner_file" accept="image/png,image/jpeg,image/webp,image/gif">
      <span class="muted small">A wide image works best (about 3:1). Uploading replaces the choice above.</span></label>
  </fieldset>
  <div class="row">
    <label class="check"><input type="checkbox" name="visible" ${s.visible !== false ? "checked" : ""}> Show on the dashboard</label>
    <label>Sort order <input name="sort" type="number" value="${s.sort ?? 0}"></label>
  </div>
  <button>${isNew ? "Add server" : "Save changes"}</button>
</form>
${isNew ? "" : html`<form method="post" action="/admin/servers/${s.id}/delete" class="danger-zone">
  <button class="danger">Delete this server</button></form>`}`;
  return layout(isNew ? "Add server" : `Edit ${s.name}`, body, { admin: true });
}
