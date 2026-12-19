// Speaking time when turns change hands (#93, pure, unit-tested).

import { formatTimestamp, parseTimestamp } from "../format";
import type { Moved } from "./assign";

export interface Talk {
  name: string;
  talkTime: string | null;
  talkShare: number | null;
}

/** The times after the moves. Shares need the length of the recording. */
export function moveTalk(people: readonly Talk[], moved: readonly Moved[], duration: number | null): Talk[] {
  return people.map(({ name, talkTime, talkShare }) => {
    const delta = moved.reduce((sum, m) => sum + (m.to === name ? m.seconds : 0) - (m.from === name ? m.seconds : 0), 0);
    if (delta === 0) return { name, talkTime, talkShare };
    const seconds = talkTime === null ? null : parseTimestamp(talkTime);
    const share = talkShare === null || !duration ? talkShare : talkShare + delta / duration;
    return {
      name,
      // Estimated times can exceed what the separation measured.
      talkTime: seconds === null ? talkTime : formatTimestamp(Math.max(0, seconds + delta)),
      talkShare: share === null ? null : Math.round(Math.min(1, Math.max(0, share)) * 100) / 100,
    };
  });
}
