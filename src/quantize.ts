import type { NoteEvent } from "@hum2music/core";
import type { TimedNote } from "./timed-note.ts";

interface GridCandidate {
  name: "straight" | "triplet";
  stepBeats: number;
}

// "straight": sixteenth-note grid, fine enough that quarter/eighth/dotted
// values fall exactly on it. "triplet": eighth-note-triplet grid (three
// equal subdivisions per beat) - added so a melody actually felt in
// triplets/shuffle doesn't get bent onto a grid it was never in. Which one
// applies is chosen per `quantizeToBeats` call by whichever minimizes the
// whole note set's total quantization error (docs/specs/rhythm.md's
// "複数のリズム解釈を比較し...最小になる解釈を選択する"), rather than always
// assuming the sixteenth-note grid.
const GRID_CANDIDATES: GridCandidate[] = [
  { name: "straight", stepBeats: 1 / 4 },
  { name: "triplet", stepBeats: 1 / 3 },
];

/**
 * Converts absolute-time notes to beat-relative notes for a given tempo
 * hypothesis, snapping to the grid (straight or triplet, see
 * `selectGridStep`) that best fits this note set. The pre-quantization
 * timing is preserved in `expression.timingOffsetMs` (PRD §7.3) rather
 * than discarded.
 */
export function quantizeToBeats(notes: TimedNote[], bpm: number): NoteEvent[] {
  const msPerBeat = 60000 / bpm;
  const rawStartBeats = notes.map((note) => note.startMs / msPerBeat);
  const gridStep = selectGridStep(rawStartBeats);

  return notes.map((note) => {
    const rawStartBeat = note.startMs / msPerBeat;
    const startBeat = roundToGrid(rawStartBeat, gridStep);
    const durationBeats = Math.max(gridStep, roundToGrid(note.durationMs / msPerBeat, gridStep));

    return {
      pitch: note.pitch,
      startBeat,
      durationBeats,
      velocity: note.velocity,
      expression: {
        timingOffsetMs: (rawStartBeat - startBeat) * msPerBeat,
      },
    };
  });
}

/**
 * Picks whichever candidate grid minimizes the sum of |raw - rounded| onset
 * error across every note in the set. Ties (including an empty note set)
 * favor the first candidate in `GRID_CANDIDATES` (the straight grid).
 */
function selectGridStep(rawStartBeats: number[]): number {
  let bestStep = GRID_CANDIDATES[0].stepBeats;
  let bestError = Infinity;

  for (const candidate of GRID_CANDIDATES) {
    const error = rawStartBeats.reduce((sum, raw) => sum + Math.abs(raw - roundToGrid(raw, candidate.stepBeats)), 0);
    if (error < bestError) {
      bestError = error;
      bestStep = candidate.stepBeats;
    }
  }

  return bestStep;
}

function roundToGrid(valueInBeats: number, stepBeats: number): number {
  return Math.round(valueInBeats / stepBeats) * stepBeats;
}
