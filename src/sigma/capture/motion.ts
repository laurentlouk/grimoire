// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a story says about its motion
// ════════════════════════════════════════════════════════════════════════════
//
//  `parameters.designCanvas.motion`: the story animates, and its clip is recorded after the
//  still. Only the mount trigger exists: the clip starts when the story is mounted from zero.

export type MotionSpec = {
  /** Seconds recorded. */
  duration: number
  trigger: 'mount'
}

/** A clip is for review, not a screen recording session. */
export const MAX_MOTION_SECONDS = 8

export type MotionParse = { ok: true; motion: MotionSpec | null } | { ok: false; error: string }

const MOTION_KEYS = ['duration', 'trigger']

const shown = (value: unknown): string => (typeof value === 'number' ? String(value) : (JSON.stringify(value) ?? 'undefined'))

/** Validates what a story wrote as `designCanvas.motion`; a bad value is named, never guessed at. */
export const parseMotion = (raw: unknown): MotionParse => {
  if (raw === undefined) return { ok: true, motion: null }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: `designCanvas.motion must be { duration, trigger? }, got ${shown(raw)}` }
  }
  const { duration, trigger, ...rest } = raw as Record<string, unknown>
  const unknownKey = Object.keys(rest)[0]
  if (unknownKey !== undefined) {
    return { ok: false, error: `designCanvas.motion has an unknown key ${shown(unknownKey)} (known: ${MOTION_KEYS.join(', ')})` }
  }
  if (typeof duration !== 'number' || Number.isNaN(duration)) {
    return { ok: false, error: `designCanvas.motion.duration must be a number of seconds, got ${shown(duration)}` }
  }
  if (!(duration > 0 && duration <= MAX_MOTION_SECONDS)) {
    return { ok: false, error: `designCanvas.motion.duration must be above 0 and at most ${MAX_MOTION_SECONDS} seconds, got ${shown(duration)}` }
  }
  if (trigger !== undefined && trigger !== 'mount') {
    return { ok: false, error: `designCanvas.motion.trigger must be "mount", got ${shown(trigger)}` }
  }
  return { ok: true, motion: { duration, trigger: 'mount' } }
}
