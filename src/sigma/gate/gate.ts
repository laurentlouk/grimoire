// ════════════════════════════════════════════════════════════════════════════
//  sigma gate — a PR's board captured, published and stamped on its committed tree
// ════════════════════════════════════════════════════════════════════════════
//
//  The gate follows the hub's other stamp gates (spec D12):
//  1. Each app repo concerned must be clean: the stamp certifies the committed tree. An old stamp
//     goes first, so a failed run never leaves one behind; the stamp file is kept out of git
//     through the repo's own `info/exclude`.
//  2. One gate per machine: the lock (lock.ts), waited for up to `lockWait` seconds; past it,
//     BLOCKED, naming the holder.
//  3. Per app, against main's baseline (baseline.ts) when there is one: the capture folder is reset
//     to the baseline and what the PR changed is captured again (against.ts, recapture.ts), so
//     the record is the PR against main. Files added, deleted and renamed go through the same
//     reach as modified ones: a new story is captured as new, a state whose story or route is gone
//     is dropped, and a file whose change shows in no state (a comment, a test, a doc) is ignored.
//     Step by step (steps.ts; spec 2026-12-17-sigma-own-first): first the changed files' own states.
//     When none of them changed, what uses them is not captured. When one did, or a changed file has no
//     state of its own, the states that use it are at risk: the gate lists them and stops with no stamp,
//     for the AI to pick (`--check <states> --why <line>`, or none). Run again, it captures those alone,
//     and the stamp, a note and the record say what was checked and what nobody looked at.
//     The gate never captures every story by itself (full.ts; owner, 2026-12-17). It stops before any
//     app is captured, with no stamp, naming what to do, when: reach cannot decide (a changed file no
//     state reaches that may still change what renders: package.json, a Babel config, an image); the
//     PR changes the own code of every story; git cannot compare with the baseline's commit; or there is no baseline.
//     `--accept <file>` names a file someone read and found to draw nothing: it captures nothing, with
//     a note. `--full`, which only a person asks for, captures each app whole, compared with the
//     baseline state by state, or with no before and after where there is none.
//     A capture of this code that stopped here is resumed, and one that stops is resumed once before
//     the gate fails (resume.ts).
//     A state changed when its tree hash differs from the one the baseline recorded (canvas/hash.ts),
//     never its pixels (spec D1). The baseline keeps no picture: the PR's pictures and clips land in
//     its feature's capture folder (capture/pictures.ts), and "before" points at main's canvas.
//     A state the run captured that ends failed, after the capture's end-of-run retry (capture/loop.ts),
//     fails the gate, each named with why: nobody could review it. So does one the PR reaches that
//     the capture never found (missing). `--allow-failed <id>` lets a state known to be flaky through,
//     with a note. One the PR reaches that main's baseline holds failed is noted: no before.
//  4. Each board is built with the other open PRs (others.ts) badged; what the branch shares with
//     them is a warning that never blocks.
//  5. The board of all apps is published where setup said (publish.ts).
//  6. Only when every repo's committed tree is the one the run started on, and still clean, is each
//     stamp written (stamp.ts): the tree hash, the apps, the preview, when.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runHubBuild, type HubBuildOthers } from '../build.ts'
import { appPlatforms, readBuildConfig } from '../config.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import { fullStop } from '../full.ts'
import type { CdnFetch } from '../canvas/cdn.ts'
import { readCanvasRecord } from '../canvas/record.ts'
import type { GitInfo } from '../capture/git.ts'
import { failedStates, type FailedState } from '../capture/manifest.ts'
import { askedPlatforms, baselineOn, captureResumingOnce, captureSelection, capturesWeb, canvasOf, catalogFontsOf, looksOf, recaptureRecordFile, restampCapture, selectionRecord, sidesOf, ownPlatformArgs, writeRecaptureRecord, type RecapturedState, type RecaptureRecord, type StateLooks } from '../recapture.ts'
import { someFiles, type DeclaredState, type RecaptureSelection } from '../reach.ts'
import { PLATFORMS, byCodePoint, type CollectedTree, type Manifest, type Platform } from '../types.ts'
import { prSince, prSinceNote, selectAgainstBaseline, selectionNotes, whyFull, type AgainstBaseline } from './against.ts'
import { readBaseline, readNotChecked, recaptureBaselineOf, stateKey } from './baseline.ts'
import { lockBlockedMessage, takeGateLock } from './lock.ts'
import { reachOfFiles, sharedWarning, sharedWithOthers, type GhRunner, type OthersRecord } from './others.ts'
import { publishBoard, type Exec } from './publish.ts'
import { changesSince, excludeLocally, mergeBase, repoState, type RepoState } from './repo.ts'
import { codeVersionOf, configHash, endCapture, endedForGate, markCapture, markEnded, prepareWholeCapture, resetForSelection, resumes } from './resume.ts'
import { STAMP_FILE, formatStamp } from './stamp.ts'
import { atRisk, choiceText, clearChoice, madeOf, planSteps, readChoice, riskGroups, treeChanges, writeChoice, type Choice, type OwnChange, type PlannedSteps } from './steps.ts'
import { captureGateViews, fullOnViews, gateViewsOf, judgeGateViews, type GateViews } from './views-gate.ts'
import { commandRunner } from '../drivers/rn/run.ts'
import { litScreenOf } from '../drivers/rn/view.ts'

export type GateReport = {
  /**
   * `choose`: the changed code's own states were captured, and the AI has to pick which of those that use it to check (steps.ts).
   * `posture`: a device view's simulator shows another screen, or cannot say, and the gate stopped before the iPhone (views-gate.ts).
   */
  status: 'stamped' | 'choose' | 'posture' | 'refused' | 'blocked' | 'failed'
  message: string
  /** How each app was captured: again only where the PR reaches (against the baseline), or whole, with --full. */
  apps: { name: string; mode: 'recapture' | 'whole' }[]
  preview: string | null
  stamps: { file: string; tree: string }[]
  /** What the branch shares with other open PRs, per app: printed, never blocking. */
  warnings: string[]
  /** What the run could not do and said so: no baseline, the other PRs not listed. */
  notes: string[]
}

export type GateOptions = {
  hub: string
  app: string | null
  lockWait: number
  lockDir: string
  pid: number
  /** Runs `sigma capture` with these arguments; its exit code. */
  capture: (args: string[]) => Promise<number>
  gh: GhRunner
  exec: Exec
  now: () => Date
  log: (line: string) => void
  isAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
  /** Reads the asset CDN's images a tree hash covers; Node's own by default. */
  fetch?: CdnFetch
  /** The ids of states known to be flaky: one the capture leaves failed is noted, and does not fail the gate. */
  allowFailed?: readonly string[]
  /** Changed files no state reaches, read and found to draw nothing: they stop nothing (against.ts). */
  accept?: readonly string[]
  /** Every story of each app captured: a person asked for it, in those words (full.ts). */
  full?: boolean
  /** Of the states a gate of this code listed at risk, those the AI picked (none when empty), and why (steps.ts). */
  check?: { states: readonly string[]; why: string } | null
  /** The size of the screen a simulator shows, by name or UDID (a device view's posture); devicectl's by default. */
  lit?: (device: string) => Promise<{ width: number; height: number }>
}

type RepoGroup = { start: RepoState; apps: HubApp[] }

/**
 * What the gate captures an app against: its baseline, where the PR's own change starts, what that
 * change reaches and its steps; null without a baseline. `choice`: the list a gate of this very code left.
 */
type AppPlan = { app: HubApp; web: boolean; version: GitInfo; baseline: NonNullable<ReturnType<typeof readBaseline>> | null; since: string | null; against: AgainstBaseline | null; steps: PlannedSteps | null; choice: Choice | 'other' | null }

/** The states a list puts at risk, each once. */
const offeredBy = (choice: AppPlan['choice']): string[] => [...new Set((choice === null || choice === 'other' ? [] : choice.atRisk).flatMap((group) => group.states))]

/** The gate's command for an app as this run was given it, to run again: the wait, the states allowed to fail, the files accepted. */
const gateAgain = (app: HubApp, hub: Hub, options: GateOptions, accept = true): string[] => [
  'gate',
  '--hub',
  hub.hub,
  '--app',
  app.name,
  ...(options.lockWait > 0 ? ['--lock-wait', String(options.lockWait)] : []),
  ...(options.allowFailed ?? []).flatMap((id) => ['--allow-failed', id]),
  ...(accept && (options.accept ?? []).length > 0 ? ['--accept', (options.accept ?? []).join(',')] : []),
]

/** The gate's command as this run was given it, to run again after a fold: the same apps, wait, states allowed, files accepted, choice and --full. */
const gateCommand = (hub: Hub, options: GateOptions): string[] => [
  'gate',
  '--hub',
  hub.hub,
  ...(options.app === null ? [] : ['--app', options.app]),
  ...(options.lockWait > 0 ? ['--lock-wait', String(options.lockWait)] : []),
  ...(options.allowFailed ?? []).flatMap((id) => ['--allow-failed', id]),
  ...((options.accept ?? []).length > 0 ? ['--accept', (options.accept ?? []).join(',')] : []),
  ...(options.check === undefined || options.check === null ? [] : ['--check', options.check.states.length === 0 ? 'none' : options.check.states.join(','), '--why', options.check.why]),
  ...(options.full === true ? ['--full'] : []),
]

/** What the AI picked, taken only from the list made for this code: the states listed, the choice when one was made for it, and the states it picked. */
function chosenOf(plan: AppPlan, check: GateOptions['check']): { offered: string[]; chosen: NonNullable<GateOptions['check']> | null; picked: string[] } {
  const offered = offeredBy(plan.choice)
  const chosen = offered.length === 0 || check === undefined || check === null ? null : check
  return { offered, chosen, picked: chosen === null ? [] : chosen.states.filter((id) => offered.includes(id)) }
}

/** The screens the app's views check: those the iPhone checks (its own states, and those picked), or every one with --full (views-gate.ts). */
function viewsPlanOf(plan: AppPlan, hub: Hub, options: GateOptions): GateViews {
  if (options.full === true) return gateViewsOf(plan.app, hub, null, [])
  if (plan.steps === null) return gateViewsOf(plan.app, hub, [], [])
  const own = plan.steps.own.filter((state) => state.platforms.includes('ios'))
  return gateViewsOf(plan.app, hub, [...own.map((state) => state.id), ...chosenOf(plan, options.check).picked], own.filter((state) => state.added === true).map((state) => state.id))
}

/** The Changed record of a PR captured whole: every state whose tree hash differs from the baseline's, new or gone included, each with the changed files that reach it. */
function wholeRecord(input: { baseline: { manifest: Manifest; at: RecaptureRecord['baseline'] }; current: Manifest; looks: { before: StateLooks; after: StateLooks }; selection: RecaptureSelection; files: string[]; at: string }): RecaptureRecord {
  const { baseline, current, looks, selection, files } = input
  const via = new Map([...selection.states, ...selection.gone].map((state) => [state.id, state.via]))
  const keys = new Map<string, { id: string; platform: (typeof PLATFORMS)[number] }>()
  for (const story of [...baseline.manifest.stories, ...current.stories]) keys.set(`${story.platform}/${story.id}`, { id: story.id, platform: story.platform })
  const states = [...keys.values()]
    .sort((a, b) => byCodePoint(a.id, b.id) || PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform))
    .flatMap((key): RecapturedState[] => {
      const was = baseline.manifest.stories.find((story) => story.id === key.id && story.platform === key.platform)
      const is = current.stories.find((story) => story.id === key.id && story.platform === key.platform)
      const sides = sidesOf(was === undefined ? undefined : looks.before.get(stateKey(key)), is === undefined ? undefined : looks.after.get(stateKey(key)))
      const changed = !(is?.status === 'captured' && sides.trees.before !== null && sides.trees.before === sides.trees.after)
      return changed ? [{ id: key.id, platform: key.platform, title: is?.title ?? was?.title ?? key.id, name: is?.name ?? was?.name ?? '', via: via.get(key.id) ?? [], ...sides, status: is?.status ?? 'missing', changed }] : []
    })
  return { version: 1, at: input.at, since: baseline.at?.commit ?? null, ...(baseline.at === undefined ? {} : { baseline: baseline.at }), files, states }
}

/** A state the gate captured that nobody can review: it ended `failed` (`why`: its class and reason), or the capture never found it (`missing`). */
export type Unreviewed = FailedState & { ended: 'failed' | 'missing' }

/** Why the capture did not find a story on a platform it took: the story index lacks it, or the capture skipped it. */
const STORY_NOT_FOUND = "not in the capture's story index or not taken"
/** Why the capture did not find a route or page state on a platform it took. */
const NOT_TAKEN = 'not taken'
/**
 * Why the capture took no state on a platform it was asked for, by how the gate captured: `sigma
 * capture` runs each platform on the stories of one story index, those `--only` matches in recapture.
 */
const NO_STATE_ON = {
  recapture: "it was not run there, or none of its selected stories is in the capture's story index",
  whole: "it was not run there, or the capture's story index has no story for it",
} as const

/**
 * What the gate checks of a capture: each platform it asked the capture for (`asked`) that the
 * capture's manifest does not list (`took`: a platform is listed once it has a result) is not taken,
 * whether or not a selected state is on it; each selected state the capture lacks is missing.
 * `kind`: whether a state is a story, or a route's (a web app's pages are routes').
 */
export function checkSelected(input: { after: Manifest; selected: RecaptureSelection['states']; asked: readonly Platform[]; took: readonly Platform[]; kind: (id: string) => DeclaredState['kind'] }): { missing: Unreviewed[]; notTaken: Platform[] } {
  const { after, took } = input
  const missing: Unreviewed[] = []
  for (const state of input.selected) {
    for (const platform of state.platforms) {
      if (after.stories.some((story) => story.id === state.id && story.platform === platform)) continue
      const why = !took.includes(platform) ? `the capture took no state on ${platform}` : input.kind(state.id) === 'story' ? STORY_NOT_FOUND : NOT_TAKEN
      missing.push({ key: `${platform}/${state.id}`, id: state.id, why, ended: 'missing' })
    }
  }
  return { missing, notTaken: input.asked.filter((platform) => !took.includes(platform)) }
}

/** Each declared state's kind, by id; one the code does not declare is a web app's page, or a native app's story. */
const kindsOf = (declared: readonly DeclaredState[], web: boolean) => {
  const kinds = new Map(declared.map((state) => [state.id, state.kind]))
  return (id: string): DeclaredState['kind'] => kinds.get(id) ?? (web ? 'route' : 'story')
}

/** The `<platform>/<id>` keys of the selected states. */
const keysOfStates = (states: RecaptureSelection['states']): Set<string> => new Set(states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))

/** The `<platform>/<id>` keys of the states the PR reaches: the selection's, or every state captured when reach could not tell (whole mode only). */
const reachedKeys = (selection: RecaptureSelection | null, captured: Manifest): Set<string> => (selection === null ? new Set(captured.stories.map(stateKey)) : keysOfStates(selection.states))

/** What nobody can review, by id, then platform: the states `after` holds failed among `keys`, and the missing ones; the asked platforms the capture did not take. */
function unreviewedOf(after: Manifest, keys: ReadonlySet<string> | undefined, missing: readonly Unreviewed[]): Unreviewed[] {
  const failed = failedStates(after, keys).map((state): Unreviewed => ({ ...state, ended: 'failed' }))
  const order = (key: string): number => PLATFORMS.indexOf(key.slice(0, key.indexOf('/')) as Platform)
  return [...failed, ...missing].sort((a, b) => byCodePoint(a.id, b.id) || order(a.key) - order(b.key))
}

/**
 * Why the gate fails: each platform it asked the capture for that the capture took no state on
 * (`notTaken`), and the states nobody can review (failed after the capture's end-of-run retry, or
 * missing). Null when there is none of either, or each state is allowed: those are noted, and their
 * ids added to `used`. No `--allow-failed` lets a platform not taken through.
 */
function unreviewedVerdict(app: string, mode: keyof typeof NO_STATE_ON, unreviewed: readonly Unreviewed[], notTaken: readonly Platform[], allowed: { ids: ReadonlySet<string>; used: Set<string> }, notes: string[]): string | null {
  for (const state of unreviewed.filter((entry) => allowed.ids.has(entry.id))) {
    allowed.used.add(state.id)
    notes.push(`${app}: ${state.key} ended ${state.ended}: ${state.why}; allowed by --allow-failed: the board shows it ${state.ended}, and nobody reviews it`)
  }
  const blocking = unreviewed.filter((entry) => !allowed.ids.has(entry.id))
  const untaken = notTaken.map((platform) => `${app}: the capture took no state on ${platform}, which the gate asked for: ${NO_STATE_ON[mode]}: no stamp`)
  if (blocking.length === 0) return untaken.length === 0 ? null : [...untaken, 'Run the capture on every platform the gate asks for.'].join('\n')
  const one = blocking.length === 1
  const kinds = (['failed', 'missing'] as const).filter((kind) => blocking.some((state) => state.ended === kind)).join(' or ')
  return [
    ...untaken,
    `${app}: ${blocking.length} ${one ? 'state' : 'states'} the gate captured ended ${kinds}, so nobody reviews ${one ? 'it' : 'them'}: no stamp`,
    ...blocking.map((state) => `  ${state.key}: ${state.ended === 'missing' ? `missing: ${state.why}` : state.why}`),
    `Fix ${one ? 'its' : 'their'} capture, or pass --allow-failed <id> for a state known to be flaky.`,
  ].join('\n')
}

/**
 * The notes on the states the PR reaches that main's baseline holds failed, so they have no before
 * to compare with; those that block the gate say so in its failure instead.
 */
function failedOnMain(app: string, baseline: Manifest, reached: ReadonlySet<string>, unreviewed: readonly Unreviewed[], allowed: ReadonlySet<string>): string[] {
  const blocking = new Set(unreviewed.filter((state) => !allowed.has(state.id)).map((state) => state.key))
  return failedStates(baseline, new Set([...reached].filter((key) => !blocking.has(key)))).map((state) => `${app}: main's baseline holds ${state.key} failed (${state.why}): the PR's capture of it has no before to compare with`)
}

/** An own state that changed, for the AI to read: what differs value by value, its two trees and its picture, as files. */
function ownChange(captureDir: string, baselineDir: string, state: RecapturedState): OwnChange {
  const file = (dir: string): string => path.join(dir, 'trees', state.platform, `${state.id}.json`)
  const treeIn = (dir: string): CollectedTree | null => (existsSync(file(dir)) ? (JSON.parse(readFileSync(file(dir), 'utf8')) as CollectedTree) : null)
  const was = state.trees.before === null ? null : treeIn(baselineDir)
  const is = treeIn(captureDir)
  return { state: state.id, platform: state.platform, changes: was === null || is === null ? [] : treeChanges(was, is), before: was === null ? null : file(baselineDir), after: is === null ? null : file(captureDir), picture: state.after === null ? null : path.join(captureDir, 'images', `${state.after.hash}.png`) }
}

/** The note on a choice taken: what was checked and what it showed, why, and what nobody looked at. */
function checkedNote(app: string, check: NonNullable<RecaptureRecord['check']>, states: readonly RecapturedState[]): string {
  const said = check.picked.map((id) => `${id} ${states.some((state) => state.id === id && state.changed) ? 'changed' : 'did not change'}`)
  const one = check.left.length === 1
  const left = check.left.length === 0 ? '' : ` Nobody looked at ${check.picked.length === 0 ? (one ? 'it' : 'them') : one ? 'the other' : `the other ${check.left.length}`}: ${one ? 'it keeps' : 'they keep'} main's capture.`
  return `${app}: ${check.atRisk} ${check.atRisk === 1 ? 'state' : 'states'} at risk, ${check.picked.length === 0 ? 'none' : check.picked.length} checked${said.length === 0 ? '' : ` (${said.join(', ')})`}: ${check.why.replace(/[.\s]+$/, '')}.${left}`
}

/** The note on the captured states whose before is older than the baseline (baseline.ts, not-checked.json); null when there is none. */
function olderBefores(app: string, baselineDir: string, states: readonly RecapturedState[]): string | null {
  const older = readNotChecked(baselineDir)
  const found = states.filter((state) => older[stateKey(state)] !== undefined)
  return found.length === 0 ? null : `${app}: main's capture of ${someFiles(found.map((state) => `${state.id} (${(older[stateKey(state)] ?? '').slice(0, 7)})`))} is older than its baseline: what main changed since shows in it too`
}

/** The files the branch changes in the app since `since` (where it left main); none when git cannot say. */
function branchFiles(app: HubApp, since: string | null): string[] {
  return since === null ? [] : (changesSince(app.root, since) ?? []).map((change) => change.file).sort(byCodePoint)
}

export async function runGate(options: GateOptions): Promise<GateReport> {
  const { gh, exec, now, log } = options
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  for (const app of apps) if (app.captureConfig === null) throw new Error(`${app.name} has no capture config in the sigma block: nothing to gate`)
  const report: GateReport = { status: 'stamped', message: '', apps: [], preview: null, stamps: [], warnings: [], notes: [] }
  const end = (status: GateReport['status'], message: string): GateReport => ({ ...report, status, message })

  // 1. Clean trees, and no stamp left from an earlier run.
  const repos = new Map<string, RepoGroup>()
  for (const app of apps) {
    const top = repoState(app.root).top
    excludeLocally(top, STAMP_FILE)
    rmSync(path.join(top, STAMP_FILE), { force: true })
    const group = repos.get(top) ?? { start: repoState(app.root), apps: [] }
    group.apps.push(app)
    repos.set(top, group)
  }
  for (const [top, { start }] of repos) {
    if (start.dirty.length > 0) return end('refused', `${top} has uncommitted changes: commit everything first, the stamp certifies the committed tree:\n  ${start.dirty.join('\n  ')}`)
  }

  // 2. One gate per machine.
  const lock = await takeGateLock({
    dir: options.lockDir,
    waitSeconds: options.lockWait,
    owner: { pid: options.pid, hub: hub.hub, since: now().toISOString() },
    log,
    ...(options.isAlive === undefined ? {} : { isAlive: options.isAlive }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  })
  if (!lock.taken) return end('blocked', lockBlockedMessage(options.lockDir, lock.holder))
  try {
    const others: HubBuildOthers = { gh, now }
    const allowed = { ids: new Set(options.allowFailed ?? []), used: new Set<string>() }
    const accepted = new Set<string>()
    // 3. What the PR reaches in each app, all read before any is captured: what no reach can tell stops the gate here.
    const plans: AppPlan[] = []
    const stops: string[] = []
    for (const app of apps) {
      const planned = await planApp(app, hub, options)
      if ('failed' in planned) return end('failed', planned.failed)
      plans.push(planned.plan)
      if (planned.stop !== null) stops.push(`${app.name}: ${planned.stop}`)
    }
    if (stops.length > 0) return end('refused', stops.join('\n'))
    const misnamed = checkProblem(plans, options.check ?? null, hub.preview.max)
    if (misnamed !== null) return end('refused', misnamed)
    // 3. The device views first (views-gate.ts): a fold they need stops the gate before the iPhone is captured.
    const lit = options.lit ?? ((device: string) => litScreenOf(device, commandRunner(hub.hub)))
    const onViews = new Map<string, GateViews>()
    for (const plan of plans) {
      const views = viewsPlanOf(plan, hub, options)
      onViews.set(plan.app.name, views)
      report.notes.push(...views.notes)
      const stopped = await captureGateViews({ views, hub, versionKey: plan.version.versionKey, capture: options.capture, lit, log, again: gateCommand(hub, options) })
      if (stopped !== null) return end(stopped.status, stopped.message)
    }
    // 3–4. Each app captured and built; a state its capture left failed fails the gate, unless allowed.
    const choices: string[] = []
    const checks: string[] = []
    const viewLines: string[] = []
    for (const plan of plans) {
      const outcome = await gateApp(plan, hub, others, options, report, allowed, accepted, checks, { views: onViews.get(plan.app.name) ?? gateViewsOf(plan.app, hub, [], []), lines: viewLines })
      if (outcome === null) continue
      if ('failed' in outcome) return end('failed', outcome.failed)
      choices.push(outcome.choose)
    }
    // Every app's own states are captured: the AI picks for all of them at once.
    if (choices.length > 0) return end('choose', choices.join('\n\n'))
    if (options.check !== undefined && options.check !== null && checks.length === 0) report.notes.push('--check was not needed: no state was at risk')
    for (const id of allowed.ids) if (!allowed.used.has(id)) report.notes.push(`--allow-failed ${id}: no state the gate captured with that id ended failed`)
    for (const file of new Set(options.accept ?? [])) if (!accepted.has(file)) report.notes.push(`--accept ${file}: no app needed it, the PR changing no such file that no captured state reaches`)
    // 5. Published.
    const branch = [...repos.values()][0]?.start.branch ?? 'board'
    log(`publishing the board (${hub.publish.target})`)
    let preview: string
    try {
      preview = (await publishBoard({ target: hub.publish, out: hub.out, name: branch, exec })).preview
    } catch (error) {
      return end('failed', `${error instanceof Error ? error.message : String(error)}: no stamp`)
    }
    report.preview = preview
    // 6. Stamped, only for the trees the run started on.
    for (const [top, { start }] of repos) {
      const after = repoState(top)
      if (after.tree !== start.tree || after.dirty.length > 0) {
        const what = after.tree !== start.tree ? `${top}: its committed tree was ${start.tree.slice(0, 7)}, it is ${after.tree.slice(0, 7)}` : `${top}: the run left uncommitted changes:\n  ${after.dirty.join('\n  ')}`
        return end('failed', `the tree changed during the run: no stamp. Commit, then run the gate again.\n${what}`)
      }
    }
    const at = now().toISOString()
    for (const [top, { start, apps: inRepo }] of repos) {
      const file = path.join(top, STAMP_FILE)
      writeFileSync(file, formatStamp({ tree: start.tree, apps: inRepo.map((app) => app.name), preview, at, checks: checks.filter((check) => inRepo.some((app) => check.startsWith(`${app.name}: `))), views: viewLines.filter((line) => inRepo.some((app) => line.startsWith(`${app.name} `))) }))
      report.stamps.push({ file, tree: start.tree })
    }
    for (const app of apps) {
      endCapture(app)
      clearChoice(app.captureDir)
    }
    return end('stamped', `stamped ${report.stamps.map((stamp) => stamp.file).join(', ')}`)
  } finally {
    lock.release()
  }
}

/** Why the AI's choice cannot be taken: a state that was not listed, or too many; null when it can, or when no list was made for this code yet. */
function checkProblem(plans: readonly AppPlan[], check: GateOptions['check'] | null, max: number): string | null {
  if (check === null || check === undefined || !plans.some((plan) => offeredBy(plan.choice).length > 0)) return null
  const offered = plans.map((plan) => ({ app: plan.app, states: offeredBy(plan.choice) }))
  const unknown = check.states.filter((id) => !offered.some(({ states }) => states.includes(id)))
  if (unknown.length > 0) return `--check names ${unknown.join(', ')}, not among the states at risk: they are listed in ${offered.filter(({ states }) => states.length > 0).map(({ app }) => path.join(app.captureDir, 'gate-check.json')).join(' and ')}. No stamp.`
  const past = offered.find(({ states }) => check.states.filter((id) => states.includes(id)).length > max)
  return past === undefined ? null : `--check names ${check.states.filter((id) => past.states.includes(id)).length} states of ${past.app.name}, and ${max} is the most: keep those the change may break first. No stamp.`
}

/** Reads what the PR reaches in one app, capturing nothing: its plan, and why the gate stops rather than capture it whole (null: it goes on, always with `full`); or why it fails. */
async function planApp(app: HubApp, hub: Hub, options: GateOptions): Promise<{ plan: AppPlan; stop: string | null } | { failed: string }> {
  // A capture config the gate cannot read fails the app, naming it: the gate still gives a verdict.
  let web: boolean
  try {
    web = app.captureConfig !== null && capturesWeb(app.captureConfig)
  } catch (error) {
    return { failed: `${app.name}: ${error instanceof Error ? error.message : String(error)}: no stamp` }
  }
  const baseline = baselineOn(readBaseline(hub.out, app.name), app)
  // The PR's own change: from where it left main, which may be past the baseline (or before it).
  const since = baseline === null ? mergeBase(app.root, 'main') : prSince(app.root, baseline.info.ref, baseline.info.commit)
  const against = baseline === null || since === null ? null : await selectAgainstBaseline(app, hub.hub, { dir: baseline.dir, commit: baseline.info.commit, manifest: baseline.manifest }, { since, accept: options.accept ?? [], byName: options.full !== true })
  const version = await codeVersionOf(app, hub.hub)
  const steps = baseline === null || against === null || options.full === true ? null : await planSteps(app, baseline, against, version.versionKey)
  const plan: AppPlan = { app, web, version, baseline, since, against, steps, choice: steps === null || baseline === null || app.captureConfig === null ? null : readChoice(app.captureDir, version.versionKey, configHash(app.captureConfig), madeOf(baseline.info)) }
  if (options.full === true) return { plan, stop: null }
  const why = baseline === null || against === null ? ({ kind: 'baseline' } as const) : whyFull(against, steps?.own ?? [], { commit: baseline.info.commit, manifest: baseline.manifest }, hub.preview.max)
  if (why === null) return { plan, stop: null }
  const stop = await fullStop({ app, hub, why, who: 'the PR', left: 'no capture, no stamp', again: 'the gate', command: gateAgain(app, hub, options, false), accepted: options.accept ?? [] })
  const views = fullOnViews(app, hub)
  return { plan, stop: views === null ? stop : `${stop}\n${views}` }
}

/**
 * Captures and builds one app; null when it went well, else why the gate fails, or the list it stops on
 * for the AI to pick from. `checks`: the stamp's line on what was checked. `onViews`: what its device
 * views took, judged once the iPhone is captured, and the stamp's lines on them.
 */
async function gateApp(plan: AppPlan, hub: Hub, others: HubBuildOthers, options: GateOptions, report: GateReport, allowed: { ids: ReadonlySet<string>; used: Set<string> }, accepted: Set<string>, checks: string[], onViews: { views: GateViews; lines: string[] }): Promise<{ failed: string } | { choose: string } | null> {
  const { app, web, version, baseline, since, against, steps } = plan
  const { hub: hubDir, design } = hub
  const { versionKey } = version
  const { capture, now, log } = options
  const fetchOf: CdnFetch = options.fetch ?? ((url, init) => fetch(url, init))
  const captureConfig = app.captureConfig ?? ''
  // Each state as the baseline holds it: the tree hash it recorded with main's bytes (else its tree's, hashed now), a picture only where this feature's folder keeps one.
  const canvas = canvasOf(readCanvasRecord(design, app.name), { design, hub: hubDir })
  const baselineLooks = async (keys: Iterable<string>): Promise<StateLooks> =>
    baseline === null ? new Map() : looksOf(app, { treesDir: baseline.dir, picturesDir: app.captureDir, manifest: baseline.manifest, keys, recorded: (key) => baseline.hashes[key] ?? null, canvas, fonts: catalogFontsOf(path.join(baseline.dir, 'catalog.json')), fetch: fetchOf })
  const fonts = catalogFontsOf(path.join(baseline?.dir ?? path.join(app.captureDir, 'site', 'data'), 'catalog.json'))
  const currentLooks = async (manifest: Manifest, keys: Iterable<string>): Promise<StateLooks> => looksOf(app, { treesDir: app.captureDir, picturesDir: app.captureDir, manifest, keys, recorded: () => null, canvas: () => null, fonts, fetch: fetchOf })
  const at = now().toISOString()
  const sinceNote = baseline === null || since === null ? null : prSinceNote(app.name, app.root, baseline.info.commit, since)
  for (const file of against?.accepted ?? []) accepted.add(file)
  const acceptedNote = against === null || against.accepted.length === 0 ? null : `${app.name}: the PR changes ${someFiles(against.accepted)}, which no captured state is known to reach and which --accept says draws nothing: not captured for ${against.accepted.length === 1 ? 'it' : 'them'}`
  // A capture of this code that stopped here is resumed, not started over (resume.ts). One that ended, its gate
  // waiting for the AI's choice, is gone on from with the own states it took.
  const stopped = resumes(app, versionKey)
  const ended = options.full !== true && endedForGate(app, versionKey)
  const resume = stopped || ended
  // The states this run captured that nobody can review (failed, or missing): checked once the board is built, so it shows them.
  let unreviewed: Unreviewed[]
  // The platforms the gate asked the capture for that it did not take.
  let notTaken: Platform[] = []
  // The app's manifest once the iPhone is captured: what the views' states stand beside.
  let board: Manifest
  // The views' states, judged as the iPhone's are, as soon as the iPhone is captured (views-gate.ts): one
  // nobody can review blocks the gate before the AI is asked to pick. It returns those nobody can review.
  const judgeViews = async (captured: Manifest): Promise<Unreviewed[]> => {
    const judged = await judgeGateViews({ views: onViews.views, hub, versionKey, board: captured, fonts, fetch: fetchOf, at, allowed })
    report.notes.push(...judged.notes)
    onViews.lines.push(...judged.stamp)
    return judged.unreviewed
  }
  // How the gate captures: again where the PR reaches, or whole, which only --full asks for (planApp stopped anything else).
  const mode = options.full === true ? 'whole' : 'recapture'
  if (options.full !== true) {
    if (baseline === null || against?.mode !== 'recapture' || steps === null) throw new Error(`${app.name}: the gate has no selection to capture, and no --full`)
    report.apps.push({ name: app.name, mode: 'recapture' })
    // What the AI picked is taken only from the list made for this code; without one, the own states come first.
    const { offered, chosen, picked } = chosenOf(plan, options.check)
    const own: RecaptureSelection = { ...against.selection, states: steps.own }
    const selection: RecaptureSelection = { ...own, states: against.selection.states.filter((state) => steps.own.includes(state) || picked.includes(state.id)) }
    log(`${app.name}: against the baseline ${baseline.info.ref} at ${baseline.info.commit.slice(0, 7)}: capturing ${picked.length === 0 ? "the changed code's own states" : `the ${picked.length} picked with the changed code's own states`}`)
    const kept = resetForSelection(app, baseline.dir, ended ? own : selection, versionKey, resume)
    if (stopped) log(`${app.name}: resuming the capture of this code that stopped: ${kept} of its states already taken`)
    markCapture(app, versionKey, at)
    const done = await captureSelection({ hub: hubDir, app, selection, capture, log, resume, taken: version })
    if (done.exit !== 0) return { failed: `${app.name}: the capture failed (exit ${done.exit}): no stamp` }
    // Nothing captured, so nothing wrote the new code version: the board's states are stamped with it.
    if (done.after.commit !== version.commit) done.after = restampCapture(app, version)
    board = done.after
    report.notes.push(...selectionNotes(app.name, against.selection, { who: 'the PR', code: 'the code at HEAD', board: "main's board", kept: "main's capture", on: 'this board' }))
    if (acceptedNote !== null) report.notes.push(acceptedNote)
    if (sinceNote !== null) report.notes.push(sinceNote)
    const reached = reachedKeys(selection, done.after)
    const checked = checkSelected({ after: done.after, selected: selection.states, asked: done.asked, took: done.took, kind: kindsOf(against.declared, web) })
    notTaken = checked.notTaken
    unreviewed = [...unreviewedOf(done.after, reached, checked.missing), ...(await judgeViews(board))]
    report.notes.push(...failedOnMain(app.name, baseline.manifest, reached, unreviewed, allowed.ids))
    // Recorded even when the PR reaches nothing, so the PR's board says so.
    const keys = [...selection.states, ...selection.gone].flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`))
    const looks = { before: await baselineLooks(keys), after: await currentLooks(done.after, keys) }
    const record = selectionRecord({ selection, before: done.before, after: done.after, looks, at, since: baseline.info.commit, baseline: recaptureBaselineOf(baseline.info), files: against.files })
    const older = olderBefores(app.name, baseline.dir, record.states)
    if (older !== null) report.notes.push(older)
    if (steps.note !== null) report.notes.push(steps.note)
    // A new state has nothing to compare with.
    const isNew = new Set(steps.own.filter((state) => state.added === true).map((state) => state.id))
    const compared = record.states.filter((state) => state.status !== 'gone' && !picked.includes(state.id) && !isNew.has(state.id))
    const isBlind = (state: RecapturedState): boolean => state.trees.before === null && state.trees.after === null
    const changed = compared.filter((state) => state.changed && !isBlind(state))
    const idsOf = (states: readonly RecapturedState[]): Set<string> => new Set(states.map((state) => state.id))
    const risk = atRisk(steps, idsOf(changed), new Set([...isNew, ...idsOf(compared.filter(isBlind))]))
    const blocked = notTaken.length > 0 || unreviewed.some((state) => !allowed.ids.has(state.id))
    if (risk.states.length > 0 && chosen === null && !blocked) {
      const choice: Choice = { version: 1, versionKey, config: configHash(captureConfig), baseline: madeOf(baseline.info), max: hub.preview.max, changed: changed.map((state) => ownChange(app.captureDir, baseline.dir, state)), loose: risk.uncompared, atRisk: riskGroups({ graph: steps.read.graph, states: risk.states, files: risk.files, catalog: steps.catalog, declared: against.declared }) }
      const file = writeChoice(app.captureDir, choice)
      writeRecaptureRecord(app.captureDir, record)
      markEnded(app)
      const said = options.check === undefined || options.check === null ? '' : plan.choice === 'other' ? ' The choice given was made for another list.' : ' The choice given came before this list.'
      return { choose: choiceText({ app: app.name, command: gateAgain(app, hub, options), choice, file, owned: steps.own.length, said }) }
    }
    if (chosen !== null && offered.length > 0) {
      const left = offered.filter((id) => !picked.includes(id))
      record.check = { atRisk: offered.length, picked, why: chosen.why, left }
      checks.push(`${app.name}: ${picked.length} of ${offered.length} states at risk${picked.length === 0 ? '' : ` (${picked.join(', ')})`}: ${chosen.why}`)
      report.notes.push(checkedNote(app.name, record.check, record.states))
    } else if (steps.using.length > 0 && compared.length > 0 && risk.states.length === 0) report.notes.push(`${app.name}: ${steps.own.length === 1 ? "the changed code's own state did not change" : `none of the ${steps.own.length} own states of the changed code changed`}, so ${steps.using.length === 1 ? 'the state that uses it was' : `the ${steps.using.length} states that use it were`} not captured`)
    writeRecaptureRecord(app.captureDir, record)
    await runHubBuild({ hub: hubDir, only: [app.name], log, others })
    // Kept until the stamp: another app may wait for a choice, and this one's states are then not taken again.
    if (!blocked) markEnded(app)
  } else {
    report.apps.push({ name: app.name, mode: 'whole' })
    const noBefore = baseline === null ? ', with no before and after: no baseline (record one with sigma baseline on main)' : against === null || against.files === null ? `, with no before and after: git cannot compare with the baseline's commit ${baseline.info.commit.slice(0, 7)}` : ''
    report.notes.push(`${app.name}: captured whole, as --full asked${noBefore}`)
    if (sinceNote !== null) report.notes.push(sinceNote)
    log(`${app.name}: capturing it whole${resume ? ', resuming the capture of this code that stopped' : ''}`)
    rmSync(recaptureRecordFile(app.captureDir), { force: true })
    prepareWholeCapture(app, versionKey, resume)
    markCapture(app, versionKey, at)
    const exit = await captureResumingOnce({ capture, args: ['capture', '--hub', hubDir, '--app', app.root, '--config', captureConfig, '--full', ...ownPlatformArgs(app)], resume, log, name: app.name })
    if (exit !== 0) return { failed: `${app.name}: the capture failed (exit ${exit}): no stamp` }
    endCapture(app)
    const current = JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest
    board = current
    // Every state is captured; those the PR's files reach, when reach could tell, are the ones a missing state or a "no before" note is about.
    const selection = against?.selection ?? null
    const checked = checkSelected({ after: current, selected: selection?.states ?? [], asked: askedPlatforms(web, [], appPlatforms(app)), took: PLATFORMS.filter((platform) => current.platforms[platform] !== undefined), kind: kindsOf(against?.declared ?? [], web) })
    notTaken = checked.notTaken
    unreviewed = [...unreviewedOf(current, undefined, checked.missing), ...(await judgeViews(board))]
    if (baseline !== null) report.notes.push(...failedOnMain(app.name, baseline.manifest, reachedKeys(selection, current), unreviewed, allowed.ids))
    if (baseline !== null && against !== null && against.files !== null && against.selection !== null) {
      const keys = [...baseline.manifest.stories, ...current.stories].map(stateKey)
      const looks = { before: await baselineLooks(keys), after: await currentLooks(current, keys) }
      writeRecaptureRecord(app.captureDir, wholeRecord({ baseline: { manifest: baseline.manifest, at: recaptureBaselineOf(baseline.info) }, current, looks, selection: against.selection, files: against.files, at }))
    }
    await runHubBuild({ hub: hubDir, only: [app.name], log, others })
  }
  const verdict = unreviewedVerdict(app.name, mode, unreviewed, notTaken, allowed, report.notes)
  if (verdict !== null) {
    endCapture(app)
    return { failed: verdict }
  }
  // The other open PRs, and what this branch shares with them.
  const othersFile = path.join(app.captureDir, 'others.json')
  if (!existsSync(othersFile)) return null
  const record = JSON.parse(readFileSync(othersFile, 'utf8')) as OthersRecord
  for (const note of record.skipped) report.notes.push(`${app.name}: ${note}`)
  const catalog = JSON.parse(readFileSync(path.join(app.captureDir, 'site', 'data', 'catalog.json'), 'utf8')) as Parameters<typeof reachOfFiles>[0]['catalog']
  const manifest = JSON.parse(readFileSync(path.join(app.captureDir, 'manifest.json'), 'utf8')) as Manifest
  const mine = reachOfFiles({ root: app.root, layout: readBuildConfig(app.buildConfig), catalog, manifest, files: branchFiles(app, since) })
  const warning = sharedWarning(app.name, sharedWithOthers({ states: mine.states.map((state) => state.id), components: mine.components }, record))
  if (warning !== '') report.warnings.push(warning)
  return null
}
