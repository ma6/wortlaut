import { describe, expect, it } from "vitest";
import { assignTo, assignTurns, newPersonName, speakersBetween, type Direction } from "./assign";
import { moveTalk } from "./talk";

const body = `**Anna** [00:00:00]
Eins zwei drei vier.

**Søren** [00:00:10]
Du hast 306 Watt. Ja, ein bisschen.

**Anna** [00:00:20]
Finale.
`;

/** Assigns the part of `text` between « and »; a single « is the caret. */
function run(text: string, name: string, duration: number | null = 30) {
  const from = text.indexOf("«");
  const end = text.indexOf("»");
  return assignTurns(text.replace(/[«»]/g, ""), from, end < 0 ? from : end - 1, name, duration);
}

describe("assignTurns", () => {
  it("gives the whole turn away with a caret, in the text or the head", () => {
    const expected = body.replace("**Søren**", "**Anna**");
    for (const at of ["306", "Søren", "[00:00:10"]) {
      const result = run(body.replace(at, `«${at}`), "Anna");
      expect(result?.body).toBe(expected);
      expect(result?.moved).toEqual([{ from: "Søren", to: "Anna", seconds: 10 }]);
    }
    expect(run(body.replace("Søren", "«Søren»"), "Anna")?.body).toBe(expected);
  });

  it("changes nothing for the same person or outside of a selection of words", () => {
    expect(run(body.replace("306", "«306"), "Søren")).toBeNull();
    expect(run(body.replace("hast 306", "hast« »306"), "Anna")).toBeNull();
    expect(assignTurns("Nur Text.", 2, 2, "Anna", null)).toBeNull();
  });

  it("splits in the middle into three turns, on whole words", () => {
    const result = run(body.replace("306 Watt", "3«06 Wa»tt"), "Person 3");
    expect(result?.body).toBe(
      body.replace(
        "Du hast 306 Watt. Ja, ein bisschen.",
        "Du hast\n\n**Person 3** [00:00:12]\n306 Watt.\n\n**Søren** [00:00:14]\nJa, ein bisschen.",
      ),
    );
    expect(result?.moved).toEqual([{ from: "Søren", to: "Person 3", seconds: 2 }]);
  });

  it("joins the end of a turn to the next one of that person, which starts earlier", () => {
    const result = run(body.replace("Ja, ein bisschen.", "«Ja, ein bisschen.»"), "Anna");
    expect(result?.body).toBe(
      body.replace(
        " Ja, ein bisschen.\n\n**Anna** [00:00:20]\nFinale.",
        "\n\n**Anna** [00:00:15]\nJa, ein bisschen. Finale.",
      ),
    );
    expect(result?.moved).toEqual([{ from: "Søren", to: "Anna", seconds: 5 }]);
  });

  it("joins the start of a turn to the one before", () => {
    expect(run(body.replace("Du hast 306 Watt.", "«Du hast 306 Watt.»"), "Anna")?.body).toBe(
      body.replace(
        "vier.\n\n**Søren** [00:00:10]\nDu hast 306 Watt. Ja",
        "vier. Du hast 306 Watt.\n\n**Søren** [00:00:14]\nJa",
      ),
    );
  });

  it("handles several turns: parts at the ends, whole ones between", () => {
    const result = run(body.replace("drei", "«drei").replace("Finale.", "Finale.»"), "Łucja");
    expect(result?.body).toBe(`**Anna** [00:00:00]
Eins zwei

**Łucja** [00:00:05]
drei vier.

**Łucja** [00:00:10]
Du hast 306 Watt. Ja, ein bisschen.

**Łucja** [00:00:20]
Finale.
`);
    expect(result?.moved.map((m) => m.seconds)).toEqual([5, 10, 10]);
  });

  it("joins both neighbours' parts to a turn between them", () => {
    const text = body.replace("vier.", "«vier.").replace("Finale.", "Finale.» Ende.");
    expect(run(text, "Søren")?.body).toBe(`**Anna** [00:00:00]
Eins zwei drei

**Søren** [00:00:07]
vier. Du hast 306 Watt. Ja, ein bisschen. Finale.

**Anna** [00:00:25]
Ende.
`);
  });

  it("works in the last turn without a duration", () => {
    const result = run(body.replace("Finale.", "Finale. «Ende.»"), "Łucja", null);
    expect(result?.body).toBe(body.replace("Finale.", "Finale.\n\n**Łucja** [00:00:20]\nEnde."));
    expect(result?.moved).toEqual([]);
  });

  it("never cuts marks, and keeps notes and pauses from starting or being a turn", () => {
    const of = (text: string) => run(`**A** [00:00:00]\n${text}\n`, "B", null)?.body;
    expect(of("Ja ==zwei W«ör»ter== gut")).toBe(
      "**A** [00:00:00]\nJa\n\n**B** [00:00:00]\n==zwei Wörter==\n\n**A** [00:00:00]\ngut\n",
    );
    expect(of("[Pause 9 s] «Ja.» Nein.")).toBe("**B** [00:00:00]\n[Pause 9 s] Ja.\n\n**A** [00:00:00]\nNein.\n");
    expect(of("«Ja.» <!-- prüfen --> Nein.")).toBe(
      "**B** [00:00:00]\nJa. <!-- prüfen -->\n\n**A** [00:00:00]\nNein.\n",
    );
    expect(of("Ja. «<!-- prüfen --> Nein.»")).toBe(
      "**A** [00:00:00]\nJa. <!-- prüfen -->\n\n**B** [00:00:00]\nNein.\n",
    );
    expect(of("Ja «- nein»")).toBe("**A** [00:00:00]\nJa\n\n**B** [00:00:00]\n\\- nein\n");
  });

  it("keeps paragraphs without a head with their turn", () => {
    const text = "**A** [00:00:00]\nEins.\n\nZwei.\n\n**B** [00:00:10]\nDrei.\n";
    expect(run(text.replace("Zwei", "«Zwei"), "C")?.body).toBe(text.replace("**A**", "**C**"));
    expect(run(text.replace("Zwei.", "«Zwei.»"), "C")?.body).toBe(
      text.replace("Zwei.", "**C** [00:00:05]\nZwei."),
    );
  });

  it("keeps CRLF and escapes in names", () => {
    const crlf = body.replaceAll("\n", "\r\n");
    const result = run(crlf.replace("306 Watt.", "«306 Watt.»"), "P*7")?.body ?? "";
    expect(result).toContain("**P\\*7** [00:00:12]\r\n306 Watt.\r\n\r\n**Søren**");
    expect(result.replaceAll("\r\n", "")).not.toContain("\n");
    expect(run(body.replace("Søren", "«S\\*ren"), "Anna")?.moved[0].from).toBe("S*ren");
  });
});

describe("towards the previous or next speaker (#94)", () => {
  /** The result with the cursor as |, or the problem; `text` as in `run`. */
  function go(text: string, towards: Direction) {
    const from = text.indexOf("«");
    const end = text.indexOf("»");
    const result = assignTo(text.replace(/[«»]/g, ""), from, end < 0 ? from : end - 1, { towards }, 30);
    if (typeof result === "string") return result;
    return `${result.body.slice(0, result.caret)}|${result.body.slice(result.caret)}`;
  }
  const at = (place: string, mark = `«${place}`) => body.replace(place, mark);

  it("splits at the cursor: before it to the previous, after it to the next", () => {
    const up = body.replace(
      "vier.\n\n**Søren** [00:00:10]\nDu hast 306 Watt. Ja",
      "vier. Du hast 306 Watt.\n\n**Søren** [00:00:14]\n|Ja",
    );
    const down = body.replace(
      " Ja, ein bisschen.\n\n**Anna** [00:00:20]\n",
      "|\n\n**Anna** [00:00:15]\nJa, ein bisschen. ",
    );
    // Before or after the space makes no difference.
    for (const place of ["Ja,", " Ja,"]) {
      expect(go(at(place), "previous")).toBe(up);
      expect(go(at(place), "next")).toBe(down);
    }
  });

  it("takes the whole word the cursor is in along", () => {
    expect(go(at("306", "3«06"), "previous")).toContain("vier. Du hast 306\n\n**Søren** [00:00:13]\n|Watt.");
    expect(go(at("306", "3«06"), "next")).toContain("Du hast|\n\n**Anna** [00:00:12]\n306 Watt.");
  });

  it("moves the whole turn from the head or the start of the text", () => {
    for (const direction of ["previous", "next"] as const) {
      for (const place of ["ren**", "Du"]) {
        expect(go(at(place), direction)).toBe(body.replace("**Søren**", "**Anna**").replace("Du", "|Du"));
      }
    }
  });

  it("at the end, moves the whole turn up and nothing down", () => {
    const end = at("bisschen.", "bisschen.«");
    expect(go(end, "previous")).toBe(body.replace("**Søren**", "**Anna**").replace("bisschen.", "bisschen.|"));
    expect(go(end, "next")).toBe("nothing");
  });

  it("moves the selection, in the middle and over several turns", () => {
    expect(go(at("306", "«306»"), "next")).toContain("**Anna** [00:00:12]\n306\n\n**Søren** [00:00:13]\n|Watt.");
    const more = `${body}\n**Łucja** [00:00:25]\nHallo.\n`;
    const result = go(more.replace("Ja", "«Ja").replace("Finale.", "Finale.»"), "next");
    expect(result).toContain("Watt.\n\n**Łucja** [00:00:15]\nJa, ein bisschen.\n\n**Łucja** [00:00:20]\nFinale.|");
  });

  it("looks past turns of the same person, and says when nobody is there", () => {
    const twice = body.replace("**Anna** [00:00:20]", "**Søren** [00:00:20]");
    expect(go(twice.replace("Finale", "«Finale"), "previous")).toContain("**Anna** [00:00:20]\n|Finale.");
    expect(go(twice.replace("Finale", "«Finale"), "next")).toBe("noNext");
    expect(go(at("Eins"), "previous")).toBe("noPrevious");
    expect(go("Nur « Text", "next")).toBe("noTurn");
  });

  it("moves a following paragraph without a head on its own", () => {
    const text = body.replace("306 Watt. Ja", "306 Watt.\n\nJa");
    expect(go(text.replace("Ja", "«Ja"), "next")).toContain("306 Watt.|\n\n**Anna** [00:00:15]\nJa, ein bisschen. Finale.");
  });
});

describe("people", () => {
  it("names the turns a selection touches", () => {
    expect(speakersBetween(body, 25, 25)).toEqual(["Anna"]);
    expect(speakersBetween(body, 0, body.length)).toEqual(["Anna", "Søren"]);
    expect(speakersBetween("Text", 0, 0)).toBeNull();
  });

  it("finds the next free number", () => {
    const label = (n: number) => `Person ${n}`;
    expect(newPersonName(["Anna", "Person 2"], label)).toBe("Person 3");
    expect(newPersonName(["Anna", "Person 3"], label)).toBe("Person 4");
  });

  it("moves speaking time, never below zero, and leaves imports without times alone", () => {
    const moved = [{ from: "A", to: "B", seconds: 30 }];
    expect(
      moveTalk(
        [
          { name: "A", talkTime: "00:00:20", talkShare: 0.2 },
          { name: "B", talkTime: "00:00:50", talkShare: 0.5 },
        ],
        moved,
        100,
      ),
    ).toEqual([
      { name: "A", talkTime: "00:00:00", talkShare: 0 },
      { name: "B", talkTime: "00:01:20", talkShare: 0.8 },
    ]);
    const none = [{ name: "A", talkTime: null, talkShare: null }];
    expect(moveTalk(none, moved, 100)).toEqual(none);
  });
});
