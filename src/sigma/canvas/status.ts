// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · where each app stands in `sigma init`'s chain (`sigma init --status`)
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma init` runs to the end (spec 2026-12-11 D1): capture and write, draw, twins, publish,
//  clean. Each step reads what is on disk, so a stopped run resumes at its next step, and nothing
//  captured is captured again (D6). This file reads that state and names the next step:
//
//  1. init       no canvas yet (a full capture, which only a person asks for: full.ts), or a frame
//                left to draw has no brief and nothing else is left to draw (`--only` those states
//                captures them alone);
//  2. update     the app's HEAD is not the commit the canvas stands for, or the canvas does not keep
//                its trees yet: `sigma update` captures only what the code changed since, corrects
//                the drawings it can, and records the commit, changed or not;
//  3. draw       a frame a model can draw (a brief, not a copy);
//  4. twins      a screen story whose component is drawn and its screen not yet;
//  5. views      a device view (views.ts) has screens to capture or to write (`sigma views`): after
//                the screens are drawn, since each drawing is where its views' briefs start from.
//                Their frames then go back to draw;
//  6. publish    a document to create, or changed since its publish;
//  7. cleanup    a screenshot or a brief still kept;
//  8. done.
//
//  It writes nothing: the screens' index is not staged (publish.ts).

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { repoState } from '../gate/repo.ts'
import { hubApp, readHub } from '../hub.ts'
import { drawDirOf, keptPicturesFileOf } from './brief.ts'
import { planPublish, type PublishDoc } from './publish.ts'
import { canvasCommitOf, designDirOf, readCanvasRecord } from './record.ts'
import { toDrawOf } from './to-draw.ts'
import { keptIndexIn } from './trees.ts'
import { viewWorkOf } from './views.ts'

/** A document's publish state: to create, changed since its publish, current, or refused as it is. */
export type PublishState = 'create' | 'changed' | 'current' | 'refused'

/** The frames one agent of the draw workflow takes (`workflows/sigma-draw.js`'s `statesPerAgent`). */
export const DRAW_STATES_PER_AGENT = 6

/**
 * An agent's tokens, for the estimate the owner reads before the draw: the mean of the first five
 * drawings, 150 k to 310 k each, a screen or a component's few stories an agent.
 */
export const DRAW_TOKENS_PER_AGENT = 210_000

/** The next step of the chain. */
export type InitStep = 'init' | 'update' | 'draw' | 'twins' | 'views' | 'publish' | 'cleanup' | 'done'

/** Where one app stands. `captured`: the commit its canvas stands for; `head`: the app's. `keepsTrees`: whether the canvas keeps the trees an update starts from. */
export type InitStatus = {
  name: string
  captured: string | null
  head: string | null
  keepsTrees: boolean
  toDraw: number
  /** The agents the draw workflow would run, and their estimated tokens. */
  agents: number
  tokens: number
  copies: number
  noBrief: string[]
  /** Each device view's screens to capture, to write and failed; absent when the app has no view. */
  views?: { view: string; toCapture: number; toWrite: number; failed: number }[]
  publish: Record<PublishDoc, PublishState> | null
  kept: number
  next: InitStep
}

/** The screenshots `draw/pictures.json` lists that are still on disk. */
function keptPictures(captureDir: string): number {
  try {
    const listed = (JSON.parse(readFileSync(keptPicturesFileOf(captureDir), 'utf8')) as { pictures?: unknown }).pictures
    return Array.isArray(listed) ? listed.filter((file) => typeof file === 'string' && existsSync(file)).length : 0
  } catch {
    return 0
  }
}

/** A device view's pictures: all kept for the model pass, all deleted by the cleanup. */
const viewPictures = (dir: string): number => (existsSync(path.join(dir, 'images')) ? readdirSync(path.join(dir, 'images')).length : 0)

/** `sigma init --status`: each app's place in the chain, and its next step. */
export function initStatusOf(options: { hub: string; app: string | null }): InitStatus[] {
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  return apps.map((app): InitStatus => {
    let head: string | null = null
    try {
      head = repoState(app.root).commit
    } catch {
      head = null
    }
    const kept = keptPictures(app.captureDir) + (app.views ?? []).reduce((sum, view) => sum + viewPictures(view.dir), 0)
    const record = readCanvasRecord(hub.design, app.name)
    if (record === null) return { name: app.name, captured: null, head, keepsTrees: false, toDraw: 0, agents: 0, tokens: 0, copies: 0, noBrief: [], publish: null, kept, next: 'init' }
    const captured = canvasCommitOf(record)
    const keepsTrees = keptIndexIn(designDirOf(hub.design, app.name)) !== null
    const frames = toDrawOf(hub.hub, app.name)
    const drawable = frames.filter((frame) => frame.copyOf === undefined && frame.brief !== null)
    const toDraw = drawable.length
    const perFile = new Map<string, number>()
    for (const frame of drawable) perFile.set(frame.artboard, (perFile.get(frame.artboard) ?? 0) + 1)
    const agents = [...perFile.values()].reduce((sum, n) => sum + Math.ceil(n / DRAW_STATES_PER_AGENT), 0)
    const copies = frames.filter((frame) => frame.copyOf !== undefined).length
    const noBrief = frames.filter((frame) => frame.copyOf === undefined && frame.brief === null).map((frame) => frame.state)
    const work = viewWorkOf(hub, app)
    const onView = new Set(record.states.flatMap((state) => (state.kind === 'screen' && state.view !== undefined ? [state.id] : [])))
    const planned = planPublish({ hub: hub.hub, app: app.name, stage: false })[0]
    const docs = planned === undefined || 'skipped' in planned ? [] : planned.docs
    const publish = Object.fromEntries(
      docs.map((doc): [PublishDoc, PublishState] => [doc.doc, doc.refused !== undefined ? 'refused' : doc.slug === null ? 'create' : doc.batches.length > 0 || doc.remove.length > 0 ? 'changed' : 'current']),
    ) as Record<PublishDoc, PublishState>
    const next: InitStep =
      head !== captured || !keepsTrees
        ? 'update'
        : toDraw > 0
          ? 'draw'
          : copies > 0
            ? 'twins'
            : work.some((view) => view.toCapture.length > 0 || view.toWrite.length > 0)
              ? 'views'
              : noBrief.some((state) => !onView.has(state))
                ? 'init'
                : Object.values(publish).some((state) => state !== 'current')
                  ? 'publish'
                  : kept > 0 || existsSync(drawDirOf(app.captureDir))
                    ? 'cleanup'
                    : 'done'
    return { name: app.name, captured, head, keepsTrees, toDraw, agents, tokens: agents * DRAW_TOKENS_PER_AGENT, copies, noBrief, ...(work.length === 0 ? {} : { views: work.map((view) => ({ view: view.view, toCapture: view.toCapture.length, toWrite: view.toWrite.length, failed: view.failed.length })) }), publish, kept, next }
  })
}

const statusCount = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** What `sigma init --status` prints: a line per app. */
export function formatInitStatus(apps: readonly InitStatus[]): string {
  return apps
    .map((app) => {
      if (app.captured === null) return `${app.name}: no canvas yet: next: ${app.next}, a full capture, which only a person can ask for\n`
      const at = app.head === app.captured ? `up to ${app.captured.slice(0, 7)}, the app's HEAD` : `up to ${app.captured.slice(0, 7)}, the app is at ${app.head === null ? 'no commit' : app.head.slice(0, 7)}`
      const where = app.keepsTrees ? at : `${at}, its trees not kept yet`
      const cost = app.agents === 0 ? '' : ` (${statusCount(app.agents, 'agent', 'agents')}, about ${(app.tokens / 1_000_000).toFixed(1)} M tokens)`
      const frames = `${statusCount(app.toDraw, 'frame', 'frames')} to draw${cost}, ${statusCount(app.copies, 'copy', 'copies')}${app.noBrief.length === 0 ? '' : `, ${app.noBrief.length} with no brief: ${app.noBrief.join(', ')}`}`
      const publish = app.publish === null ? 'not published' : Object.entries(app.publish).map(([doc, state]) => `${doc}: ${state}`).join(', ')
      const views = (app.views ?? []).map((view) => `; ${view.view}: ${view.toCapture} to capture, ${view.toWrite} to write${view.failed === 0 ? '' : `, ${view.failed} failed`}`).join('')
      return `${app.name}: ${where}: ${frames}${views}; ${publish}; ${statusCount(app.kept, 'picture', 'pictures')} kept: next: ${app.next}\n`
    })
    .join('')
}
