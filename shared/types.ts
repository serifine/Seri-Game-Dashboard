// Types and small helpers used by both the server (NestJS) and the browser
// (Vue). Nothing here may import from server/ or client/.

// ---- server status ---------------------------------------------------------

export type Status =
  | "online"
  | "sleeping"
  | "starting"
  | "stopping"
  | "updating"
  | "attention"
  | "failed"
  | "offline"
  | "suspended"
  | "unknown";

export const STATUS_LABEL: Record<Status, string> = {
  online: "Running",
  sleeping: "Asleep (join to wake)",
  starting: "Starting",
  stopping: "Stopping",
  updating: "Updating",
  attention: "Waiting for Seri",
  failed: "Failed to start",
  offline: "Stopped",
  suspended: "Suspended",
  unknown: "Unknown",
};

/** Joinable right now. A sleeping server wakes when someone joins, so it counts. */
export function isUp(status: Status): boolean {
  return status === "online" || status === "sleeping";
}

/** Stopped, or a start that failed (worth another try). */
export function canRequestStart(status: Status): boolean {
  return status === "offline" || status === "failed";
}

/** On its way somewhere: worth checking often until it settles. */
export function isChanging(status: Status): boolean {
  return status === "starting" || status === "stopping" || status === "updating";
}

export type Players = { online: number; max: number };

export function playersText(players: Players): string {
  return `${players.online}${players.max > 0 ? ` / ${players.max}` : ""} online`;
}

/** One server's status, as the status endpoints return it. */
export type ServerStatus = { id: string; status: Status; players: Players | null };

// ---- cards -----------------------------------------------------------------

/** A small label under a server's name. The first is always the game. */
export type Badge = { kind: "game" | "mods" | "setting"; text: string; title?: string };

export type ModStatus = "loaded" | "not-loaded" | "installed" | "unknown";
export type Mod = { name: string; url: string | null; status: ModStatus };
export type ModList = {
  mods: Mod[];
  /** What the badge says: mods switched on, or installed when that's all we know. */
  count: number;
  error: string | null;
  /** The folder the mods were found in, for the admin preview. */
  source: string | null;
};

/** Everything one server card shows, already worked out by the server. */
export type Card = {
  /** The AMP server's ID. */
  id: string;
  name: string;
  game: string;
  badges: Badge[];
  status: Status;
  players: Players | null;
  connect: string | null;
  /** The LAN address, sent to you only. */
  localConnect: string | null;
  banner: string | null;
  /** Empty when there's none, or when friends aren't meant to see it. */
  password: string;
  details: { label: string; value: string }[];
  /** Settings chosen by the game's profile, for the details window. */
  settings: { label: string; value: string }[];
  /** Null when the game's profile doesn't say where mods are. */
  mods: ModList | null;
  /** Admin only: problems such as a setting AMP won't let us read. Empty for friends. */
  notes: string[];
  /** Admin only. */
  todo: string;
  /** Admin only. */
  editHref: string | null;
};

export type TodoItem = { text: string; href?: string };

// ---- page data ---------------------------------------------------------------
// What the server sends for each page: embedded in the HTML on first load
// (server-side rendering), then fetched as JSON when you navigate.

export type DashboardPage = { admin: boolean; cards: Card[]; todos: TodoItem[]; ampError: string | null };

export type ServerPage = { admin: boolean; card: Card };

export type GameSummary = { slug: string; name: string; servers: number; profile: "custom" | "built-in" | "none" };

export type LinkView = {
  id: number;
  label: string;
  url: string | null;
  state: "active" | "expired" | "revoked";
  expiresAt: string | null;
  lastUsedAt: string | null;
};

export type ImageView = { id: number; name: string; size: number };

export type AdminPage = {
  admin: true;
  ampError: string | null;
  ampUrl: string;
  ampUser: string;
  shards: { id: string; name: string; game: string; status: Status; rowId: number | null; visible: boolean }[];
  /** Saved entries not linked to a server AMP knows about. */
  orphans: { id: number; name: string; game: string }[];
  games: GameSummary[];
  links: LinkView[];
  images: ImageView[];
  addressOverride: string;
  publicUrl: string;
};

/** A server's setting as the game editor lists it. Secrets never carry their value. */
export type SettingView = { fieldName: string; displayName: string; category: string; value: string | null; secret: boolean };

export type GamePage = {
  admin: true;
  slug: string;
  name: string;
  text: string;
  saved: boolean;
  hasDefault: boolean;
  sample: { card: Card; settings: SettingView[] | null } | null;
};

export type ServerForm = {
  id: number | null;
  amp_shard_id: string | null;
  name: string;
  game: string;
  port: number | null;
  password: string;
  show_password: boolean;
  details: string;
  todo: string;
  banner_image_id: number | null;
  visible: boolean;
};

export type ServerFormPage = {
  admin: true;
  server: ServerForm;
  shards: { id: string; name: string; status: Status }[];
  images: ImageView[];
  hint: string | null;
};

export type Pages = {
  dashboard: DashboardPage;
  server: ServerPage;
  admin: AdminPage;
  game: GamePage;
  serverForm: ServerFormPage;
};
export type PageName = keyof Pages;

/** Error bodies from the JSON API. */
export type ApiError = { error: string };
