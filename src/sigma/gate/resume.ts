// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · a stopped capture resumed, not started over
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture of hundreds of states can stop part way: on a loaded machine the app stops answering,
//  and the capture ends with what it took so far. Its journal (capture/store.ts) holds each state it
//  took, with the code version it took it from, and `sigma capture --resume` keeps the ones of the
//  same version: captured, or quarantined by the story itself (capture/loop.ts `keptOnResume`). So the
//  gate and `sigma baseline --refresh`:
//   • mark the capture they start in an app's capture folder (`capture-run.json`): the code version,
//     the capture config's hash. Marking it also puts the feature's pictures in place (the app
//     repo's branch, capture/pictures.ts): a stopped capture's pictures and clips sit in its
//     feature's folder, never the baseline, and the same feature finds them there when it resumes.
//     The mark is taken off once the capture ends, so only one that
//     stopped is resumed: the next run of the same code with the same config resumes it. Captured
//     whole, with `--resume`; against the baseline, the folder is reset to the baseline all the
//     same, then the states of the selection the stopped capture took from this code are put back,
//     then `--resume`. Another capture config (another device, other settle times) starts over: the
//     journal does not say which config took a state.
//   • keep a result of this code version in the journal one a capture took, never one a board
//     carried into it (recapture.ts, carryOver): a whole capture that starts over takes this code's
//     results out of the journal first; one against the baseline starts from the baseline's.
//   • resume a capture that stops once more in the same run (recapture.ts, captureResumingOnce)
//     before they fail.

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readGitInfo, type GitInfo } from '../capture/git.ts'
import { keptOnResume } from '../capture/loop.ts'
import { useFeaturePictures } from '../capture/pictures.ts'
import type { RunFn, StoryResult } from '../capture/types.ts'
import { readAnyCaptureConfig } from '../config.ts'
import { quarantineExclusion } from '../drivers/rn/run.ts'
import type { HubApp } from '../hub.ts'
import type { RecaptureSelection } from '../reach.ts'
import { restoreBaseline } from './baseline.ts'

/** The capture last started in a capture folder: of which code, with which capture config. `ended`: it ended, and its gate did not (it waits for a choice, steps.ts). */
type CaptureMark = { version: 1; versionKey: string; config: string; at: string; ended?: true }

const markFile = (captureDir: string): string => path.join(captureDir, 'capture-run.json')

/** A capture config's hash: the journal does not say which config took a state, so what a capture left is of one. */
export const configHash = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

/** The code version a capture of the app's HEAD records, the quarantine file left out as the capture leaves it (drivers/rn/run.ts). */
export async function codeVersionOf(app: HubApp, hubDir: string): Promise<GitInfo> {
  const capture = readAnyCaptureConfig(app.captureConfig ?? '', hubDir)
  const excluded = capture.platform === 'web' ? null : quarantineExclusion(app.root, capture.config.quarantineFile)
  const run: RunFn = (cmd, args) =>
    new Promise((resolve, reject) => {
      execFile(cmd, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, cwd: app.root }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
    })
  return readGitInfo(run, excluded)
}

/** The mark in the app's folder when it is of the code `versionKey`, with the app's capture config as it is; else null. */
function ownMarkOf(app: HubApp, versionKey: string): Partial<CaptureMark> | null {
  const file = markFile(app.captureDir)
  if (app.captureConfig === null || !existsSync(file)) return null
  try {
    const mark = JSON.parse(readFileSync(file, 'utf8')) as Partial<CaptureMark>
    return mark.versionKey === versionKey && mark.config === configHash(app.captureConfig) ? mark : null
  } catch {
    return null
  }
}

/** Whether the capture last started in the app's folder is of the code `versionKey`, with the app's capture config as it is, and stopped: then it is resumed. */
export function resumes(app: HubApp, versionKey: string): boolean {
  const mark = ownMarkOf(app, versionKey)
  return mark !== null && mark.ended !== true
}

/**
 * Whether the capture of the code `versionKey` ended and its gate did not: the gate run again for the
 * same code goes on from it. Only that gate does, and only with the states it knows that capture took:
 * the journal also holds the others, carried into this code version (recapture.ts, carryOver).
 */
export const endedForGate = (app: HubApp, versionKey: string): boolean => ownMarkOf(app, versionKey)?.ended === true

/** Says that the capture ended, for the gate run again (endedForGate). */
export function markEnded(app: HubApp): void {
  const file = markFile(app.captureDir)
  writeFileSync(file, `${JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as CaptureMark), ended: true }, null, 2)}\n`)
}

/** Marks the capture about to start in the app's folder: of the code `versionKey`, with its capture config; every other feature's pictures deleted first, `pictures.json` naming its own (capture/pictures.ts). */
export function markCapture(app: HubApp, versionKey: string, at: string): void {
  if (app.captureConfig === null) return
  useFeaturePictures(app.root, app.captureDir)
  const mark: CaptureMark = { version: 1, versionKey, config: configHash(app.captureConfig), at }
  mkdirSync(app.captureDir, { recursive: true })
  writeFileSync(markFile(app.captureDir), `${JSON.stringify(mark, null, 2)}\n`)
}

/** Takes the mark off once the capture ended: there is nothing to resume. */
export function endCapture(app: HubApp): void {
  rmSync(markFile(app.captureDir), { force: true })
}

/** A journal entry's result, null when there is none or it does not read. */
const readResult = (file: string): StoryResult | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as StoryResult
  } catch {
    return null
  }
}

/**
 * Before a capture of the app whole: starting over, every result of the code `versionKey` is taken
 * out of the journal (with its tree), so that what it holds of this code is what this capture
 * takes, never a result a board carried into it. Resuming, the journal is left as it is.
 */
export function prepareWholeCapture(app: HubApp, versionKey: string, resume: boolean): void {
  if (resume) return
  const results = path.join(app.captureDir, 'results')
  if (!existsSync(results)) return
  for (const platform of readdirSync(results)) {
    const folder = path.join(results, platform)
    if (!statSync(folder).isDirectory()) continue
    for (const file of readdirSync(folder)) {
      if (!file.endsWith('.json') || readResult(path.join(folder, file))?.versionKey !== versionKey) continue
      rmSync(path.join(folder, file), { force: true })
      rmSync(path.join(app.captureDir, 'trees', platform, file), { force: true })
    }
  }
}

/**
 * Resets the app's capture folder to the baseline for a capture. Resuming, the states
 * of `selection` that the stopped capture took from the code `versionKey` are put back in the
 * journal (their results and trees; their pictures stay in the feature's folder, which the reset
 * leaves), for `--resume` to skip. Returns how many were.
 */
export function resetForSelection(app: HubApp, baselineDir: string, selection: RecaptureSelection, versionKey: string, resume: boolean): number {
  const kept: { key: string; result: string; tree: string | null }[] = []
  if (resume) {
    for (const key of new Set(selection.states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))) {
      const resultFile = path.join(app.captureDir, 'results', `${key}.json`)
      if (!keptOnResume(readResult(resultFile), versionKey)) continue
      const text = readFileSync(resultFile, 'utf8')
      const treeFile = path.join(app.captureDir, 'trees', `${key}.json`)
      kept.push({ key, result: text, tree: existsSync(treeFile) ? readFileSync(treeFile, 'utf8') : null })
    }
  }
  restoreBaseline(baselineDir, app.captureDir)
  for (const entry of kept) {
    for (const [folder, text] of [['results', entry.result], ['trees', entry.tree]] as const) {
      if (text === null) continue
      const file = path.join(app.captureDir, folder, `${entry.key}.json`)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
  }
  return kept.length
}
