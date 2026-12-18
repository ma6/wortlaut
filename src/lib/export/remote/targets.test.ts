import { describe, expect, it } from "vitest";
import { account, flavorOf, isConnection, isTarget, newId, normalizeUrl, preselect, removeConnection, targetName, usableTargets } from "./targets";

const kunde1 = { id: "k1", kind: "notion" as const, label: "Kunde 1" };
const kunde2 = { id: "k2", kind: "notion" as const, label: "Kunde 2" };
const a = { id: "t1", connection: "k1", label: "Interviews", dataSource: "0a1b-2c", mapping: { study: "Studie" } };
const b = { id: "t2", connection: "k2", label: "Interviews", dataSource: "3d4e", mapping: {} };

const wiki = { id: "w1", kind: "confluence" as const, label: "Firma", url: "https://firma.atlassian.net/wiki", flavor: "cloud" as const, email: "a@firma.de" };
const space = { id: "t3", connection: "w1", label: "Research", spaceKey: "UXR", spaceId: "123", parent: "", parentTitle: "" };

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
    expect(isConnection(wiki)).toBe(true);
    expect(isConnection({ ...wiki, url: "file:///etc" })).toBe(false);
    expect(isConnection({ ...wiki, flavor: "server" })).toBe(false);
    expect(isTarget(space)).toBe(true);
    expect(isTarget({ ...space, parent: "12 OR 1" })).toBe(false);
    expect(isTarget({ ...space, spaceKey: 'U" or' })).toBe(false);
  });

  it("tells Cloud from Data Center by the address", () => {
    expect(flavorOf("https://firma.atlassian.net/wiki")).toBe("cloud");
    expect(flavorOf("firma.atlassian.net")).toBe("cloud");
    expect(flavorOf("https://wiki.firma.de")).toBe("dataCenter");
    expect(flavorOf("https://atlassian.net.example.com")).toBe("dataCenter");
    expect(normalizeUrl(" firma.atlassian.net/wiki/ ")).toBe("https://firma.atlassian.net/wiki");
    expect(normalizeUrl("http://localhost:8090")).toBe("http://localhost:8090");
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
