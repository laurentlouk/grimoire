// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the app's screens: one artboard per screen state, pages by the code's folders
// ════════════════════════════════════════════════════════════════════════════
//
//  The files of a Design canvas kept in files (the type's `format.md`), under `screens/project/`:
//    canvas.json      the index: pages, boards (each with its page), order, notes, designSystems,
//                     and launch: it names the first page that drew a screen when the first
//                     page drew none (only its note of what wasn't captured)
//    <state>.dc.html  one artboard per captured screen state: the skeleton the type gives, the
//                     system's stylesheet linked, and one frame of the window's size per state
//                     (`data-sigma-state`). The code draws no screen (issue #283): a new or changed
//                     frame is written "to draw" (`data-sigma-draw`), labelled, and a model draws
//                     it from its brief (brief.ts). An artboard whose states' trees did not change
//                     keeps its bytes (`keep`), so a drawing survives every rewrite that leaves it.
//    ds/<folder>/     the system installed: its tokens, stylesheet, bundle, fonts and images
//  A page is a section of the app: its route files' folder. Past 40 pages, sections merge into
//  their parent folder, the most at once first, until they fit. Past 512 files, a page's states
//  share one artboard, side by side, the largest page first, until they fit.

import { TO_DRAW_MARK } from './brief.ts'
import { canvasEscape } from './nodes.ts'
import { inlineCss } from './style.ts'
import type { CanvasLimits } from './types.ts'

/** A captured screen state: its title, its section (the route file's folder) and its window. */
export type ScreenState = { id: string; title: string; folder: string; width: number; height: number }

export type ScreensInput = {
  title: string
  systemTitle: string
  namespace: string
  /** The system's folder under `ds/`. */
  folder: string
  at: string
  /** The routes folder: sections never merge above it. */
  routesDir: string
  states: ScreenState[]
  /** Screen states with no artboard, each with why, by section. */
  missing: { title: string; folder: string; why: string }[]
  /** The system's files the canvas installs, their paths under `ds/<folder>/`. */
  install: { path: string; bytes: Buffer }[]
  limits: CanvasLimits
  /** The bytes an artboard keeps, when its states' trees did not change since it was written; null to write it to draw. */
  keep: (file: string, states: readonly string[]) => Buffer | null
}

export type ScreensOutput = {
  files: { path: string; bytes: Buffer }[]
  /** Each state's artboard, its path under `screens/project/`. */
  artboards: Map<string, string>
  pages: { id: string; name: string; folders: string[] }[]
  merged: { into: string; from: string[] }[]
  sheets: string[]
  notes: string[]
  /** The states whose frame is still to draw: written so, or kept so. */
  toDraw: string[]
}

const GAP_X = 80
const GAP_Y = 120
const PER_ROW = 6

/** A frame's size on the canvas: 40 to 8000 points. */
const dcFrameSize = (size: number): number => Math.min(8000, Math.max(40, Math.round(size)))

/** An artboard's file stem: letters, digits, `_`, `.`, `-`, starting with a letter, digit or `_`. */
const dcStem = (text: string): string => {
  const stem = text.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[^A-Za-z0-9_]+/, '')
  return stem === '' ? 'state' : stem
}

/** A page or note id: `[A-Za-z0-9_-]{1,40}`. */
const dcPageId = (text: string): string => {
  const id = text.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
  return id === '' ? 'page' : id
}

/** Unique values, a number after a repeat. */
const dcUnique = (make: (text: string) => string): ((text: string) => string) => {
  const taken = new Set<string>()
  return (text) => {
    const first = make(text)
    let value = first
    for (let suffix = 2; taken.has(value.toLowerCase()); suffix++) value = `${first}-${suffix}`
    taken.add(value.toLowerCase())
    return value
  }
}

const dcDepth = (folder: string): number => folder.split('/').length

const dcParent = (folder: string): string => folder.slice(0, Math.max(0, folder.lastIndexOf('/')))

/**
 * Each section's page: its own folder, or the parent folder it merged into. Past `limit` pages, the
 * deepest sections merge into their parent, the parent that saves the most pages first, until the
 * pages fit; never above the routes folder.
 */
export function pagesOf(folders: readonly string[], limit: number, routesDir: string): { pageOf: Map<string, string>; merged: { into: string; from: string[] }[] } {
  const pageOf = new Map(folders.map((folder) => [folder, folder]))
  const merged: { into: string; from: string[] }[] = []
  const floor = dcDepth(routesDir)
  for (;;) {
    const pages = new Set(pageOf.values())
    if (pages.size <= limit) break
    const mergeable = [...pages].filter((page) => dcDepth(page) > floor && page.startsWith(`${routesDir}/`))
    if (mergeable.length === 0) throw new Error(`the screens' ${pages.size} sections cannot merge into ${limit} pages: they are all at the routes folder's top`)
    const deepest = Math.max(...mergeable.map(dcDepth))
    const byParent = new Map<string, string[]>()
    for (const page of mergeable.filter((candidate) => dcDepth(candidate) === deepest)) byParent.set(dcParent(page), [...(byParent.get(dcParent(page)) ?? []), page])
    const [into, from] = [...byParent].sort(([a, childrenA], [b, childrenB]) => {
      const saves = (parent: string, children: string[]): number => children.length - (pages.has(parent) ? 0 : 1)
      return saves(b, childrenB) - saves(a, childrenA) || (a < b ? -1 : a > b ? 1 : 0)
    })[0] as [string, string[]]
    for (const [folder, page] of pageOf) if (from.includes(page)) pageOf.set(folder, into)
    merged.push({ into, from: [...from].sort() })
  }
  return { pageOf, merged }
}

/** A frame to draw: the window the state was captured in, labelled with what it shows. */
const dcFrameCss = (width: number, height: number): string =>
  inlineCss([
    ['width', `${width}px`],
    ['height', `${height}px`],
    ['position', 'relative'],
    ['overflow', 'hidden'],
    ['display', 'flex'],
    ['align-items', 'center'],
    ['justify-content', 'center'],
    ['box-sizing', 'border-box'],
    ['flex-shrink', '0'],
    ['border', '1px dashed #8a8a8a'],
    ['background-color', '#f2f2f2'],
    ['color', '#555555'],
    ['font-family', 'system-ui, sans-serif'],
    ['font-size', '14px'],
  ])

/** An artboard to draw: the type's skeleton, the system's stylesheet linked, a labelled frame per state (one, unless a page shares it). */
function artboardHtml(input: ScreensInput, title: string, states: readonly ScreenState[]): { html: string; width: number; height: number } {
  const sized = states.map((state) => ({ state, width: dcFrameSize(state.width), height: dcFrameSize(state.height) }))
  const sheet = sized.length > 1
  const width = sized.reduce((sum, entry) => sum + entry.width, 0) + GAP_X * (sized.length - 1)
  const height = Math.max(...sized.map((entry) => entry.height))
  const lines: string[] = []
  if (sheet) lines.push(`<div style="${canvasEscape(inlineCss([['width', `${width}px`], ['height', `${height}px`], ['display', 'flex'], ['flex-direction', 'row'], ['align-items', 'flex-start'], ['gap', `${GAP_X}px`]]))}">`)
  for (const entry of sized) {
    const pad = sheet ? '  ' : ''
    lines.push(`${pad}<div data-sigma-state="${canvasEscape(entry.state.id)}" ${TO_DRAW_MARK} style="${canvasEscape(dcFrameCss(entry.width, entry.height))}">To draw: ${canvasEscape(entry.state.title)}</div>`)
  }
  if (sheet) lines.push('</div>')
  const props = JSON.stringify({ $preview: { width, height } }).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${canvasEscape(title)}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="ds/${input.folder}/tokens.css">
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
</style>
</helmet>
${lines.join('\n')}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${props}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`
  return { html, width, height }
}

/** Every file of the canvas, its path under `screens/project/`. */
export function screensFiles(input: ScreensInput): ScreensOutput {
  const notes: string[] = []
  const folders = [...new Set([...input.states.map((state) => state.folder), ...input.missing.map((missing) => missing.folder)])].sort()
  const { pageOf, merged } = pagesOf(folders, input.limits.pages, input.routesDir)
  const pageNames = [...new Set(pageOf.values())].sort()
  const pageIds = new Map<string, string>()
  const pageId = dcUnique(dcPageId)
  for (const name of pageNames) pageIds.set(name, pageId(name))
  const statesOf = (page: string): ScreenState[] => input.states.filter((state) => pageOf.get(state.folder) === page)
  for (const state of input.states) {
    if (state.width > 8000 || state.height > 8000) notes.push(`${state.id}: its window, ${state.width} × ${state.height}, is past the 8000 a frame holds: cut to fit`)
  }

  // Past the file cap, a page's states share one artboard: the largest page first.
  const fixed = 1 + input.install.length
  const sheets = new Set<string>()
  const count = (): number => fixed + pageNames.reduce((sum, page) => sum + (sheets.has(page) ? 1 : statesOf(page).length), 0)
  while (count() > input.limits.canvasFiles) {
    const next = pageNames.filter((page) => !sheets.has(page) && statesOf(page).length > 1).sort((a, b) => statesOf(b).length - statesOf(a).length || (a < b ? -1 : 1))[0]
    if (next === undefined) throw new Error(`the canvas would hold ${count()} files, past the ${input.limits.canvasFiles} a canvas holds, with every page on one artboard`)
    sheets.add(next)
  }

  const files: { path: string; bytes: Buffer }[] = []
  const artboards = new Map<string, string>()
  const boards: Record<string, { x: number; y: number; w: number; h: number; title: string; page: string }> = {}
  const order: string[] = []
  const notesOut: Record<string, { x: number; y: number; w: number; text: string; page: string }> = {}
  const stem = dcUnique(dcStem)
  const toDraw: string[] = []
  for (const page of pageNames) {
    const id = pageIds.get(page) ?? ''
    const states = statesOf(page)
    const drawn = sheets.has(page)
      ? [{ file: `${stem(`sheet-${id}`)}.dc.html`, title: page, states }]
      : states.map((state) => ({ file: `${stem(state.id)}.dc.html`, title: state.title, states: [state] }))
    let x = 0
    let y = 0
    let rowHeight = 0
    drawn.forEach((board, index) => {
      if (index > 0 && index % PER_ROW === 0) {
        x = 0
        y += rowHeight + GAP_Y
        rowHeight = 0
      }
      const { html, width, height } = artboardHtml(input, board.title, board.states)
      const ids = board.states.map((state) => state.id)
      const bytes = input.keep(board.file, ids) ?? Buffer.from(html)
      files.push({ path: board.file, bytes })
      if (bytes.includes(TO_DRAW_MARK)) toDraw.push(...ids)
      boards[board.file] = { x, y, w: width, h: height, title: board.title, page: id }
      order.push(board.file)
      for (const state of board.states) artboards.set(state.id, board.file)
      x += width + GAP_X
      rowHeight = Math.max(rowHeight, height)
    })
    const missing = input.missing.filter((entry) => pageOf.get(entry.folder) === page)
    if (missing.length > 0) {
      notesOut[`uncaptured-${id}`] = { x: 0, y: drawn.length === 0 ? 0 : y + rowHeight + GAP_Y, w: 360, text: ['Not captured, so not drawn:', ...missing.map((entry) => `- ${entry.title}: ${entry.why}`)].join('\n'), page: id }
    }
  }
  // A canvas opens on its first page. When that page drew nothing (only a note of what wasn't captured), it opens on the first page that did.
  const firstDrawn = order[0] === undefined ? undefined : boards[order[0]]?.page
  const index = {
    v: 3,
    createdOnFiles: { v: 1, at: input.at },
    title: input.title,
    launch: firstDrawn === undefined || firstDrawn === pageIds.get(pageNames[0] ?? '') ? { view: 'canvas' } : { view: 'canvas', page: firstDrawn },
    pages: pageNames.map((name) => ({ id: pageIds.get(name) ?? '', name })),
    boards,
    order,
    notes: notesOut,
    designSystems: [{ title: input.systemTitle, namespace: input.folder, artifact: null, version: null, copiedAt: input.at }],
  }
  files.unshift({ path: 'canvas.json', bytes: Buffer.from(`${JSON.stringify(index, null, 2)}\n`) })
  for (const file of input.install) files.push({ path: `ds/${input.folder}/${file.path}`, bytes: file.bytes })
  return {
    files,
    artboards,
    pages: pageNames.map((name) => ({ id: pageIds.get(name) ?? '', name, folders: folders.filter((folder) => pageOf.get(folder) === name) })),
    merged,
    sheets: [...sheets].sort(),
    notes,
    toDraw: toDraw.sort(),
  }
}
