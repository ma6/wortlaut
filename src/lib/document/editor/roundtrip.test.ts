// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, preserveSourceCtx, rootCtx, parserCtx, serializerCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { getMarkdown } from "@milkdown/kit/utils";
import named from "../../export/__snapshots__/named.md?raw";
import unnamed from "../../export/__snapshots__/unnamed.md?raw";
import plain from "../../export/__snapshots__/plain.md?raw";
import aids from "../../export/__snapshots__/aids.md?raw";
import { splitDocument } from "../frontmatter";
import { configureTranscript, transcriptSyntax } from "./syntax";
import { renameSpeakerInDoc } from "./rename";

async function make(markdown: string, preserve: boolean) {
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, markdown);
      ctx.set(preserveSourceCtx, preserve);
      configureTranscript(ctx);
    })
    .use(commonmark)
    .use(transcriptSyntax)
    .create();
}

/** Parse and write the whole body again, without the kept source. */
async function rewrite(markdown: string): Promise<string> {
  const editor = await make("", false);
  return editor.action((ctx) => ctx.get(serializerCtx)(ctx.get(parserCtx)(markdown)));
}

const bodies = {
  named: splitDocument(named).body,
  unnamed: splitDocument(unnamed).body,
  plain: splitDocument(plain).body,
  aids: splitDocument(aids).body,
  special: [
    "",
    "**Søren \\*Kühn\\*** [00:00:03]",
    "Erzähl mal, wie du ==Wunschliste== nutzt. [Pause 6 s] Gut: 50 % & mehr.",
    "",
    "**Łucja Wiśniewska** [01:02:03]",
    "Also #1 ist _wichtig_, 2 > 1, und `code` bleibt.",
    "",
    "**P07** [01:02:04]",
    "Ich arbeite bei [Firma] mit [Person A]. [lacht] Ein [Link](https://example.org) bleibt.",
    "",
    "**P08** [01:02:05]",
    "#onboarding ist [laughs] wichtig, auch #checkout und [unverständlich].",
    "",
    "**P09** [01:02:06]",
    "Also <!-- nochmal reinhören --> das war **wichtig <!-- Begriff klären -->** für uns.",
    "",
  ].join("\n"),
};

describe("transcript round trip", () => {
  for (const [name, body] of Object.entries(bodies)) {
    it(`keeps ${name} byte for byte when nothing changed`, async () => {
      const editor = await make(body, true);
      expect(editor.action(getMarkdown())).toBe(body);
    });

    it(`writes ${name} again without changes to our syntax`, async () => {
      // Leading blank lines belong to the separator after the front matter.
      const content = body.replace(/^\n+/, "");
      expect(await rewrite(content)).toBe(content);
    });
  }
});

describe("editing", () => {
  it("rewrites only the block that changed", async () => {
    const body = bodies.named;
    const editor = await make(body, true);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let pos = -1;
      view.state.doc.descendants((node, p) => {
        if (pos === -1 && node.isText && node.text?.includes("Erzähl")) pos = p;
        return pos === -1;
      });
      view.dispatch(view.state.tr.insertText("Bitte: ", pos));
    });
    const out = editor.action(getMarkdown());
    expect(out).toBe(body.replace("Erzähl", "Bitte: Erzähl"));
  });

  it("renames every turn head of a person in one step", async () => {
    const body = bodies.named;
    const editor = await make(body, true);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = renameSpeakerInDoc(view.state, "Søren Kühn", "Søren K. [Moderation]");
      expect(tr).not.toBeNull();
      view.dispatch(tr!);
    });
    const out = editor.action(getMarkdown());
    expect(out).toBe(body.replaceAll("**Søren Kühn** [", "**Søren K. \\[Moderation]** ["));
    // Mentions in running text stay as they are.
    expect(renameSpeakerInDoc(editor.action((ctx) => ctx.get(editorViewCtx).state), "nobody", "x")).toBeNull();
  });
});

describe("marks (#71)", () => {
  it("shows a known mark differently from a placeholder, in both languages", async () => {
    const editor = await make(bodies.special, true);
    const classes = editor.action((ctx) => {
      const dom = ctx.get(editorViewCtx).dom;
      return [...dom.querySelectorAll('[data-type="note"]')].map((el) => `${el.textContent} ${el.className}`);
    });
    expect(classes).toContain("[lacht] note note--mark");
    expect(classes).toContain("[laughs] note note--mark");
    expect(classes).toContain("[Firma] note");
  });
});

describe("work notes (#72)", () => {
  it("shows a note as one unit with its text", async () => {
    const editor = await make(bodies.special, true);
    const notes = editor.action((ctx) =>
      [...ctx.get(editorViewCtx).dom.querySelectorAll('[data-type="comment"]')].map((el) => el.textContent),
    );
    expect(notes).toEqual(["nochmal reinhören", "Begriff klären"]);
  });
});
