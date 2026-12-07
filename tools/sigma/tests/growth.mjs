// grimoire · a check that a scan's time grows linearly in its input, on a machine of any speed and load.
// A fixed budget ("a million characters in under a second") failed on a loaded machine while the scan
// was linear. How the time grows when the input grows does not depend on the machine: linear work
// takes about 4 times as long on 4 times the input, quadratic work about 16 times.

const timed = (f) => {
  const started = performance.now()
  f()
  return performance.now() - started
}

/**
 * How `run`'s time grows from `small` to `big`, an input `factor` times as large.
 *
 * - The runs alternate small and big, so a burst of load slows both sides.
 * - Each side keeps its fastest run: a run slowed by the load counts only if every one was.
 * - The ratio is the big side's time over the small side's, which is floored at `floorMs`: work too
 *   fast to time well cannot fail the check.
 * - It stops as soon as the ratio is within `limit`, after at most `pairs` pairs.
 *
 * The default `limit` of 8 sits between linear growth (4) and quadratic growth (16) for `factor` 4.
 * Returns the fastest runs (`smallMs`, `bigMs`), their `ratio`, the `pairs` it took, `factor` and `limit`.
 */
export function growth(run, small, big, { factor = 4, limit = 2 * factor, pairs = 5, floorMs = 2 } = {}) {
  run(small) // the first call compiles: never timed
  let smallMs = Infinity
  let bigMs = Infinity
  let ratio = Infinity
  let pair = 0
  while (pair < pairs && ratio > limit) {
    pair += 1
    smallMs = Math.min(smallMs, timed(() => run(small)))
    bigMs = Math.min(bigMs, timed(() => run(big)))
    ratio = bigMs / Math.max(smallMs, floorMs)
  }
  return { smallMs, bigMs, ratio, pairs: pair, factor, limit }
}

/** `growth`'s verdict as a message: what each side took, and the ratio against its limit. */
export const describeGrowth = ({ smallMs, bigMs, ratio, pairs, factor, limit }) =>
  `${smallMs.toFixed(1)} ms, then ${bigMs.toFixed(1)} ms on ${factor} times the input: ${ratio.toFixed(1)} times as long (linear is about ${factor}, quadratic about ${factor * factor}, the limit ${limit}), fastest of ${pairs} pair${pairs === 1 ? '' : 's'}`
