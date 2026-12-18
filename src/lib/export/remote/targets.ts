// Connections and targets for sending transcripts (#75–#77), pure and
// unit-tested. A connection is one Notion instance: a workspace and the
// token of its integration (in the keychain as `notion:<id>`). There can be
// several side by side ("Kunde 1", "Kunde 2"). A target is a database within
// a connection; a connection can have several.

import { MAPPED_KEYS, type Mapping } from "./notion";

export type ConnectionKind = "notion";

export interface Connection {
  id: string;
  kind: ConnectionKind;
  /** Shown name, e.g. the workspace or "Kunde 1". */
  label: string;
}

export interface Target {
  id: string;
  connection: string;
  /** Shown name, by default the database title. */
  label: string;
  /** Id of the database's data source. */
  dataSource: string;
  /** Front matter field → column name. */
  mapping: Mapping;
}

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
  return record(value) && text(value.id, 40) && ID.test(value.id) && value.kind === "notion" && text(value.label);
}

export function isTarget(value: unknown): value is Target {
  if (!record(value)) return false;
  const mapping = value.mapping;
  return (
    text(value.id, 40) &&
    ID.test(value.id) &&
    text(value.connection, 40) &&
    text(value.label) &&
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
