// The reconcile stage's contract with the engine: what it reads from `args`, and what it returns.
//
// A stage shares nothing with the engine but `args` in and its return value out. `api` is the
// contract's number: an engine and a stage that disagree on it refuse the run (a stale copy of one of
// them), never build a script from mismatched arguments. These types say what the engine sends today
// (orchestrate-loop.js, reconcileStage); once the engine is TypeScript too, both sides import them,
// and a mismatch becomes a type error before it can become a refused run.

export const STAGE_API = 1

export type ReconcileRepo = { name: string; path: string; runBranch: string }

/** A task the checkpoint lists as landed: its head commit, and its first one when it has several. */
export type KnownTask = { repo: string; id: string; headSha: string; firstSha?: string | null }

/** The engine's constants the script is built with (orchestrate-loop.js names them the same). */
export type ReconcileConstants = {
  MARKER_MAX_CHARS: number
  MARKER_TASK_CAP: number
  MARKER_FIRST_LEN: number
  RECONCILE_DEADLINE_SEC: number
  RECONCILE_STEP_SEC: number
  RECONCILE_OUTPUT_BUDGET: number
  CHECKPOINT_TASK_CAP: number
}

/** What the engine passes to workflow({scriptPath}, args). */
export type ReconcileArgs = {
  api: number
  repos: ReconcileRepo[]
  known: KnownTask[]
  afterProbe?: boolean
  /** a preview never moves a branch */
  readOnly?: boolean
  /** the repository the design's delta would be committed in, and its path there: its BRANCH line can say delta-ahead */
  home?: { repo: string; rel: string } | null
  base?: string
  rootCd?: string
  perlGroupTo?: string
  c: ReconcileConstants
}

export type ReconcileResult = { api: number; block: string } | { api: number; error: string }

/** The arguments as the script is built from them: every default applied. A missing constant stays undefined, as it always did. */
export type ReconcileInput = Required<Omit<ReconcileArgs, 'api' | 'c'>> & { c: Partial<ReconcileConstants> }

/**
 * The stage's arguments, read as the engine sends them. Only the engine calls the stage, so the shape
 * is trusted past two checks: the api number, and lists that are lists.
 */
export function readArgs(input: unknown): { input: ReconcileInput } | { error: string } {
  const a = (input && typeof input === 'object' ? input : {}) as Partial<ReconcileArgs>
  if (a.api !== STAGE_API) return { error: `this stage speaks api ${STAGE_API}; the engine asked for api ${a.api}` }
  const { afterProbe = false, readOnly = true, home = null, base = 'origin/main', rootCd = '', perlGroupTo = '' } = a
  return {
    input: {
      known: Array.isArray(a.known) ? a.known : [],
      repos: Array.isArray(a.repos) ? a.repos : [],
      afterProbe,
      readOnly,
      home,
      base,
      rootCd,
      perlGroupTo,
      c: a.c || {},
    },
  }
}
