// All configuration comes from environment variables so the same image works
// for local development and on the HexOS box.

const env = process.env;

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export const config = {
  /** Port published on the box for LAN users. LAN IPs here are admins. */
  lanPort: Number(env.PORT ?? 8080),
  /** Port only cloudflared talks to. Nobody arriving here is ever treated as local. */
  tunnelPort: Number(env.TUNNEL_PORT ?? 8081),
  /** Your own Postgres, e.g. postgres://dashboard_app:secret@192.168.1.10:5432/game-dashboard. Required. */
  databaseUrl: env.DATABASE_URL ?? "",
  /** tcp://socket-proxy:2375 (recommended) or unix:///var/run/docker.sock */
  dockerHost: env.DOCKER_HOST ?? "tcp://socket-proxy:2375",
  /** When true, unauthorized requests get no reply at all. Set false for local dev. */
  stealth: bool(env.STEALTH, true),
  /**
   * Treat every request on the LAN port as local, without checking its source
   * IP. For Docker Desktop on a Mac, which can rewrite source addresses. Leave
   * off on the HexOS box, where Docker reports real LAN addresses.
   */
  trustLanPort: bool(env.TRUST_LAN_PORT, false),
  /** CIDRs that count as "my network" on the LAN port. */
  lanCidrs: (env.LAN_CIDRS ??
    "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8,::1/128,fc00::/7,fe80::/10")
    .split(",").map((s) => s.trim()).filter(Boolean),
  /** Service that returns your public IP as plain text. */
  ipLookupUrl: env.IP_LOOKUP_URL ?? "https://api.ipify.org",
  maxUploadBytes: Number(env.MAX_UPLOAD_MB ?? 5) * 1024 * 1024,
};
