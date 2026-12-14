import { describe, expect, it } from "vitest";
import { NNBSP, formatFileSize, formatNumber, formatPercent, formatTime, formatTimestamp, isoWithOffset } from "./format";

describe("format", () => {
  it("uses locale separators", () => {
    expect(formatNumber(1234.56, "de")).toBe("1.234,6");
    expect(formatNumber(1234.56, "en")).toBe("1,234.6");
  });

  it("formats a ratio as percent with a narrow no-break space", () => {
    expect(formatPercent(0.42, "de")).toBe(`42${NNBSP}%`);
    expect(formatPercent(0.195, "en")).toBe(`20${NNBSP}%`);
  });

  it("formats file sizes with decimal units", () => {
    expect(formatFileSize(512, "de")).toBe(`512${NNBSP}B`);
    expect(formatFileSize(1_620_000_000, "de")).toBe(`1,6${NNBSP}GB`);
    expect(formatFileSize(1_620_000_000, "en")).toBe(`1.6${NNBSP}GB`);
  });

  it("formats transcript timestamps as hh:mm:ss in every locale", () => {
    expect(formatTimestamp(0)).toBe("00:00:00");
    expect(formatTimestamp(2832.9)).toBe("00:47:12");
    expect(formatTimestamp(36_000)).toBe("10:00:00");
    expect(formatTimestamp(-3)).toBe("00:00:00");
  });

  it("uses 24-hour time in both languages", () => {
    const d = new Date(2026, 11, 14, 15, 2);
    expect(formatTime(d, "de")).toBe("15:02");
    expect(formatTime(d, "en")).toBe("15:02");
  });

  it("writes local time with its offset", () => {
    const iso = isoWithOffset(new Date(2026, 11, 14, 17, 30, 5));
    expect(iso).toMatch(/^2026-12-14T17:30:05[+-]\d\d:\d\d$/);
    expect(new Date(iso).getTime()).toBe(new Date(2026, 11, 14, 17, 30, 5).getTime());
  });
});
