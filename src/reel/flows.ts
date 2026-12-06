// reel · the user flows a run reaches, for video out's "See it run" (spec D13). A flow is one user flows
// map (docs/architecture/<name>.flows.json, the code graph's format: tools/graph/lib/flows.mjs), one
// journey of the product. The run reaches it when a file it changed (landed.jsonl) is a source of one
// of its states or steps, a state's screen file, or a path of a state's feature: the states and steps
// `graph.mjs flows touched` names, through the same library, loaded at run time from beside the engine.
// A screen named by its route is tied to its file by the code graph's index only; without it, the facts
// say so.
//
// How a map is filmed is its `film` field, the one field the graph's format leaves to video out:
//   { "test": "<target>/<class>/<method>", "project": "<path>.xcodeproj", "scheme": "<name>", "device"?: "<simulator>" }
//      a native iOS flow: its UI test, replayed and recorded by `reel film ios` (project: from the root;
//      device: else REEL_DEVICE, else the booted simulator);
//   { "walk": "<file>.walk.json" }
//      a web flow: a walk file (reel walk's format), from the map's folder.
// Each reached flow with a film has its clip at <reel folder>/clips/<id>.mp4 and the command that films
// it. A clip on disk is a clip scene; a flow not filmed yet, or with no film, is a row, and the facts'
// `missing` names what it lacks: its film, or a UI test. A clip older than the run's last landing
// (landed.jsonl's time) is stale: it shows the app before the run's last change, so it is filmed again.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkWalk } from './types.ts'
import type { ClipScene } from './types.ts'

/** How one flow is filmed: its UI test (a native iOS app) or its walk file (a web app). */
export type FlowFilm = { how: 'ios'; test: string; project: string; scheme: string; device: string | null } | { how: 'walk'; walk: string }

/**
 * One flow the run reaches. `reached`: the changed files that reach it; `touched`: the states and
 * steps they serve; `clip`: where its film goes, from the reel's folder; `filmed`: that clip is on
 * disk, and no older than the run's last landing; `stale`: it is on disk, and older; `command`: what
 * films it; `problem`: why its film field is refused.
 */
export type FlowPick = { id: string; title: string; map: string; reached: string[]; touched: string[]; film: FlowFilm | null; problem: string | null; clip: string | null; filmed: boolean; stale: boolean; command: string[] | null }

/**
 * The user flows as video out read them. `maps`: the maps found; `changed`: the files the run changed
 * (null: not known); `refused`: the maps that do not validate; `routes`: the screens named by their
 * route that no index tied to a file, in the maps not reached; `why`: why no map was read.
 */
export type FlowFacts = { dir: string; maps: number; index: boolean; changed: number | null; flows: FlowPick[]; notReached: string[]; refused: { map: string; why: string }[]; routes: number; why?: string }

/** A file the run changed: its repository (as the loop names it) and its path in it. */
export type FlowChanged = { repo: string | null; path: string }

/** The code graph's library, beside the engine: the installed plugin is the whole repository. */
export const FLOW_GRAPH_LIB = fileURLToPath(new URL('../graph/lib/', import.meta.url))
const FLOW_FEATURES = fileURLToPath(new URL('../../scripts/features.mjs', import.meta.url))
/** The engine itself, as the commands that film a flow run it. */
const FLOW_ENGINE = fileURLToPath(import.meta.url)

type FlowScreen = { repo: string; file: string }
type FlowMap = { file: string; doc?: Record<string, unknown>; error?: string }
type FlowLib = {
  readFlows: (dir: string) => FlowMap[]
  validate: (doc: unknown) => { errors: string[] }
  bindScreens: (doc: unknown, idx: unknown) => { screenOf: Map<string, FlowScreen[]> }
  touchedFlows: (doc: unknown, changed: { repo: string; path: string }[], opts: { screenOf: Map<string, FlowScreen[]>; features: Map<string, RegExp[]>; repos: string[] }) => { kind: string; label: string; files: string[] }[]
  loadFlowIndex: (db: unknown) => unknown
  parseSource: (s: string, repos: string[]) => { repo?: string; path: string } | null
  loadProject: (root: string) => { repos: { name: string; abs: string }[]; architectureDir: string; dbPath: string }
  openStore: (file: string, opts: { readOnly: boolean }) => Promise<{ close: () => void }>
  globRe: ((pattern: string) => RegExp) | null
}

async function flowLib(): Promise<FlowLib> {
  const load = async (file: string) => (await import(pathToFileURL(file).href)) as Record<string, unknown>
  const [flows, arch, project, store] = await Promise.all(['flows.mjs', 'arch.mjs', 'project.mjs', 'store.mjs'].map((f) => load(join(FLOW_GRAPH_LIB, f))))
  const features = await load(FLOW_FEATURES).catch(() => ({}) as Record<string, unknown>)
  return { ...flows, parseSource: arch!.parseSource, loadProject: project!.loadProject, openStore: store!.openStore, globRe: (features.globRe as FlowLib['globRe']) ?? null } as FlowLib
}

const flowObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const flowText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
/** A path as the facts show it: from the root, with forward slashes. */
const flowShown = (file: string, root: string): string => relative(root, file).split('\\').join('/') || '.'
/** Whether a path lies outside the root: as written, or once its links are followed (when it exists). */
export function flowOutside(file: string, root: string): boolean {
  const out = (from: string, to: string) => {
    const r = relative(from, to)
    return r === '' || r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r)
  }
  if (out(resolve(root), resolve(file))) return true
  try {
    return out(realpathSync(root), realpathSync(file))
  } catch {
    return false // not there: the caller says so
  }
}
/** A screen named by its file rather than its route: a path with a folder and an extension. */
const flowIsFile = (screen: string): boolean => /\//.test(screen.replace(/^[^:/]+:/, '')) && /\.[A-Za-z0-9]+$/.test(screen)

/**
 * A map's `film` field: how it is filmed, or why the field is refused. `mapDir`: the map's folder (a
 * walk's file is read from it); `root`: the project's root (an Xcode project is found from it).
 */
export function flowFilmOf(raw: unknown, { mapDir, root }: { mapDir: string; root: string }): { film: FlowFilm | null; problem: string | null } {
  if (raw === undefined) return { film: null, problem: null }
  const refuse = (problem: string) => ({ film: null, problem })
  if (!flowObject(raw)) return refuse('film: must be an object: { test, project, scheme } for a UI test, or { walk } for a walk file')
  if (raw.test !== undefined && raw.walk !== undefined) return refuse('film: give a test or a walk, not both')
  const known = raw.walk !== undefined ? ['walk'] : ['test', 'project', 'scheme', 'device']
  for (const key of Object.keys(raw)) if (!known.includes(key)) return refuse(`film.${key}: is not a field here`)
  if (raw.walk !== undefined) {
    if (!flowText(raw.walk)) return refuse('film.walk: must be the walk file, from the map\'s folder')
    const file = resolve(mapDir, raw.walk)
    const shown = flowShown(file, root)
    if (flowOutside(file, root)) return refuse(`film.walk: ${raw.walk} lies outside the project`)
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      return refuse(existsSync(file) ? `film.walk: ${shown} cannot be read: ${(error as Error).message}` : `film.walk: no such file ${shown}`)
    }
    const { problems } = checkWalk(parsed)
    return problems.length ? refuse(`film.walk: ${shown} is refused: ${problems[0]}`) : { film: { how: 'walk', walk: shown }, problem: null }
  }
  for (const key of ['test', 'project', 'scheme']) if (raw[key] === undefined) return refuse(`film.${key}: is missing`)
  if (!flowText(raw.test) || !/^[^/\s]+\/[^/\s]+(\/[^/\s]+)?$/.test(raw.test)) return refuse('film.test: the UI test as -only-testing names it, <target>/<class>[/<method>]')
  if (!flowText(raw.project) || !/\.(xcodeproj|xcworkspace)\/?$/.test(raw.project)) return refuse('film.project: must name an .xcodeproj or an .xcworkspace, from the root')
  if (flowOutside(resolve(root, raw.project), root)) return refuse(`film.project: ${raw.project} lies outside the project`)
  if (!existsSync(resolve(root, raw.project))) return refuse(`film.project: no such project ${raw.project}`)
  if (!flowText(raw.scheme)) return refuse('film.scheme: must be the scheme that runs the UI test')
  if (raw.device !== undefined && !flowText(raw.device)) return refuse('film.device: must be a simulator\'s name or UDID')
  return { film: { how: 'ios', test: raw.test, project: raw.project, scheme: raw.scheme, device: flowText(raw.device) ? raw.device : null }, problem: null }
}

/** A command as one shell line: each argument quoted unless it is plain. */
export const flowShell = (argv: readonly string[]): string => argv.map((a) => (/^[\w./=:@%+,-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ')

/**
 * The user flows a run reaches, read from the maps under the project's architecture folder
 * (graph.architectureDir, docs/architecture by default). `out`: the reel's folder, where each clip
 * goes; `changed`: the files the run changed, null when not known; `since`: when the run's last task
 * landed (ms), a clip from before it being stale; null when not known. Reads only: never indexes.
 */
export async function flowRead({ root, out, changed, since = null, env = process.env }: { root: string; out: string; changed: FlowChanged[] | null; since?: number | null; env?: NodeJS.ProcessEnv }): Promise<FlowFacts> {
  const base: FlowFacts = { dir: 'docs/architecture', maps: 0, index: false, changed: changed ? new Set(changed.map((c) => `${c.repo}:${c.path}`)).size : null, flows: [], notReached: [], refused: [], routes: 0 }
  let lib: FlowLib
  try {
    lib = await flowLib()
  } catch (error) {
    return { ...base, why: `the user flows library did not load from ${FLOW_GRAPH_LIB}: ${(error as Error).message}` }
  }
  let project: { repos: { name: string; abs: string }[]; architectureDir: string; dbPath: string | null }
  try {
    project = lib.loadProject(root)
  } catch {
    project = { repos: [{ name: basename(root), abs: root }], architectureDir: join(root, 'docs', 'architecture'), dbPath: null }
  }
  const dir = flowShown(project.architectureDir, root)
  const maps = lib.readFlows(project.architectureDir)
  if (maps.length === 0) return { ...base, dir, why: `no user flows map in ${dir}` }
  if (!changed) return { ...base, dir, maps: maps.length }

  // the index ties a screen named by its route to its file: read as it is, never refreshed here
  let index: unknown = null
  if (project.dbPath && existsSync(project.dbPath)) {
    try {
      const db = await lib.openStore(project.dbPath, { readOnly: true })
      try {
        index = lib.loadFlowIndex(db)
      } finally {
        db.close()
      }
    } catch {
      index = null
    }
  }
  const names = project.repos.map((r) => r.name)
  // a feature's paths, from each repository's feature map (docs/features.json), as the graph reads them
  const features = new Map<string, RegExp[]>()
  if (lib.globRe) {
    for (const r of project.repos) {
      try {
        const fm = JSON.parse(readFileSync(join(r.abs, 'docs', 'features.json'), 'utf8')) as { features?: { id?: unknown; paths?: unknown }[] }
        for (const f of fm.features ?? []) if (flowText(f.id) && Array.isArray(f.paths)) features.set(f.id, f.paths.filter(flowText).map(lib.globRe))
      } catch {
        // no feature map in this repository
      }
    }
  }
  // the loop names a repository as the config does; a project of one repository is that one
  const files = changed.map((c) => ({ repo: c.repo && names.includes(c.repo) ? c.repo : names.length === 1 ? names[0]! : (c.repo ?? names[0]!), path: c.path }))
  const facts: FlowFacts = { ...base, dir, maps: maps.length, index: index !== null }
  for (const m of maps) {
    const shown = flowShown(join(project.architectureDir, m.file), root)
    const errors = m.error ? [m.error] : lib.validate(m.doc).errors
    if (errors.length > 0 || !m.doc) {
      facts.refused.push({ map: shown, why: errors[0] ?? 'it is no map' })
      continue
    }
    const doc = m.doc
    const id = m.file.replace(/\.flows\.json$/, '').replace(/[^A-Za-z0-9._-]+/g, '-')
    const screenOf = index ? new Map(lib.bindScreens(doc, index).screenOf) : new Map<string, FlowScreen[]>()
    let routes = 0
    for (const st of Array.isArray(doc.states) ? doc.states : []) {
      if (!flowObject(st) || !flowText(st.screen) || !flowText(st.id) || screenOf.has(st.id)) continue
      if (!flowIsFile(st.screen)) {
        routes++
        continue
      }
      const p = lib.parseSource(st.screen, names)
      if (p) screenOf.set(st.id, [{ repo: p.repo ?? names[0]!, file: p.path }])
    }
    const touched = lib.touchedFlows(doc, files, { screenOf, features, repos: names })
    if (touched.length === 0) {
      facts.notReached.push(id)
      facts.routes += routes
      continue
    }
    const { film, problem } = flowFilmOf(doc.film, { mapDir: dirname(join(project.architectureDir, m.file)), root })
    const clip = film ? `clips/${id}.mp4` : null
    const command = !film
      ? null
      : film.how === 'ios'
        ? ['node', FLOW_ENGINE, 'film', 'ios', '--project', resolve(root, film.project), '--scheme', film.scheme, '--test', film.test, '--device', film.device ?? (env.REEL_DEVICE?.trim() || 'booted'), '--out', join(out, clip!)]
        : ['node', FLOW_ENGINE, 'walk', resolve(root, film.walk), join(out, clip!)]
    const filmedFile = clip ? join(out, clip) : null
    const onDisk = filmedFile !== null && existsSync(filmedFile) && statSync(filmedFile).size > 0
    const stale = onDisk && since !== null && statSync(filmedFile!).mtimeMs < since
    const reached = [...new Set(touched.flatMap((t) => t.files))].map((f) => (names.length === 1 ? f.replace(/^[^:]+:/, '') : f))
    facts.flows.push({
      id,
      title: flowText(doc.title) ? doc.title : id,
      map: shown,
      reached,
      touched: touched.map((t) => `${t.kind} "${t.label}"`),
      film,
      problem,
      clip,
      filmed: onDisk && !stale,
      stale,
      command,
    })
  }
  return facts
}

/** One fact of "See it run", as the facts step pushes it. */
type FlowItem = { kind: string; text: string; cause?: string | null; detail?: string | null; missing?: string | null; from: string | null }

const flowPlural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * "See it run" from the flows read: each reached flow filmed (`film`, a clip scene), not filmed yet
 * (`unfilmed`) or with nothing that films it (`no-test`); else why there is none. Then what the facts
 * name as missing: each film, each UI test, each map refused, and the index when routes went unmatched.
 */
export function flowSeeItRun(flows: FlowFacts | null): { items: FlowItem[]; missing: { what: string; why: string }[] } {
  if (!flows) return { items: [{ kind: 'not-read', text: 'No film of the app', missing: 'the user flows were not read', from: null }], missing: [] }
  if (flows.why) return { items: [{ kind: 'no-map', text: 'No film of the app', missing: `${flows.why}: nothing names the flows to film`, from: null }], missing: [] }
  if (flows.changed === null) return { items: [{ kind: 'not-reached', text: 'The user flows the run reaches are not known', missing: 'no landed.jsonl: the files the run changed are not known', from: null }], missing: [] }
  const items: FlowItem[] = []
  const missing: { what: string; why: string }[] = []
  for (const p of flows.flows) {
    const from = p.map
    if (p.film && p.filmed) items.push({ kind: 'film', text: p.title, detail: p.film.how === 'ios' ? `filmed from its UI test ${p.film.test}` : `filmed from its walk ${p.film.walk}`, from })
    else if (p.film && p.stale) {
      items.push({ kind: 'unfilmed', text: `${p.title}: filmed before the run's last change`, missing: `its clip at ${p.clip} is older than the run's last landing: run its film command again, then facts out again`, from })
      missing.push({ what: `the film of "${p.title}"`, why: "its clip is older than the run's last landing: run its command again (facts.json, flows), then facts out again" })
    } else if (p.film) {
      items.push({ kind: 'unfilmed', text: `${p.title}: not filmed yet`, missing: `no clip at ${p.clip}: run its film command, then facts out again`, from })
      missing.push({ what: `the film of "${p.title}"`, why: 'not filmed yet: run its command (facts.json, flows), then facts out again' })
    } else if (p.problem) {
      items.push({ kind: 'no-test', text: `${p.title}: nothing films it`, cause: `its film field is refused: ${p.problem}`, from })
      missing.push({ what: `the film of "${p.title}"`, why: `its film field in ${p.map} is refused: ${p.problem}` })
    } else {
      items.push({ kind: 'no-test', text: `${p.title}: nothing films it`, missing: 'no UI test and no walk file: name one in its map, under film', from })
      missing.push({ what: `a UI test for "${p.title}"`, why: `the run reaches this flow, and nothing films it: add a UI test (a native iOS app) or a walk file (a web app), and name it under film in ${p.map}` })
    }
  }
  if (items.length === 0) {
    const valid = flows.maps - flows.refused.length
    items.push({ kind: 'not-reached', text: 'No user flow is reached by this change', detail: `the ${flowPlural(flows.changed, 'file the run changed reaches', 'files the run changed reach')} none of the ${flowPlural(valid, 'user flows map', 'user flows maps')}`, from: null })
  }
  for (const r of flows.refused) missing.push({ what: r.map, why: `this user flows map does not validate, so no flow of it is chosen: ${r.why}` })
  if (!flows.index && flows.routes > 0) missing.push({ what: "the code graph's index", why: `${flowPlural(flows.routes, 'screen of the user flows maps is', 'screens of the user flows maps are')} named by ${flows.routes === 1 ? 'its route' : 'their route'}: without the index, a change to ${flows.routes === 1 ? 'its file' : 'their files'} is not seen (node tools/graph/graph.mjs index builds it)` })
  return { items, missing }
}

/**
 * A clip scene for each filmed flow's item (kind `film`), `max` at most, in order: each item placed on
 * its scene. Its words are the narrator's; its clip is found from the reel's folder.
 */
export function flowClipScenes(flows: FlowFacts | null, items: readonly { id: string; kind: string; from: string | null }[], placed: Record<string, string>, persona: string, max: number): ClipScene[] {
  const scenes: ClipScene[] = []
  for (const i of items) {
    const pick = i.kind === 'film' ? flows?.flows.find((p) => p.map === i.from) : undefined
    if (!pick?.clip || scenes.length >= max) continue
    const id = `run-clip-${scenes.length + 1}`
    placed[i.id] = id
    scenes.push({ kind: 'clip', id, persona, say: '', label: '', heading: '', clip: pick.clip })
  }
  return scenes
}
