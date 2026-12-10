// design · where the changes canvas lives in a design folder (docs/specs/2026-12-10-sigma-canvas-design.md,
// D5): one name, read by the design folder's own tools (canvas.ts, check.ts) and by video out, which
// writes it (src/reel/changes-canvas.ts).

/** The changes canvas video out writes in a design folder: its own canvas, never part of the folder's. */
export const CHANGES_DIR = 'changes'
