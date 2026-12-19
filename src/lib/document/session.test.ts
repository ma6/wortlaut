// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assignTo } from "./assign";

const content = `---
title: Test
duration: "00:00:40"
speakers:
  - name: Anna
    talk_time: "00:00:10"
    talk_share: 0.25
  - name: Søren
    talk_time: "00:00:20"
    talk_share: 0.5
---

**Anna** [00:00:00]
Eins.

**Søren** [00:00:10]
Zwei.

**Søren** [00:00:20]
Drei.
`;

/** What the file system does; tests change it. */
const disk = { content, hash: "1", writes: [] as string[], error: null as string | null, unwatched: 0 };
const events = new Map<string, (event: { payload: { path: string } }) => void>();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: async (command: string, args: { content?: string }) => {
    if (command === "unwatch_transcript") disk.unwatched++;
    if (command === "read_transcript") return { content: disk.content, hash: disk.hash };
    if (command !== "write_transcript") return null;
    if (disk.error) throw { code: disk.error };
    disk.writes.push(args.content ?? "");
    return "2";
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: { path: string } }) => void) => {
    events.set(name, handler);
    return () => {};
  },
}));

const { DocumentSession } = await import("./session.svelte");

async function open() {
  const session = await DocumentSession.open("/t.md");
  let body = session.currentBody();
  let at = 0;
  session.attach({
    current: () => body,
    replace: () => {},
    rename: () => {},
    assign: (target, duration) => {
      const result = assignTo(body, at, at, target, duration);
      if (typeof result !== "string") session.onBodyChange((body = result.body));
      return result;
    },
  });
  const talk = () => session.meta.speakers.map((s) => [s.name, s.talkTime, s.talkShare]);
  return {
    session,
    talk,
    /** Typed, but not reported by the view yet. */
    type: (text: string) => (body = text),
    at: (text: string) => (at = body.indexOf(text)),
    set: (text: string) => session.onBodyChange((body = text)),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(disk, { content, hash: "1", writes: [], error: null, unwatched: 0 });
});
afterEach(() => void vi.useRealTimers());

describe("assigning (#93)", () => {
  it("moves the speaking time, and back and forth with undo and redo", async () => {
    const e = await open();
    const before = e.session.currentBody();
    const start = e.talk();
    e.at("Zwei");
    expect(e.session.assign({ name: "Anna" })).toEqual({ name: "Anna" });
    const moved = [
      ["Anna", "00:00:20", 0.5],
      ["Søren", "00:00:10", 0.25],
    ];
    expect(e.talk()).toEqual(moved);
    const after = e.session.currentBody();
    e.set(before);
    expect(e.talk()).toEqual(start);
    e.set(after);
    expect(e.talk()).toEqual(moved);
    expect(e.session.assign({ name: "Anna" })).toBe("nothing");
    expect(e.session.assign({ towards: "next" })).toEqual({ name: "Søren" });
    expect(e.talk()).toEqual(start);
    expect(e.session.assign({ towards: "next" })).toBe("noNext");
  });

  it("adds a new person, who goes again with undo", async () => {
    const e = await open();
    const before = e.session.currentBody();
    e.at("Drei");
    e.session.assign({ name: "Person 3" });
    expect(e.talk()[2]).toEqual(["Person 3", "00:00:20", 0.5]);
    const after = e.session.currentBody();
    e.set(before);
    expect(e.session.content()).toBe(content);
    e.set(after);
    expect(e.talk()).toHaveLength(3);
  });

  it("keeps a new person once renamed", async () => {
    const e = await open();
    const before = e.session.currentBody();
    e.at("Drei");
    e.session.assign({ name: "Person 3" });
    e.session.renameByName("Person 3", "Łucja");
    e.set(before);
    expect(e.talk()[2][0]).toBe("Łucja");
  });
});

describe("closing (#95)", () => {
  it("saves what was typed just now, then closes", async () => {
    const e = await open();
    const typed = e.session.currentBody().replace("Eins.", "Eins!");
    e.type(typed);
    expect(await e.session.closeSafely()).toBe(true);
    expect(disk.writes).toEqual([content.replace("Eins.", "Eins!")]);
    expect(disk.unwatched).toBe(1);
  });

  it("writes nothing without changes", async () => {
    const e = await open();
    expect(await e.session.closeSafely()).toBe(true);
    expect(disk.writes).toEqual([]);
  });

  it("stays open when saving fails", async () => {
    const e = await open();
    e.type("Neu.");
    disk.error = "io";
    expect(await e.session.closeSafely()).toBe(false);
    expect(e.session.saveState).toBe("failed");
    expect(disk.unwatched).toBe(0);
    disk.error = null;
    expect(await e.session.closeSafely()).toBe(true);
    expect(disk.writes).toHaveLength(1);
  });

  it("stays open with a conflict, also when it only shows on saving", async () => {
    const e = await open();
    e.type("Neu.");
    Object.assign(disk, { error: "changedOnDisk", hash: "9", content: "Von außen." });
    expect(await e.session.closeSafely()).toBe(false);
    expect(e.session.conflict).not.toBeNull();
    expect(await e.session.closeSafely({ evenIfRemoved: true })).toBe(false);
    expect(disk.unwatched).toBe(0);
  });

  it("stays open when the file is gone, unless told otherwise", async () => {
    const e = await open();
    events.get("document://removed")?.({ payload: { path: "/t.md" } });
    expect(await e.session.closeSafely()).toBe(false);
    expect(await e.session.closeSafely({ evenIfRemoved: true })).toBe(true);
    expect(disk.writes).toEqual([]);
  });
});
