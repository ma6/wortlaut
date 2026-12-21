// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { $prose as prose, getMarkdown } from "@milkdown/kit/utils";
import { transcriptSyntax } from "./syntax";
import { docTurns, playingPlugin, playingTurn, setPlaying } from "./playing";

const BODY = [
  "**Søren Kühn** [00:00:03]",
  "Erzähl mal, wie du einkaufst.",
  "",
  "Noch ein Absatz von Søren.",
  "",
  "**Łucja Wiśniewska** [00:00:11]",
  "Also meistens [Pause 4 s] schaue ich zuerst.",
  "",
].join("\n");

async function make(markdown: string) {
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, markdown);
      ctx.set(preserveSourceCtx, true);
    })
    .use(commonmark)
    .use(transcriptSyntax)
    .use(prose(() => playingPlugin()))
    .create();
}

describe("the turn playing in the formatted text", () => {
  it("runs from its head to the next one, over several paragraphs", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const { doc } = ctx.get(editorViewCtx).state;
      const turns = docTurns(doc);
      expect(turns.map((t) => t.time)).toEqual([3, 11]);
      expect(doc.textBetween(turns[0].from, turns[0].to)).toContain("Noch ein Absatz");
      expect(doc.textBetween(turns[1].from, turns[1].to)).not.toContain("Noch ein Absatz");
    });
  });

  it("is only a decoration: the text stays the same", async () => {
    const editor = await make(BODY);
    const before = editor.action(getMarkdown());
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setPlaying(view.state.tr, 12));
      expect(playingTurn(view.state)?.from).toBe(docTurns(view.state.doc)[1].from);
      expect(view.dom.querySelectorAll(".turn--playing")).toHaveLength(1);
      view.dispatch(setPlaying(view.state.tr, null));
      expect(playingTurn(view.state)).toBeNull();
    });
    expect(editor.action(getMarkdown())).toBe(before);
  });
});
