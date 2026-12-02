export const meta = {
  name: 'orchestrate-loop-reconcile',
  description: "A stage of the orchestrate-loop engine, run by it only: writes the reconcile script its index runs, which checks what earlier attempts of a run landed against each run branch and the base. Dispatches no agent.",
} satisfies WorkflowMeta

// ════════════════════════════════════════════════════════════════════════════
//  orchestrate-loop · stage: the RECONCILE script
// ════════════════════════════════════════════════════════════════════════════
//
// The engine (orchestrate-loop.js) runs this with the runtime's workflow({scriptPath}, args) before it
// dispatches anything, and pastes the `block` it returns into its index prompt. It lives apart so the
// engine's build stays under the Workflow tool's 524,288-byte limit (0.51.0 moved it out, ~11 KB): a
// stage shares nothing with the engine but `args` in and its return value out, so everything it reads
// comes in `args` (the repos with their run branches, the checkpoint's landed tasks, the engine's
// constants), and it dispatches no agent. Its build is workflows/dist/reconcile.js, beside the engine's.
// `api` is the contract: an engine and a stage that disagree on it refuse the run (a stale copy of one
// of them), never build a script from mismatched arguments.
//
// RECONCILE: what earlier attempts of this run already landed. The tracker closes an issue only
// when its PR merges, so a relaunch that trusted the tracker re-dispatched every task an earlier
// session had landed. The run's state survives in two places: the checkpoint the skill passes back
// (`known`, from the local journal) and the state marker in the run branch's draft PR (the only copy
// on another machine — the journal is local). One fixed script fetches each run branch, brings a
// local branch that is missing or strictly behind up to origin (never a reset; never in a preview,
// which is READ-ONLY), reads the PRs' markers RAW, and checks every listed task against the branch
// AND the base: a landed task's head is on the run branch and not in the base (an ancestor the run
// branch shares with the base proves nothing landed). The LAST marker of a body is read, one longer
// than MARKER_MAX_CHARS is reported by its length only, and the whole output is budgeted
// (RECONCILE_OUTPUT_BUDGET). The markers stay base64 end to end: the agent
// copies them, the engine checks the copy against the length and `cksum` the script printed, then
// decodes it (parseStateMarker). The script is POSIX sh and runs as it is under bash, zsh and dash:
// every parameter followed by a character zsh would read as a modifier or subscript is braced
// (`"$3:refs"` is `$3` with zsh's `:r` modifier — a fresh clone never fetched its run branch). Every
// repo runs in parallel, each network call has its own limit, and the whole script one deadline, so
// it returns well inside the Bash tool's 120 s.
//
// Its source is TypeScript (src/workflows/stages/reconcile/), merged into that one file by
// scripts/build-ts.mjs: this entry, its contract with the engine (contract.ts), the shell quoting
// (shell.ts), the jq filter (jq.ts) and the script itself (script.ts).
import { readArgs, STAGE_API, type ReconcileResult } from './contract.ts'
import { reconcileBlock } from './script.ts'

export function main(input: unknown): ReconcileResult {
  const read = readArgs(input)
  if ('error' in read) return { api: STAGE_API, error: read.error }
  return { api: STAGE_API, block: reconcileBlock(read.input) }
}
