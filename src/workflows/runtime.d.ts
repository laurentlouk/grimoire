// The Workflow tool's runtime, as a workflow script sees it: the globals its body runs with, typed, so
// a misspelled option, a wrong argument or a missing field is a type error before it is a refused run.
// The script is an async function body: these eight are its parameters (scripts/build-ts.mjs
// WORKFLOW_GLOBALS), never declared again. There is no module, no filesystem and no Node API, so this
// project has no @types/node. Date.now(), Math.random() and an argless `new Date()` throw at run time
// (they would break resume): types cannot forbid them, so the build refuses them (workflowLint).

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** A JSON Schema for a structured result: an object at its root, `required` within `properties`. */
type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required?: readonly string[]; [key: string]: unknown }

interface AgentOptions {
  /** the agent's label in the progress display */
  label?: string
  /** the progress group it belongs to (inside parallel() or pipeline(), rather than the global phase()) */
  phase?: string
  /** a model for this agent only; omitted, it inherits the session's */
  model?: string
  effort?: Effort
  /** a fresh git worktree for this agent: costly, for agents that write in parallel only */
  isolation?: 'worktree'
  /** a custom subagent type, as the Agent tool names them */
  agentType?: string
}

/** The fields the Workflow tool reads from `export const meta = {…}`, a pure literal. */
interface WorkflowMeta {
  name: string
  /** one line, shown in the permission dialog */
  description: string
  whenToUse?: string
  /** one per phase() call, titles matched exactly */
  phases?: ReadonlyArray<{ title: string; detail?: string; model?: string }>
}

/** A subagent's final text, or null when it was skipped or died after retries. */
declare function agent(prompt: string, opts?: AgentOptions & { schema?: undefined }): Promise<string | null>
/** With a schema: the validated object, or null when it was skipped or died after retries. */
declare function agent<T = unknown>(prompt: string, opts: AgentOptions & { schema: JsonSchema }): Promise<T | null>
/** A barrier: every thunk run concurrently; one that throws resolves to null, the call never rejects. */
declare function parallel<T>(thunks: ReadonlyArray<() => Promise<T>>): Promise<Array<T | null>>
/** Each item through every stage, with no barrier between stages; a stage that throws drops its item to null. */
declare function pipeline<I>(items: readonly I[], ...stages: ReadonlyArray<(prev: any, item: I, index: number) => unknown>): Promise<unknown[]>
/** A progress line for the user. */
declare function log(message: string): void
/** Starts a progress group; titles match meta.phases exactly. */
declare function phase(title: string): void
/** The Workflow call's `args`, verbatim: never trusted, always read. */
declare const args: unknown
/** The turn's token target: a hard ceiling once set. */
declare const budget: { readonly total: number | null; spent(): number; remaining(): number }
/** Another workflow, run inline as one step (one level deep); throws on an unknown name, an unreadable path or a syntax error. */
declare function workflow(ref: string | { scriptPath: string }, args?: unknown): Promise<unknown>
