// Connections and targets in the settings (#79): one place for what the
// dialogs do. Checking a connection, adding one, creating a database,
// mapping columns. The dialogs stay thin, and Confluence (#76) joins here.

import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { t } from "../../i18n/index.svelte";
import { setSetting, settings } from "../../settings.svelte";
import { FIELD_KEYS, type FieldKey } from "./fields";
import { databaseSchema, suggestMapping, type Column } from "./notion";
import { errorText, type RemoteError } from "./send.svelte";
import { account, newId, removeConnection, type Connection, type Target } from "./targets";

export interface Database {
  id: string;
  title: string;
  database: string;
}

export interface Page {
  id: string;
  title: string;
}

export type Status =
  | { name: "checking" }
  | { name: "ok"; workspace: string }
  | { name: "failed"; code: RemoteError["code"] | "other"; message: string };

const codeOf = (e: unknown): RemoteError["code"] | "other" =>
  ((e as { code?: string })?.code as RemoteError["code"]) ?? "other";

/** A failure as `{code, message}` the dialogs can show. */
export class ConnectionError extends Error {
  constructor(
    readonly code: RemoteError["code"] | "other",
    message: string,
  ) {
    super(message);
  }
}

const fail = (e: unknown) => new ConnectionError(codeOf(e), errorText(e, "notion"));

/** "Interviews ‹ Research" for a database inside another page's database. */
export const databaseLabel = (db: Database) =>
  db.database && db.database !== db.title ? `${db.database} › ${db.title}` : db.title || db.id;

class Connections {
  status = $state<Record<string, Status>>({});

  targetsOf(connection: Connection): Target[] {
    return settings.targets.filter((x) => x.connection === connection.id);
  }

  async check(connection: Connection): Promise<void> {
    this.status[connection.id] = { name: "checking" };
    try {
      const me = await invoke<{ workspace: string }>("notion_check", { connection: connection.id });
      this.status[connection.id] = { name: "ok", workspace: me.workspace || "Notion" };
    } catch (e) {
      this.status[connection.id] = { name: "failed", code: codeOf(e), message: errorText(e, "notion") };
    }
  }

  /** Stores the token, checks it and adds the connection; a refused token is not kept. */
  async add(token: string, label: string): Promise<Connection> {
    const connection: Connection = { id: newId(), kind: "notion", label: label.trim() };
    try {
      await invoke("secret_set", { account: account(connection), token });
      const me = await invoke<{ workspace: string }>("notion_check", { connection: connection.id });
      if (!connection.label) connection.label = me.workspace || "Notion";
      this.status[connection.id] = { name: "ok", workspace: me.workspace || "Notion" };
    } catch (e) {
      await invoke("secret_delete", { account: account(connection) }).catch(() => {});
      throw fail(e);
    }
    await setSetting("connections", [...$state.snapshot(settings.connections), connection]);
    return connection;
  }

  /** A new token for a connection; the old one stays if Notion refuses the new one. */
  async replaceToken(connection: Connection, token: string): Promise<void> {
    const probe: Connection = { ...connection, id: newId() };
    try {
      await invoke("secret_set", { account: account(probe), token });
      await invoke("notion_check", { connection: probe.id });
    } catch (e) {
      throw fail(e);
    } finally {
      await invoke("secret_delete", { account: account(probe) }).catch(() => {});
    }
    await invoke("secret_set", { account: account(connection), token });
    await this.check(connection);
  }

  async rename(connection: Connection, label: string): Promise<void> {
    const name = label.trim();
    if (!name) return;
    await setSetting(
      "connections",
      $state.snapshot(settings.connections).map((c) => (c.id === connection.id ? { ...c, label: name } : c)),
    );
  }

  /** Asks, then removes the token and the connection's targets. True if removed. */
  async remove(connection: Connection): Promise<boolean> {
    const ok = await ask(t("connections.removeMessage"), {
      title: t("connections.removeTitle", { name: connection.label }),
      kind: "warning",
      okLabel: t("connections.removeConfirm"),
      cancelLabel: t("connections.keep"),
    });
    if (!ok) return false;
    await invoke("secret_delete", { account: account(connection) }).catch(() => {});
    const next = removeConnection($state.snapshot(settings.connections), $state.snapshot(settings.targets), connection.id);
    await setSetting("targets", next.targets);
    await setSetting("connections", next.connections);
    delete this.status[connection.id];
    return true;
  }

  async pages(connection: Connection): Promise<Page[]> {
    try {
      return await invoke<Page[]>("notion_pages", { connection: connection.id });
    } catch (e) {
      throw fail(e);
    }
  }

  async databases(connection: Connection): Promise<Database[]> {
    try {
      return await invoke<Database[]>("notion_databases", { connection: connection.id });
    } catch (e) {
      throw fail(e);
    }
  }

  async columns(target: Target): Promise<Column[]> {
    try {
      return await invoke<Column[]>("notion_columns", { connection: target.connection, id: target.dataSource });
    } catch (e) {
      throw fail(e);
    }
  }

  private async addTarget(target: Target): Promise<Target> {
    await setSetting("targets", [...$state.snapshot(settings.targets), target]);
    if (!settings.lastTarget) await setSetting("lastTarget", target.id);
    return target;
  }

  /** A database with a column for every detail, as a table on `page`. */
  async createDatabase(connection: Connection, page: string, title: string): Promise<Target> {
    const names = Object.fromEntries(FIELD_KEYS.map((key) => [key, t(`send.fields.${key}`)])) as Record<FieldKey, string>;
    const { properties, mapping } = databaseSchema(names);
    try {
      const created = await invoke<{ id: string }>("notion_create_database", {
        connection: connection.id,
        parent: page,
        title,
        properties,
      });
      return await this.addTarget({ id: newId(), connection: connection.id, label: title, dataSource: created.id, mapping });
    } catch (e) {
      throw e instanceof ConnectionError ? e : fail(e);
    }
  }

  async addExisting(connection: Connection, db: Database): Promise<Target> {
    try {
      const columns = await invoke<Column[]>("notion_columns", { connection: connection.id, id: db.id });
      return await this.addTarget({
        id: newId(),
        connection: connection.id,
        label: db.title || db.database || "Notion",
        dataSource: db.id,
        mapping: suggestMapping(columns),
      });
    } catch (e) {
      throw fail(e);
    }
  }

  async updateTarget(target: Target, change: Partial<Omit<Target, "id" | "connection">>): Promise<void> {
    await setSetting(
      "targets",
      $state.snapshot(settings.targets).map((x) => (x.id === target.id ? { ...x, ...change } : x)),
    );
  }

  async removeTarget(target: Target): Promise<void> {
    await setSetting(
      "targets",
      $state.snapshot(settings.targets).filter((x) => x.id !== target.id),
    );
  }
}

export const connections = new Connections();
