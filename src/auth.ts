// Decides who a request comes from:
//   admin  - on your home network, arriving on the LAN port with no Cloudflare headers
//   friend - has a valid share key (in ?key= or the cookie it sets)
//   null   - everyone else, who gets no reply at all in stealth mode
import type { Server } from "bun";
export type BunServer = Server<unknown>;
import { config } from "./config";
import { findActiveLink } from "./db";
import { ipInAny, normalizeIp } from "./net";

export type Listener = "lan" | "tunnel";
export type Access = { role: "admin" } | { role: "friend"; key: string; fromQuery: boolean };

export const COOKIE = "seri_key";

const CLOUDFLARE_HEADERS = ["cf-connecting-ip", "cf-ray", "cf-ipcountry", "cf-visitor", "cdn-loop"];

export function cameThroughCloudflare(req: Request): boolean {
  return CLOUDFLARE_HEADERS.some((h) => req.headers.has(h));
}

export function socketIp(req: Request, server: BunServer): string {
  return normalizeIp(server.requestIP(req)?.address ?? "");
}

export function isLocal(req: Request, server: BunServer, listener: Listener): boolean {
  // The tunnel port is never local: cloudflared has a private IP, so trusting
  // it would make the whole internet an admin.
  if (listener !== "lan") return false;
  // Belt and braces: if cloudflared is ever pointed at the LAN port by mistake,
  // its Cloudflare headers still mark the request as remote.
  if (cameThroughCloudflare(req)) return false;
  if (config.trustLanPort) return true;
  const ip = socketIp(req, server);
  return ip !== "" && ipInAny(ip, config.lanCidrs);
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export async function resolveAccess(req: Request, server: BunServer, listener: Listener): Promise<Access | null> {
  if (isLocal(req, server, listener)) return { role: "admin" };
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get("key");
  const key = fromQuery ?? readCookie(req, COOKIE);
  if (key && (await findActiveLink(key))) return { role: "friend", key, fromQuery: fromQuery !== null };
  return null;
}

/**
 * What strangers get. In stealth mode we hold the request and let Bun close
 * the socket without sending a byte, which looks like nothing is listening.
 * (Through a tunnel, Cloudflare then shows its usual "origin down" error page.)
 */
export function deny(req: Request, server: BunServer, listener: Listener): Response | Promise<Response> {
  const ip = socketIp(req, server) || "unknown";
  const cf = cameThroughCloudflare(req);
  // One line per refused request, so you can see in `docker compose logs` why.
  console.log(`refused ${req.method} ${new URL(req.url).pathname} from ${ip} on ${listener} port${cf ? " (Cloudflare headers)" : ""}`);
  if (config.stealth) {
    server.timeout(req, 1);
    return new Promise<Response>(() => {});
  }
  const why =
    listener === "tunnel"
      ? "it came in on the tunnel port, which never counts as local"
      : cf
        ? "it carries Cloudflare headers, so it is treated as remote"
        : `${ip} is not in LAN_CIDRS (${config.lanCidrs.join(", ")}). ` +
          "On Docker Desktop, set TRUST_LAN_PORT=true";
  return new Response(`Not authorized: no valid share key, and ${why}.\n(Stealth mode is off, so you can see this message.)\n`, {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
