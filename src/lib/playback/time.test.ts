import { describe, expect, it } from "vitest";
import { parseTimestamp } from "../format";
import { lastTimestamp, timestampAtCaret } from "./time";

describe("playback times", () => {
  it("parses timestamps", () => {
    expect(parseTimestamp("00:12:34")).toBe(754);
    expect(parseTimestamp("01:00:00")).toBe(3600);
    expect(parseTimestamp("Pause")).toBeNull();
  });

  it("takes the last timestamp up to the end of the caret's line", () => {
    const text = "**A** [00:00:05]\nHallo.\n\n**B** [00:01:10]\nJa.";
    expect(lastTimestamp(text)).toBe(70);
    expect(timestampAtCaret(text, 3)).toBe(5);
    expect(timestampAtCaret(text, text.indexOf("Hallo") + 2)).toBe(5);
    expect(timestampAtCaret(text, text.indexOf("**B**") + 1)).toBe(70);
    expect(timestampAtCaret("kein Zeitstempel", 3)).toBeNull();
  });
});
