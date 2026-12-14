import { describe, expect, it } from "vitest";
import { isIsoDate, localDate, recordingDate } from "./interview";

describe("recordingDate", () => {
  it("takes the date from the metadata", () => {
    const iso = "2026-12-10T09:30:00.000000Z";
    expect(recordingDate(iso, null)).toBe(localDate(new Date(iso)));
  });

  it("falls back to the modification time", () => {
    const ms = new Date(2026, 11, 3, 15, 0).getTime();
    expect(recordingDate(null, ms)).toBe("2026-12-03");
  });

  it("ignores dates from unset camera clocks", () => {
    const ms = new Date(2026, 11, 3, 15, 0).getTime();
    expect(recordingDate("1970-01-01T00:00:00Z", ms)).toBe("2026-12-03");
    expect(recordingDate("1904-01-01T00:00:00Z", null)).toBe("");
    expect(recordingDate("kaputt", null)).toBe("");
  });
});

describe("isIsoDate", () => {
  it("accepts real dates only", () => {
    expect(isIsoDate("2026-12-14")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("14.12.2026")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });
});
