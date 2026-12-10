// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the draw brief: what a model reads to draw one screen artboard
// ════════════════════════════════════════════════════════════════════════════
//
//  The code keeps the canvas's structure; a model draws each screen artboard (issue #283). `sigma
//  init` and a canvas rewrite write each screen artboard "to draw" (screens.ts) and, for each state
//  on it, a brief, in the capture folder's `draw/` (never in git):
//    <stem>.brief.json   the state's captured tree, each element with its `sigma://` reference and
//                        the `file:line` of the component that renders it; the source around each
//                        of those lines; the screenshot's path; the frame at device scale; the insets
//                        the compare leaves out; and the system's tokens, fonts and images, as the
//                        artboard links them (`ds/<folder>/…`)
//    <stem>.overlay.png  what the last compare of the state found (compare.ts), replaced each run
//    pictures.json       the screenshots `sigma init` kept for the model pass: `sigma init --cleanup`
//                        deletes them, and this folder
//  One subagent per artboard reads its brief (skills/sigma/draw.md), writes the artboard, and runs
//  `sigma compare-artboard` until it is under the target or out of rounds.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { elementRefs } from '../refs.ts'
import type { Box, CollectedTree, NativePlatform, TreeNode } from '../types.ts'

/** The rows and columns the compare leaves out, in points: the status bar and the home indicator. */
export type LeftOut = { top: number; right: number; bottom: number; left: number; from: 'safe area view' | 'given' }

/** One element of a brief's tree: the captured element, its reference, and what draws it. */
export type BriefNode = {
  ref: string
  type: string
  testID: string | null
  text: string | null
  owners: string[]
  /** The `file:line` of the innermost owner the app declares: the component that renders the element. */
  source: string | null
  box: Box | null
  style: Record<string, unknown>
  /** Each asset CDN image the element draws: the system's copy from the artboard, or null with why. */
  images?: { address: string; file: string | null; why?: string }[]
  /** The app's own image the element draws, as the system holds it; null when it holds none. */
  asset?: { name: string; resizeMode: string; file: string | null }
  gradients?: TreeNode['gradients']
  children: BriefNode[]
}

/** What the writer knows of a brief: everything but where the files are on this machine. */
export type DrawBrief = {
  version: 1
  app: string
  platform: NativePlatform
  state: string
  title: string
  /** The artboard, relative to the app's design folder: `screens/project/<file>.dc.html`. */
  artboard: string
  /** The window the state was captured in: points, and pixels per point. */
  frame: { width: number; height: number; scale: number }
  leftOut: LeftOut | null
  /** The system as the artboard links it: its folder, its stylesheet, its fonts and images. */
  system: { base: string; tokens: string; fonts: { family: string; weight: number; italic: boolean; file: string }[]; images: string[] }
  tree: BriefNode
  /** The source around each `file:line` the tree names, from that line on. */
  sources: Record<string, string>
}

/** A brief as written: where the artboard, the screenshot and the app are on this machine. */
export type WrittenBrief = DrawBrief & { files: { artboard: string; screenshot: string | null; appRoot: string; brief: string; overlay: string } }

/** The lines of source a brief quotes from each declaration on. */
export const EXCERPT_LINES = 40

/** Every node of a tree. */
const briefNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(briefNodes)]

/**
 * The insets a safe area view covering the window holds its children at: where the status bar and
 * the home indicator are. Null when no such view says.
 */
export function safeAreaInsetsOf(tree: CollectedTree): LeftOut | null {
  const { width, height } = tree.window
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5
  for (const node of briefNodes(tree.root)) {
    const box = node.box
    if (!/SafeAreaView$/.test(node.type) || box === null || !near(box.x, 0) || !near(box.y, 0) || !near(box.width, width) || !near(box.height, height)) continue
    const held = node.children.flatMap((child) => (child.box !== null && child.box.width > 0 && child.box.height > 0 ? [child.box] : []))
    if (held.length === 0) continue
    const round = (value: number): number => Math.max(0, Math.round(value * 100) / 100)
    return {
      top: round(Math.min(...held.map((at) => at.y))),
      right: round(width - Math.max(...held.map((at) => at.x + at.width))),
      bottom: round(height - Math.max(...held.map((at) => at.y + at.height))),
      left: round(Math.min(...held.map((at) => at.x))),
      from: 'safe area view',
    }
  }
  return null
}

/** The `file:line` of the innermost owner the app declares, null when it declares none. */
const briefSourceOf = (owners: readonly string[], declared: ReadonlyMap<string, string | null>): string | null => {
  for (let index = owners.length - 1; index >= 0; index--) {
    const at = declared.get(owners[index] as string)
    if (at !== null && at !== undefined) return at
  }
  return null
}

/**
 * A state's brief, from its tree: each element with its reference and source, its images as the
 * system holds them. `base` is the system's folder from the artboard (`ds/<folder>/`).
 */
export function briefOf(input: {
  app: string
  platform: NativePlatform
  state: string
  title: string
  artboard: string
  tree: CollectedTree
  base: string
  fonts: DrawBrief['system']['fonts']
  images: string[]
  declared: ReadonlyMap<string, string | null>
  excerpts: ReadonlyMap<string, string>
  /** An asset CDN image's copy in the system (`assets/cdn/<hash>.png`), or why it is not copied. */
  cdn: (address: string) => { file: string } | { why: string }
  /** A bundled image's copy in the system (`assets/Images/<name>`), null when the app holds none. */
  asset: (name: string) => string | null
}): DrawBrief {
  const refs = elementRefs(input.app, input.platform, input.state, input.tree)
  const sources: Record<string, string> = {}
  const walk = (node: TreeNode): BriefNode => {
    const source = briefSourceOf(node.owners, input.declared)
    if (source !== null && !(source in sources)) {
      const excerpt = input.excerpts.get(source)
      if (excerpt !== undefined) sources[source] = excerpt
    }
    const out: BriefNode = { ref: refs.get(node) ?? '', type: node.type, testID: node.testID, text: node.text, owners: node.owners, source, box: node.box, style: node.style, children: [] }
    if (node.images !== undefined && node.images.length > 0)
      out.images = node.images.map((address) => {
        const copy = input.cdn(address)
        return 'file' in copy ? { address, file: `${input.base}${copy.file}` } : { address, file: null, why: copy.why }
      })
    if (node.asset !== undefined) {
      const held = input.asset(node.asset.file)
      out.asset = { name: node.asset.file, resizeMode: node.asset.resizeMode, file: held === null ? null : `${input.base}${held}` }
    }
    if (node.gradients !== undefined && node.gradients.length > 0) out.gradients = node.gradients
    out.children = node.children.map(walk)
    return out
  }
  const tree = walk(input.tree.root)
  return {
    version: 1,
    app: input.app,
    platform: input.platform,
    state: input.state,
    title: input.title,
    artboard: input.artboard,
    frame: { width: input.tree.window.width, height: input.tree.window.height, scale: input.tree.window.scale },
    leftOut: safeAreaInsetsOf(input.tree),
    system: { base: input.base, tokens: `${input.base}tokens.css`, fonts: input.fonts, images: input.images },
    tree,
    sources: Object.fromEntries(Object.entries(sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  }
}

/** The lines of `text` from `line` (1-based) on, `EXCERPT_LINES` of them, each with its number. */
export function excerptOf(text: string, line: number): string {
  const lines = text.split('\n')
  return lines
    .slice(Math.max(0, line - 1), Math.max(0, line - 1) + EXCERPT_LINES)
    .map((content, index) => `${line + index}: ${content}`)
    .join('\n')
}

/** The model pass's folder in an app's capture folder. */
export const drawDirOf = (captureDir: string): string => path.join(captureDir, 'draw')

/** A state's file stem in the draw folder: letters, digits, `_`, `.`, `-`. */
export const drawStemOf = (state: string): string => state.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+/, '') || 'state'

export const briefFileOf = (captureDir: string, state: string): string => path.join(drawDirOf(captureDir), `${drawStemOf(state)}.brief.json`)

export const overlayFileOf = (captureDir: string, state: string): string => path.join(drawDirOf(captureDir), `${drawStemOf(state)}.overlay.png`)

/** The file that lists the screenshots `sigma init` kept for the model pass. */
export const keptPicturesFileOf = (captureDir: string): string => path.join(drawDirOf(captureDir), 'pictures.json')

/**
 * Writes the briefs of the artboards to draw into the capture folder's `draw/`, each with where its
 * artboard, screenshot and app are; the briefs of an earlier run, and their overlays, go first.
 */
export function writeBriefs(app: { root: string; captureDir: string }, designDir: string, briefs: readonly DrawBrief[], screenshots: ReadonlyMap<string, string>): WrittenBrief[] {
  const dir = drawDirOf(app.captureDir)
  if (existsSync(dir)) for (const entry of readdirSync(dir)) if (entry.endsWith('.brief.json') || entry.endsWith('.overlay.png')) rmSync(path.join(dir, entry), { force: true })
  if (briefs.length === 0) return []
  mkdirSync(dir, { recursive: true })
  return briefs.map((brief) => {
    const written: WrittenBrief = {
      ...brief,
      files: {
        artboard: path.join(designDir, brief.artboard),
        screenshot: screenshots.get(brief.state) ?? null,
        appRoot: app.root,
        brief: briefFileOf(app.captureDir, brief.state),
        overlay: overlayFileOf(app.captureDir, brief.state),
      },
    }
    writeFileSync(written.files.brief, `${JSON.stringify(written, null, 2)}\n`)
    return written
  })
}

/** A state's written brief, null when there is none or it does not read. */
export function readBrief(captureDir: string, state: string): WrittenBrief | null {
  try {
    const brief = JSON.parse(readFileSync(briefFileOf(captureDir, state), 'utf8')) as WrittenBrief
    return brief.version === 1 && brief.state === state ? brief : null
  } catch {
    return null
  }
}

/** What marks a frame no model drew yet. */
export const TO_DRAW_MARK = 'data-sigma-draw="to draw"'

/** Whether the frame of `state` in an artboard is still to draw: its opening tag carries the mark. */
export function frameToDraw(html: string, state: string): boolean {
  const escaped = state.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const at = html.indexOf(`data-sigma-state="${escaped}"`)
  if (at < 0) return false
  const open = html.lastIndexOf('<', at)
  const close = html.indexOf('>', at)
  return html.slice(open, close).includes(TO_DRAW_MARK)
}
