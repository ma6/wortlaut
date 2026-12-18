// Connections and targets for sending transcripts (#75–#77), pure and
// unit-tested. A connection is one Notion workspace or one Confluence site
// with its token (in the keychain as `<kind>:<id>`). There can be several
// side by side ("Kunde 1", "Kunde 2"). A target is a Notion database or a
// Confluence space (with an optional parent page) within a connection; a
// connection can have several.

import { MAPPED_KEYS, type Mapping } from "./notion";

export type ConnectionKind = "notion" | "confluence";
/** Confluence Cloud (atlassian.net) or Data Center on the company's server. */
export type Flavor = "cloud" | "dataCenter";

export interface NotionConnection {
  id: string;
  kind: "notion";
  /** Shown name, e.g. the workspace or "Kunde 1". */
  label: string;
}

export interface ConfluenceConnection {
  id: string;
  kind: "confluence";
  label: string;
  /** The site, e.g. https://firma.atlassian.net/wiki or https://wiki.firma.de. */
  url: string;
  flavor: Flavor;
  /** Cloud: the account the API token belongs to. Data Center: empty. */
  email: string;
}

export type Connection = NotionConnection | ConfluenceConnection;

export interface NotionTarget {
  id: string;
  connection: string;
  /** Shown name, by default the database title. */
  label: string;
  /** Id of the database's data source. */
  dataSource: string;
  /** Front matter field → column name. */
  mapping: Mapping;
}

export interface ConfluenceTarget {
  id: string;
  connection: string;
  label: string;
  spaceKey: string;
  /** Numeric id; Cloud needs it to create pages. */
  spaceId: string;
  /** Id of the parent page, empty for the top of the space. */
  parent: string;
  parentTitle: string;
}

export type Target = NotionTarget | ConfluenceTarget;

export const isConfluenceTarget = (target: Target): target is ConfluenceTarget => "spaceKey" in target;

/** Cloud sites live under atlassian.net; everything else is Data Center. */
export function flavorOf(url: string): Flavor {
  try {
    const host = new URL(url.includes("://") ? url : `https://${url}`).hostname.toLowerCase();
    return host === "atlassian.net" || host.endsWith(".atlassian.net") ? "cloud" : "dataCenter";
  } catch {
    return "dataCenter";
  }
}

/** An address as typed, with https:// if it has no scheme and without a trailing slash. */
export function normalizeUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  return /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** What Rust needs to reach a Confluence site. */
export const siteOf = (c: ConfluenceConnection) => ({ url: c.url, flavor: c.flavor, email: c.email });

/** An id for the keychain account and settings: lowercase, digits, dashes. */
export function newId(): string {
  return crypto.randomUUID().toLowerCase();
}

/** The keychain account of a connection. */
export const account = (c: Pick<Connection, "kind" | "id">) => `${c.kind}:${c.id}`;

const ID = /^[a-z0-9-]{1,40}$/;
const text = (value: unknown, max = 200): value is string => typeof value === "string" && value.length <= max;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isConnection(value: unknown): value is Connection {
  if (!record(value) || !text(value.id, 40) || !ID.test(value.id) || !text(value.label)) return false;
  if (value.kind === "notion") return true;
  return (
    value.kind === "confluence" &&
    text(value.url, 500) &&
    /^https?:\/\//.test(value.url) &&
    (value.flavor === "cloud" || value.flavor === "dataCenter") &&
    text(value.email, 320)
  );
}

export function isTarget(value: unknown): value is Target {
  if (!record(value)) return false;
  if (!(text(value.id, 40) && ID.test(value.id) && text(value.connection, 40) && text(value.label))) return false;
  if ("spaceKey" in value) {
    return (
      text(value.spaceKey, 255) &&
      /^[\p{L}\p{N}~_-]+$/u.test(value.spaceKey) &&
      text(value.spaceId, 32) &&
      /^\d*$/.test(value.spaceId) &&
      text(value.parent, 32) &&
      /^\d*$/.test(value.parent) &&
      text(value.parentTitle, 500)
    );
  }
  const mapping = value.mapping;
  return (
    text(value.dataSource, 64) &&
    /^[0-9a-f-]+$/i.test(value.dataSource) &&
    record(mapping) &&
    Object.entries(mapping).every(([k, name]) => (MAPPED_KEYS as readonly string[]).includes(k) && text(name, 500))
  );
}

export const isConnections = (value: unknown): value is Connection[] =>
  Array.isArray(value) && value.length <= 50 && value.every(isConnection);
export const isTargets = (value: unknown): value is Target[] =>
  Array.isArray(value) && value.length <= 200 && value.every(isTarget);

/** "Interviews · Kunde 1" */
export function targetName(target: Target, connections: readonly Connection[]): string {
  const connection = connections.find((c) => c.id === target.connection);
  return connection ? `${target.label} · ${connection.label}` : target.label;
}

/** Targets whose connection still exists, in order. */
export function usableTargets(targets: readonly Target[], connections: readonly Connection[]): Target[] {
  return targets.filter((t) => connections.some((c) => c.id === t.connection));
}

/** The target to preselect: the last one used, else the first. */
export function preselect(targets: readonly Target[], last: string): Target | null {
  return targets.find((t) => t.id === last) ?? targets[0] ?? null;
}

/** Without a connection and its targets. */
export function removeConnection(connections: readonly Connection[], targets: readonly Target[], id: string) {
  return {
    connections: connections.filter((c) => c.id !== id),
    targets: targets.filter((t) => t.connection !== id),
  };
}
