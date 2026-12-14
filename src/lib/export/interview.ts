// Details about the interview that the user enters after transcribing (#9).
// They go into the front matter; empty fields are left out.

export interface Interview {
  /** Study or project, e.g. "Onboarding 2027". */
  study: string;
  /** ID of the participant, e.g. "P07". */
  participant: string;
  /** Name of whoever moderated. */
  moderator: string;
  /** Date of the recording as YYYY-MM-DD, or "". */
  recorded: string;
}

export const EMPTY_INTERVIEW: Interview = { study: "", participant: "", moderator: "", recorded: "" };

/** Local calendar date as YYYY-MM-DD. */
export function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The recording date: from the container metadata if it has one, otherwise
 * the day the file was last changed, otherwise unknown ("").
 */
export function recordingDate(creationTime: string | null, modifiedMs: number | null): string {
  for (const value of [creationTime, modifiedMs]) {
    if (value === null || value === undefined) continue;
    const date = new Date(value);
    // Some cameras write 1970 or 1904 when the clock was never set.
    if (!Number.isNaN(date.getTime()) && date.getFullYear() > 1990) return localDate(date);
  }
  return "";
}

/** A valid YYYY-MM-DD date, as the date input gives it. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && localDate(date) === value;
}
