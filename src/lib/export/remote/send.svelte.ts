// Sending the open transcript to Notion or Confluence (#75–#77): the steps
// both targets share. The question about real names, progress, cancelling and
// errors the person can act on. What a target does is a function it passes.

import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask } from "@tauri-apps/plugin-dialog";
import { t } from "../../i18n/index.svelte";

export type Service = "notion" | "confluence";

/** What Rust sends back as an error (`RemoteError`). */
export interface RemoteError {
  code:
    | "noToken"
    | "unauthorized"
    | "forbidden"
    | "notFound"
    | "exists"
    | "offline"
    | "certificate"
    | "rateLimited"
    | "tooLarge"
    | "cancelled"
    | "invalidAddress"
    | "other";
  detail?: string | { status: number; message: string };
}

const isRemoteError = (e: unknown): e is RemoteError =>
  typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";

export const serviceName = (target: Service) => (target === "notion" ? "Notion" : "Confluence");

/** A sentence that says what went wrong and what to do; `title` for "exists". */
export function errorText(error: unknown, target: Service, title = ""): string {
  const name = serviceName(target);
  if (!isRemoteError(error)) return t("send.errors.other", { target: name, detail: String(error) });
  const detail =
    typeof error.detail === "string" ? error.detail : error.detail ? `${error.detail.status} ${error.detail.message}` : "";
  switch (error.code) {
    case "noToken":
    case "unauthorized":
    case "offline":
    case "rateLimited":
    case "cancelled":
      return t(`send.errors.${error.code}`, { target: name });
    case "forbidden":
    case "notFound":
      return t(`send.errors.${error.code}.${target}`);
    case "exists":
      return t("send.errors.exists", { title });
    case "certificate":
      return t("send.errors.certificate");
    case "tooLarge":
      return t("send.errors.tooLarge", { target: name });
    case "invalidAddress":
      return t("send.errors.invalidAddress");
    default:
      return t("send.errors.other", { target: name, detail });
  }
}

export type Phase =
  | { name: "idle" }
  | { name: "sending"; done: number; total: number }
  | { name: "done"; url: string }
  | { name: "failed"; message: string };

export class Sender {
  phase = $state<Phase>({ name: "idle" });

  /** The service of the target being sent to; errors name it. */
  constructor(public target: Service) {}

  get busy(): boolean {
    return this.phase.name === "sending";
  }

  reset(): void {
    if (!this.busy) this.phase = { name: "idle" };
  }

  /**
   * Before a transcript with real names leaves the computer (#75): asks
   * once. True means send.
   */
  async confirmNames(pseudonymized: boolean): Promise<boolean> {
    if (pseudonymized || !isTauri()) return true;
    return ask(t("send.names.message", { target: serviceName(this.target) }), {
      title: t("send.names.title"),
      kind: "warning",
      okLabel: t("send.names.send"),
      cancelLabel: t("send.names.cancel"),
    });
  }

  /** Runs `send` with progress from `remote://progress`; returns whether it worked. */
  async run(send: () => Promise<{ url: string }>, title: string): Promise<boolean> {
    if (this.busy) return false;
    this.phase = { name: "sending", done: 0, total: 1 };
    const stop = isTauri()
      ? await listen<{ done: number; total: number }>("remote://progress", (event) => {
          if (this.phase.name === "sending") this.phase = { name: "sending", ...event.payload };
        })
      : null;
    try {
      const { url } = await send();
      this.phase = { name: "done", url };
      return true;
    } catch (e) {
      this.phase = { name: "failed", message: errorText(e, this.target, title) };
      return false;
    } finally {
      stop?.();
    }
  }

  async cancel(): Promise<void> {
    if (this.busy && isTauri()) await invoke("cancel_remote");
  }
}
