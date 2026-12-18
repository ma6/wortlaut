import { describe, expect, it } from "vitest";
import { account, isConnection, isTarget, newId, preselect, removeConnection, targetName, usableTargets } from "./targets";

const kunde1 = { id: "k1", kind: "notion" as const, label: "Kunde 1" };
const kunde2 = { id: "k2", kind: "notion" as const, label: "Kunde 2" };
const a = { id: "t1", connection: "k1", label: "Interviews", dataSource: "0a1b-2c", mapping: { study: "Studie" } };
const b = { id: "t2", connection: "k2", label: "Interviews", dataSource: "3d4e", mapping: {} };

describe("connections and targets", () => {
  it("makes ids the keychain accepts", () => {
    const id = newId();
    expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(account({ kind: "notion", id })).toBe(`notion:${id}`);
  });

  it("checks what comes from settings.json", () => {
    expect(isConnection(kunde1)).toBe(true);
    expect(isConnection({ ...kunde1, id: "K 1" })).toBe(false);
    expect(isConnection({ ...kunde1, kind: "jira" })).toBe(false);
    expect(isTarget(a)).toBe(true);
    expect(isTarget({ ...a, mapping: { colour: "x" } })).toBe(false);
    expect(isTarget({ ...a, dataSource: "../x" })).toBe(false);
  });

  it("names targets with their connection", () => {
    expect(targetName(a, [kunde1, kunde2])).toBe("Interviews · Kunde 1");
    expect(targetName(b, [kunde1])).toBe("Interviews");
  });

  it("preselects the last target and drops a connection with its targets", () => {
    expect(preselect([a, b], "t2")).toBe(b);
    expect(preselect([a, b], "gone")).toBe(a);
    expect(preselect([], "t1")).toBeNull();
    expect(usableTargets([a, b], [kunde2])).toEqual([b]);
    expect(removeConnection([kunde1, kunde2], [a, b], "k1")).toEqual({ connections: [kunde2], targets: [b] });
  });
});
