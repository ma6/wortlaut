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

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: async (command: string) => (command === "read_transcript" ? { content, hash: "1" } : "2"),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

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
    at: (text: string) => (at = body.indexOf(text)),
    set: (text: string) => session.onBodyChange((body = text)),
  };
}

beforeEach(() => void vi.useFakeTimers());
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
