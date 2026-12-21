// Shared exercise demonstration frames are intentionally NOT distributed.
//
// The upstream snapshot vendored frames from free-exercise-db under
// public/exercise-media/free-exercise-db. The source project distinguishes the
// exercise dataset from images whose ownership is unresolved
// (https://github.com/yuhonas/free-exercise-db/issues/13), so Repnotch blocks
// those frames from releases, screenshots, demos and runtime downloads. The
// removed files and their digests are listed in data/exercise-media.json.
//
// The viewer keeps a neutral equipment glyph and original setup notes instead,
// and device-local photos remain available for each user's own machine.

export interface ExerciseMedia {
  datasetId: string;
  frames: [string, string];
  approximate: boolean;
  source: {
    name: string;
    url: string;
    license: string;
  };
}

export function getExerciseMedia(_name: string): ExerciseMedia | null {
  return null;
}

export function exerciseMediaCoverage(names: readonly string[]): {
  covered: string[];
  missing: string[];
} {
  return { covered: [], missing: [...names] };
}
