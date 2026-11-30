// Read-only Docker Engine API client. Only GET requests are ever made, and in
// production they go through docker-socket-proxy, which blocks everything else.
import { config } from "./config";

export type PortInfo = { hostPort: number; containerPort: number; protocol: string };

export type ContainerInfo = {
  id: string;
  name: string;
  image: string;
  state: string; // running, exited, restarting, paused, created, dead
  status: string; // "Up 3 hours (healthy)"
  health: string | null; // healthy, unhealthy, starting, or null if no healthcheck
  networkMode: string;
  ports: PortInfo[];
  labels: Record<string, string>;
};

let base: string;
let unixPath: string | undefined;
if (config.dockerHost.startsWith("unix://")) {
  unixPath = config.dockerHost.slice("unix://".length);
  base = "http://docker";
} else {
  base = config.dockerHost.replace(/^tcp:\/\//, "http://").replace(/\/$/, "");
}

async function dockerGet<T>(path: string): Promise<T> {
  const res = await fetch(base + path, {
    // Bun-specific: talk HTTP over a unix socket.
    ...(unixPath ? { unix: unixPath } : {}),
    signal: AbortSignal.timeout(3000),
  } as RequestInit);
  if (!res.ok) throw new Error(`Docker API ${path} returned ${res.status}`);
  return (await res.json()) as T;
}

function healthFromStatus(status: string): string | null {
  const m = /\((healthy|unhealthy|health: starting)\)/.exec(status);
  if (!m) return null;
  return m[1] === "health: starting" ? "starting" : m[1];
}

type RawContainer = {
  Id: string;
  Names: string[];
  Image: string;
  State: string;
  Status: string;
  Labels: Record<string, string> | null;
  Ports: { PrivatePort: number; PublicPort?: number; Type: string }[];
  HostConfig?: { NetworkMode?: string };
};

export type DockerSnapshot = { ok: true; containers: ContainerInfo[] } | { ok: false; error: string };

let cache: { at: number; snap: DockerSnapshot } | null = null;

/** Lists every container (running or not). Cached for 5 seconds. */
export async function listContainers(): Promise<DockerSnapshot> {
  if (cache && Date.now() - cache.at < 5000) return cache.snap;
  let snap: DockerSnapshot;
  try {
    const raw = await dockerGet<RawContainer[]>("/containers/json?all=1");
    const containers = raw.map((c): ContainerInfo => {
      const seen = new Set<string>();
      const ports: PortInfo[] = [];
      for (const p of c.Ports ?? []) {
        if (!p.PublicPort) continue;
        const k = `${p.PublicPort}/${p.Type}`;
        if (seen.has(k)) continue; // IPv4 and IPv6 bindings are listed separately
        seen.add(k);
        ports.push({ hostPort: p.PublicPort, containerPort: p.PrivatePort, protocol: p.Type });
      }
      ports.sort((a, b) => a.hostPort - b.hostPort);
      return {
        id: c.Id,
        name: (c.Names?.[0] ?? c.Id.slice(0, 12)).replace(/^\//, ""),
        image: c.Image,
        state: c.State,
        status: c.Status,
        health: healthFromStatus(c.Status),
        networkMode: c.HostConfig?.NetworkMode ?? "",
        ports,
        labels: c.Labels ?? {},
      };
    });
    containers.sort((a, b) => a.name.localeCompare(b.name));
    // Containers labelled seri.ignore=true (like this app's own) are left out.
    snap = { ok: true, containers: containers.filter((c) => c.labels["seri.ignore"] !== "true") };
  } catch (err) {
    snap = { ok: false, error: (err as Error).message };
  }
  cache = { at: Date.now(), snap };
  return snap;
}

type RawInspect = {
  Config: { Env: string[] | null; ExposedPorts?: Record<string, object> | null };
  HostConfig: { PortBindings?: Record<string, { HostPort: string }[] | null> | null };
};

/**
 * Reads only the environment variables you asked for. Docker returns every
 * variable, secrets included; we keep the ones named in `keys` and drop the rest.
 */
export async function readEnv(container: string, keys: string[]): Promise<Record<string, string>> {
  if (keys.length === 0) return {};
  const info = await dockerGet<RawInspect>(`/containers/${encodeURIComponent(container)}/json`);
  const out: Record<string, string> = {};
  for (const line of info.Config.Env ?? []) {
    const eq = line.indexOf("=");
    const k = line.slice(0, eq);
    if (keys.includes(k)) out[k] = line.slice(eq + 1);
  }
  return out;
}

/**
 * Docker only lists live port mappings for running containers. For a stopped
 * one we read the configured bindings instead, so the card still shows a port.
 */
export async function configuredPorts(container: string): Promise<PortInfo[]> {
  const info = await dockerGet<RawInspect>(`/containers/${encodeURIComponent(container)}/json`);
  const out: PortInfo[] = [];
  for (const [k, binds] of Object.entries(info.HostConfig.PortBindings ?? {})) {
    const [cport, protocol] = k.split("/");
    for (const b of binds ?? []) {
      const hostPort = Number(b.HostPort);
      if (hostPort && !out.some((o) => o.hostPort === hostPort && o.protocol === protocol)) {
        out.push({ hostPort, containerPort: Number(cport), protocol: protocol ?? "tcp" });
      }
    }
  }
  return out.sort((a, b) => a.hostPort - b.hostPort);
}

/** Ports the image declares with EXPOSE. Useful hint for host-networking containers. */
export async function exposedPorts(container: string): Promise<PortInfo[]> {
  const info = await dockerGet<RawInspect>(`/containers/${encodeURIComponent(container)}/json`);
  return Object.keys(info.Config.ExposedPorts ?? {}).map((k) => {
    const [port, protocol] = k.split("/");
    return { hostPort: Number(port), containerPort: Number(port), protocol: protocol ?? "tcp" };
  });
}

export type Status = "online" | "starting" | "unhealthy" | "offline" | "missing" | "unlinked" | "unknown";

export function statusOf(c: ContainerInfo | undefined, linked: boolean, dockerOk: boolean): Status {
  if (!linked) return "unlinked";
  if (!dockerOk) return "unknown";
  if (!c) return "missing";
  if (c.state !== "running") return "offline";
  if (c.health === "unhealthy") return "unhealthy";
  if (c.health === "starting") return "starting";
  return "online";
}
