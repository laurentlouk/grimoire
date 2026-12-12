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
//     (`renderingUnreached`: package.json, a Babel config, an image) means reach cannot decide,
//     and the app is captured whole.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { readBuildConfig } from '../config.ts'
import { declaredStates } from '../declared.ts'
import { loadTypeScript } from '../deps.ts'
import type { HubApp } from '../hub.ts'
import { recaptureSelection, renderingUnreached, someFiles, type DeclaredState, type ReachCatalog, type RecaptureSelection } from '../reach.ts'
import { showingFiles } from '../reach-names.ts'
import { PLATFORMS, byCodePoint, type Manifest } from '../types.ts'
import { changesSince, textAt, type FileChange } from './repo.ts'

/** What to capture for the change: again where it reaches (the selection), or whole, and why. */
export type AgainstBaseline =
  /** `declared`: the states the code at HEAD declares, each a story or a route's (a web app's pages are routes'). */
  | { mode: 'recapture'; files: string[]; selection: RecaptureSelection; declared: DeclaredState[] }
  /** `files` and `selection` are null when git cannot compare with the baseline's commit (and `declared` is then empty); `unaccounted` names the files reach cannot decide. */
  | { mode: 'whole'; files: string[] | null; selection: RecaptureSelection | null; unaccounted: string[]; declared: DeclaredState[] }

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
    notes.push(`${app}: ${words.who} reaches ${someFiles(uncaptured)}, which ${words.board} never captured: not captured, and not on ${words.on}. To add ${pronoun(uncaptured)}, capture main whole and record its baseline.`)
  return notes
}

/** The file's path at the baseline's commit, for a change to a file that existed then. */
const pathBefore = (change: FileChange): string | null => (change.status === 'A' ? null : change.status === 'R' ? (change.from ?? null) : change.file)

/**
 * What the app's code at HEAD changes against its baseline, recorded at `commit` with `manifest` and
 * `catalog.json` in `dir`. `byName`: only the states whose code shows what changed (reach-names.ts),
 * as an update captures them; the gate and the refresh take every state a changed file reaches.
 */
export async function selectAgainstBaseline(app: HubApp, hubDir: string, baseline: { dir: string; commit: string; manifest: Manifest }, options: { byName?: boolean } = {}): Promise<AgainstBaseline> {
  const changes = changesSince(app.root, baseline.commit)
  if (changes === null) return { mode: 'whole', files: null, selection: null, unaccounted: [], declared: [] }
  const files = [...new Set(changes.flatMap((change) => (change.from === undefined || change.status !== 'R' ? [change.file] : [change.from, change.file])))].sort(byCodePoint)
  const before = new Map<string, string>()
  for (const change of changes) {
    const was = pathBefore(change)
    if (was !== null) before.set(was, IMPORTABLE.test(was) ? (textAt(app.root, baseline.commit, was) ?? '') : '')
  }
  const declared = await declaredStates(app, hubDir)
  if (options.byName === true) await loadTypeScript()
  const selection = recaptureSelection({
    root: app.root,
    layout: readBuildConfig(app.buildConfig),
    catalog: JSON.parse(readFileSync(path.join(baseline.dir, 'catalog.json'), 'utf8')) as ReachCatalog,
    manifest: baseline.manifest,
    changed: files,
    before,
    current: { declared, platforms: PLATFORMS.filter((platform) => baseline.manifest.platforms[platform] !== undefined) },
    ...(options.byName === true ? { showing: (graph) => showingFiles(app.root, graph, files, before) } : {}),
  })
  const unaccounted = renderingUnreached(selection.unreached)
  return unaccounted.length === 0 ? { mode: 'recapture', files, selection, declared } : { mode: 'whole', files, selection, unaccounted, declared }
}
