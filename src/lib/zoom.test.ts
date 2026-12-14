import { describe, expect, it } from "vitest";
import { isZoom, zoomActionForKey, zoomed, ZOOM_MAX, ZOOM_MIN } from "./zoom";

describe("zoom", () => {
  it("steps by ten percent without float noise and stays in range", () => {
    expect(zoomed(1, "in")).toBe(1.1);
    expect(zoomed(1.1, "in")).toBe(1.2);
    expect(zoomed(1.2, "out")).toBe(1.1);
    expect(zoomed(ZOOM_MAX, "in")).toBe(ZOOM_MAX);
    expect(zoomed(ZOOM_MIN, "out")).toBe(ZOOM_MIN);
    expect(zoomed(1.7, "reset")).toBe(1);
  });

  it("checks stored values", () => {
    expect(isZoom(1.2)).toBe(true);
    expect(isZoom(0.5)).toBe(false);
    expect(isZoom("1")).toBe(false);
  });

  it("reads the shortcut on German and English keyboards", () => {
    const key = (k: string, mods: Partial<KeyboardEvent> = { metaKey: true }) =>
      zoomActionForKey({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...mods });
    expect(key("+")).toBe("in");
    expect(key("=")).toBe("in");
    expect(key("-")).toBe("out");
    expect(key("0")).toBe("reset");
    expect(key("+", {})).toBeNull();
    expect(key("+", { metaKey: true, altKey: true })).toBeNull();
    expect(key("a")).toBeNull();
  });
});
