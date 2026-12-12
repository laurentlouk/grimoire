// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · whether two tree hashes are the same tree's
// ════════════════════════════════════════════════════════════════════════════
//
//  A tree hash (writer.ts `treeHashOf`) is the tree's, then, when the tree says what its svg elements
//  draw, `+` and theirs. A tree captured before Sigma recorded an icon's colours and outline has the
//  first part alone: it is the same tree as one that has both, as far as it can say, so a canvas, a
//  baseline or a design drawn then is not drawn again for it.

/** Whether two states' tree hashes are the same tree's; a state with none is the same as no other. */
export function sameTreeHash(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false
  const [[treeA, marksA], [treeB, marksB]] = [a.split('+'), b.split('+')]
  return treeA === treeB && (marksA === undefined || marksB === undefined || marksA === marksB)
}

/** Whether a state's first capture with its svg elements' colours and outline says them: the tree before it did not. */
export const marksFirstRead = (was: string | null, is: string | null): boolean => was !== null && is !== null && sameTreeHash(was, is) && !was.includes('+') && is.includes('+')
