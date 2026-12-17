// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · what the code at HEAD changes against main's baseline, and what to capture for it
// ════════════════════════════════════════════════════════════════════════════
//
//  The gate (gate.ts) and the baseline's refresh (refresh.ts) both bring a capture folder reset to
//  main's baseline up to the code at HEAD, capturing only what the change reaches (spec D12):
//  1. The change: every file that differs from the baseline's commit, added, modified, deleted or
//     renamed (`git diff --find-renames`). A renamed file counts under both its names. Each changed
//     file that existed at the baseline's commit brings its text then to the import graph
//     (reach.ts `before`): a deleted one (and a renamed one's old name) stays in it, and an edited
//     one also imports what it imported then, so every state that rendered a file before the
//     change, or renders it after, is reached.
//  2. The states the code at HEAD declares (declared.ts): a state the change reaches that it no
//     longer declares is gone, and one it declares that main's board and catalog did not know is
//     new, captured on the platforms main's board was captured on. One the catalog knew that main's
//     board never captured is not captured, and noted; so is a state of the board no file is tied
//     to, which no change reaches (selectionNotes).
//  3. The selection (reach.ts) against the baseline's catalog and manifest. A changed file no state
//     reaches is ignored when it is clearly not UI (a test, a doc, repository meta); any other
//     (`renderingUnreached`: package.json, a Babel config, an image) means reach cannot decide: the
//     gate and the refresh then stop and ask, and never capture the app whole instead (full.ts; owner,
//     2026-12-17). `accept` names such files someone read and found to draw nothing (a route no
//     state captures, native code that draws nothing): they reach no state, and are returned as
//     `accepted` for a note, as `sigma update --accept` takes them (owner, 2026-12-15).
//  The gate reads a PR's change from where it left main (`prSince`), not from the baseline's commit:
//  main may have moved on since its baseline was recorded, and what it changed there is not the PR's.
//  A new package.json script merged on main once had every PR captured whole (owner, 2026-12-15).
//  The gate and the refresh read the change by name (reach-names.ts), then go step by step: the changed
//  files' own states first (steps.ts). `whyFull` says why that is not enough: git cannot compare, reach
//  cannot decide, or the own states are every story.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { readBuildConfig } from '../config.ts'
import { declaredStates } from '../declared.ts'
import { loadTypeScript } from '../deps.ts'
import { whyEvery, type FullWhy } from '../full.ts'
import type { HubApp } from '../hub.ts'
import { buildImportGraph, recaptureSelection, renderingUnreached, someFiles, type DeclaredState, type ImportGraph, type ReachCatalog, type RecaptureSelection } from '../reach.ts'
import { showingFiles } from '../reach-names.ts'
import { PLATFORMS, byCodePoint, type Manifest } from '../types.ts'
import { changesSince, isAncestor, mergeBase, textAt, type FileChange } from './repo.ts'

/** What the change reaches: the states to capture again (the selection); or that reach cannot decide, and why. */
export type AgainstBaseline =
  /** `declared`: the states the code at HEAD declares, each a story or a route's (a web app's pages are routes'). `accepted`: the files reach could not decide that `accept` named. */
  | { mode: 'recapture'; files: string[]; selection: RecaptureSelection; declared: DeclaredState[]; accepted: string[]; read: ChangeRead }
  /** `files` and `selection` are null when git cannot compare with the baseline's commit (and `declared` is then empty); `unaccounted` names the files reach cannot decide. */
  | { mode: 'undecided'; files: string[] | null; selection: RecaptureSelection | null; unaccounted: string[]; declared: DeclaredState[]; accepted: string[]; read: ChangeRead | null }

/** What the change was read with, for its steps (steps.ts): the import graph, and the changed files that existed before it. */
export type ChangeRead = { graph: ImportGraph; existed: Set<string> }

/** The source files whose imports the graph reads (reach.ts). */
const IMPORTABLE = /\.(tsx?|jsx?|mjs|cjs)$/

/** `it` or `them`, for the states a note names. */
const pronoun = (ids: readonly string[]): string => (ids.length === 1 ? 'it' : 'them')

/**
 * The notes on a selection captured against the baseline, by `who` changed the code (the PR, or
 * main) and what holds main's states (`board`: main's board, or the baseline): the states it holds
 * that no file is tied to, which no change reaches and which keep their capture, and the states the
 * change reaches that it never captured, which are not captured (they are no new state: spec D12).
 */
export function selectionNotes(app: string, selection: RecaptureSelection, words: { who: string; code: string; board: string; kept: string; on: string }): string[] {
  const notes: string[] = []
  if (selection.unmapped.length > 0)
    notes.push(
      `${app}: ${words.board} holds ${someFiles(selection.unmapped)}, which neither its catalog nor ${words.code} ties to a file: no change reaches ${pronoun(selection.unmapped)}, so ${selection.unmapped.length === 1 ? 'it keeps' : 'they keep'} ${words.kept}.`,
    )
  const uncaptured = selection.uncaptured.map((state) => state.id)
  if (uncaptured.length > 0)
    notes.push(`${app}: ${words.who} reaches ${someFiles(uncaptured)}, which ${words.board} never captured: not captured, and not on ${words.on}. To add ${pronoun(uncaptured)}, main needs a full capture, and only a person can ask for one: sigma baseline --refresh --full.`)
  return notes
}

/**
 * The commit a PR's own change starts from: where its branch last left `ref` (main), on the remote
 * or here, the newer; the baseline's `commit` when git cannot say. What main changed between its
 * baseline and that commit, either way, is main's, and keeps main's capture.
 */
export function prSince(dir: string, ref: string, commit: string): string {
  const bases = [`origin/${ref}`, ref].map((candidate) => mergeBase(dir, candidate)).filter((base): base is string => base !== null)
  return bases.reduce<string | null>((newest, base) => (newest === null || isAncestor(dir, newest, base) ? base : newest), null) ?? commit
}

/** The note on a PR whose change is read from `since` rather than the baseline's `commit`: null when they are one. */
export function prSinceNote(app: string, dir: string, commit: string, since: string): string | null {
  if (since === commit) return null
  return isAncestor(dir, commit, since)
    ? `${app}: main moved past its baseline, from ${commit.slice(0, 7)} to ${since.slice(0, 7)}: what main changed there is not the PR's, so it keeps main's capture. The baseline is behind: the owner can refresh it on main (sigma baseline --refresh).`
    : `${app}: the PR left main at ${since.slice(0, 7)}, before its baseline ${commit.slice(0, 7)}: what main changed since is not the PR's, so it keeps main's capture. Merge main into the branch to review the PR over it.`
}

/** The file's path at the commit the change is read from, for a change to a file that existed then. */
const pathBefore = (change: FileChange): string | null => (change.status === 'A' ? null : change.status === 'R' ? (change.from ?? null) : change.file)

/**
 * What the app's code at HEAD changes against its baseline, recorded at `commit` with `manifest` and
 * `catalog.json` in `dir`. `byName`: only the states whose code shows what changed (reach-names.ts),
 * as the gate, the refresh and an update read it; a full capture's record takes every state reached.
 * `since`: the commit the change is read from, the baseline's by default; the gate's is where the PR
 * left main (`prSince`). `accept`: files read and found to draw nothing (see the header).
 */
export async function selectAgainstBaseline(app: HubApp, hubDir: string, baseline: { dir: string; commit: string; manifest: Manifest }, options: { byName?: boolean; since?: string; accept?: readonly string[] } = {}): Promise<AgainstBaseline> {
  const since = options.since ?? baseline.commit
  const changes = changesSince(app.root, since)
  if (changes === null) return { mode: 'undecided', files: null, selection: null, unaccounted: [], declared: [], accepted: [], read: null }
  const files = [...new Set(changes.flatMap((change) => (change.from === undefined || change.status !== 'R' ? [change.file] : [change.from, change.file])))].sort(byCodePoint)
  const before = new Map<string, string>()
  for (const change of changes) {
    const was = pathBefore(change)
    if (was !== null) before.set(was, IMPORTABLE.test(was) ? (textAt(app.root, since, was) ?? '') : '')
  }
  const declared = await declaredStates(app, hubDir)
  if (options.byName === true) await loadTypeScript()
  const layout = readBuildConfig(app.buildConfig)
  const graph = buildImportGraph(app.root, { importAlias: layout.importAlias === '' ? null : layout.importAlias, skipAtRoot: layout.skipAtRoot, before })
  const selection = recaptureSelection({
    root: app.root,
    layout,
    graph,
    catalog: JSON.parse(readFileSync(path.join(baseline.dir, 'catalog.json'), 'utf8')) as ReachCatalog,
    manifest: baseline.manifest,
    changed: files,
    before,
    current: { declared, platforms: PLATFORMS.filter((platform) => baseline.manifest.platforms[platform] !== undefined) },
    ...(options.byName === true ? { showing: () => showingFiles(app.root, graph, files, before) } : {}),
  })
  const acceptable = new Set(options.accept ?? [])
  const mayRender = renderingUnreached(selection.unreached)
  const accepted = mayRender.filter((file) => acceptable.has(file))
  const unaccounted = mayRender.filter((file) => !acceptable.has(file))
  const read: ChangeRead = { graph, existed: new Set(before.keys()) }
  return unaccounted.length === 0 ? { mode: 'recapture', files, selection, declared, accepted, read } : { mode: 'undecided', files, selection, unaccounted, declared, accepted, read }
}

/** Why capturing the states `first` of a change is not enough, or would be a full capture (full.ts); null when it is enough. `max`: the hub's preview cap. */
export function whyFull(against: AgainstBaseline, first: RecaptureSelection['states'], baseline: { commit: string; manifest: Manifest }, max: number): FullWhy | null {
  if (against.selection === null) return { kind: 'git', commit: baseline.commit }
  if (against.mode === 'undecided') return { kind: 'files', files: against.unaccounted }
  return whyEvery({ ...against.selection, states: first }, baseline.manifest, max) === null ? null : { kind: 'own' }
}
