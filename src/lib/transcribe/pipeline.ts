// Transcription and speaker separation of one prepared recording, shared by
// the single import and the batch (#16). Speaker separation runs at the same
// time on the CPU; cancelling either drops the result.

import { invoke } from "@tauri-apps/api/core";
import type { Diarization, Merged, Options, Transcript } from "./types";
import { toTranscribeError } from "./text";

export interface PipelineRequest {
  wavPath: string;
  /** Resolved after speaker separation has started (e.g. after language detection). */
  options: () => Promise<Options>;
  /** Number of people; null means unknown. */
  speakers: number | null;
  separate: boolean;
  /** Speaker separation finished. */
  onSpeakersDone?: () => void;
  /** Whisper finished; speaker separation may still run. */
  onTranscribed?: () => void;
}

export interface PipelineResult {
  transcript: Transcript;
  merged: Merged;
  /** Speaker separation was wanted but failed. */
  speakersFailed: boolean;
}

/** Throws the transcribe error, `{ code: "cancelled" }` when cancelled. */
export async function transcribeAndSeparate(request: PipelineRequest): Promise<PipelineResult> {
  const diarizing: Promise<Diarization | "failed" | "cancelled" | null> = request.separate
    ? invoke<Diarization>("diarize", { wavPath: request.wavPath, speakers: request.speakers })
        .then((d) => {
          request.onSpeakersDone?.();
          return d;
        })
        .catch((error: unknown) =>
          toTranscribeError(error).code === "cancelled" ? ("cancelled" as const) : ("failed" as const),
        )
    : Promise.resolve(null);

  try {
    const options = await request.options();
    const transcript = await invoke<Transcript>("transcribe", { wavPath: request.wavPath, options });
    request.onTranscribed?.();
    const diarization = await diarizing;
    // Cancelled while waiting for the speakers: the transcript is dropped too.
    if (diarization === "cancelled") throw { code: "cancelled" };
    const merged = await invoke<Merged>("merge_transcript", {
      transcript,
      diarization: diarization === "failed" ? null : diarization,
    });
    return { transcript, merged, speakersFailed: diarization === "failed" };
  } catch (error) {
    void invoke("cancel_diarization");
    throw error;
  }
}
