// Zoom of the transcript view (#39): 80 to 200 % in steps of 10 %.

export const ZOOM_MIN = 0.8;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export type ZoomAction = "in" | "out" | "reset";

const clamp = (value: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
/** Avoids 1.2000000000000002 from adding tenths. */
const tenth = (value: number) => Math.round(value * 10) / 10;

export function isZoom(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= ZOOM_MIN && value <= ZOOM_MAX;
}

export function zoomed(value: number, action: ZoomAction): number {
  if (action === "reset") return 1;
  return clamp(tenth(tenth(value) + (action === "in" ? ZOOM_STEP : -ZOOM_STEP)));
}

/** ⌘/Strg with +, =, −, 0, whatever the keyboard layout produces. */
export function zoomActionForKey(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): ZoomAction | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  if (event.key === "+" || event.key === "=") return "in";
  if (event.key === "-" || event.key === "−") return "out";
  if (event.key === "0") return "reset";
  return null;
}
