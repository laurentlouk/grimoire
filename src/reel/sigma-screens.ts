// reel · video out's screens, from Sigma (spec D12, video out's half; D13 of the seeing-a-change spec;
// D5 of the sigma-canvas spec): `reel facts out --sigma <hub> --design <folder>`.
//
// For each app of the hub's sigma block, on the run branch's checkout:
//   1. the app's repository is checked: on the run branch landed.jsonl names, with no uncommitted
//      change to a tracked file;
//   2. `sigma states --since <base> --preview` says which states show the run's changes first: a
//      preview, capped, on one platform. The base is the recap's, as `change-review.mjs recap --base
//      <baseBranch>` recorded it;
//   3. when some do, the engine waits on the machine (REEL_WAIT_LOCKS), then takes Sigma's gate lock
//      as Sigma's own gate does (one gate at a time on a machine: /tmp/grimoire-sigma-gate.lock, or
//      SIGMA_GATE_LOCK_DIR). It runs `sigma recapture --since <base> --preview`, and lets the lock go
//      at the end. A preview takes minutes where a whole recapture of a shared component takes hours.
//      The recapture draws the app's canvas again from the run's trees;
//   4. the record, <capture>/recaptures/latest.json, says which states changed (their tree hash), in
//      the preview's order. The states the design names (the recap's design.states: designed beside
//      built, spec 2026-12-09 D9) are named to both calls with --states, so the preview captures
//      them too. Each changed screen is shown on the changes canvas (changes-canvas.ts):
//      main's frame from git, the branch's from the hub, what changed outlined. The recapture leaves
//      a changed frame "to draw", with its brief: `sigma to-draw` names it, and it is printed
//      (`reel: to draw:`) for the session's model pass, with the artboard the frame is in. The canvas goes into the feature's design
//      folder under changes/. Each screen whose frame a model drew is a side-by-side scene, its
//      frames drawn from those artboards while the video renders, then deleted: no picture is kept.
//      A React Native story's motion clip plays after it. A frame still to draw is a row. What the
//      preview reached and did not capture is one row: the gate captures it before merge;
//   5. what the recapture found is kept beside the reel (sigma-pass.json), with the hub's HEAD and
//      the commit main was read at (`--drawn` reads it there again, whatever a fetch moved). Once
//      the model pass drew the frames, `--drawn` writes the changes canvas and the chapter again from
//      it and from the frames as drawn, and captures nothing: a second recapture would find no tree
//      changed. A hub whose HEAD moved since, or a recapture run since, is refused.
// The apps' canvases are in the design folder the sigma block names, resolved from the hub as Sigma
// resolves it; one outside the hub is refused, since main's is read from the hub's git.
// The clips are copied beside the reel, under screens/. Sigma runs through its CLI (tools/sigma/sigma.mjs,
// or REEL_SIGMA), its files are read, never its code. Each call leads its own process group, held
// (held.ts) with the gate lock while this process owns it: a SIGINT or SIGTERM kills the group and
// removes the lock. With no hub, no design folder, no sigma block, an app of kind none, or a step
// that cannot run, the chapter says why. Nothing is guessed.
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RUN_FILES, readJsonObject, shownPath } from './run-folder.ts'
import type { Json, RunFolder } from './run-folder.ts'
import { dropPath, holdChild, holdPath, stopping } from './held.ts'
import { STILLS_PAN_RATIO } from './scenes.ts'
import { CHANGES_DIR } from '../design/changes-dir.ts'
import { changesCanvas, cvFromGit, cvMainOf, cvRecover, cvFromTree, cvSyncedOf, cvWaits, cvWriteFolder } from './changes-canvas.ts'
import type { CvAppInput, CvMain, CvPick } from './changes-canvas.ts'
import type { Scene } from './types.ts'

/**
 * A changed screen as video out shows it: its artboards on the changes canvas, from the reel's folder
 * (before is null when main's canvas has none), the element paths outlined in the after, whether it
 * is a new state (the board held none before), its clip beside the reel (screens/<hash>.mp4), whether
 * it is a full-length page, and the scene that shows it (null: past SIGMA_SHOTS, a row).
 */
export type SigmaShot = { app: string; platform: string; state: string; title: string; before: string | null; noBefore: string | null; after: string; outlined: string[]; isNew: boolean; clip: string | null; tall: boolean; scene: string | null }

/** One fact of the screens chapter, before facts out gives it its group and its id. */
export type SigmaItem = { kind: string; text: string; cause: string | null; detail: string | null; missing: string | null; from: string | null; screen?: SigmaShot }

/** Sigma's CLI, beside the engine: the installed plugin is the whole repository. REEL_SIGMA names another (a test's fake). */
export const SIGMA_CLI = fileURLToPath(new URL('../sigma/sigma.mjs', import.meta.url))
/** The reader of grimoire.config.json as every checkout sees it, as Sigma reads the hub's. */
const SIGMA_CONFIG_SCRIPT = fileURLToPath(new URL('../../scripts/project-config.mjs', import.meta.url))
/** The changed states shown as scenes, at most; the others are rows, and all of them cards. */
export const SIGMA_SHOTS = 6
/** Seconds a stills scene lasts at least when a picture is a full-length page: time for it to pan. */
const SIGMA_PAN_HOLD = 6
const SIGMA_GATE_DIR = '/tmp/grimoire-sigma-gate.lock'
/** An ownerless lock older than this was left by a taker that died before it wrote its owner (as Sigma reads it). */
const SIGMA_OWNERLESS_MS = 30_000
const SIGMA_POLL_MS = 2000
const SIGMA_HASH = /^[0-9a-f]{8,64}$/
export const SIGMA_NO_HUB = 'no Sigma hub was given: facts out reads the screens with --sigma <hub>'
export const SIGMA_KIND_NONE = 'its kind is none: Sigma captures React Native, Next and Vite apps only'
const SIGMA_NO_BASE = "the run's base is not recorded: run the recap (change-review.mjs recap --base <baseBranch>) first"
const SIGMA_BUSY = 'the machine stayed busy: a lock REEL_WAIT_LOCKS names was still held, so nothing was captured again'
export const SIGMA_NO_DESIGN = "no design folder was given: facts out writes the changes canvas into the feature's, with --design <folder>"
/** Where the hub's apps' canvases live when the sigma block names no folder (sigma's DEFAULT_DESIGN). */
const SIGMA_DESIGN_DEFAULT = 'sigma/design'
/** What the recapture found, kept beside the reel for `--drawn`. */
export const SIGMA_PASS_FILE = 'sigma-pass.json'
export const SIGMA_NO_PASS = 'no facts out with --sigma and --design recorded what its recapture found here: run it without --drawn first'

export const sigmaObject = (v: unknown): Json | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : null)
export const sigmaString = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
export const sigmaStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [])
const sigmaCount = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`
/** The states the preview row names, at most; the others are counted. */
const SIGMA_LEFT_NAMED = 6

/** What a preview recapture reached and did not capture, from its record's `left` and `stale`: each `<id> (<platform>)`, once, in that order. */
export function sigmaLeftOf(record: Json): string[] {
  const out: string[] = []
  for (const raw of [...(Array.isArray(record.left) ? record.left : []), ...(Array.isArray(record.stale) ? record.stale : [])]) {
    const s = sigmaObject(raw)
    const id = sigmaString(s?.id)
    if (id === null) continue
    for (const platform of sigmaStrings(s?.platforms)) if (!out.includes(`${id} (${platform})`)) out.push(`${id} (${platform})`)
  }
  return out
}
const sigmaLastLine = (text: string): string => text.split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? ''
const sigmaReal = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return resolve(p)
  }
}

/** A path's real form: its deepest folder that exists, resolved through links, then the rest as given. */
const sigmaRealish = (p: string): string => {
  const rest: string[] = []
  for (let at = resolve(p); ; ) {
    try {
      return join(realpathSync(at), ...rest)
    } catch {
      const up = dirname(at)
      if (up === at) return resolve(p)
      rest.unshift(basename(at))
      at = up
    }
  }
}

/**
 * The design folder the sigma block names, from the hub, with `/` (empty: the hub itself), resolved
 * as Sigma resolves it (src/sigma/hub.ts: `path.resolve(hub, design)`): with `./`, through `..`, or
 * absolute. Null when it is outside the hub.
 */
export function sigmaDesignRel(hub: string, design: string): string | null {
  const rel = relative(sigmaReal(hub), sigmaRealish(resolve(hub, design)))
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

/** The screens chapter when no hub was given. */
export const sigmaNotGiven = (): SigmaItem[] => [{ kind: 'not-read', text: 'No before and after', cause: null, detail: null, missing: SIGMA_NO_HUB, from: null }]

/**
 * The states the recap's design names for `app` (its `design.states`, as design.mjs pair lists them):
 * what `--states` passes, so the preview captures each one. Each id once, in the recap's order; an id
 * that would read as a flag (a leading `-`) or split the list (a `,`) is left out. Empty when the recap
 * has no design, or its design names no state of `app`.
 */
export function sigmaDesignedStates(recap: Json | null, app: string): string[] {
  const design = sigmaObject(recap?.design)
  const states = Array.isArray(design?.states) ? design.states : []
  const ids = states.map(sigmaObject).filter((s) => s !== null && s.app === app).flatMap((s) => sigmaStrings(s?.ids))
  return [...new Set(ids)].filter((id) => !id.startsWith('-') && !id.includes(','))
}

/** The run's base, as the recap recorded it: a ref, or the commit of "<ref> @ <sha>". Null when there is none, or it is no ref. */
export function sigmaBaseOf(recap: Json | null): string | null {
  const raw = sigmaString(recap?.base)
  if (raw === null || raw.startsWith('-')) return null
  const at = /^\S+ @ ([0-9a-f]{7,40})$/.exec(raw)
  return at ? at[1]! : /\s/.test(raw) ? null : raw
}

// ── the hub: its sigma block, every path absolute, as Sigma reads it (src/sigma/hub.ts) ──

export type SigmaApp = { name: string; kind: string; repo: string; root: string; captureDir: string }

/** The block's apps, or why the block is not valid. A capture lands in its capture config's `outDir`, else `<out>/<name>`. */
export function sigmaAppsOf(hub: string, config: Json, block: Json): { apps: SigmaApp[]; repos: Map<string, string> } | string {
  const repos = new Map<string, string>()
  for (const entry of Array.isArray(config.repos) ? config.repos : []) {
    const repo = sigmaObject(entry)
    if (repo && typeof repo.name === 'string' && typeof repo.path === 'string') repos.set(repo.name, repo.path)
  }
  const out = resolve(hub, typeof block.out === 'string' ? block.out : 'sigma/captures')
  if (!Array.isArray(block.apps) || block.apps.length === 0) return 'it lists no app'
  const apps: SigmaApp[] = []
  for (const [index, value] of block.apps.entries()) {
    const entry = sigmaObject(value) ?? {}
    const { name, repo, kind, build, capture } = entry
    if (typeof name !== 'string' || typeof repo !== 'string' || typeof kind !== 'string' || typeof build !== 'string') return `apps[${index}] needs a name, repo, kind and build`
    const outDir = typeof capture === 'string' ? sigmaString(readJsonObject(resolve(hub, capture))?.outDir) : null
    apps.push({ name, kind, repo, root: repo === '.' ? hub : resolve(hub, repos.get(repo) ?? repo), captureDir: outDir === null ? join(out, name) : resolve(hub, outDir) })
  }
  return { apps, repos }
}

/** The run's name for an app's repository: its `repo`, or for the hub itself (`.`) the repos entry at the hub. */
function sigmaRunRepoOf(app: SigmaApp, hub: string, repos: Map<string, string>): string | null {
  if (app.repo !== '.') return app.repo
  for (const [name, path] of repos) if (sigmaReal(resolve(hub, path)) === sigmaReal(hub)) return name
  return null
}

const sigmaGit = (cwd: string, args: string[]): string | null => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

/** Why the app's checkout is not the run branch's, or null when it is: HEAD at the branch's commit, no tracked file changed. */
function sigmaCheckoutWhy(root: string, branch: string): string | null {
  if (sigmaGit(root, ['rev-parse', '--show-toplevel']) === null) return `${root} is no git checkout: the run branch ${branch} cannot be read there`
  const tip = sigmaGit(root, ['rev-parse', '--verify', '-q', `${branch}^{commit}`])
  if (tip === null) return `the run branch ${branch} is not in ${root}: fetch it and check it out there, then run facts out again`
  const head = sigmaGit(root, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'])
  if (head !== tip) return `${root} is on ${sigmaGit(root, ['branch', '--show-current']) || head?.slice(0, 12) || 'no commit'}, not the run branch ${branch}: check the run branch out there, then run facts out again`
  if (sigmaGit(root, ['status', '--porcelain', '--untracked-files=no'])) return `${root} has uncommitted changes: the screens would show more than the run; commit them or set them aside, then run facts out again`
  return null
}

// ── Sigma's CLI ──

type SigmaRun = { code: number | null; stdout: string; stderr: string }

/**
 * Runs Sigma's CLI with Node, never through a shell. It leads its own process group, held until it
 * exits: a signal kills the group, the capture under it included. Once a signal stops the run, it
 * never resolves, so nothing is written after. `log`: each line it writes to stderr, as it goes.
 */
export function sigmaCall(cli: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, log?: (line: string) => void): Promise<SigmaRun> {
  return new Promise((done) => {
    let stdout = ''
    let stderr = ''
    let pending = ''
    let settled = false
    const settle = (r: SigmaRun) => {
      if (settled || stopping() !== null) return
      settled = true
      if (log && pending.trim()) log(pending)
      done(r)
    }
    const child = spawn(process.execPath, [cli, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    holdChild(child, true)
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()))
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString()
      if (!log) return
      const lines = (pending + d.toString()).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) if (line.trim()) log(line)
    })
    child.on('error', (error) => settle({ code: null, stdout, stderr: error.message }))
    child.on('close', (code) => settle({ code, stdout, stderr }))
  })
}

/** What a failed call printed last: its stdout's last line, else its stderr's. */
export const sigmaSaid = (r: SigmaRun): string => sigmaLastLine(r.stdout) || sigmaLastLine(r.stderr) || 'it printed nothing'

/** grimoire.config.json at the hub, merged as every checkout sees it, through scripts/project-config.mjs. */
export async function sigmaConfigOf(hub: string): Promise<{ config: Json | null; error: string | null }> {
  if (!existsSync(SIGMA_CONFIG_SCRIPT)) return { config: null, error: `the config reader is missing beside the engine (${SIGMA_CONFIG_SCRIPT})` }
  try {
    const reader = (await import(pathToFileURL(SIGMA_CONFIG_SCRIPT).href)) as { loadConfig: (root: string) => { config: Json | null; error: string | null } }
    const r = reader.loadConfig(hub)
    return { config: r.config, error: r.error }
  } catch (error) {
    return { config: null, error: `the config reader failed: ${(error as Error).message}` }
  }
}

// ── Sigma's gate lock: one gate at a time on a machine (src/sigma/gate/lock.ts's protocol) ──

type SigmaHolder = { pid: number; hub: string | null; since: string | null } | 'pending'

/** Who holds the lock: its owner (JSON, or a plain pid as other gates write), `pending` while it has no owner file, null when free. */
function sigmaHolderOf(dir: string): SigmaHolder | null {
  let text: string
  try {
    text = readFileSync(join(dir, 'owner'), 'utf8')
  } catch {
    return existsSync(dir) ? 'pending' : null
  }
  try {
    const v = JSON.parse(text) as { pid?: unknown; hub?: unknown; since?: unknown }
    if (typeof v.pid === 'number') return { pid: v.pid, hub: typeof v.hub === 'string' ? v.hub : null, since: typeof v.since === 'string' ? v.since : null }
  } catch {
    // a plain pid
  }
  const pid = Number(text.trim())
  return Number.isInteger(pid) && pid > 0 ? { pid, hub: null, since: null } : 'pending'
}

const sigmaHolderText = (h: SigmaHolder): string => (h === 'pending' ? 'a gate starting up (its lock has no owner yet)' : `pid ${h.pid}${h.hub === null ? '' : `, gating ${h.hub}`}${h.since === null ? '' : ` since ${h.since}`}`)

/** Whether a process lives: signal 0 checks without sending anything; EPERM is a live process of another user. */
const sigmaAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === 'EPERM'
  }
}

/**
 * Takes Sigma's gate lock at `dir` as Sigma's gate does: a folder (mkdir is atomic) with an `owner`
 * file. It waits behind a live holder up to `timeoutMs`, and breaks the lock of a holder that is gone
 * (or of a taker that died before writing its owner). Never a live holder's. Once it is taken, the
 * folder is held (held.ts) until its release, so a signal removes it. Resolves to its release, or to
 * the holder still there.
 */
export async function sigmaTakeGate(dir: string, owner: { pid: number; hub: string; since: string }, { timeoutMs, pollMs = SIGMA_POLL_MS, log }: { timeoutMs: number; pollMs?: number; log: (line: string) => void }): Promise<{ release: () => void } | { holder: SigmaHolder }> {
  const deadline = Date.now() + timeoutMs
  let said = ''
  for (;;) {
    try {
      mkdirSync(dirname(dir), { recursive: true })
      mkdirSync(dir)
      holdPath(dir)
      writeFileSync(join(dir, 'owner'), `${JSON.stringify(owner)}\n`)
      return {
        release: () => {
          dropPath(dir)
          const holder = sigmaHolderOf(dir)
          if (holder !== null && holder !== 'pending' && holder.pid === owner.pid) rmSync(dir, { recursive: true, force: true })
        },
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    const holder = sigmaHolderOf(dir)
    if (holder === null) continue
    let stale: boolean
    try {
      stale = holder === 'pending' ? Date.now() - statSync(dir).mtimeMs > SIGMA_OWNERLESS_MS : !sigmaAlive(holder.pid)
    } catch {
      stale = false
    }
    if (stale) {
      log(`reel: breaking Sigma's gate lock ${dir}: its holder, ${holder === 'pending' ? 'a taker that never wrote its owner' : `pid ${holder.pid}`}, is gone`)
      rmSync(dir, { recursive: true, force: true })
      continue
    }
    const left = deadline - Date.now()
    if (left <= 0) return { holder }
    const now = sigmaHolderText(holder)
    if (now !== said) log(`reel: waiting for Sigma's gate lock ${dir}: ${now}; checking every ${pollMs / 1000} s`)
    said = now
    await new Promise((r) => setTimeout(r, Math.min(pollMs, left)))
  }
}

/** How long to wait on the gate lock: REEL_WAIT_TIMEOUT minutes, 60 by default; or why that value is no number of minutes. */
function sigmaWaitMs(env: NodeJS.ProcessEnv): number | string {
  const raw = env.REEL_WAIT_TIMEOUT
  if (raw === undefined || raw.trim() === '') return 60 * 60000
  const minutes = Number(raw)
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60000 : `REEL_WAIT_TIMEOUT is a number of minutes above 0, not "${raw}"`
}

// ── the record ──

/** A file's size in bytes; -1 when it cannot be read (the copy then names why). Video in's pictures. */
export const sigmaBytes = (file: string): number => {
  try {
    return statSync(file).size
  } catch {
    return -1
  }
}

type SigmaImage = { hash: string; width: number; height: number }
export const sigmaHashOf = (v: unknown): string | null => (typeof v === 'string' && SIGMA_HASH.test(v) ? v : null)
/** A picture a board keeps: its hash and size. Video in shows each variant's; video out draws from the canvas. */
export const sigmaImageOf = (v: unknown): SigmaImage | null => {
  const o = sigmaObject(v)
  const hash = sigmaHashOf(o?.hash)
  return o && hash && typeof o.width === 'number' && typeof o.height === 'number' ? { hash, width: o.width, height: o.height } : null
}

/** A path from the reel's folder, with `/`. */
const sigmaFromReel = (reelDir: string, file: string): string => relative(reelDir, file).split(sep).join('/')

/** A screen waiting for the changes canvas: its item, its pick, its clip and the app its canvas is read for. */
type SigmaWaiting = { item: SigmaItem; key: string; pick: CvPick; clip: string | null }

/**
 * An app whose screens the changes canvas shows: where its canvas lives in the hub, its picks, the
 * states whose capture failed, and the recapture's record they came from, with its time.
 */
type SigmaPassApp = { app: string; rel: string; picks: CvPick[]; failed: CvAppInput['failed']; record: string; recordAt: string }

/**
 * What a recapture found, kept beside the reel (SIGMA_PASS_FILE) for `--drawn`: the hub and design
 * folder it was for, the hub's HEAD then (null: no commit), main as it was read (its ref and commit,
 * or why it could not be: `--drawn` reads it again there, never at a ref a fetch moved), the
 * chapter's items as they stood before the canvas, the screens waiting for it (each by its item's
 * place), and the apps they belong to.
 */
type SigmaPass = { version: 1; hub: string; design: string; head: string | null; main: CvMain | string; items: SigmaItem[]; waiting: { at: number; key: string; pick: CvPick; clip: string | null }[]; apps: SigmaPassApp[] }

/** The hub's HEAD commit, in full; null when it has none. */
const sigmaHeadOf = (hub: string): string | null => sigmaGit(hub, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'])

/**
 * The pass kept beside the reel, for this hub and design folder; or why it cannot be read: there is
 * none, it is another hub's or design folder's, the hub's HEAD moved since (the canvas it read is
 * another commit's), or a recapture ran since (its record is newer).
 */
function sigmaPassOf(reelDir: string, hub: string, design: string, root: string): SigmaPass | string {
  const raw = readJsonObject(join(reelDir, SIGMA_PASS_FILE))
  if (raw === null || raw.version !== 1 || !Array.isArray(raw.items) || !Array.isArray(raw.waiting) || !Array.isArray(raw.apps)) return SIGMA_NO_PASS
  if (raw.hub !== hub || raw.design !== design) return `the last facts out with --sigma here was for ${sigmaString(raw.hub) ?? 'another hub'} and ${sigmaString(raw.design) ?? 'another design folder'}: run it without --drawn for this one first`
  const head = sigmaHeadOf(hub)
  const was = typeof raw.head === 'string' ? raw.head : null
  if (was !== head) return `the hub's HEAD moved since the recapture facts out recorded (from ${was?.slice(0, 12) ?? 'no commit'} to ${head?.slice(0, 12) ?? 'no commit'}): run facts out without --drawn first`
  const main = sigmaObject(raw.main)
  if (typeof raw.main !== 'string' && (main === null || typeof main.ref !== 'string' || typeof main.sha !== 'string' || typeof main.from !== 'string')) return SIGMA_NO_PASS
  const pass = raw as unknown as SigmaPass
  for (const app of pass.apps) {
    const at = sigmaString(readJsonObject(app.record)?.at)
    if (at !== app.recordAt) return `a recapture ran since the one facts out recorded (${shownPath(app.record, root)}, at ${at ?? 'no time'}, not ${app.recordAt}): run facts out without --drawn first`
  }
  return pass
}

/**
 * The brief of each frame of `app` still to draw, by state, as `sigma to-draw` names it (null: none
 * written); or why it could not say.
 */
async function sigmaBriefs(cli: string, hub: string, app: string, env: NodeJS.ProcessEnv): Promise<Map<string, string | null> | string> {
  const run = await sigmaCall(cli, ['to-draw', '--hub', hub, '--app', app, '--json'], hub, env)
  if (run.code !== 0) return `sigma to-draw failed (exit ${run.code ?? 'none'}): ${sigmaSaid(run)}`
  try {
    const list: unknown = JSON.parse(run.stdout)
    if (!Array.isArray(list)) return 'sigma to-draw gave no list'
    const briefs = new Map<string, string | null>()
    for (const raw of list) {
      const entry = sigmaObject(raw)
      const state = sigmaString(entry?.state)
      if (state !== null && sigmaString(entry?.app) === app) briefs.set(state, sigmaString(entry?.brief))
    }
    return briefs
  } catch {
    return 'sigma to-draw gave no JSON'
  }
}

/**
 * The screens chapter's facts, from Sigma: what changed on screen, per app of the hub's sigma block,
 * each with the file it came from. Writes the changes canvas into `<design>/changes/`, and copies the
 * clips the scenes play into `<reelDir>/screens/`. `wait`: the wait on the machine's locks, before
 * the gate lock (null: free). `drawn`: no recapture; the pass an earlier call kept, with the frames
 * as the model pass drew them since.
 */
export async function sigmaScreens({
  hub: hubArg,
  design = null,
  drawn = false,
  folder,
  root,
  reelDir,
  env = process.env,
  log,
  wait = async () => null,
}: {
  hub: string | null
  design?: string | null
  drawn?: boolean
  folder: RunFolder
  root: string
  reelDir: string
  env?: NodeJS.ProcessEnv
  log: (line: string) => void
  wait?: () => Promise<number | null>
}): Promise<SigmaItem[]> {
  // an older pass never stands for this run: a run that stops before its canvas, or reads no hub, leaves none
  if (!drawn) {
    try {
      rmSync(join(reelDir, SIGMA_PASS_FILE), { force: true })
    } catch (error) {
      log(`reel: the pass an earlier facts out kept could not be removed (${(error as Error).message}): --drawn may read it`)
    }
  }
  if (hubArg === null) return sigmaNotGiven()
  const item = (kind: string, text: string, fields: { cause?: string | null; detail?: string | null; missing?: string | null; from: string | null; screen?: SigmaShot }): SigmaItem => ({ kind, text, cause: null, detail: null, missing: null, ...fields })
  const unread = (missing: string, from: string | null) => [item('not-read', 'No before and after', { missing, from })]
  const hub = resolve(hubArg)
  const cli = sigmaString(env.REEL_SIGMA) ?? SIGMA_CLI
  const screens = join(reelDir, 'screens')
  // --drawn: what the last recapture found, and the frames as the model pass drew them since
  if (drawn) {
    if (design === null) return unread(SIGMA_NO_DESIGN, null)
    const pass = sigmaPassOf(reelDir, hub, design, root)
    if (typeof pass === 'string') return unread(pass, null)
    const items = pass.items
    const waiting = pass.waiting.flatMap((w): SigmaWaiting[] => (items[w.at] ? [{ item: items[w.at]!, key: w.key, pick: w.pick, clip: w.clip }] : []))
    return sigmaCanvas({ hub, design, root, reelDir, screens, cli, env, log, out: items, waiting, apps: pass.apps, main: pass.main })
  }
  const configFile = join(hub, 'grimoire.config.json')
  const shownConfig = existsSync(configFile) ? shownPath(configFile, root) : null
  const loaded = await sigmaConfigOf(hub)
  if (loaded.config === null) return unread(loaded.error ?? 'grimoire.config.json could not be read', shownConfig)
  const block = sigmaObject(loaded.config.sigma)
  if (block === null) return unread(`Sigma is not set up in ${hub}: its grimoire.config.json has no sigma block (sigma setup --hub ${hub})`, shownConfig)
  const hubApps = sigmaAppsOf(hub, loaded.config, block)
  if (typeof hubApps === 'string') return unread(`the sigma block of ${shownConfig ?? configFile} is not valid: ${hubApps}`, shownConfig)
  // where the apps' canvases live in the hub, as Sigma resolves it (src/sigma/hub.ts)
  if (block.design !== undefined && (typeof block.design !== 'string' || block.design === '')) return unread(`the sigma block of ${shownConfig ?? configFile} is not valid: design must be a folder of the hub, as a string`, shownConfig)
  const designNamed = typeof block.design === 'string' ? block.design : SIGMA_DESIGN_DEFAULT
  const designRel = sigmaDesignRel(hub, designNamed)
  if (designRel === null) return unread(`the sigma block's design folder ${designNamed} is outside the hub ${hub}: Sigma keeps the app canvases in the hub, where git holds main's`, shownConfig)

  const base = sigmaBaseOf(folder.recap)
  try {
    rmSync(screens, { recursive: true, force: true })
  } catch {
    // an old copy left in place is never shown: the storyboard names only this run's clips
  }
  const out: SigmaItem[] = []
  const passApps: SigmaPassApp[] = []
  const waiting: SigmaWaiting[] = []
  let gate: { release: () => void } | null = null
  let blocked: string | null = null // why no recapture can run in this call, once one could not
  try {
    for (const app of hubApps.apps) {
      const none = (why: string, from: string | null = shownConfig) => out.push(item('not-read', `${app.name}: no before and after`, { missing: why, from }))
      if (app.name.startsWith('-')) {
        none(`its name starts with "-": Sigma's command line would read it as an option; rename the app in the sigma block`)
        continue
      }
      if (app.kind === 'none') {
        out.push(item('cannot-capture', `${app.name}: no screens`, { cause: SIGMA_KIND_NONE, from: shownConfig }))
        continue
      }
      // the run's own checkout: the run branch landed.jsonl names, at the base the recap names
      const runRepo = sigmaRunRepoOf(app, hub, hubApps.repos)
      if (runRepo === null) {
        none("its repository is the hub, which the repos of grimoire.config.json do not list: the run's branch there is not known")
        continue
      }
      if (folder.landed === null) {
        none('no landed.jsonl: the run branch is not known', null)
        continue
      }
      const landed = folder.landed.filter((r) => r.repo === runRepo)
      if (landed.length === 0) {
        out.push(item('no-change', `${app.name}: no screen changed`, { detail: `the run landed nothing in ${runRepo}`, from: RUN_FILES.landed }))
        continue
      }
      const runBranch = landed.map((r) => r.runBranch).filter((b): b is string => b !== null).at(-1)
      if (runBranch === undefined) {
        none(`landed.jsonl records no run branch for ${runRepo}: the run is older than the field`, RUN_FILES.landed)
        continue
      }
      if (base === null) {
        none(SIGMA_NO_BASE, folder.recapFile)
        continue
      }
      const checkout = sigmaCheckoutWhy(app.root, runBranch)
      if (checkout !== null) {
        none(checkout, null)
        continue
      }

      // the states the run's changes reach, and those the design names
      const designed = sigmaDesignedStates(folder.recap, app.name)
      const named = designed.length ? ['--states', designed.join(',')] : []
      const states = await sigmaCall(cli, ['states', '--hub', hub, '--app', app.name, '--since', base, '--preview', ...named], hub, env)
      if (states.code !== 0) {
        none(`sigma states failed (exit ${states.code ?? 'none'}): ${sigmaSaid(states)}`, null)
        continue
      }
      let answer: Json | null = null
      try {
        answer = sigmaObject(sigmaObject(JSON.parse(states.stdout))?.[app.name])
      } catch {
        answer = null
      }
      if (answer === null) {
        none(`sigma states gave no answer for ${app.name}`, null)
        continue
      }
      if (!Array.isArray(answer.states)) {
        none(`Sigma skipped it: ${sigmaString(answer.skipped) ?? 'it gave no reason'}`, null)
        continue
      }
      const mayRender = sigmaStrings(answer.mayRender)
      const renders = () => {
        if (mayRender.length) out.push(item('may-render', `${app.name}: ${mayRender.join(', ')} may still change what renders`, { cause: `no captured state reaches ${mayRender.length === 1 ? 'it' : 'them'} through an import: the states keep their old capture`, from: null }))
      }
      if (answer.states.length === 0) {
        out.push(item('no-change', `${app.name}: no screen changed`, { detail: `${sigmaCount(sigmaStrings(answer.changed).length, 'changed file')} since ${base}, none reaches a captured state`, from: null }))
        renders()
        continue
      }
      // the changes canvas has a place to go before anything is captured again
      if (design === null) {
        none(SIGMA_NO_DESIGN, null)
        continue
      }

      // the machine, then Sigma's gate, once for every app
      if (gate === null && blocked === null) {
        const timeout = sigmaWaitMs(env)
        if ((await wait()) !== null) blocked = SIGMA_BUSY
        else if (typeof timeout === 'string') blocked = timeout
        else {
          const lockDir = env.SIGMA_GATE_LOCK_DIR || SIGMA_GATE_DIR
          const taken = await sigmaTakeGate(lockDir, { pid: process.pid, hub, since: new Date().toISOString() }, { timeoutMs: timeout, log })
          if ('holder' in taken) blocked = `Sigma's gate lock ${lockDir} is still held (${sigmaHolderText(taken.holder)}): run facts out again once it is free`
          else gate = taken
        }
      }
      if (blocked !== null) {
        none(blocked, null)
        continue
      }

      // the recapture, and its record; the board as it stood before tells a new state from one with no earlier tree
      const earlier = readJsonObject(join(app.captureDir, 'manifest.json'))
      const earlierStories = Array.isArray(earlier?.stories) ? earlier.stories.map(sigmaObject).filter((x): x is Json => x !== null) : null
      const started = Date.now()
      const run = await sigmaCall(cli, ['recapture', '--hub', hub, '--app', app.name, '--since', base, '--preview', ...named], hub, env, log)
      if (run.code !== 0) {
        none(`the recapture failed (exit ${run.code ?? 'none'}): ${sigmaSaid(run)}`, null)
        continue
      }
      const recordFile = join(app.captureDir, 'recaptures', 'latest.json')
      const from = shownPath(recordFile, root)
      const record = readJsonObject(recordFile)
      if (record === null || !Array.isArray(record.states)) {
        none(`Sigma recorded no recapture: ${from} is missing or no record`, from)
        continue
      }
      const at = sigmaString(record.at)
      if (record.since !== base || at === null || !(Date.parse(at) >= started)) {
        none(`${from} is from an earlier recapture (since ${sigmaString(record.since) ?? 'no ref'}, at ${at ?? 'no time'}): this one recorded nothing`, from)
        continue
      }
      const manifest = readJsonObject(join(app.captureDir, 'manifest.json'))
      const stories = (Array.isArray(manifest?.stories) ? manifest.stories : []).map(sigmaObject).filter((s): s is Json => s !== null)
      const storyOf = (id: string, platform: string): Json | null => stories.find((s) => s.id === id && s.platform === platform) ?? null
      const unchanged: string[] = []
      const picks: CvPick[] = []
      const failed: CvAppInput['failed'] = []
      // the record's states in the preview's order: what shows the change first is the first scene
      const order = answer.states.map((x) => sigmaString(sigmaObject(x)?.id))
      const rank = (s: Json): number => {
        const at = order.indexOf(sigmaString(s.id))
        return at < 0 ? order.length : at
      }
      const recorded = record.states.map(sigmaObject).filter((x): x is Json => x !== null)
      for (const s of recorded.map((x, at) => ({ x, at })).sort((a, b) => rank(a.x) - rank(b.x) || a.at - b.at).map(({ x }) => x)) {
        const id = sigmaString(s.id) ?? '?'
        const platform = sigmaString(s.platform) ?? '?'
        const title = [sigmaString(s.title), sigmaString(s.name)].filter((x) => x !== null).join(' · ') || id
        const text = `${title} (${app.name}, ${platform})`
        const via = sigmaStrings(s.via)
        const reached = via.length ? `, reached by ${via.join(', ')}` : ''
        const status = sigmaString(s.status)
        const trees = sigmaObject(s.trees)
        const treeBefore = sigmaString(trees?.before)
        const treeAfter = sigmaString(trees?.after)
        if (status !== 'captured' || treeAfter === null) {
          const failure = sigmaObject(storyOf(id, platform)?.failure)
          const reason = sigmaString(failure?.reason)
          const cause = reason ? `${sigmaString(failure?.class) ? `${sigmaString(failure?.class)}: ` : ''}${reason}` : status === 'captured' ? 'Sigma recorded no tree after it' : `its capture is ${status ?? 'not known'}`
          out.push(item('capture-failed', text, { cause, from }))
          failed.push({ title, platform, why: cause })
          continue
        }
        if (s.changed === false) {
          unchanged.push(`${title} (${platform})`)
          continue
        }
        // no earlier tree: a new state only when the board before the recapture held no such state
        const was = earlierStories?.find((x) => x.id === id && x.platform === platform)
        const isNew = treeBefore === null && earlierStories !== null && was === undefined
        const detail = treeBefore !== null ? `changed${reached}` : isNew ? `a new state${reached}` : `no earlier tree${was ? ` (its last capture: ${sigmaString(was.status) ?? 'no status'})` : ''}${reached}`
        const pick: CvPick = { id, platform, title, treeBefore, isNew }
        picks.push(pick)
        const clipHash = sigmaHashOf(sigmaObject(storyOf(id, platform)?.clip)?.hash)
        const clipFile = clipHash === null ? null : join(app.captureDir, 'clips', `${clipHash}.mp4`)
        const waitingItem = item(isNew ? 'new' : 'changed', text, { detail, from })
        out.push(waitingItem)
        waiting.push({ item: waitingItem, key: `${app.name}/${platform}/${id}`, pick, clip: clipFile !== null && existsSync(clipFile) ? clipFile : null })
      }
      if (unchanged.length) out.push(item('unchanged', `${app.name}: ${sigmaCount(unchanged.length, 'state')} captured again, unchanged`, { detail: unchanged.join(', '), from }))
      const left = sigmaLeftOf(record)
      if (left.length) {
        const preview = sigmaObject(record.preview)
        const cap = typeof preview?.max === 'number' ? `at most ${preview.max} states` : 'a few states'
        const on = sigmaString(preview?.platform)
        const named = left.length > SIGMA_LEFT_NAMED ? `${left.slice(0, SIGMA_LEFT_NAMED).join(', ')}, and ${left.length - SIGMA_LEFT_NAMED} more` : left.join(', ')
        out.push(item('preview-left', `${app.name}: ${sigmaCount(left.length, 'more state')} reached, not captured again`, { detail: `the gate captures them before merge: a preview takes ${cap}${on === null ? '' : `, on ${on}`}. Left: ${named}`, from }))
      }
      renders()
      if (picks.length > 0) passApps.push({ app: app.name, rel: designRel === '' ? app.name : `${designRel}/${app.name}`, picks, failed, record: recordFile, recordAt: at })
    }
  } finally {
    gate?.release()
  }
  if (design === null) return out
  // what the recapture found, kept for --drawn once the model pass drew the frames it left to draw
  const main = cvMainOf(hub)
  const pass: SigmaPass = { version: 1, hub, design, head: sigmaHeadOf(hub), main, items: out, waiting: waiting.map((w) => ({ at: out.indexOf(w.item), key: w.key, pick: w.pick, clip: w.clip })), apps: passApps }
  try {
    mkdirSync(reelDir, { recursive: true })
    writeFileSync(join(reelDir, SIGMA_PASS_FILE), `${JSON.stringify(pass, null, 2)}\n`)
  } catch (error) {
    log(`reel: what the recapture found could not be kept beside the reel, so --drawn cannot read it: ${(error as Error).message}`)
  }
  return sigmaCanvas({ hub, design, root, reelDir, screens, cli, env, log, out, waiting, apps: passApps, main })
}

/**
 * The changes canvas for the screens a recapture found, from main's canvas in git and the hub's as it
 * stands (each frame drawn, or still to draw with its brief), written into `<design>/changes/`; each
 * screen it shows drawn is a scene, its clip copied beside the reel. Returns the chapter's items.
 */
async function sigmaCanvas({ hub, design, root, reelDir, screens, cli, env, log, out, waiting, apps, main: mainAt }: { hub: string; design: string; root: string; reelDir: string; screens: string; cli: string; env: NodeJS.ProcessEnv; log: (line: string) => void; out: SigmaItem[]; waiting: SigmaWaiting[]; apps: SigmaPassApp[]; main: CvMain | string }): Promise<SigmaItem[]> {
  try {
    rmSync(screens, { recursive: true, force: true })
  } catch {
    // an old copy left in place is never shown: the storyboard names only this run's clips
  }
  // main's canvas from git, the branch's as the recapture left it, and the briefs of its frames still to draw
  const canvasApps: CvAppInput[] = []
  const unlisted = new Map<string, string>() // why Sigma could not list an app's briefs
  for (const app of apps) {
    const main = cvFromGit(hub, app.rel, mainAt)
    const branch = cvFromTree(join(hub, ...app.rel.split('/')))
    // Sigma lists the briefs only when a frame is still to draw; each as the chapter names a file:
    // from the root when it lies inside it
    const waits = [...branch].some(([file, bytes]) => file.endsWith('.dc.html') && cvWaits(bytes.toString('utf8')))
    const listed = waits ? await sigmaBriefs(cli, hub, app.app, env) : new Map<string, string | null>()
    if (typeof listed === 'string') unlisted.set(app.app, listed)
    const briefs = typeof listed === 'string' ? listed : new Map([...listed].map(([state, brief]) => [state, brief === null ? null : shownPath(brief, root)]))
    canvasApps.push({ ...app, main: typeof main === 'string' ? main : main.files, mainFrom: typeof main === 'string' ? null : main.from, branch, briefs })
  }
  const dir = join(design, CHANGES_DIR)
  // a run killed mid-write left the canvas beside its place: put right first, so its publish record is read
  try {
    cvRecover(dir)
  } catch (error) {
    log(`reel: the changes canvas's leftovers beside ${shownPath(dir, root)} could not be put right: ${(error as Error).message}`)
  }
  // an older changes canvas is never left to stand for this video out: with nothing to draw, it keeps its note only
  if (canvasApps.length === 0 && !existsSync(dir)) return out

  // the changes canvas, written once; each screen it draws is a scene
  const canvas = changesCanvas(canvasApps, { at: new Date().toISOString(), synced: cvSyncedOf(dir) })
  let wrote: string | null = null
  try {
    cvWriteFolder(dir, canvas.files, { warn: log })
  } catch (error) {
    wrote = `the changes canvas could not be written to ${shownPath(dir, root)}: ${(error as Error).message}`
    log(`reel: ${wrote}`)
  }
  let shots = 0
  const toDraw: string[] = []
  for (const w of waiting) {
    const outcome = canvas.outcomes.get(w.key)
    if (outcome === undefined) continue
    if (!outcome.shown) {
      if (outcome.kind === 'component') w.item.kind = 'component'
      w.item.missing = outcome.why
      continue
    }
    if (wrote !== null) {
      w.item.missing = wrote
      continue
    }
    // a frame still to draw shows nothing of the change: a row, until the model pass draws it
    if (outcome.toDraw) {
      const why = unlisted.get(w.key.slice(0, w.key.indexOf('/')))
      const brief = outcome.brief !== null ? `brief ${outcome.brief}` : why !== undefined ? `its brief is not known: ${why}` : 'no brief: run sigma init again, or capture the state'
      w.item.missing = `its frame is still to draw (${brief}): run the model pass on it, then facts out again with --drawn`
      // the artboard the frame is in: frames that share one go to one subagent of the model pass
      const name = w.key.slice(0, w.key.indexOf('/'))
      const rel = apps.find((app) => app.app === name)?.rel ?? name
      const artboard = shownPath(join(hub, ...rel.split('/'), ...outcome.artboard.split('/')), root)
      toDraw.push(`reel: to draw: ${name}/${w.pick.id} (${w.pick.platform}): ${brief}; artboard ${artboard}`)
      continue
    }
    let clip: string | null = null
    if (w.clip !== null) {
      try {
        mkdirSync(screens, { recursive: true })
        copyFileSync(w.clip, join(screens, basename(w.clip)))
        clip = `screens/${basename(w.clip)}`
      } catch (error) {
        log(`reel: the clip of ${w.item.text} could not be copied beside the reel: ${(error as Error).message}`)
      }
    }
    const outlined = outcome.outlined.length
    if (outlined > 0) w.item.detail = `${w.item.detail ?? ''}; ${sigmaCount(outlined, 'element')} outlined`
    shots += 1
    const fromReel = (file: string): string => sigmaFromReel(reelDir, join(design, ...file.split('/')))
    w.item.screen = { app: w.key.slice(0, w.key.indexOf('/')), platform: w.pick.platform, state: w.pick.id, title: w.pick.title, before: outcome.before === null ? null : fromReel(outcome.before), noBefore: outcome.noBefore, after: fromReel(outcome.after), outlined: outcome.outlined, isNew: w.pick.isNew, clip, tall: outcome.h > outcome.w * STILLS_PAN_RATIO, scene: shots <= SIGMA_SHOTS ? `screens-shot-${shots}` : null }
  }
  // the frames the session's model pass draws, then --drawn shows
  if (toDraw.length > 0) for (const line of [...toDraw, `reel: draw ${toDraw.length === 1 ? 'it' : 'them'} with the sigma skill's model pass, then run facts out again with --drawn: it captures nothing, and shows the frames as drawn`]) log(line)
  return out
}

/**
 * The screens chapter's scenes for the shots it shows: each changed state side by side, its motion
 * clip after it. Each item a scene shows is placed (`placed`); the others are the chapter's rows.
 */
export function sigmaScenes(items: readonly { id: string; screen?: SigmaShot }[], persona: string, placed: Record<string, string>): Scene[] {
  const words = { persona, say: '', label: '', heading: '' }
  return items.flatMap((i): Scene[] => {
    const s = i.screen
    if (!s || s.scene === null) return []
    placed[i.id] = s.scene
    const empty = `Before: ${s.noBefore ?? (s.isNew ? 'none, a new screen' : "not on main's canvas")}`
    const stills: Scene = { kind: 'stills', id: s.scene, ...words, a: s.before ? { label: 'Before', canvas: s.before } : { label: empty }, b: { label: 'After', canvas: s.after }, ...(s.tall ? { hold: SIGMA_PAN_HOLD } : {}) }
    return s.clip ? [stills, { kind: 'clip', id: s.scene.replace('-shot-', '-motion-'), ...words, clip: s.clip }] : [stills]
  })
}
