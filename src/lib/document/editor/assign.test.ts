// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  Editor,
  defaultValueCtx,
  documentSerializerCtx,
  editorViewCtx,
  markdownSourceKey,
  parserCtx,
  preserveSourceCtx,
  rootCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { history } from "@milkdown/kit/plugin/history";
import { closeHistory, undo } from "@milkdown/kit/prose/history";
import { AllSelection, TextSelection } from "@milkdown/kit/prose/state";
import { $prose, getMarkdown } from "@milkdown/kit/utils";
import { assignTurns } from "../assign";
import { docPosition, markdownRange } from "./assign";
import { replaceDocTr } from "./review";
import { asAssignment, speakerPlugin } from "./speakers";
import { configureTranscript, transcriptSyntax } from "./syntax";

const body = `
**Anna** [00:00:00]
Eins *zwei* drei, 50 % & mehr. #tag

**S\\*ren** [00:00:10]
Du hast ==306 Watt==. [lacht] Ja, ein <!-- prüfen --> bisschen.

**Anna** [00:00:20]
Finale.
`;

async function make(onrename = vi.fn()) {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, body);
      ctx.set(preserveSourceCtx, true);
      configureTranscript(ctx);
    })
    .use(commonmark)
    .use(history)
    .use(transcriptSyntax)
    .use($prose(() => speakerPlugin({ replacing: () => false, onrename })))
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const find = (text: string) => {
    let at = -1;
    view.state.doc.descendants((node, pos) => {
      const i = node.isText ? (node.text ?? "").indexOf(text) : -1;
      if (at < 0 && i >= 0) at = pos + i;
    });
    return at;
  };
  const select = (from: number, to = from) =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  const range = () =>
    editor.action((ctx) =>
      markdownRange(view.state, (doc) => ctx.get(documentSerializerCtx)(doc, markdownSourceKey.getState(view.state))),
    )!;
  const assign = (name: string) => {
    const { body: md, from, to } = range();
    const result = assignTurns(md, from, to, name, 30)!;
    const tr = replaceDocTr(view.state, editor.action((ctx) => ctx.get(parserCtx)(result.body))!)!;
    view.dispatch(closeHistory(asAssignment(tr)));
    return result.body;
  };
  const parse = editor.action((ctx) => ctx.get(parserCtx));
  return { view, find, select, range, assign, parse, onrename, markdown: () => editor.action(getMarkdown()) };
}

describe("assigning in the formatted text (#93)", () => {
  it("finds the selection in the Markdown", async () => {
    const e = await make();
    for (const word of ["zwei", "306", "bisschen", "ren", "Finale"]) {
      e.select(e.find(word), e.find(word) + word.length);
      const { body: md, from, to } = e.range();
      expect(md).toBe(body);
      // Formatting around a word may be in or out; assigning grows to it.
      expect(md.slice(from, to).replace(/^[*=]+|[*=]+$/g, "")).toBe(word);
    }
    e.view.dispatch(e.view.state.tr.setSelection(new AllSelection(e.view.state.doc)));
    expect(e.range()).toMatchObject({ body, to: body.trimEnd().length });
  });

  it("finds the place of an offset in the Markdown", async () => {
    const e = await make();
    for (const word of ["drei", "Watt", "Finale"]) {
      expect(docPosition(body, body.indexOf(word), e.parse)).toBe(e.find(word));
    }
  });

  it("splits like the source view, in one undo step", async () => {
    const e = await make();
    e.select(e.find("Ja, ein"), e.find("bisschen") + 3);
    const expected = e.assign("Anna");
    expect(expected).toContain("**Anna** [00:00:14]\nJa, ein <!-- prüfen --> bisschen. Finale.");
    expect(e.markdown()).toBe(expected);
    undo(e.view.state, e.view.dispatch);
    expect(e.markdown()).toBe(body);
  });

  it("renames nobody when the cursor is in the name, also after undo", async () => {
    const e = await make();
    e.select(e.find("S*ren") + 1);
    expect(e.assign("Anna")).toBe(body.replace("S\\*ren", "Anna"));
    e.select(e.find("Finale"));
    undo(e.view.state, e.view.dispatch);
    e.select(e.find("S*ren") + 1);
    e.assign("Anna");
    undo(e.view.state, e.view.dispatch);
    e.select(e.find("Finale"));
    await Promise.resolve();
    expect(e.markdown()).toBe(body);
    expect(e.onrename).not.toHaveBeenCalled();
  });

  it("still renames by typing in a name", async () => {
    const e = await make();
    e.select(e.find("S*ren") + 5);
    e.view.dispatch(e.view.state.tr.insertText("!"));
    e.select(e.find("Finale"));
    await Promise.resolve();
    expect(e.onrename).toHaveBeenCalledWith("S*ren", "S*ren!");
  });
});
