/** The story's pointer tilt, which shared UI borrows: reaching it does not make a page part of the story. */
export const tiltOf = (x: number): number => Math.max(-1, Math.min(1, x))
