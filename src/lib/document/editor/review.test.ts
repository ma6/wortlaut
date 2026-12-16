// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, parserCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { getMarkdown } from "@milkdown/kit/utils";
import { transcriptSyntax } from "./syntax";
import { acceptSpan, docSpans, replaceDocTr, replaceSpan } from "./review";
import { replaceInMarkdown } from "$lib/transcribe/replace";
import { uncertainSpans } from "$lib/review/review";

const BODY = [
  "**Søren Kühn** [00:00:10]",
  "Wir nutzen ==Kann Bann== im Team.",
  "",
  "**Łucja Wiśniewska** [00:00:30]",
  "Und *auch ==Jira==* hier.",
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
    .create();
}

describe("review in the formatted text", () => {
  it("finds the same places as in the source, with times in their turns", async () => {
    const editor = await make(BODY);
    const spans = editor.action((ctx) => docSpans(ctx.get(editorViewCtx).state.doc, 60));
    expect(spans.map((s) => s.text)).toEqual(uncertainSpans(BODY, 60).map((s) => s.text));
    expect(spans[0].time).toBeGreaterThanOrEqual(10);
    expect(spans[0].time).toBeLessThan(30);
    expect(spans[1].time).toBeGreaterThanOrEqual(30);
  });

  it("keeps a word without its mark, or corrects it", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const [first] = docSpans(view.state.doc, 60);
      view.dispatch(replaceSpan(view.state, first, "Kanban")!);
      const [second] = docSpans(view.state.doc, 60);
      view.dispatch(acceptSpan(view.state, second)!);
      expect(docSpans(view.state.doc, 60)).toEqual([]);
    });
    const md = editor.action(getMarkdown());
    expect(md).toContain("Wir nutzen Kanban im Team.");
    expect(md).toContain("*auch Jira*");
    expect(md).not.toContain("==");
  });

  it("replaces all places as one step that keeps the rest", async () => {
    const editor = await make(BODY);
    const before = editor.action(getMarkdown());
    const { body } = replaceInMarkdown(before, "Jira", "JIRA");
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = replaceDocTr(view.state, ctx.get(parserCtx)(body));
      expect(tr).not.toBeNull();
      view.dispatch(tr!);
      expect(replaceDocTr(view.state, ctx.get(parserCtx)(body))).toBeNull();
    });
    const md = editor.action(getMarkdown());
    expect(md).toContain("*auch JIRA*");
    expect(md).toContain("==Kann Bann==");
  });
});
