// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the app's screens: one artboard per screen state, pages by the code's folders
// ════════════════════════════════════════════════════════════════════════════
//
//  The files of a Design canvas kept in files (the type's `format.md`), under `screens/project/`:
//    canvas.json      the index: pages, boards (each with its page), order, notes, designSystems
//    <state>.dc.html  one artboard per captured screen state: the skeleton the type gives, the
//                     window's size, the tree's elements as markup, each catalog component's
//                     instance imported from the system (`<x-import>`), its tree a prop
//    ds/<folder>/     the system installed: its tokens, stylesheet, bundle, fonts and images
//  A page is a section of the app: its route files' folder. Past 40 pages, sections merge into
//  their parent folder, the most at once first, until they fit. Past 512 files, a page's states
//  share one artboard, side by side, the largest page first, until they fit.

import { assetSize, bundleNode, canvasEscape, scriptJson, type PlacedNode } from './nodes.ts'
import { OUTER_PROPERTIES, inlineCss, type CssDeclaration } from './style.ts'
import type { CanvasLimits } from './types.ts'

/** A captured screen state: its title, its section (the route file's folder), its drawn tree and window. */
export type ScreenState = { id: string; title: string; folder: string; node: PlacedNode; width: number; height: number }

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
}

export type ScreensOutput = {
  files: { path: string; bytes: Buffer }[]
  /** Each state's artboard, its path under `screens/project/`. */
  artboards: Map<string, string>
  pages: { id: string; name: string; folders: string[] }[]
  merged: { into: string; from: string[] }[]
  sheets: string[]
  notes: string[]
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

/** Writes an artboard's markup: elements, imported instances, the values its script gives them. */
class ArtboardMarkup {
  readonly lines: string[] = []
  readonly values: Record<string, unknown> = {}
  readonly assetRules: string[] = []
  private readonly assetClasses = new Map<string, string>()
  private next = 1
  private readonly namespace: string
  private readonly folder: string
  private readonly designName: (componentId: string) => string

  constructor(namespace: string, folder: string, designName: (componentId: string) => string) {
    this.namespace = namespace
    this.folder = folder
    this.designName = designName
  }

  private value(prefix: string, value: unknown): string {
    const id = `${prefix}${this.next++}`
    this.values[id] = value
    return id
  }

  private assetClass(asset: NonNullable<PlacedNode['asset']>): string {
    const rule = `background-image:url('ds/${this.folder}/${asset.src}');background-size:${assetSize(asset)};background-repeat:${asset.repeat ? 'repeat' : 'no-repeat'};background-position:${asset.repeat ? '0 0' : 'center'}`
    const known = this.assetClasses.get(rule)
    if (known !== undefined) return known
    const name = `sigma-asset-${this.assetClasses.size + 1}`
    this.assetClasses.set(rule, name)
    this.assetRules.push(`.${name}{${rule}}`)
    return name
  }

  /** Live text, as markup; text the template would read as a hole goes through a value. */
  private text(text: string): string {
    return text.includes('{{') ? `{{ ${this.value('t', text)} }}` : canvasEscape(text)
  }

  element(node: PlacedNode, depth: number): void {
    const pad = '  '.repeat(depth)
    if (node.instance !== undefined) {
      const outer: CssDeclaration[] = [['display', 'flex'], ['flex-direction', 'column'], ['box-sizing', 'border-box'], ...node.css.filter(([property]) => OUTER_PROPERTIES.has(property))]
      const tree = bundleNode(node, OUTER_PROPERTIES, [['position', 'relative'], ['flex-grow', '1']])
      this.lines.push(`${pad}<div style="${canvasEscape(inlineCss(outer))}">`)
      this.lines.push(`${pad}  <x-import component-from-global-scope="${this.namespace}.${this.designName(node.instance.component)}" tree="{{ ${this.value('i', tree)} }}"></x-import>`)
      this.lines.push(`${pad}</div>`)
      return
    }
    const attributes = [
      ...(node.asset === undefined ? [] : [`class="${this.assetClass(node.asset)}"`]),
      ...(node.native === undefined ? [] : [`data-native="${canvasEscape(node.native)}"`]),
      ...(node.note === undefined ? [] : [`data-sigma-note="${canvasEscape(node.note)}"`]),
      `style="${canvasEscape(inlineCss(node.css))}"`,
    ].join(' ')
    const images = (node.images ?? []).map((image) => `<img src="${canvasEscape(image.src)}" alt="" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: ${image.fit}">`)
    const children = node.children ?? []
    if (images.length === 0 && children.length === 0) {
      this.lines.push(`${pad}<div ${attributes}>${node.text === undefined ? '' : this.text(node.text)}</div>`)
      return
    }
    this.lines.push(`${pad}<div ${attributes}>`)
    for (const image of images) this.lines.push(`${pad}  ${image}`)
    if (node.text !== undefined) this.lines.push(`${pad}  ${this.text(node.text)}`)
    for (const child of children) this.element(child, depth + 1)
    this.lines.push(`${pad}</div>`)
  }
}

/** A frame: the window the state was captured in, its tree inside. */
const dcFrameCss = (width: number, height: number): string =>
  inlineCss([
    ['width', `${width}px`],
    ['height', `${height}px`],
    ['position', 'relative'],
    ['overflow', 'hidden'],
    ['display', 'flex'],
    ['flex-direction', 'column'],
    ['box-sizing', 'border-box'],
    ['flex-shrink', '0'],
    ['background-color', '#ffffff'],
    ['color', '#000000'],
    ['font-family', 'system-ui, sans-serif'],
  ])

/** An artboard: the type's skeleton, the system linked, `states` side by side (one, unless a page shares it). */
function artboardHtml(input: ScreensInput, title: string, states: readonly ScreenState[], designName: (componentId: string) => string): { html: string; width: number; height: number } {
  const markup = new ArtboardMarkup(input.namespace, input.folder, designName)
  const sized = states.map((state) => ({ state, width: dcFrameSize(state.width), height: dcFrameSize(state.height) }))
  const sheet = sized.length > 1
  const width = sized.reduce((sum, entry) => sum + entry.width, 0) + GAP_X * (sized.length - 1)
  const height = Math.max(...sized.map((entry) => entry.height))
  if (sheet) markup.lines.push(`<div style="${canvasEscape(inlineCss([['width', `${width}px`], ['height', `${height}px`], ['display', 'flex'], ['flex-direction', 'row'], ['align-items', 'flex-start'], ['gap', `${GAP_X}px`]]))}">`)
  for (const entry of sized) {
    const depth = sheet ? 1 : 0
    markup.lines.push(`${'  '.repeat(depth)}<div style="${canvasEscape(dcFrameCss(entry.width, entry.height))}">`)
    markup.element(entry.state.node, depth + 1)
    markup.lines.push(`${'  '.repeat(depth)}</div>`)
  }
  if (sheet) markup.lines.push('</div>')
  const props = JSON.stringify({ $preview: { width, height } }).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${canvasEscape(title)}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="ds/${input.folder}/tokens.css">
<script src="ds/${input.folder}/components/bundle.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
${markup.assetRules.map((rule) => `${rule}\n`).join('')}</style>
</helmet>
${markup.lines.join('\n')}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${props}'>
class Component extends DCLogic {
renderVals() {
return ${scriptJson(markup.values)};
}
}
</script>
</body>
</html>
`
  return { html, width, height }
}

/** Every file of the canvas, its path under `screens/project/`. */
export function screensFiles(input: ScreensInput, designName: (componentId: string) => string): ScreensOutput {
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
      const { html, width, height } = artboardHtml(input, board.title, board.states, designName)
      files.push({ path: board.file, bytes: Buffer.from(html) })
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
  const index = {
    v: 3,
    createdOnFiles: { v: 1, at: input.at },
    title: input.title,
    launch: { view: 'canvas' },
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
  }
}
