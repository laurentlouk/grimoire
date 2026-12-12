// ════════════════════════════════════════════════════════════════════════════
//  sigma · MCP tools: a copied reference resolved to the code, and what a change reaches
// ════════════════════════════════════════════════════════════════════════════
//
//  Every tool reads the hub (its `sigma` block, hub.ts), each app's capture folder, its catalog
//  (`<capture>/site/data/catalog.json`), the `sigma.json` of its canvas (`<design>/<app>/`), and the
//  app's source as it is now. A reference is the one each element of the app's canvas carries
//  (refs.ts). None writes, except a resolved element's crop of a picture a feature's capture still
//  holds, saved in `sigma-crops` under the OS temp folder and nowhere else.
//
//  A manifest is data, not a path to follow: a tree it names must lie inside the capture folder, an
//  image hash must be hex (the content address a capture writes). A file that is not JSON is named
//  in the error, never shown.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createFsStore } from '../capture/store.ts'
import { readBuildConfig } from '../config.ts'
import { hubApp, readHub, type Hub, type HubApp } from '../hub.ts'
import { cropRaster, decodePng, encodePng } from '../png.ts'
import { recaptureSelection, type ReachCatalog } from '../reach.ts'
import { elementPaths, formatRef, parseRef, resolveElementPath } from '../refs.ts'
import { findDeclarations } from '../sources.ts'
import { capturedAt, viewStateId } from '../views.ts'
import { PLATFORMS, type CollectedTree, type Manifest, type ManifestStory, type Platform, type TreeNode } from '../types.ts'

export type ToolParam = { type: string; description: string; items?: { type: string } }
export type ToolSpec = { name: string; description: string; params: Record<string, ToolParam>; required?: string[] }
export type ToolAnswer = { text: string; image?: { data: string; mimeType: 'image/png' } }

export const TOOLS: ToolSpec[] = [
  {
    name: 'sigma_resolve',
    description:
      "Resolve a Sigma element reference (sigma://<app>/<platform>/<state>#<element path>, copied from an element of the app's canvas, its data-sigma-ref; any text after it is ignored) to the code: the component that renders the element and its file:line (the nearest owner the app declares), the owners chain, the element as captured (type, testID, text, classes, box, computed style, children), where the canvas draws it (canvas: the artboard, or the component's preview; null with no canvas, one of another platform or an unreadable sigma.json, and canvasNote says why), and a crop of the captured screenshot while a feature's capture still holds it. Read the file at file:line before editing.",
    params: {
      ref: { type: 'string', description: 'The reference, as copied from the canvas.' },
      crop: { type: 'boolean', description: 'Include the crop of the screenshot as an image (default true).' },
    },
    required: ['ref'],
  },
  {
    name: 'sigma_find',
    description: "Search the apps: components by name (each app's catalog), and captured elements by text, testID or owner component, each with its reference for sigma_resolve, the one its element on the canvas carries.",
    params: {
      query: { type: 'string', description: 'A component name, a text shown on screen, or a testID; case-insensitive, part of it is enough.' },
      app: { type: 'string', description: 'Only this app of the sigma block.' },
      limit: { type: 'number', description: 'At most this many elements (default 20).' },
    },
    required: ['query'],
  },
  {
    name: 'sigma_states',
    description: 'The captured states (stories, pages) whose imports reach the given files, per app: what `sigma recapture` would capture again after editing them. Files are relative to the app root, or absolute.',
    params: {
      files: { type: 'array', items: { type: 'string' }, description: 'The changed files.' },
      app: { type: 'string', description: 'Only this app of the sigma block.' },
    },
    required: ['files'],
  },
  {
    name: 'sigma_status',
    description:
      "What the hub's Sigma has: each app of the sigma block, its capture (commit, counts and seconds per platform, where the last run's time went: in all, Metro's start, the devices' preparation), its board, its last recapture (with its timing), and the board of all apps.",
    params: {},
  },
]

const readJsonAt = <T>(file: string): T => {
  const text = readFileSync(file, 'utf8')
  try {
    return JSON.parse(text) as T
  } catch {
    // The parser's message quotes the text: never shown.
    throw new Error(`${file} is not valid JSON`)
  }
}

/** A file an app's manifest names, inside its capture folder; refused when it would lead out of it. */
function captureFile(app: HubApp, named: string): string {
  const file = path.resolve(app.captureDir, named)
  const relative = path.relative(app.captureDir, file)
  if (path.isAbsolute(named) || named.split(/[\\/]/).includes('..') || relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${app.name}'s manifest names a file outside its capture folder: ${named}`)
  }
  return file
}

/** A content address, as a capture writes one: hex. */
const IMAGE_HASH = /^[0-9a-f]{1,64}$/

/** Where crops are saved: this folder of the temp folder, and nowhere else. */
const cropsDir = (): string => path.join(tmpdir(), 'sigma-crops')
const appCatalogFile = (app: HubApp): string => path.join(app.captureDir, 'site', 'data', 'catalog.json')

/** What the tools read of an app's catalog. */
type CatalogLike = Omit<ReachCatalog, 'components'> & { components: { id: string; name: string; file: string; variants: { storyId: string; storyFile: string }[] }[] }

const readAppCatalog = (app: HubApp): CatalogLike | null => (existsSync(appCatalogFile(app)) ? readJsonAt<CatalogLike>(appCatalogFile(app)) : null)

const readAppManifest = (app: HubApp): Manifest => {
  const file = path.join(app.captureDir, 'manifest.json')
  if (!existsSync(file)) throw new Error(`${app.name} is not captured yet: no ${file}`)
  return readJsonAt<Manifest>(file)
}

/** The states captured in a folder of the app: its own, from its manifest; a device view's (views.ts), from its journal, which every capture of the view adds to. */
const statesIn = (app: HubApp, dir: string): ManifestStory[] => (dir === app.captureDir ? readAppManifest(app).stories : createFsStore(dir).list('ios'))

const unitOfPlatform = (platform: Platform): string => (platform === 'web' ? 'px' : 'pt')
const roundTo2 = (n: number): number => Math.round(n * 100) / 100

/** One line about an element: its innermost owner, what it is, its text. */
const elementSummary = (node: TreeNode, platform: Platform, owner: string | null): string => {
  const box = node.box === null ? '' : ` ${roundTo2(node.box.width)}×${roundTo2(node.box.height)} ${unitOfPlatform(platform)}`
  const text = node.text === null ? '' : ` "${node.text.replace(/\s+/g, ' ').trim().slice(0, 40)}"`
  return [owner, `${node.type}${box}${text}`].filter((part) => part !== null).join(' · ')
}

/** A crop of the screenshot under the element, saved under the temp folder. */
function elementCrop(app: HubApp, story: ManifestStory, tree: CollectedTree, node: TreeNode): { file: string; pixels: { left: number; top: number; width: number; height: number }; png: Buffer } | null {
  if (story.image === null || node.box === null) return null
  if (!IMAGE_HASH.test(story.image.hash)) throw new Error(`${app.name}'s manifest names an image hash that is not hex: ${story.image.hash}`)
  const picture = captureFile(app, path.join('images', `${story.image.hash}.png`))
  // Main keeps no picture (spec D1): an element with none is answered without its crop.
  if (!existsSync(picture)) return null
  const raster = decodePng(readFileSync(picture))
  const scale = tree.window.scale
  const left = Math.max(0, Math.round(node.box.x * scale))
  const top = Math.max(0, Math.round(node.box.y * scale))
  const width = Math.min(raster.width - left, Math.round(node.box.width * scale))
  const height = Math.min(raster.height - top, Math.round(node.box.height * scale))
  if (width <= 0 || height <= 0) return null
  const png = encodePng(cropRaster(raster, { x: left, y: top, width, height }))
  const dir = cropsDir()
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${story.image.hash}-${left}x${top}x${width}x${height}.png`)
  if (path.dirname(file) !== dir) throw new Error(`a crop would be written outside ${dir}: ${file}`)
  writeFileSync(file, png)
  return { file, pixels: { left, top, width, height }, png }
}

/** A state of an app canvas's `sigma.json`: a screen's artboard, or a component's variant. */
type CanvasStateLike = { id: string; kind: 'screen'; artboard: string } | { id: string; kind: 'component'; component: string; variant: string }

type CanvasPlace = { folder: string; file: string; component?: string; variant?: string }

/**
 * Where the app's canvas draws a state on `platform`: the folder `sigma init` wrote, and the file in
 * it (a screen's artboard, a component's preview). The canvas is extra to the answer: with none,
 * one of another platform, a `sigma.json` that cannot be read or a state it does not hold, it is
 * null, and the note says why.
 */
function canvasOf(hub: Hub, app: HubApp, platform: Platform, stateId: string): { canvas: CanvasPlace | null; canvasNote: string | null } {
  const none = (why: string): { canvas: null; canvasNote: string } => ({ canvas: null, canvasNote: why })
  const folder = path.join(hub.design, app.name)
  const file = path.join(folder, 'sigma.json')
  if (!existsSync(file)) return none('no app canvas yet: sigma init writes it')
  let sidecar: { platform?: unknown; states?: unknown }
  try {
    sidecar = readJsonAt<{ platform?: unknown; states?: unknown }>(file)
  } catch (error) {
    return none(`sigma.json could not be read: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (sidecar === null || typeof sidecar !== 'object' || !Array.isArray(sidecar.states)) return none('sigma.json could not be read: it holds no states')
  if (sidecar.platform !== platform) return none(`the canvas is drawn from ${typeof sidecar.platform === 'string' ? sidecar.platform : 'another platform'}`)
  const state = (sidecar.states as CanvasStateLike[]).find((entry) => entry !== null && typeof entry === 'object' && entry.id === stateId)
  if (state === undefined) return none(`the canvas does not hold ${stateId}: run sigma init again`)
  if (state.kind === 'screen') return typeof state.artboard === 'string' && state.artboard !== '' ? { canvas: { folder, file: state.artboard }, canvasNote: null } : none(`the canvas names no artboard for ${stateId}`)
  if (typeof state.component !== 'string' || state.component === '') return none(`the canvas names no component for ${stateId}`)
  return { canvas: { folder, file: `system/project/components/${state.component}/preview.html`, component: state.component, variant: state.variant }, canvasNote: null }
}

function resolveTool(hub: Hub, args: Record<string, unknown>): ToolAnswer {
  const ref = parseRef(typeof args['ref'] === 'string' ? args['ref'] : '')
  const app = hubApp(hub, ref.app)
  // A device view's state is its view's capture of its screen (views.ts).
  const at = capturedAt(app, ref.state)
  const taken = { ...app, captureDir: at.dir }
  const story = statesIn(app, at.dir).find((entry) => entry.id === at.story && entry.platform === ref.platform && entry.tree !== null)
  if (story === undefined || story.tree === null) throw new Error(`${app.name} has no capture of ${ref.state} on ${ref.platform}`)
  const tree = readJsonAt<CollectedTree>(captureFile(taken, story.tree))
  const node = resolveElementPath(tree, ref.path)
  if (node === null) throw new Error(`no element ${ref.path} in ${ref.state} on ${ref.platform}: the screen changed since it was copied? sigma_find finds it again`)
  const config = readBuildConfig(app.buildConfig)
  const catalog = readAppCatalog(app)
  const prefer = new Map((catalog?.components ?? []).map((component) => [component.name, component.file]))
  const found = findDeclarations(app.root, node.owners, { prefer, skipAtRoot: config.skipAtRoot })
  const owners = node.owners.map((name) => {
    const at = found.get(name) ?? null
    return { name, at: at === null ? null : `${at.file}:${at.line}` }
  })
  const nearest = [...owners].reverse().find((owner) => owner.at !== null) ?? null
  const component =
    nearest === null
      ? null
      : { name: nearest.name, at: nearest.at, catalogId: catalog?.components.find((entry) => entry.name === nearest.name && nearest.at?.startsWith(`${entry.file}:`))?.id ?? null }
  const paths = elementPaths(tree)
  const childName = (child: TreeNode): string => {
    const own = paths.get(child) ?? ''
    const segment = own.slice(own.lastIndexOf('/') + 1).replace(/\[\d+\]$/, '')
    return `${decodeURIComponent(segment.startsWith('@') ? segment.slice(1) : segment)}${child.text === null ? '' : ` "${child.text.slice(0, 40)}"`}`
  }
  const crop = args['crop'] === false ? null : elementCrop(taken, story, tree, node)
  const answer = {
    ref: formatRef(ref),
    app: app.name,
    platform: ref.platform,
    state: { id: ref.state, title: story.title, name: story.name, ...(at.view === null ? {} : { view: at.view.label }) },
    component,
    owners,
    element: {
      path: ref.path,
      type: node.type,
      testID: node.testID,
      text: node.text,
      className: node.className,
      box: node.box,
      unit: unitOfPlatform(ref.platform),
      style: node.style,
      children: node.children.slice(0, 20).map(childName),
    },
    ...canvasOf(hub, app, ref.platform, ref.state),
    crop: crop === null ? null : { file: crop.file, pixels: crop.pixels },
  }
  return { text: JSON.stringify(answer, null, 2), ...(crop === null ? {} : { image: { data: crop.png.toString('base64'), mimeType: 'image/png' as const } }) }
}

function findTool(hub: Hub, args: Record<string, unknown>): ToolAnswer {
  const query = (typeof args['query'] === 'string' ? args['query'] : '').trim().toLowerCase()
  if (query === '') throw new Error('sigma_find needs a query')
  const limit = typeof args['limit'] === 'number' && args['limit'] > 0 ? Math.floor(args['limit']) : 20
  const apps = typeof args['app'] === 'string' ? [hubApp(hub, args['app'])] : hub.apps
  const components: { app: string; key: string; name: string; file: string; states: string[] }[] = []
  const elements: { ref: string; summary: string; matched: 'testID' | 'text' | 'owner' }[] = []
  let truncated = false
  for (const app of apps) {
    for (const component of readAppCatalog(app)?.components ?? []) {
      if (component.name.toLowerCase().includes(query)) components.push({ app: app.name, key: `${app.name}:${component.id}`, name: component.name, file: component.file, states: component.variants.map((variant) => variant.storyId) })
    }
    // The app's captures, then each device view's, its states under the view's name.
    const taken = [{ dir: app.captureDir, idOf: (id: string) => id }, ...(app.views ?? []).map((view) => ({ dir: view.dir, idOf: (id: string) => viewStateId(id, view.name) }))]
    const captured = taken.flatMap(({ dir, idOf }) => (existsSync(path.join(dir, 'manifest.json')) ? statesIn(app, dir).map((story) => ({ dir, id: idOf(story.id), story })) : []))
    for (const { dir, id, story } of captured) {
      if (truncated) break
      if (story.status !== 'captured' || story.tree === null) continue
      const tree = readJsonAt<CollectedTree>(captureFile({ ...app, captureDir: dir }, story.tree))
      for (const [node, elementPath] of elementPaths(tree)) {
        const owner = node.owners[node.owners.length - 1] ?? null
        const matched = node.testID?.toLowerCase().includes(query) ? 'testID' : node.text?.toLowerCase().includes(query) ? 'text' : owner?.toLowerCase().includes(query) ? 'owner' : null
        if (matched === null) continue
        if (elements.length === limit) {
          truncated = true
          break
        }
        elements.push({ ref: formatRef({ app: app.name, platform: story.platform, state: id, path: elementPath }), summary: elementSummary(node, story.platform, owner), matched })
      }
    }
  }
  return { text: JSON.stringify({ components, elements, truncated }, null, 2) }
}

function statesTool(hub: Hub, args: Record<string, unknown>): ToolAnswer {
  const files = Array.isArray(args['files']) ? args['files'].filter((file): file is string => typeof file === 'string') : []
  if (files.length === 0) throw new Error('sigma_states needs files')
  const apps = typeof args['app'] === 'string' ? [hubApp(hub, args['app'])] : hub.apps
  const answer: Record<string, unknown> = {}
  for (const app of apps) {
    const changed = files.flatMap((file) => {
      const rel = path.isAbsolute(file) ? path.relative(app.root, file) : file
      return rel.startsWith('..') || path.isAbsolute(rel) ? [] : [rel.split(path.sep).join('/')]
    })
    if (changed.length === 0) continue
    const catalog = readAppCatalog(app)
    if (catalog === null) {
      answer[app.name] = { error: `no board built: run sigma build --hub ${hub.hub}` }
      continue
    }
    answer[app.name] = recaptureSelection({ root: app.root, layout: readBuildConfig(app.buildConfig), catalog, manifest: readAppManifest(app), changed })
  }
  return { text: JSON.stringify(answer, null, 2) }
}

function statusTool(hub: Hub): ToolAnswer {
  const apps = hub.apps.map((app) => {
    const manifestFile = path.join(app.captureDir, 'manifest.json')
    const manifest = existsSync(manifestFile) ? readJsonAt<Manifest>(manifestFile) : null
    const site = path.join(app.captureDir, 'site', 'index.html')
    const recapture = path.join(app.captureDir, 'recaptures', 'latest.json')
    return {
      name: app.name,
      kind: app.kind,
      root: app.root,
      capture:
        manifest === null
          ? null
          : {
              dir: app.captureDir,
              commit: manifest.commit,
              dirty: manifest.dirty,
              platforms: Object.fromEntries(
                PLATFORMS.flatMap((platform) => {
                  const summary = manifest.platforms[platform]
                  return summary === undefined ? [] : [[platform, { device: summary.device, captured: summary.counts.captured, failed: summary.counts.failed, quarantined: summary.counts.quarantined, seconds: summary.seconds }]]
                }),
              ),
              timing: manifest.timing ?? null,
            },
      site: existsSync(site) ? site : null,
      recapture: existsSync(recapture) ? readJsonAt<unknown>(recapture) : null,
    }
  })
  const board = path.join(hub.out, 'index.html')
  return { text: JSON.stringify({ hub: hub.hub, board: existsSync(board) ? board : null, apps }, null, 2) }
}

/** Runs tool `name` on the hub at `hubDir`. */
export function callTool(hubDir: string, name: string, args: Record<string, unknown>): ToolAnswer {
  if (!TOOLS.some((tool) => tool.name === name)) throw new Error(`no tool ${name}`)
  const hub = readHub(hubDir)
  if (name === 'sigma_resolve') return resolveTool(hub, args)
  if (name === 'sigma_find') return findTool(hub, args)
  if (name === 'sigma_states') return statesTool(hub, args)
  return statusTool(hub)
}
