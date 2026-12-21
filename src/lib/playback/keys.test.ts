import { describe, expect, it } from "vitest";
import { spaceToggles, type SpaceTarget } from "./keys";

const space = { key: " ", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false };
const body: SpaceTarget = { editable: false, control: false, inPlayer: false, dialogOpen: false };

describe("spaceToggles", () => {
  it("plays from the page and from the player bar", () => {
    expect(spaceToggles(space, body)).toBe(true);
    expect(spaceToggles(space, { ...body, control: true, inPlayer: true })).toBe(true);
  });

  it("leaves the text, fields and other controls alone", () => {
    expect(spaceToggles(space, { ...body, editable: true })).toBe(false);
    expect(spaceToggles(space, { ...body, control: true })).toBe(false);
    expect(spaceToggles(space, { ...body, dialogOpen: true })).toBe(false);
  });

  it("ignores other keys, modifiers and key repeat", () => {
    expect(spaceToggles({ ...space, key: "a" }, body)).toBe(false);
    expect(spaceToggles({ ...space, altKey: true }, body)).toBe(false);
    expect(spaceToggles({ ...space, shiftKey: true }, body)).toBe(false);
    expect(spaceToggles({ ...space, repeat: true }, body)).toBe(false);
  });
});
