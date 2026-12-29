// ════════════════════════════════════════════════════════════════════════════
//  design · pair: each designed artboard beside what was built, as Sigma captured it
// ════════════════════════════════════════════════════════════════════════════
//
//  `design.mjs pair <folder> [--hub <hub>] [--render <dir>]` (spec 2026-12-09 D9). For each artboard
//  of design.json, in canvas.json's order:
//    - designed: its PNG and size from a render's render.json (render.ts), or the cause it has none;
//    - today: the today artboard that names the same state, when the design has one;
//    - built (new and changed artboards): the picture the hub's last Sigma capture holds of its state.
//      A board with a route and no state is matched to the first state of the screen at that route,
//      from the app's catalog (`<capture>/site/data/catalog.json`). A state the capture does not hold,
//      or holds with no picture, is missing, and says why, as the gate shows one.
//  `states` lists the states the design names, by app and platform: what
//  `sigma recapture --preview --states <ids>` captures again after the build.
//  It reads files only; the capture is Sigma's, run before it.

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { INDEX_FILE, SIDECAR_FILE, STATE_REF, isRecord, readIndex, readSidecar } from './canvas.ts'
import type { Role } from './canvas.ts'
import { captureDirsOf } from './hub.ts'
import { DesignError } from './pack.ts'
import { RENDER_FILE } from './render.ts'
import type { RenderCause, RenderResult } from './render.ts'

/** What was built of a state: its picture in the capture, else why there is none. `failed`: the app has that state, and its capture ended on an error another one would meet again, or is in quarantine. */
export type Built = { app: string | null; platform: string | null; state: string | null; image: string | null; size: { width: number; height: number } | null; missing: string | null; failed?: true }
export type Designed = { png: string | null; size: { width: number; height: number } | null; cause: RenderCause | null }
export type Pair = { file: string; title: string | null; role: Role; state: string | null; route: string | null; designed: Designed; today: string | null; built: Built | null }
export type PairResult = { schema: 1; folder: string; canvas: string | null; boards: Pair[]; states: { app: string; platform: string | null; ids: string[] }[] }

const NO_RENDER: RenderCause = { kind: 'no-chrome', text: 'not rendered: run design.mjs render first' }

type Story = { id: string; platform: string; status: string; image: { hash: string; width: number; height: number } | null; failure: string | null; again: boolean }
/** The failures that may be the moment's, not the screen's: another capture may hold its picture. */
const PASSING_FAILURES = ['timeout', 'unstable', 'stuck', 'window']

/** The stories of an app's capture manifest, or why there are none. */
function storiesOf(captureDir: string): Story[] | string {
  const file = join(captureDir, 'manifest.json')
  if (!existsSync(file)) return `no capture at ${captureDir}: run sigma recapture --preview --states <its states>, or sigma capture --only <its states>, first`
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return `${file} is not JSON`
  }
  const stories = isRecord(raw) && Array.isArray(raw['stories']) ? raw['stories'] : []
  return stories.filter(isRecord).map((story) => {
    const image = isRecord(story['image']) && typeof story['image']['hash'] === 'string' ? (story['image'] as { hash: string; width: number; height: number }) : null
    const failure = isRecord(story['failure']) && typeof story['failure']['reason'] === 'string' ? story['failure']['reason'] : null
    return { id: String(story['id']), platform: String(story['platform']), status: String(story['status']), image, failure, again: isRecord(story['failure']) && PASSING_FAILURES.includes(String(story['failure']['class'])) }
  })
}

/** The first state of the screen at `route` in an app's catalog, or null. */
function stateOfRoute(captureDir: string, route: string): string | null {
  for (const file of [join(captureDir, 'site', 'data', 'catalog.json'), join(captureDir, 'catalog.json')]) {
    if (!existsSync(file)) continue
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      const screens = isRecord(raw) && isRecord(raw['screens']) && Array.isArray(raw['screens']['screens']) ? raw['screens']['screens'] : isRecord(raw) && Array.isArray(raw['screens']) ? raw['screens'] : []
      for (const screen of screens) {
        if (!isRecord(screen) || screen['route'] !== route || !Array.isArray(screen['variants'])) continue
        const first = screen['variants'].find((variant) => isRecord(variant) && typeof variant['storyId'] === 'string')
        if (isRecord(first)) return String(first['storyId'])
      }
    } catch {
      // a catalog that does not read places no route
    }
  }
  return null
}

/**
 * Pairs every artboard of `folder` with its render and, with a hub, its capture. `states`: every state to
 * capture so that each has a picture, by app and platform (null: the app was never captured).
 */
export function pairDesign(folderArg: string, { hub = null, render = null }: { hub?: string | null; render?: string | null } = {}): PairResult {
  const folder = resolve(folderArg)
  const readJson = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(join(folder, file), 'utf8'))
    } catch {
      throw new DesignError(`${join(folder, file)}: missing or not JSON`, 1)
    }
  }
  const { index, faults } = readIndex(readJson(INDEX_FILE))
  if (index === null) throw new DesignError(faults.join('; '), 1)
  const { sidecar, faults: sideFaults } = readSidecar(readJson(SIDECAR_FILE), new Set(Object.keys(index.boards)))
  if (sidecar === null) throw new DesignError(sideFaults.join('; '), 1)
  let rendered: RenderResult | null = null
  const renderDir = render === null ? null : resolve(render)
  if (renderDir !== null) {
    try {
      rendered = JSON.parse(readFileSync(join(renderDir, RENDER_FILE), 'utf8')) as RenderResult
    } catch {
      throw new DesignError(`${join(renderDir, RENDER_FILE)}: missing or not JSON: run design.mjs render first`, 1)
    }
  }
  const dirs = hub === null ? null : captureDirsOf(hub)
  const stories = new Map<string, Story[] | string>()
  const storiesAt = (app: string): Story[] | string => {
    if (dirs === null) return 'no Sigma hub was given: pair reads the capture with --hub <hub>'
    if (typeof dirs === 'string') return dirs
    const dir = dirs.get(app)
    if (dir === undefined) return `the hub's sigma block has no app ${app}`
    if (!stories.has(app)) stories.set(app, storiesOf(dir))
    return stories.get(app) as Story[] | string
  }
  const builtOf = (state: string | null, route: string | null): Built => {
    const none = (missing: string, at: Partial<Built> = {}): Built => ({ app: null, platform: null, state: null, image: null, size: null, missing, ...at })
    let app: string
    let platform: string | null
    let id: string
    const ref = state === null ? null : STATE_REF.exec(state)
    if (ref !== null) {
      app = ref[1] as string
      platform = ref[2] as string
      id = ref[3] as string
    } else if (route !== null) {
      if (dirs === null || typeof dirs === 'string') return none(typeof dirs === 'string' ? dirs : 'no Sigma hub was given: pair reads the capture with --hub <hub>')
      const found = [...dirs].map(([name, dir]) => ({ name, id: stateOfRoute(dir, route) })).find((entry) => entry.id !== null)
      if (found === undefined) return none(`a new screen: no state of the catalog has its route ${route} yet: build it, then capture it`)
      app = found.name
      id = found.id as string
      platform = null
    } else return none('it names no state and no route: design.json ties it to nothing Sigma captures')
    const at = { app, platform, state: id }
    const list = storiesAt(app)
    if (typeof list === 'string') return none(list, at)
    const story = list.find((entry) => entry.id === id && (platform === null || entry.platform === platform))
    if (story === undefined) return none(`the capture holds no state ${id}${platform === null ? '' : ` on ${platform}`}: it was never captured, or it no longer exists`, at)
    const where = { ...at, platform: story.platform }
    if (story.status !== 'captured' || story.image === null) return none(`its capture ${story.status === 'captured' ? 'recorded no picture' : `is ${story.status}${story.failure === null ? '' : `: ${story.failure}`}`}`, { ...where, ...(story.status === 'captured' || story.again ? {} : { failed: true as const }) })
    const dir = (dirs as Map<string, string>).get(app) as string
    const image = join(dir, 'images', `${story.image.hash}.png`)
    if (!existsSync(image)) return none(`its picture ${story.image.hash}.png is not in ${join(dir, 'images')}`, where)
    return { ...where, image, size: { width: story.image.width, height: story.image.height }, missing: null }
  }
  const boards: Pair[] = []
  for (const file of index.order) {
    const meta = sidecar.boards[file]
    if (meta === undefined) continue
    const entry = rendered?.artboards.find((board) => board.file === file) ?? null
    const designed: Designed = entry === null
      ? { png: null, size: null, cause: rendered === null ? NO_RENDER : { kind: 'script-error', text: `${RENDER_FILE} does not name it: render again` } }
      : { png: entry.png === null || renderDir === null ? null : join(renderDir, entry.png), size: entry.size, cause: entry.cause }
    const state = meta.state ?? null
    const route = meta.route ?? null
    const todayFile = meta.role === 'today' ? null : index.order.find((other) => other !== file && sidecar.boards[other]?.role === 'today' && state !== null && sidecar.boards[other]?.state === state) ?? null
    const title = isRecord(index.boards[file]) && typeof index.boards[file]['title'] === 'string' ? (index.boards[file]['title'] as string) : null
    boards.push({ file, title, role: meta.role, state, route, designed, today: todayFile, built: meta.role === 'today' ? null : builtOf(state, route) })
  }
  const states: PairResult['states'] = []
  const add = (app: string, platform: string | null, id: string): void => {
    let group = states.find((entry) => entry.app === app && entry.platform === platform)
    if (group === undefined) states.push((group = { app, platform, ids: [] }))
    if (!group.ids.includes(id)) group.ids.push(id)
  }
  for (const [file, meta] of Object.entries(sidecar.boards)) {
    const ref = meta.state === null ? null : STATE_REF.exec(meta.state)
    if (ref !== null) {
      add(ref[1] as string, ref[2] as string, ref[3] as string)
      continue
    }
    // a screen known by its route: the state the catalog has for it, captured before or not
    const built = boards.find((board) => board.file === file)?.built
    if (built?.app == null || built.state === null) continue
    const list = storiesAt(built.app)
    add(built.app, built.platform ?? (typeof list === 'string' ? null : (list[0]?.platform ?? null)), built.state)
  }
  return { schema: 1, folder, canvas: sidecar.canvas === null ? null : sidecar.canvas.slug, boards, states }
}
