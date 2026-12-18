// Status of a connection in words (#79): never only a colour.
import { t } from "$lib/i18n/index.svelte";
import type { Status } from "$lib/export/remote/connections.svelte";

export function statusText(status: Status | undefined): string {
  if (!status || status.name === "checking") return t("connections.status.checking");
  if (status.name === "ok") return t("connections.status.ok");
  if (status.code === "unauthorized" || status.code === "noToken") return t("connections.status.unauthorized");
  if (status.code === "offline") return t("connections.status.offline");
  return t("connections.status.failed");
}
