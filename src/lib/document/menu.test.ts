import { describe, expect, it } from "vitest";
import { transcriptMenu, type TranscriptMenuState } from "./menu";
import { tidy } from "$lib/contextmenu";

const base: TranscriptMenuState = { selection: false, playable: true, pseudonymized: false, retranscribable: true };
const menu = (s: Partial<TranscriptMenuState>) => tidy(transcriptMenu({ ...base, ...s }));

describe("transcriptMenu", () => {
  it("offers paste, playback and annotations without a selection", () => {
    expect(menu({})).toEqual(["paste", null, "playHere", null, "assign", "mark", "note", null, "retranscribe"]);
  });

  it("adds cut, copy, quotes and the clip with a selection", () => {
    expect(menu({ selection: true })).toEqual([
      "cut",
      "copy",
      "paste",
      null,
      "quote",
      "quotePseudonymised",
      null,
      "playHere",
      null,
      "assign",
      "mark",
      "note",
      null,
      "retranscribe",
      "clip",
    ]);
  });

  it("leaves out playback, transcribing again and clips in a pseudonymised version", () => {
    const items = menu({ selection: true, pseudonymized: true });
    expect(items).not.toContain("playHere");
    expect(items).not.toContain("retranscribe");
    expect(items).not.toContain("clip");
    expect(items).toContain("quote");
  });

  it("leaves out playback without a recording", () => {
    expect(menu({ playable: false })).not.toContain("playHere");
  });

  it("ends without a separator when nothing follows the annotations", () => {
    expect(menu({ retranscribable: false })).toEqual(["paste", null, "playHere", null, "assign", "mark", "note"]);
  });
});
