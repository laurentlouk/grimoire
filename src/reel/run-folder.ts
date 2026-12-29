// reel · a finished run's folder, read for video out: run.json, the journal's events, landed.jsonl,
// preview.json, result.json, the recap, and the bill from Claude Code's transcripts. Read-only. A
// missing or broken file reads as absent, and the facts step says what is missing.
//
// The bill comes from scripts/economy/runs.mjs, loaded at run time from beside the engine (the
// installed plugin is the whole repository): runBill gives each dispatch its cost and its first and
// last message, and attributeIn maps its label to a task. One source of truth for a run's cost.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export type Json = Record<string, unknown>

/** One journal event, with the chunk it came from (relative to the run folder). */
export type RunEvent = Json & { type: string; seq: number | null; attempt: number; file: string }

/** One landed task's detail record (landed.jsonl). `declared` is null in a journal older than the field; `runBranch`, the branch it landed on, when the record has none. */
export type LandedRecord = { id: string; repo: string | null; title: string | null; status: string | null; files: string[]; declared: string[] | null; runBranch: string | null }

/** One dispatched agent of the run, attributed to its task: what it cost, and its first and last message. */
export type BillDispatch = { label: string | null; kind: string; task: string | null; wfId: string; effective: number; firstAt: string | null; lastAt: string | null }

/** The run's bill from the transcripts: null in RunFolder when none was found, with the reason beside it. */
export type RunCost = { effective: number; workflows: string[]; dispatches: BillDispatch[] }

export type RunFolder = {
  runDir: string
  runId: string
  run: Json | null
  events: RunEvent[]
  landed: LandedRecord[] | null // null: no landed.jsonl
  preview: Json | null
  result: Json | null
  recap: Json | null
  recapFile: string | null // as shown in the facts: relative to the root when it is under it
  bill: RunCost | null
  billWhy: string | null // why there is no bill
}

/** What the run folder's own files are called, as the facts name them. */
export const RUN_FILES = { run: 'run.json', landed: 'landed.jsonl', preview: 'preview.json', result: 'result.json' } as const

const isJsonObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const wholeOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A JSON object from a file, or null when it is missing, unreadable or not an object. */
export function readJsonObject(file: string): Json | null {
  try {
    const v: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isJsonObject(v) ? v : null
  } catch {
    return null
  }
}

/** A run folder holds run.json or an events/ folder. */
export function isRunFolder(dir: string): boolean {
  try {
    return existsSync(join(dir, RUN_FILES.run)) || statSync(join(dir, 'events')).isDirectory()
  } catch {
    return false
  }
}

/**
 * The journal's events, from every chunk under events/ (sorted by name, as the writer names them),
 * each with the chunk it came from. A resent chunk repeats events: the first one seen wins, keyed by
 * session and sequence. Sorted by session, then sequence. A line that does not parse is skipped.
 */
export function readRunEvents(runDir: string): RunEvent[] {
  const dir = join(runDir, 'events')
  let names: string[] = []
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort()
  } catch {
    return []
  }
  const seen = new Set<string>()
  const out: RunEvent[] = []
  for (const name of names) {
    let body = ''
    try {
      body = readFileSync(join(dir, name), 'utf8')
    } catch {
      continue
    }
    for (const line of body.split('\n')) {
      if (!line.trim()) continue
      let e: unknown
      try {
        e = JSON.parse(line)
      } catch {
        continue
      }
      if (!isJsonObject(e) || typeof e.type !== 'string') continue
      const seq = wholeOrNull(e.seq)
      const attempt = wholeOrNull(e.attempt) ?? 1
      if (seq !== null) {
        const key = `${attempt}:${seq}`
        if (seen.has(key)) continue
        seen.add(key)
      }
      out.push({ ...e, type: e.type, seq, attempt, file: `events/${name}` })
    }
  }
  return out.sort((a, b) => a.attempt - b.attempt || (a.seq ?? Infinity) - (b.seq ?? Infinity))
}

const stringsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [])

/** landed.jsonl's records, one per task (a retried flush may append one twice: the last wins), or null when there is no file. */
export function readLanded(runDir: string): LandedRecord[] | null {
  let body: string
  try {
    body = readFileSync(join(runDir, RUN_FILES.landed), 'utf8')
  } catch {
    return null
  }
  const byId = new Map<string, LandedRecord>()
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    let d: unknown
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    if (!isJsonObject(d) || typeof d.id !== 'string') continue
    byId.delete(d.id)
    byId.set(d.id, {
      id: d.id,
      repo: typeof d.repo === 'string' ? d.repo : null,
      title: typeof d.title === 'string' && d.title.trim() ? d.title : null,
      status: typeof d.status === 'string' ? d.status : null,
      files: stringsOf(d.files),
      declared: Array.isArray(d.declared) ? stringsOf(d.declared) : null,
      runBranch: typeof d.runBranch === 'string' && d.runBranch.trim() ? d.runBranch.trim() : null,
    })
  }
  return [...byId.values()]
}

/** What video out uses of scripts/economy/runs.mjs. */
type Economy = {
  runBill: (runId: string, opts: { roots: string[] }) => { workflows: string[]; dispatches: { label: string | null; wfId: string; effective: number; firstAt?: string | null; lastAt?: string | null }[]; total: { effective: number } }
  rootsOf: (root: string) => string[]
  labelContext: (events: readonly Json[]) => unknown
  attributeIn: (label: string | null, ctx: unknown) => { kind: string; task: string | null }
}

/** scripts/economy/runs.mjs, beside the engine: the installed plugin is the whole repository. */
export const ECONOMY_SCRIPT = fileURLToPath(new URL('../../scripts/economy/runs.mjs', import.meta.url))

/** The run's workspace, when its folder sits at <workspace>/.grimoire/runs/<runId>: where its sessions may have been launched. */
const workspaceOf = (runDir: string): string | null => {
  const runs = dirname(runDir)
  return basename(runs) === 'runs' && basename(dirname(runs)) === '.grimoire' ? dirname(dirname(runs)) : null
}

/**
 * The run's bill: every dispatch of every session of it, from the transcripts under the Claude
 * config dir (CLAUDE_CONFIG_DIR, else ~/.claude), found from the root's project dirs and its git
 * worktrees', and the run's workspace's. Null, with the reason, when none is found or the script throws.
 */
export async function readRunCost(runId: string, events: readonly RunEvent[], { root, runDir, script = ECONOMY_SCRIPT }: { root: string; runDir: string; script?: string }): Promise<{ bill: RunCost | null; why: string | null }> {
  if (!existsSync(script)) return { bill: null, why: `the cost script is missing beside the engine (${script})` }
  let economy: Economy
  try {
    economy = (await import(pathToFileURL(script).href)) as Economy
  } catch (error) {
    return { bill: null, why: `the cost script did not load: ${(error as Error).message}` }
  }
  // a throw while reading the transcripts is a gap the facts name, never a failed call
  try {
    const ws = workspaceOf(runDir)
    const roots = [...new Set([...economy.rootsOf(root), ...(ws ? economy.rootsOf(ws) : [])])]
    const raw = economy.runBill(runId, { roots })
    if (raw.workflows.length === 0) return { bill: null, why: 'no transcript of this run was found under the Claude config dir' }
    const ctx = economy.labelContext(events)
    const dispatches = raw.dispatches.map((d) => {
      const a = economy.attributeIn(d.label, ctx)
      return { label: d.label, kind: a.kind, task: a.task, wfId: d.wfId, effective: d.effective, firstAt: d.firstAt ?? null, lastAt: d.lastAt ?? null }
    })
    return { bill: { effective: raw.total.effective, workflows: raw.workflows, dispatches }, why: null }
  } catch (error) {
    return { bill: null, why: `the transcripts could not be read: ${(error as Error).message}` }
  }
}

/** scripts/done.mjs, beside the engine: what says that a factory's feature is done. */
export const DONE_SCRIPT = fileURLToPath(new URL('../../scripts/done.mjs', import.meta.url))

/** Why a factory's run is not done yet (its last `done.mjs check`), or null: done, or no factory's run. */
export async function notDone(runDir: string, root: string, script: string = DONE_SCRIPT): Promise<string | null> {
  const done = (await import(pathToFileURL(script).href)) as { factoryRun: (runDir: string, root: string) => boolean; videoVerdict: (runDir: string, root: string) => { ok: boolean; why: string | null } }
  if (!done.factoryRun(runDir, root)) return null
  const { ok, why } = done.videoVerdict(runDir, root)
  return ok ? null : (why ?? 'its check gave no reason')
}

const realOr = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

/** A path as the facts show it: relative to the root when it is under it, else as it is. */
export const shownPath = (file: string, root: string): string => {
  const f = realOr(resolve(file))
  const r = realOr(resolve(root))
  return f.startsWith(`${r}/`) ? f.slice(r.length + 1) : f
}

/** A run's id: run.json's, else its folder's name; letters, digits, dot, dash and underscore only, so it can name a folder. */
export function runIdOf(runDir: string, run: Json | null): string | null {
  const id = run && typeof run.runId === 'string' && run.runId.trim() ? run.runId.trim() : basename(resolve(runDir))
  return /^[A-Za-z0-9._-]+$/.test(id) && !/^\.+$/.test(id) ? id : null
}

/**
 * Reads a run's folder. `recap`: the recap's file, else `<root>/.grimoire/changes/<runId>/recap.json`
 * when it exists. Throws only on a folder that is no run, or a run id that cannot name a folder.
 */
export async function readRunFolder(runDirArg: string, { root, recap }: { root: string; recap?: string | null }): Promise<RunFolder> {
  const runDir = resolve(runDirArg)
  if (!isRunFolder(runDir)) throw new Error(`${runDirArg} is not a run folder: it holds no run.json and no events/`)
  const run = readJsonObject(join(runDir, RUN_FILES.run))
  const runId = runIdOf(runDir, run)
  if (!runId) throw new Error(`${runDirArg}: its run id cannot name a folder (letters, digits, . _ - only)`)
  const events = readRunEvents(runDir)
  const recapPath = recap ? resolve(recap) : join(root, '.grimoire', 'changes', runId, 'recap.json')
  const recapJson = existsSync(recapPath) ? readJsonObject(recapPath) : null
  const cost = await readRunCost(runId, events, { root, runDir })
  return {
    runDir,
    runId,
    run,
    events,
    landed: readLanded(runDir),
    preview: readJsonObject(join(runDir, RUN_FILES.preview)),
    result: readJsonObject(join(runDir, RUN_FILES.result)),
    recap: recapJson,
    recapFile: recapJson ? shownPath(recapPath, root) : null,
    bill: cost.bill,
    billWhy: cost.why,
  }
}
