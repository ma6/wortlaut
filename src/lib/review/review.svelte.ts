// The review of uncertain words in the open transcript (#58). It finds all
// places itself, shows the first one and moves on after every decision, so
// nobody has to search. The text view (formatted or source) does the edits.

import { countInMarkdown, replaceInMarkdown } from "../transcribe/replace";
import { groupSpans, nextAfter, spanKey, type ReviewSpan, type SpanGroup } from "./review";

/** What the formatted and the source view offer for the review. */
export interface ReviewTarget {
  reviewSpans(duration: number | null): ReviewSpan[];
  /** Scrolls to the place and marks it as current; null clears the mark. */
  showSpan(span: ReviewSpan | null): void;
  /** Removes the mark, keeps the words. One undo step. */
  acceptSpan(span: ReviewSpan): void;
  /** Replaces the words, without mark. One undo step. */
  replaceSpan(span: ReviewSpan, text: string): void;
  /** The body as Markdown. */
  current(): string | null;
  /** Sets a changed body as one edit (one undo step). */
  replaceBody(markdown: string): void;
}

export type ReviewAction = "toggle" | "next" | "previous" | "accept" | "listen";

export class Review {
  active = $state(false);
  spans = $state<ReviewSpan[]>([]);
  /** The place shown; null after the last one. */
  index = $state<number | null>(null);
  /** Places when the review started, for "34 of 41 left". */
  total = $state(0);

  readonly groups: SpanGroup[] = $derived(groupSpans(this.spans));
  readonly current: ReviewSpan | null = $derived(this.index === null ? null : (this.spans[this.index] ?? null));

  private target: ReviewTarget | null = null;
  private duration: number | null = null;

  constructor(private readonly onshow: (span: ReviewSpan) => void = () => {}) {}

  /** Collects all places and shows the first. False when there are none. */
  start(target: ReviewTarget, duration: number | null): boolean {
    this.target = target;
    this.duration = duration;
    this.spans = target.reviewSpans(duration);
    this.total = this.spans.length;
    if (this.total === 0) return false;
    this.active = true;
    this.show(0);
    return true;
  }

  stop(): void {
    this.target?.showSpan(null);
    this.active = false;
    this.index = null;
  }

  /** The view changed (formatted ↔ source): continue there. */
  retarget(target: ReviewTarget): void {
    this.target = target;
    if (!this.active) return;
    this.refresh();
    if (this.index !== null) this.show(this.index);
  }

  /** The text changed: collect again, keep the position. */
  refresh(): void {
    if (!this.active || !this.target) return;
    this.spans = this.target.reviewSpans(this.duration);
    this.total = Math.max(this.total, this.spans.length);
    if (this.index !== null && this.index >= this.spans.length) this.index = null;
  }

  show(index: number): void {
    const span = this.spans[index];
    if (!span) return;
    this.index = index;
    this.target?.showSpan(span);
    this.onshow(span);
  }

  next(): void {
    if (this.spans.length === 0) return;
    this.show(this.index === null ? 0 : Math.min(this.index + 1, this.spans.length - 1));
  }

  previous(): void {
    if (this.spans.length === 0) return;
    this.show(this.index === null ? this.spans.length - 1 : Math.max(this.index - 1, 0));
  }

  /** The word is right: the mark goes, on to the next place. */
  accept(): void {
    this.decide((span) => this.target?.acceptSpan(span));
  }

  /** The word becomes `text`, on to the next place. */
  correct(text: string): void {
    this.decide((span) => this.target?.replaceSpan(span, text.trim()));
  }

  /** How often the words of the current place stand in the text (#59). */
  countSame(): number {
    const body = this.target?.current();
    return body && this.current ? countInMarkdown(body, this.current.text) : 0;
  }

  /**
   * The words of the current place become `text` everywhere in the text,
   * as one undo step; on to the next place that is left (#59).
   */
  correctAll(text: string): number {
    const at = this.index;
    const span = this.current;
    const body = this.target?.current();
    if (at === null || !span || !body || !this.target) return 0;
    const { body: next, count } = replaceInMarkdown(body, span.text, text.trim());
    if (count === 0) {
      this.correct(text);
      return 1;
    }
    const key = spanKey(span.text);
    const before = this.spans.slice(0, at).filter((s) => spanKey(s.text) === key).length;
    this.target.replaceBody(next);
    this.spans = this.target.reviewSpans(this.duration);
    this.moveOn(at - before, false);
    return count;
  }

  /** Leaves the place as it is, on to the next one. */
  skip(): void {
    if (this.index === null) return;
    this.moveOn(this.index, true);
  }

  private decide(edit: (span: ReviewSpan) => void): void {
    const at = this.index;
    const span = this.current;
    if (at === null || !span || !this.target) return;
    edit(span);
    this.spans = this.target.reviewSpans(this.duration);
    this.moveOn(at, false);
  }

  private moveOn(at: number, stayed: boolean): void {
    const next = nextAfter(this.spans.length, at, stayed);
    if (next === null) {
      this.index = null;
      this.target?.showSpan(null);
    } else {
      this.show(next);
    }
  }
}
