// The space bar plays and pauses (#108), but only where it types or presses
// nothing else: not in the text, a field or a dialog. ⌥⌘P stays as well.

/** Where the key was pressed, described from the DOM. */
export interface SpaceTarget {
  /** Text, a field or anything contenteditable. */
  editable: boolean;
  /** A control the space bar works itself (button, select, checkbox …). */
  control: boolean;
  /** A control in the player bar: the space bar plays there instead. */
  inPlayer: boolean;
  /** A modal dialog is open. */
  dialogOpen: boolean;
}

export type SpaceKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat">;

export function spaceToggles(event: SpaceKey, target: SpaceTarget): boolean {
  if (event.key !== " ") return false;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return false;
  if (target.dialogOpen || target.editable) return false;
  return !target.control || target.inPlayer;
}

/** Describes the element that has the focus, for `spaceToggles`. */
export function spaceTarget(element: Element | null, doc: Document): SpaceTarget {
  const el = element instanceof HTMLElement ? element : null;
  const tag = el?.tagName ?? "";
  const editable = !!el && (el.isContentEditable || tag === "TEXTAREA" || (tag === "INPUT" && !isToggle(el)));
  const control = !!el && (["BUTTON", "SELECT", "A", "SUMMARY"].includes(tag) || isToggle(el) || el.getAttribute("role") === "button");
  return {
    editable,
    control,
    inPlayer: !!el?.closest(".player") && tag !== "SELECT",
    dialogOpen: doc.querySelector("dialog[open]") !== null,
  };
}

function isToggle(el: HTMLElement): boolean {
  const type = (el as HTMLInputElement).type;
  return el.tagName === "INPUT" && ["checkbox", "radio", "button", "submit", "reset", "range"].includes(type);
}
