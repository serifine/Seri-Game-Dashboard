import { config } from "./config";
import { getSetting } from "./db";

let cached: { at: number; ip: string } | null = null;

/**
 * The address friends should connect to. A manual override (for example a
 * DDNS hostname) wins; otherwise we ask an IP-check service every 5 minutes.
 */
export async function publicAddress(): Promise<{ address: string | null; source: string }> {
  const override = await getSetting("address_override");
  if (override) return { address: override, source: "manual" };
  if (cached && Date.now() - cached.at < 5 * 60_000) return { address: cached.ip, source: "lookup" };
  try {
    const res = await fetch(config.ipLookupUrl, { signal: AbortSignal.timeout(4000) });
    const ip = (await res.text()).trim();
    if (!res.ok || !/^[0-9a-f.:]{3,45}$/i.test(ip)) throw new Error("bad response");
    cached = { at: Date.now(), ip };
    return { address: ip, source: "lookup" };
  } catch {
    // Keep showing the last known IP if the lookup service hiccups.
    return { address: cached?.ip ?? null, source: cached ? "lookup (stale)" : "unavailable" };
  }
}
