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
  // Only the position *within* a beat (not which beat it's in) is relevant to how well a grid
  // fits, since both candidate steps divide a beat evenly - using the fractional part keeps the
  // score from drifting with a note's absolute position in a long song (floating-point rounding
  // of a non-terminating fraction like 1/3 accumulates slightly with magnitude otherwise).
  const rawBeatFractions = notes.flatMap((note) => [fractionalBeat(note.startMs / msPerBeat), fractionalBeat(note.durationMs / msPerBeat)]);
  const gridStep = selectGridStep(rawBeatFractions);

  // Notes are assumed to already be in chronological order (one melody line). Quantizing a
  // note's duration can round it up past where the next note begins even though the raw notes
  // didn't overlap - cap against the next note's own quantized onset to avoid introducing that
  // overlap, but only when the *raw* notes were actually non-overlapping to begin with; a note
  // that's deliberately sustained past its neighbor's onset in the source data keeps its length.
  const quantizedStartBeats = notes.map((note) => roundToGrid(note.startMs / msPerBeat, gridStep));

  return notes.map((note, index) => {
    const rawStartBeat = note.startMs / msPerBeat;
    const rawEndBeat = rawStartBeat + note.durationMs / msPerBeat;
    const startBeat = quantizedStartBeats[index];
    const nextNote = notes[index + 1];
    const nextStartBeat = quantizedStartBeats[index + 1];

    let durationBeats = Math.max(gridStep, roundToGrid(note.durationMs / msPerBeat, gridStep));
    const rawNotesDontOverlap = nextNote !== undefined && rawEndBeat <= nextNote.startMs / msPerBeat;
    const gapToNextBeat = nextStartBeat === undefined ? undefined : nextStartBeat - startBeat;
    // Only cap when there's an actual gap to fit into - two distinct notes that happen to
    // quantize to the same onset still need a positive duration each, so leave the enforced
    // minimum above in place rather than erasing the earlier note down to zero.
    if (rawNotesDontOverlap && gapToNextBeat !== undefined && gapToNextBeat > 0) {
      durationBeats = Math.min(durationBeats, gapToNextBeat);
    }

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

function fractionalBeat(valueInBeats: number): number {
  return ((valueInBeats % 1) + 1) % 1;
}

/**
 * Picks whichever candidate grid minimizes the total quantization error
 * across every onset and duration in the set (docs/specs/rhythm.md asks for
 * both: a note can sit on-grid at its start yet have an off-grid length,
 * e.g. a triplet-length note starting on a beat). Each value's error is
 * measured as a fraction of that candidate's own step size (0 = exactly on
 * the grid, 0.5 = exactly halfway between grid points) rather than a raw
 * beat difference, so a handful of long notes can't outweigh many short
 * ones just because their raw rounding distance happens to be larger in
 * absolute beats. Ties (including an empty input) favor the first
 * candidate in `GRID_CANDIDATES` (the straight grid).
 */
function selectGridStep(rawBeatValues: number[]): number {
  let bestStep = GRID_CANDIDATES[0].stepBeats;
  let bestError = Infinity;

  for (const candidate of GRID_CANDIDATES) {
    const error = rawBeatValues.reduce((sum, value) => sum + normalizedGridError(value, candidate.stepBeats), 0);
    if (error < bestError) {
      bestError = error;
      bestStep = candidate.stepBeats;
    }
  }

  return bestStep;
}

function normalizedGridError(valueInBeats: number, stepBeats: number): number {
  return Math.abs(valueInBeats - roundToGrid(valueInBeats, stepBeats)) / stepBeats;
}

function roundToGrid(valueInBeats: number, stepBeats: number): number {
  return Math.round(valueInBeats / stepBeats) * stepBeats;
}
