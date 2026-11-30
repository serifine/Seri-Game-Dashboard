// Small IPv4/IPv6 CIDR matcher, so we need no dependencies.

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0n;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = (n << 8n) | BigInt(v);
  }
  return n;
}

function ipv6ToBigInt(ip: string): bigint | null {
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s === "" ? [] : s.split(":"));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  let n = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    n = (n << 16n) | BigInt(parseInt(g, 16));
  }
  return n;
}

/** Normalizes "::ffff:192.168.1.5" to "192.168.1.5". */
export function normalizeIp(ip: string): string {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return m ? m[1] : ip;
}

export function ipInCidr(ipRaw: string, cidr: string): boolean {
  const ip = normalizeIp(ipRaw);
  const [range, bitsStr] = cidr.split("/");
  const isV4 = range.includes(".") && !range.includes(":");
  const parse = isV4 ? ipv4ToBigInt : ipv6ToBigInt;
  const total = isV4 ? 32 : 128;
  const a = parse(ip);
  const b = parse(range);
  if (a === null || b === null) return false;
  const bits = bitsStr === undefined ? total : Number(bitsStr);
  if (!(bits >= 0 && bits <= total)) return false;
  const shift = BigInt(total - bits);
  return a >> shift === b >> shift;
}

export function ipInAny(ip: string, cidrs: string[]): boolean {
  return cidrs.some((c) => ipInCidr(ip, c));
}
