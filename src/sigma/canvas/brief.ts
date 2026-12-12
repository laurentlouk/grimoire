// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the draw brief: what a model reads to draw one frame
// ════════════════════════════════════════════════════════════════════════════
//
//  The code keeps the canvas's structure; a model draws every frame (issue #283): each screen in its
//  artboard (screens.ts), each component story in its preview (system.ts). `sigma init` and a canvas
//  rewrite write each new or changed frame "to draw" (frames.ts) and, for each, a brief in the
//  capture folder's `draw/<state>/` (never in git), split so one read never takes it whole:
//    index.json    short: the state, its artboard and frame, the screenshot, the insets the compare
//                  leaves out, and the files to read, in order, each with its line count
//    system.json   the system as the artboard links it: its stylesheet, fonts and images
//    tree.json     the captured tree, one element a line, in document order: its depth, its
//                  `sigma://` reference, the owners it adds to its parent's, the `file:line` of the
//                  component that renders it, its box, its style, its text and images
//    sources.json  the source of each of those components, one line a line: from its declaration
//                  to its end, the JSX it returns kept past the cap. A line that looks like a secret
//                  (a key, a token, a private key) is redacted
//    seed.html     when the state's tree changed since a model drew it: that last drawing, to start
//                  from; for a screen at a device view (views.ts), its drawing at the screen's own size
//    overlay.png   what the last compare of the state found (artboard-compare.ts), replaced each run
//  `draw/pictures.json` lists the screenshots kept for the model pass: `sigma init --cleanup`
//  deletes them, and the folder. One subagent per frame reads its brief (skills/sigma/draw.md),
//  draws the frame, and runs `sigma compare-artboard` until it passes or is out of rounds.

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { SECRET_PATTERNS } from '../data/pii.ts'
import { elementRefs } from '../refs.ts'
import type { Box, CollectedTree, Platform, SvgMarks, TreeNode } from '../types.ts'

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
  /** What an element inside an svg paints with: its colours, its outline being in the code. */
  svg?: Omit<SvgMarks, 'shape'>
  children: BriefNode[]
}

/** What the writer knows of a brief: everything but where the files are on this machine. */
export type DrawBrief = {
  app: string
  platform: Platform
  state: string
  /** A screen (its artboard) or a component's story (its preview in the system). */
  kind: 'screen' | 'component'
  title: string
  /** The artboard, relative to the app's design folder: `screens/project/<file>.dc.html`, `system/project/components/<Name>/preview.html`. */
  artboard: string
  /** The frame, in points of the window the state was captured in (a component's: the box its story shows it in), and pixels per point. */
  frame: { x: number; y: number; width: number; height: number; scale: number }
  /** What the screenshot shows that the app does not draw (the status bar, the home indicator); null on the web, which has none. */
  leftOut: LeftOut | null
  /** The state whose screenshot shows the frame, when it is not its own: a web variant's page (spec 2026-12-11-sigma-web-canvas W4). */
  capturedIn?: string
  /** On the web, a component's: the colour its page draws behind it, which no element of its tree says. */
  backdrop?: string
  /** On the web: the browser window the page was laid out in; the frame is the whole page, as tall as it is. */
  viewport?: { width: number; height: number }
  /** The system as the artboard links it: its folder, its stylesheet, its fonts and images. */
  system: { base: string; tokens: string; fonts: { family: string; weight: number; italic: boolean; file: string }[]; images: string[] }
  tree: BriefNode
  /** The source of each `file:line` the tree names, from that line on, each line with its number. */
  sources: Record<string, string>
  /** The frame a model last drew of this state, from a tree that has since changed; null when none. */
  seed: string | null
  /** The screen the seed is a drawing of, its references made this state's, when the state is that screen at a device view. */
  seedOf?: string
  /** On a device view: the box the device draws its time and network in, which the compare leaves out; null when it is a band across the top. */
  statusBar?: Box | null
}

/** A brief's index as written: what to read, in order, and where everything is on this machine. */
export type BriefIndex = {
  version: 2
  app: string
  platform: Platform
  state: string
  kind: DrawBrief['kind']
  title: string
  artboard: string
  screenshot: string | null
  appRoot: string
  frame: DrawBrief['frame']
  leftOut: LeftOut | null
  statusBar?: Box
  viewport?: DrawBrief['viewport']
  backdrop?: string
  overlay: string
  seed: string | null
  read: { file: string; what: string; lines: number }[]
}

/** One line of a brief's `tree.json`: an element, in document order. */
export type BriefLine = {
  depth: number
  ref: string
  type: string
  testID?: string
  text?: string
  /** The owners the element adds to its parent's; `kept`: how many of the parent's it keeps, when not all. */
  owners?: string[]
  kept?: number
  source?: string
  /** `[x, y, width, height]` in points of the window. */
  box?: [number, number, number, number]
  style?: Record<string, unknown>
  images?: BriefNode['images']
  asset?: BriefNode['asset']
  gradients?: BriefNode['gradients']
  svg?: BriefNode['svg']
}

/** The lines of source a brief quotes at most from each declaration; past it, the head and the JSX it returns. */
export const EXCERPT_LINES = 160

/** The head of a declaration kept when it is past `EXCERPT_LINES`. */
const EXCERPT_HEAD = 40

/** Every node of a tree. */
const briefNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(briefNodes)]

type InsetEdge = 'Top' | 'Right' | 'Bottom' | 'Left'

/** A style's margin or padding on one edge, in points: its edge's own key, then its axis's, then the whole; 0 when none is a number. */
function edgePointsOf(style: Record<string, unknown> | null | undefined, kind: 'margin' | 'padding', edge: InsetEdge): number {
  const axis = edge === 'Top' || edge === 'Bottom' ? 'Vertical' : 'Horizontal'
  for (const key of [`${kind}${edge}`, `${kind}${axis}`, kind]) {
    const value = style?.[key]
    if (value === undefined || value === null) continue
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }
  return 0
}

/**
 * The insets a safe area view covering the window holds its children at: where the status bar and
 * the home indicator are. A child's margins and the view's own padding are the app's: they are
 * taken off. Null when no such view says.
 */
export function safeAreaInsetsOf(tree: CollectedTree): LeftOut | null {
  const { width, height } = tree.window
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5
  for (const node of briefNodes(tree.root)) {
    const box = node.box
    if (!/SafeAreaView$/.test(node.type) || box === null || !near(box.x, 0) || !near(box.y, 0) || !near(box.width, width) || !near(box.height, height)) continue
    // Each child's margin box: its own margins are the app's, not the device's.
    const held = node.children.flatMap((child) => {
      const at = child.box
      if (at === null || at.width <= 0 || at.height <= 0) return []
      const margin = (edge: InsetEdge): number => edgePointsOf(child.style, 'margin', edge)
      return [{ top: at.y - margin('Top'), right: at.x + at.width + margin('Right'), bottom: at.y + at.height + margin('Bottom'), left: at.x - margin('Left') }]
    })
    if (held.length === 0) continue
    // The view's own padding is the app's too: the device's insets are added to it.
    const padding = (edge: InsetEdge): number => edgePointsOf(node.style, 'padding', edge)
    const round = (value: number): number => Math.max(0, Math.round(value * 100) / 100)
    return {
      top: round(Math.min(...held.map((at) => at.top)) - padding('Top')),
      right: round(width - Math.max(...held.map((at) => at.right)) - padding('Right')),
      bottom: round(height - Math.max(...held.map((at) => at.bottom)) - padding('Bottom')),
      left: round(Math.min(...held.map((at) => at.left)) - padding('Left')),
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
 * system holds them. `base` is the system's folder from the artboard (`ds/<folder>/`, `../../`).
 */
export function briefOf(input: {
  app: string
  platform: Platform
  state: string
  kind: DrawBrief['kind']
  title: string
  artboard: string
  tree: CollectedTree
  /** The frame's box in the window: the whole window for a screen. */
  frame: Box
  base: string
  fonts: DrawBrief['system']['fonts']
  images: string[]
  declared: ReadonlyMap<string, string | null>
  excerpts: ReadonlyMap<string, string>
  /** An asset CDN image's copy in the system (`assets/cdn/<hash>.png`), or why it is not copied. */
  cdn: (address: string) => { file: string } | { why: string }
  /** A bundled image's copy in the system (`assets/Images/<name>`), null when the app holds none. */
  asset: (name: string) => string | null
  seed: string | null
  seedOf?: string
  statusBar?: Box | null
  /** Each element's reference, when not its place in `tree` under `state`: a web variant's elements are named in their page. */
  refs?: ReadonlyMap<TreeNode, string>
  /** The state whose screenshot shows the frame, when it is not `state`. */
  capturedIn?: string
  /** The colour the page draws behind a web component. */
  backdrop?: string
}): DrawBrief {
  const refs = input.refs ?? elementRefs(input.app, input.platform, input.state, input.tree)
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
    const { shape: _shape, ...colours } = node.svg ?? {}
    if (Object.keys(colours).length > 0) out.svg = colours
    out.children = node.children.map(walk)
    return out
  }
  const tree = walk(input.tree.root)
  return {
    app: input.app,
    platform: input.platform,
    state: input.state,
    kind: input.kind,
    title: input.title,
    artboard: input.artboard,
    frame: { ...input.frame, scale: input.tree.window.scale },
    leftOut: input.kind === 'screen' && input.platform !== 'web' ? safeAreaInsetsOf(input.tree) : null,
    ...(input.capturedIn === undefined ? {} : { capturedIn: input.capturedIn }),
    ...(input.backdrop === undefined ? {} : { backdrop: input.backdrop }),
    ...(input.platform === 'web' && input.tree.window.viewport !== undefined ? { viewport: input.tree.window.viewport } : {}),
    system: { base: input.base, tokens: `${input.base}tokens.css`, fonts: input.fonts, images: input.images },
    tree,
    sources: Object.fromEntries(Object.entries(sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    seed: input.seed,
    ...(input.seedOf === undefined ? {} : { seedOf: input.seedOf }),
    ...(input.statusBar === undefined || input.statusBar === null ? {} : { statusBar: input.statusBar }),
  }
}

/**
 * A token or a key by its known form; a credential in an `Authorization` header, of any scheme or
 * none; a URL with a password in it (`scheme://user:password@host`).
 */
const SECRET_LINES: readonly RegExp[] = [
  ...SECRET_PATTERNS.map((pattern) => new RegExp(pattern.source, pattern.flags.replace('g', ''))),
  /\bauthorization\b["']?\s*[:=]?\s*["'`]?\s*(?:bearer|basic|token|digest)\s+(?!\$\{)[A-Za-z0-9._~+/=-]{8,}/i,
  /\bauthorization\b["']?\s*[:=,]\s*(["'`])\s*(?:[A-Za-z][\w-]*\s+)?(?!\$\{)[A-Za-z0-9._~+/=-]{8,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`]+:(?!\$\{)[^\s@/'"`]+@[^\s'"`]/i,
]

/**
 * The words of a name that say it holds a secret, alone or in sequence; `auth` and `pw` only as
 * whole words (never `author`).
 */
const SECRET_WORDS: readonly (readonly string[])[] = [
  ['secret'], ['secrets'], ['password'], ['passwd'], ['pwd'], ['pw'], ['passphrase'], ['token'], ['apikey'], ['api', 'key'], ['private', 'key'], ['privatekey'],
  ['signing', 'key'], ['signingkey'], ['master', 'key'], ['masterkey'], ['auth'], ['authorization'], ['credential'], ['credentials'],
]

/** A name's words: split at camelCase, snake_case, kebab-case and dots, lower-cased. `stripeSecretKey` → stripe, secret, key. */
const nameWords = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')

/** Whether a name says it holds a secret: one of `SECRET_WORDS` among its words, in order, each alone or plural (`signingKeys`). */
export function secretName(name: string): boolean {
  const words = nameWords(name)
  return SECRET_WORDS.some((sequence) => words.some((_, at) => sequence.every((word, offset) => words[at + offset] === word || words[at + offset] === `${word}s`)))
}

/**
 * A name given a literal: `name = "…"`, `name: '…'`, `"name": \`…\``, `name: Type = "…"` (a type
 * with generics, unions, arrays), and `name = other ?? "…"` or `|| "…"`, a default.
 */
const NAMED_LITERAL = /(["']?)([A-Za-z_$][\w$.-]*)\1\s*(?::\s*[\w$.<>,|&\[\]()'"]+(?:\s[\w$.<>,|&\[\]()'"]+)*\s*)?[:=]\s*(?:[\w$.]+(?:\[[^\]]*\])?\s*(?:\?\?|\|\|)\s*)?(["'`])((?:(?!\3).)*)\3/g

/** A name given a list: `name = ["…", …]`, `name: string[] = […]`; its literals are read one by one. */
const NAMED_LIST = /(["']?)([A-Za-z_$][\w$.-]*)\1\s*(?::\s*[\w$.<>,|&\[\]()'"]+(?:\s[\w$.<>,|&\[\]()'"]+)*\s*)?[:=]\s*\[([^\]]*)\]/g

/** A state or a value destructured, its first name given a literal: `const [token, setToken] = useState("…")`. */
const DESTRUCTURED_LITERAL = /\[\s*([A-Za-z_$][\w$]*)\s*,[^\]=]*\]\s*=\s*[\w$.]+(?:<[^<>()]*>)?\(\s*(["'`])((?:(?!\2).)*)\2/g

/** A literal that is a credential on its own, whatever its name: a scheme word and a long value (`"Bearer …"`). */
const SCHEMED_CREDENTIAL = /^\s*(?:bearer|basic|token)\s+(?!\$\{)[A-Za-z0-9._~+/=-]{8,}\s*$/i

/** A default given to a name: `name ?? "…"`, `name || '…'`; the name is the one the default stands in for. */
const DEFAULTED_LITERAL = /([A-Za-z_$][\w$.]*)\s*(?:\?\?|\|\|)\s*(["'`])((?:(?!\2).)*)\2/g

/** Any literal: its text. */
const STRING_LITERAL = /(["'`])((?:\\.|(?!\1).)*)\1/g

/** A key and a value inside one string: `secret=…`, `api_key: …` in a query or a config line. */
const KEY_VALUE = /([A-Za-z_][\w.-]*)\s*[=:]\s*([^\s&"'`;,]+)/g

/** A line that ends on a name holding a secret, its value on the next line: `Authorization:`, `setHeader('authorization',`. */
const DANGLING_NAME = /(["']?)([A-Za-z_$][\w$.-]*)\1\s*[:=,]\s*$/

/** Whether a literal could be a secret: 8 characters or more, none of them a space, no interpolation. */
const secretLiteral = (literal: string): boolean => literal.length >= 8 && !/\s/.test(literal) && !literal.includes('${')

/** A literal's text, less a scheme word before it (`Bearer …`, `ApiKey …`). */
const unschemed = (literal: string): string => literal.replace(/^\s*[A-Za-z][\w-]*\s+(?=\S)/, '')

/** Whether a line of source looks like it holds a secret. */
export function secretLine(line: string): boolean {
  if (SECRET_LINES.some((pattern) => pattern.test(line))) return true
  for (const match of line.matchAll(NAMED_LITERAL)) if (secretName(match[2] ?? '') && secretLiteral(match[4] ?? '')) return true
  for (const match of line.matchAll(DEFAULTED_LITERAL)) if (secretName(match[1] ?? '') && secretLiteral(match[3] ?? '')) return true
  for (const match of line.matchAll(DESTRUCTURED_LITERAL)) if (secretName(match[1] ?? '') && secretLiteral(match[3] ?? '')) return true
  for (const match of line.matchAll(NAMED_LIST)) {
    if (secretName(match[2] ?? '') && [...(match[3] ?? '').matchAll(STRING_LITERAL)].some((literal) => secretLiteral(literal[2] ?? ''))) return true
  }
  for (const literal of line.matchAll(STRING_LITERAL)) {
    if (SCHEMED_CREDENTIAL.test(literal[2] ?? '')) return true
    for (const pair of (literal[2] ?? '').matchAll(KEY_VALUE)) if (secretName(pair[1] ?? '') && secretLiteral(pair[2] ?? '')) return true
  }
  return false
}

/** Whether a line ends on a name holding a secret, so its value is on the next line. */
const danglingSecret = (line: string): boolean => {
  const match = DANGLING_NAME.exec(line)
  return match !== null && secretName(match[2] ?? '')
}

/** Whether the line after a dangling secret name holds its value: a literal that could be a secret, a scheme word before it or not. */
const secretValueLine = (line: string): boolean => [...line.matchAll(STRING_LITERAL)].some((literal) => secretLiteral(unschemed(literal[2] ?? '')))

/** What a redacted line of source says instead. */
export const REDACTED_LINE = '<redacted: it looks like a secret>'

/**
 * Where a declaration that starts at `start` (0-based) ends: the first line after which its brackets
 * are all closed again, strings and comments aside. Its last line when they never close.
 */
function declarationEnd(lines: readonly string[], start: number): number {
  let depth = 0
  let opened = false
  let comment = false
  for (let index = start; index < lines.length; index++) {
    const line = lines[index] as string
    for (let at = 0; at < line.length; at++) {
      const char = line[at] as string
      if (comment) {
        if (char === '*' && line[at + 1] === '/') {
          comment = false
          at += 1
        }
        continue
      }
      if (char === '/' && line[at + 1] === '/') break
      if (char === '/' && line[at + 1] === '*') {
        comment = true
        at += 1
        continue
      }
      // A string closes on its line, or it is text (JSX's `Don't`): its brackets do not count.
      if (char === '"' || char === "'" || char === '`') {
        const close = line.indexOf(char, at + 1)
        if (close > at) at = close
        continue
      }
      if ('({['.includes(char)) {
        depth += 1
        opened = true
      } else if (')}]'.includes(char)) depth = Math.max(0, depth - 1)
    }
    if (opened && depth === 0 && !comment) return index
    if (!opened && /;\s*$/.test(line)) return index
  }
  return lines.length - 1
}

/**
 * The source of a declaration that starts at `line` (1-based), each line with its number: to its
 * end, or past `EXCERPT_LINES` its head and the JSX it returns (from its last `return`). A line that
 * looks like a secret, and every line of a private key's armour, is redacted.
 */
export function excerptOf(text: string, line: number): string {
  const lines = text.split('\n')
  const start = Math.min(Math.max(0, line - 1), Math.max(0, lines.length - 1))
  const end = declarationEnd(lines, start)
  const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at)
  let picked = range(start, end)
  if (picked.length > EXCERPT_LINES) {
    // The head, then the JSX it returns: from its last `return`, else its last lines.
    const room = EXCERPT_LINES - EXCERPT_HEAD
    let back = end
    while (back >= start + EXCERPT_HEAD && !/^\s*return\b/.test(lines[back] as string)) back -= 1
    const from = back >= start + EXCERPT_HEAD ? back : end - room + 1
    picked = [...range(start, start + EXCERPT_HEAD - 1), -1, ...range(from, Math.min(end, from + room - 1))]
  }
  // Read over every line of the declaration, so a key's armour or a value on the line after its name is known whatever is picked.
  const secret = new Set<number>()
  let armour = false
  for (let index = start; index <= end; index++) {
    const content = lines[index] as string
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(content)) armour = true
    if (armour || secretLine(content) || (index > start && danglingSecret(lines[index - 1] as string) && secretValueLine(content))) secret.add(index)
    if (/-----END [A-Z ]*PRIVATE KEY-----/.test(content)) armour = false
  }
  return picked.map((index) => (index < 0 ? '…' : `${index + 1}: ${secret.has(index) ? REDACTED_LINE : (lines[index] as string)}`)).join('\n')
}

/** The model pass's folder in an app's capture folder. */
export const drawDirOf = (captureDir: string): string => path.join(captureDir, 'draw')

/** A state's file stem in the draw folder: letters, digits, `_`, `.`, `-`. */
export const drawStemOf = (state: string): string => state.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+/, '') || 'state'

/** A state's brief folder in the draw folder. */
export const briefDirOf = (captureDir: string, state: string): string => path.join(drawDirOf(captureDir), drawStemOf(state))

/** A state's brief index: what the subagent reads first. */
export const briefFileOf = (captureDir: string, state: string): string => path.join(briefDirOf(captureDir, state), 'index.json')

export const overlayFileOf = (captureDir: string, state: string): string => path.join(briefDirOf(captureDir, state), 'overlay.png')

/** The file that lists the screenshots kept for the model pass. */
export const keptPicturesFileOf = (captureDir: string): string => path.join(drawDirOf(captureDir), 'pictures.json')

/** JSON a model can page through: each member of the outer object or array on its own line, every value compact. */
export function linesJson(value: unknown): string {
  if (Array.isArray(value)) return value.length === 0 ? '[]\n' : `[\n${value.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
    return entries.length === 0 ? '{}\n' : `{\n${entries.map(([key, item]) => `${JSON.stringify(key)}: ${JSON.stringify(item)}`).join(',\n')}\n}\n`
  }
  return `${JSON.stringify(value)}\n`
}

const briefRound = (value: number): number => Math.round(value * 100) / 100

/** A brief's tree as lines, in document order: each element's depth, and the owners it adds to its parent's. */
export function treeLinesOf(tree: BriefNode): BriefLine[] {
  const lines: BriefLine[] = []
  const visit = (node: BriefNode, depth: number, parentOwners: readonly string[]): void => {
    let kept = 0
    while (kept < parentOwners.length && kept < node.owners.length && parentOwners[kept] === node.owners[kept]) kept += 1
    const line: BriefLine = { depth, ref: node.ref, type: node.type }
    if (node.testID !== null) line.testID = node.testID
    if (node.text !== null) line.text = node.text
    if (node.owners.length > kept) line.owners = node.owners.slice(kept)
    if (kept < parentOwners.length) line.kept = kept
    if (node.source !== null) line.source = node.source
    if (node.box !== null) line.box = [briefRound(node.box.x), briefRound(node.box.y), briefRound(node.box.width), briefRound(node.box.height)]
    if (Object.keys(node.style).length > 0) line.style = node.style
    if (node.images !== undefined) line.images = node.images
    if (node.asset !== undefined) line.asset = node.asset
    if (node.gradients !== undefined) line.gradients = node.gradients
    if (node.svg !== undefined) line.svg = node.svg
    lines.push(line)
    for (const child of node.children) visit(child, depth + 1, node.owners)
  }
  visit(tree, 0, [])
  return lines
}

const lineCount = (text: string): number => text.split('\n').length - 1

/** A path with the links of its folders followed; as it is when it is not on disk. */
function followedPath(file: string): string {
  try {
    return realpathSync(file)
  } catch {
    return path.resolve(file)
  }
}

/**
 * Whether a file is one of the capture folder's `images/`. Both are followed to where their folders'
 * links lead: a second worktree may reach the folder another one captured in through a link.
 */
export const inCaptureImages = (captureDir: string, file: string): boolean => path.join(followedPath(path.dirname(path.resolve(file))), path.basename(file)).startsWith(followedPath(path.join(captureDir, 'images')) + path.sep)

/** The screenshots the draw folder's `pictures.json` lists, kept for the model pass; none when it lists none. */
export function keptPicturesOf(captureDir: string): string[] {
  try {
    const read = JSON.parse(readFileSync(keptPicturesFileOf(captureDir), 'utf8')) as { pictures?: unknown }
    return Array.isArray(read.pictures) ? read.pictures.filter((file): file is string => typeof file === 'string') : []
  } catch {
    return []
  }
}

/**
 * Deletes the pictures and clips a capture left in `captureDir`, but the files `keep` names, and the
 * folders left empty (spec D1: no picture is kept past what draws from it); the files kept, sorted.
 */
export function dropPictures(captureDir: string, keep: ReadonlySet<string>): string[] {
  const kept: string[] = []
  const visit = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(at)
      else if (keep.has(at)) kept.push(at)
      else rmSync(at, { force: true })
    }
    if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true })
  }
  for (const folder of ['images', 'clips']) visit(path.join(captureDir, folder))
  return kept.sort()
}

/**
 * Lists `files` in the draw folder's `pictures.json`, with what it lists already: each a screenshot of
 * the capture folder's `images/`, kept for the model pass until `sigma init --cleanup`.
 */
export function listKeptPictures(captureDir: string, files: Iterable<string>): string[] {
  const listed = new Set(keptPicturesOf(captureDir))
  for (const file of files) if (inCaptureImages(captureDir, file)) listed.add(file)
  const pictures = [...listed].sort()
  if (pictures.length === 0) return []
  mkdirSync(drawDirOf(captureDir), { recursive: true })
  writeFileSync(keptPicturesFileOf(captureDir), `${JSON.stringify({ version: 1, pictures }, null, 2)}\n`)
  return pictures
}

/**
 * Writes the briefs of the frames to draw into the capture folder's `draw/`, each in its folder with
 * where its artboard, screenshot and app are; an earlier run's briefs and overlays go first. The
 * screenshots they name are listed in `pictures.json`, for `sigma init --cleanup`.
 */
export function writeBriefs(app: { root: string; captureDir: string }, designDir: string, briefs: readonly DrawBrief[], screenshots: ReadonlyMap<string, string>): BriefIndex[] {
  const dir = drawDirOf(app.captureDir)
  if (existsSync(dir))
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() || entry.name.endsWith('.brief.json') || entry.name.endsWith('.overlay.png')) rmSync(path.join(dir, entry.name), { recursive: true, force: true })
    }
  if (briefs.length === 0) return []
  const written = briefs.map((brief) => {
    const folder = briefDirOf(app.captureDir, brief.state)
    mkdirSync(folder, { recursive: true })
    const files: { name: string; what: string; text: string }[] = [
      { name: 'system.json', what: 'the system as the artboard links it: its folder, its stylesheet, its fonts and images', text: linesJson(brief.system) },
      {
        name: 'tree.json',
        what: "the captured tree, one element a line, in document order: depth, sigma:// reference (data-sigma-ref), the owners it adds to its parent's (kept: how many of the parent's it keeps), the source that renders it, box [x, y, width, height] in points of the window, style, text, images",
        text: linesJson(treeLinesOf(brief.tree)),
      },
      {
        name: 'sources.json',
        what: 'the source of each component the tree names, one line a line, after a line that names its file:line; a line that looks like a secret is redacted',
        text: linesJson(Object.entries(brief.sources).flatMap(([at, excerpt]) => [{ source: at }, ...excerpt.split('\n')])),
      },
    ]
    const seeded =
      brief.seedOf === undefined
        ? 'the frame a model last drew of this state, from a tree that has since changed: start from it'
        : `the same screen drawn at its own size (${brief.seedOf}), its references made this state's: start from it, and lay it out as this state's tree does`
    if (brief.seed !== null) files.push({ name: 'seed.html', what: seeded, text: `${brief.seed}\n` })
    for (const file of files) writeFileSync(path.join(folder, file.name), file.text)
    const index: BriefIndex = {
      version: 2,
      app: brief.app,
      platform: brief.platform,
      state: brief.state,
      kind: brief.kind,
      title: brief.title,
      artboard: path.join(designDir, brief.artboard),
      screenshot: screenshots.get(brief.capturedIn ?? brief.state) ?? null,
      appRoot: app.root,
      frame: brief.frame,
      leftOut: brief.leftOut,
      ...(brief.statusBar === undefined || brief.statusBar === null ? {} : { statusBar: brief.statusBar }),
      ...(brief.viewport === undefined ? {} : { viewport: brief.viewport }),
      ...(brief.backdrop === undefined ? {} : { backdrop: brief.backdrop }),
      overlay: overlayFileOf(app.captureDir, brief.state),
      seed: brief.seed === null ? null : path.join(folder, 'seed.html'),
      read: files.map((file) => ({ file: path.join(folder, file.name), what: file.what, lines: lineCount(file.text) })),
    }
    writeFileSync(path.join(folder, 'index.json'), linesJson(index))
    return index
  })
  listKeptPictures(app.captureDir, written.flatMap((index) => (index.screenshot === null ? [] : [index.screenshot])))
  return written
}

/** A state's brief index, null when there is none or it does not read. */
export function readBrief(captureDir: string, state: string): BriefIndex | null {
  try {
    const brief = JSON.parse(readFileSync(briefFileOf(captureDir, state), 'utf8')) as BriefIndex
    return brief.version === 2 && brief.state === state ? brief : null
  } catch {
    return null
  }
}

/** The elements of a brief's tree, in document order; none when it does not read. */
export function readBriefTree(index: BriefIndex): BriefLine[] {
  const file = index.read.find((entry) => path.basename(entry.file) === 'tree.json')?.file
  try {
    const lines = file === undefined ? [] : (JSON.parse(readFileSync(file, 'utf8')) as BriefLine[])
    return Array.isArray(lines) ? lines : []
  } catch {
    return []
  }
}
