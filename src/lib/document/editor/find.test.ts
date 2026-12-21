// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, preserveSourceCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { history } from "@milkdown/kit/plugin/history";
import { undo } from "@milkdown/kit/prose/history";
import { $prose as prose, getMarkdown } from "@milkdown/kit/utils";
import { transcriptSyntax } from "./syntax";
import { findPlugin, replaceAllTr, replaceCurrentTr, resultOf, setQuery, stepTr } from "./find";

const BODY = [
  "**Søren Kühn** [00:00:03]",
  "Erzähl mal, wie Søren das *sieht*.",
  "",
  "**Łucja Wiśniewska** [00:00:11]",
  "Also [Pause 4 s] schaue ich in die ==Wunschliste==, sagt Søren. [lacht]",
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
    .use(history)
    .use(transcriptSyntax)
    .use(prose(() => findPlugin()))
    .create();
}

const plain = { caseSensitive: false };

describe("find in the formatted text", () => {
  it("finds names in heads and text, counts and steps round", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setQuery(view.state.tr, "søren", plain, 0));
      expect(resultOf(view.state)).toEqual({ count: 3, index: 0 });
      view.dispatch(stepTr(view.state, -1));
      expect(resultOf(view.state).index).toBe(2);
    });
  });

  it("finds across marks within a paragraph", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setQuery(view.state.tr, "das sieht", plain, 0));
      expect(resultOf(view.state).count).toBe(1);
    });
  });

  it("does not replace a name in a head", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setQuery(view.state.tr, "Søren", plain, 0));
      expect(replaceCurrentTr(view.state, "Sören")).toBeNull();
    });
  });

  it("replaces one match and moves on to the next", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setQuery(view.state.tr, "Søren", plain, 0));
      view.dispatch(stepTr(view.state, 1));
      const tr = replaceCurrentTr(view.state, "Sören");
      expect(tr).not.toBeNull();
      view.dispatch(tr!);
      expect(resultOf(view.state)).toEqual({ count: 2, index: 1 });
    });
    expect(editor.action(getMarkdown())).toContain("wie Sören das");
  });

  it("replaces all outside the heads in one undo step, keeping times and marks", async () => {
    const editor = await make(BODY);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(setQuery(view.state.tr, "Søren", plain, 0));
      const all = replaceAllTr(view.state, "Sören");
      expect(all?.replaced).toBe(2);
      view.dispatch(all!.tr);
    });
    const md = editor.action(getMarkdown());
    expect(md).toContain("**Søren Kühn** [00:00:03]");
    expect(md).toContain("[Pause 4 s]");
    expect(md).toContain("==Wunschliste==");
    expect(md).toContain("[lacht]");
    expect(md).toContain("sagt Sören.");
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      undo(view.state, view.dispatch);
    });
    expect(editor.action(getMarkdown())).not.toContain("Sören");
  });
});
