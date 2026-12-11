// reel · the changes canvas (docs/specs/2026-12-10-sigma-canvas-design.md, D5 as amended by #283): what
// a run changed on screen, as a Claude Design canvas, written at video out into the feature's design
// folder under changes/. Never per build: orchestrate's per-task chain calls none of it.
//
// Sigma draws no element itself (#283): each state is a frame of its app's canvas, a `<div>` named by
// `data-sigma-state`. The code writes a new or changed frame "to draw" (`data-sigma-draw="to draw"` in
// its opening tag), and the session's model pass draws it (skills/sigma/draw.md). This reads those
// frames as Sigma's src/sigma/canvas/frames.ts defines them, from the files: never Sigma's code.
//
// For each changed screen state of an app, on the platform its canvas draws:
//   - before: main's frame, read from the app's canvas in git, byte for byte: at the hub's default
//     branch (origin/HEAD, else origin/main, else main), never its checkout, which may be a feature
//     branch or hold a canvas commit not merged yet. With none of them, a frame main never drew, or
//     one its canvas cannot give, no before, and a note says why;
//   - after: the branch's frame, as `sigma recapture` left the app's canvas in the hub's working tree:
//     drawn (a model drew it, or its tree came back to one a model drew), or "to draw" with its brief
//     while the session's model pass still has to draw it. The note names the brief;
//   - what changed, outlined in a drawn after: the two drawings' elements compared. Each element is
//     its tag, its style and its own text; its `sigma://` reference is left aside, as it names a path
//     that a sibling added before it shifts. An element whose own text or style differs is outlined,
//     and one that is new. One moved among its siblings, unchanged, outlines nothing; one removed
//     outlines its parent. Only elements a model drew are marked: never a frame still to draw.
// A frame that shares its artboard with others (a page past the file cap) is taken out alone. A new
// screen (main's canvas has no frame for it) has an after only, with no outline. A state whose
// capture failed, a component's own story, or a state the canvas does not draw is left off, and a
// note on its page says why.
//
// changes/ is a canvas of its own, as the Design type writes one in files: canvas.json, one page per
// app, a before and an after per row; design.json, grimoire's sidecar (before: role today, its
// source; after: changed, or new); and each app's system installed under ds/<folder>/, as its
// artboards link it. When main's system differs from the branch's, main's is installed beside it,
// under ds/<folder>-main/, and the before artboards link that one. The folder is written whole, or
// not at all: the old one is put aside, the new one renamed in, and the old one put back if that fails.
// A video out that draws nothing writes the canvas with a note only, keeping its publish record.
// Publishing it is a session's, only when the owner asks ("show me the changes").
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'
import { CHANGES_DIR } from '../design/changes-dir.ts'

/** Files by their path (posix, relative to a folder), with their bytes. */
export type CvFiles = Map<string, Buffer>

/** A state to show: one the recapture captured again, its tree changed. `isNew`: the board held no such state before. */
export type CvPick = { id: string; platform: string; title: string; treeBefore: string | null; isNew: boolean }

/**
 * One app's side of the change: its canvas files (sigma.json and screens/project/…) in main's git, or
 * why they cannot be read, and where they were read (`mainFrom`: the ref and its commit, shown on the
 * page); in the branch's working tree; the states to show, and those whose capture failed, each with
 * why (a note on the canvas). `briefs`: the brief of each frame still to draw, by state, as `sigma
 * to-draw` names it (null: none written); a string: why they are not known.
 */
export type CvAppInput = {
  app: string
  rel: string
  main: CvFiles | string
  mainFrom?: string | null
  branch: CvFiles
  picks: CvPick[]
  failed: { title: string; platform: string; why: string }[]
  briefs?: ReadonlyMap<string, string | null> | string
}

/**
 * What became of a state: shown (its artboards in changes/, why it has no before when it has none,
 * the artboard its frame is in on the branch, from the app canvas's folder, the size of the after,
 * the outlined element paths, and whether its after is still to draw, with its brief), or why not.
 * `noBefore` is a few words a label can carry: the page's note says the rest.
 */
export type CvOutcome =
  | { shown: true; before: string | null; noBefore: string | null; after: string; artboard: string; w: number; h: number; outlined: string[]; toDraw: boolean; brief: string | null }
  | { shown: false; kind: 'component' | 'not-shown'; why: string }

/** The changes canvas: its files, and each pick's outcome by `<app>/<platform>/<id>`. */
export type CvCanvas = { files: CvFiles; outcomes: Map<string, CvOutcome> }

/** The outline drawn round a changed element in an after artboard. */
export const CV_OUTLINE_CSS = '[data-sigma-changed]{outline:3px solid #e5484d;outline-offset:-3px}'
/** The note of a changes canvas that shows no screen: an older one is rewritten so, never left in place. */
export const CV_NOTHING = "Nothing shown: this video out found no changed screen to show. The video's chapter \"What changed on screen\" says why."
/** What marks a frame no model drew yet, in its opening tag (Sigma's src/sigma/canvas/frames.ts, TO_DRAW_MARK). */
export const CV_TO_DRAW = 'data-sigma-draw="to draw"'
const CV_SCREENS = 'screens/project'
/** The most sibling pairs (before × after) cvCompare pairs one by one: past it, a list is compared whole. */
export const CV_PAIR_CAP = 250000
const CV_GAP_X = 80
const CV_GAP_Y = 120
const CV_VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
/** The attributes an element's comparison leaves aside: its reference (a path a sibling shifts) and a mark of an earlier outline. */
const CV_ASIDE = new Set(['data-sigma-ref', 'data-sigma-changed'])

const cvIsRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const cvJson = (bytes: Buffer | undefined): unknown => {
  if (bytes === undefined) return undefined
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    return undefined
  }
}

/** An artboard's file stem: letters, digits, `_`, `.`, `-`, starting with a letter, a digit or `_` (the Design type's rule). */
const cvStem = (text: string): string => {
  const stem = text.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[^A-Za-z0-9_]+/, '')
  return stem === '' ? 'state' : stem
}
/** A page or note id: 1 to 40 letters, digits, `_` or `-`. */
const cvPageId = (text: string): string => text.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app'

/** An artboard's names in changes/: `<app>.<state>.before.dc.html`, `….after.dc.html`. */
export const cvBoardName = (app: string, id: string, side: 'before' | 'after'): string => `${cvStem(app)}.${cvStem(id)}.${side}.dc.html`

// ── a state's frame in its artboard, as Sigma writes it ──

/** A state id as its frame's attribute holds it: escaped as HTML. */
const cvAttr = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The frame of `state` in an artboard: its whole `<div>`, from the opening tag that names it to the
 * `</div>` that closes it, and whether that tag still carries the mark "to draw". Null when the
 * artboard has no such frame, or it does not close.
 */
export function cvFrame(html: string, state: string): { html: string; toDraw: boolean } | null {
  const named = `data-sigma-state="${cvAttr(state)}"`
  for (let at = html.indexOf(named); at >= 0; at = html.indexOf(named, at + 1)) {
    const open = html.lastIndexOf('<', at)
    const close = html.indexOf('>', at)
    // the attribute of a `<div>` tag, not text that reads like one
    if (open < 0 || close < 0 || !/^<div\s/i.test(html.slice(open, at)) || html.slice(open + 1, at).includes('>')) continue
    const divs = /<div\b|<\/div\s*>/gi
    divs.lastIndex = close
    let depth = 1
    for (let found = divs.exec(html); found !== null; found = divs.exec(html)) {
      depth += found[0].startsWith('</') ? -1 : 1
      if (depth === 0) return { html: html.slice(open, found.index + found[0].length), toDraw: html.slice(open, close).includes(CV_TO_DRAW) }
    }
    return null
  }
  return null
}

/** How many frames an artboard holds: more than one on a sheet, a page past the canvas's file cap. */
const cvFrameCount = (html: string): number => (html.match(/<div\s[^>]*\bdata-sigma-state="/gi) ?? []).length

/** Whether an artboard holds a frame still to draw: the mark in a frame's opening tag, never in text that reads like one. */
export const cvWaits = (html: string): boolean => /<div\s[^>]*\bdata-sigma-state="[^"]*"[^>]*\bdata-sigma-draw="to draw"|<div\s[^>]*\bdata-sigma-draw="to draw"[^>]*\bdata-sigma-state="/i.test(html)

/** A frame's size from its opening tag's style, in CSS pixels; null when it does not say both. */
function cvFrameSize(frame: string): { w: number; h: number } | null {
  const tag = frame.slice(0, frame.indexOf('>') + 1)
  const of = (name: string): number | null => {
    const found = new RegExp(`(?:^|[;"\\s])${name}\\s*:\\s*([0-9.]+)px`, 'i').exec(tag)
    return found ? Number(found[1]) : null
  }
  const w = of('width')
  const h = of('height')
  return w !== null && h !== null && w > 0 && h > 0 ? { w, h } : null
}

/**
 * An artboard holding one frame: the artboard as it is when that frame is all it holds, else its
 * skeleton with the frame alone inside `<x-dc>`, its helmet kept, and its preview's size the frame's.
 */
function cvAlone(html: string, frame: string, size: { w: number; h: number }): string {
  if (cvFrameCount(html) <= 1) return html
  const open = html.indexOf('<x-dc>')
  const close = html.lastIndexOf('</x-dc>')
  if (open < 0 || close < open) return html
  const inside = html.slice(open + '<x-dc>'.length, close)
  const helmet = /<helmet>[\s\S]*?<\/helmet>/.exec(inside)?.[0]
  const props = JSON.stringify({ $preview: { width: size.w, height: size.h } }).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
  const rest = html.slice(close).replace(/data-props='[^']*'/, `data-props='${props}'`)
  return `${html.slice(0, open)}<x-dc>\n${helmet === undefined ? '' : `${helmet}\n`}${frame}\n${rest}`
}

// ── the two sides: the app canvas in git, and in the working tree ──

/** Every file under `dir`, as `<prefix><path>` → bytes; dot files left out. */
function cvTree(dir: string, prefix = '', out: CvFiles = new Map()): CvFiles {
  let names: string[] = []
  try {
    names = readdirSync(dir).sort()
  } catch {
    return out
  }
  for (const name of names) {
    if (name.startsWith('.')) continue
    const file = join(dir, name)
    const stat = statSync(file)
    if (stat.isDirectory()) cvTree(file, `${prefix}${name}/`, out)
    else if (stat.isFile()) out.set(`${prefix}${name}`, readFileSync(file))
  }
  return out
}

/** The app canvas's files the changes canvas reads (sigma.json, screens/project/…), from the hub's working tree. */
export function cvFromTree(appDir: string): CvFiles {
  const files: CvFiles = new Map()
  if (existsSync(join(appDir, 'sigma.json'))) files.set('sigma.json', readFileSync(join(appDir, 'sigma.json')))
  return cvTree(join(appDir, ...CV_SCREENS.split('/')), `${CV_SCREENS}/`, files)
}

/** The refs that name the hub's main, in order: the remote's default branch, its main, the local main. */
const CV_MAIN_REFS = ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/heads/main']

/**
 * The same files as the hub's main holds them (main's canvas, in git), with where they were read
 * (`<ref> at <short sha>`), or why they cannot be read. Main is the first of CV_MAIN_REFS that
 * exists: never the hub's checkout. An origin/main not fetched lately is an old before: the page
 * says which commit it is. `rel` is the app canvas's folder from the hub, with `/`: one that climbs
 * out of it, or an absolute one, is never read. Git takes it literally, never as pathspec magic.
 */
export function cvFromGit(hub: string, relGiven: string): { files: CvFiles; from: string } | string {
  const rel = posix.normalize(relGiven).replace(/\/+$/, '')
  if (posix.isAbsolute(rel) || rel === '..' || rel.startsWith('../')) return `the app canvas's folder ${relGiven} is not inside the hub: main's canvas is read from the hub's git`
  const git = (args: string[], input?: string) => spawnSync('git', ['--literal-pathspecs', '-C', hub, ...args], { input, maxBuffer: 1024 * 1024 * 1024 })
  const prefix = git(['rev-parse', '--show-prefix'])
  if (prefix.status !== 0) return `the hub ${hub} is no git checkout: main's canvas is read from git`
  const ref = CV_MAIN_REFS.find((name) => git(['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).status === 0)
  if (ref === undefined) return `the hub has no main branch (${CV_MAIN_REFS.map((name) => name.replace(/^refs\/(heads|remotes)\//, '')).join(', ')}): main's canvas cannot be read`
  const at = `${prefix.stdout.toString('utf8').trim()}${rel}/`
  const sha = git(['rev-parse', '--short', `${ref}^{commit}`]).stdout.toString('utf8').trim()
  // origin/HEAD is named as the branch it points at (origin/main), which a reader knows
  const pointed = ref === 'refs/remotes/origin/HEAD' ? git(['symbolic-ref', '--quiet', ref]) : null
  const shown = pointed !== null && pointed.status === 0 ? pointed.stdout.toString('utf8').trim() : ref
  const from = `${shown.replace(/^refs\/(heads|remotes)\//, '')} at ${sha}`
  const listed = git(['ls-tree', '-r', '-z', '--full-name', ref, '--', `${rel}/sigma.json`, `${rel}/${CV_SCREENS}`])
  if (listed.status !== 0) return `git cannot list ${rel} at ${ref}: ${listed.stderr.toString('utf8').trim().split('\n')[0] ?? ''}`
  const entries = listed.stdout
    .toString('utf8')
    .split('\0')
    .filter((line) => line !== '')
    .map((line) => {
      const tab = line.indexOf('\t')
      const [, type, oid] = line.slice(0, tab).split(' ')
      return { type, oid: oid ?? '', path: line.slice(tab + 1) }
    })
    .filter((entry) => entry.type === 'blob' && entry.path.startsWith(at))
  const files: CvFiles = new Map()
  if (entries.length === 0) return { files, from }
  const batch = git(['cat-file', '--batch'], `${entries.map((entry) => entry.oid).join('\n')}\n`)
  if (batch.status !== 0) return `git cannot read ${rel} at ${ref}: ${batch.stderr.toString('utf8').trim()}`
  const out = batch.stdout
  let offset = 0
  for (const entry of entries) {
    const end = out.indexOf(0x0a, offset)
    const size = Number(out.toString('utf8', offset, end).split(' ')[2])
    files.set(entry.path.slice(at.length), out.subarray(end + 1, end + 1 + size))
    offset = end + 1 + size + 1
  }
  return { files, from }
}

// ── an artboard's element tree ──

type CvEl = { tag: string; attrs: [string, string][]; start: number; nameEnd: number; parent: CvEl | null; children: CvEl[]; text: string[] }

/** The elements inside `<x-dc>`, its `<helmet>` left out: the markup a model drew, as a tree. */
function cvElements(html: string): CvEl[] {
  const open = html.indexOf('<x-dc>')
  const close = html.lastIndexOf('</x-dc>')
  if (open < 0 || close < open) return []
  const root: CvEl = { tag: '#root', attrs: [], start: open, nameEnd: open, parent: null, children: [], text: [] }
  let at: CvEl = root
  const token = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g
  token.lastIndex = open + '<x-dc>'.length
  let last = token.lastIndex
  for (let m = token.exec(html); m !== null && m.index < close; m = token.exec(html)) {
    const text = html.slice(last, m.index).trim()
    if (text !== '') at.text.push(text)
    last = token.lastIndex
    if (m[0].startsWith('<!--')) continue
    const tag = (m[2] ?? '').toLowerCase()
    if (m[1] === '/') {
      for (let up: CvEl | null = at; up !== null && up !== root; up = up.parent) {
        if (up.tag === tag) {
          at = up.parent ?? root
          break
        }
      }
      continue
    }
    const attrs: [string, string][] = []
    for (const a of (m[3] ?? '').matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs.push([(a[1] ?? '').toLowerCase(), a[2] ?? a[3] ?? a[4] ?? ''])
    const el: CvEl = { tag, attrs, start: m.index, nameEnd: m.index + 1 + (m[2] ?? '').length, parent: at, children: [], text: [] }
    at.children.push(el)
    if (!CV_VOID.has(tag) && m[4] !== '/') at = el
  }
  const top = root.children.filter((el) => el.tag !== 'helmet')
  for (const el of top) el.parent = null
  return top
}

/** A colour in hex as one form: lower case, the short form written long (`#FFF` is `#ffffff`). */
const cvHex = (value: string): string =>
  value.replace(/#([0-9a-f]{3,8})\b/gi, (all, hex: string) => {
    const h = hex.toLowerCase()
    if (h.length === 3 || h.length === 4) return `#${[...h].map((c) => c + c).join('')}`
    return h.length === 6 || h.length === 8 ? `#${h}` : all
  })

/**
 * A style attribute as a set of declarations: each property lower case, its value trimmed, its
 * spaces collapsed, its hex colours in one form; sorted. A `;` inside brackets or quotes is the
 * value's own. Two drawings of one look that a second model pass wrote apart read the same.
 */
function cvStyle(style: string): string {
  const declarations: string[] = []
  const take = (text: string): void => {
    const colon = text.indexOf(':')
    const declaration = colon < 0 ? text.trim().replace(/\s+/g, ' ') : `${text.slice(0, colon).trim().toLowerCase()}:${cvHex(text.slice(colon + 1).trim().replace(/\s+/g, ' '))}`
    if (declaration !== '' && declaration !== ':') declarations.push(declaration)
  }
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < style.length; i++) {
    const c = style[i]
    if (quote !== '') {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth += 1
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if (c === ';' && depth === 0) {
      take(style.slice(start, i))
      start = i + 1
    }
  }
  take(style.slice(start))
  return declarations.sort().join(';')
}

/**
 * What an element is by itself: its tag, its attributes but its reference, and its own text. Its
 * style is read as a set of declarations, and its text with its spaces collapsed: what a second model
 * pass changes without changing the look (an order, a case, a line wrapped elsewhere) is no change.
 */
const cvOwn = (el: CvEl): string =>
  JSON.stringify([
    el.tag,
    el.attrs
      .filter(([name]) => !CV_ASIDE.has(name))
      .map(([name, value]) => `${name}=${name === 'style' ? cvStyle(value) : value}`)
      .sort(),
    el.text.map((text) => text.replace(/\s+/g, ' ')),
  ])

/** An element and everything in it. */
const cvDeep = (el: CvEl, memo: Map<CvEl, string>): string => {
  const known = memo.get(el)
  if (known !== undefined) return known
  const deep = `${cvOwn(el)}[${el.children.map((child) => cvDeep(child, memo)).join(',')}]`
  memo.set(el, deep)
  return deep
}

/** Its kind: its tag; what any edit inside it keeps. */
const cvKind = (el: CvEl): string => el.tag
/** Its shape: its kind and its children's; what an edit of its text or style keeps. */
const cvShape = (el: CvEl): string => JSON.stringify([cvKind(el), el.children.map(cvKind)])

/**
 * Pairs two lists by the first key, then, in each gap between those pairs, by the next: the index
 * pairs, in order. A close match is taken before a loose one.
 */
function cvPairs<T>(a: readonly T[], b: readonly T[], keys: readonly ((x: T) => string)[]): [number, number][] {
  const [key, ...looser] = keys
  if (key === undefined || a.length === 0 || b.length === 0) return []
  const pairs: [number, number][] = []
  let i0 = 0
  let j0 = 0
  for (const [i1, j1] of [...cvLcs(a.map(key), b.map(key)), [a.length, b.length] as [number, number]]) {
    for (const [x, y] of cvPairs(a.slice(i0, i1), b.slice(j0, j1), looser)) pairs.push([i0 + x, j0 + y])
    if (i1 < a.length) pairs.push([i1, j1])
    i0 = i1 + 1
    j0 = j1 + 1
  }
  return pairs
}

/** The longest common subsequence of two lists of keys: the index pairs, in order. */
function cvLcs(ka: readonly string[], kb: readonly string[]): [number, number][] {
  const table = Array.from({ length: ka.length + 1 }, () => new Array<number>(kb.length + 1).fill(0))
  for (let i = ka.length - 1; i >= 0; i--) for (let j = kb.length - 1; j >= 0; j--) table[i]![j] = ka[i] === kb[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const pairs: [number, number][] = []
  for (let i = 0, j = 0; i < ka.length && j < kb.length; ) {
    if (ka[i] === kb[j]) pairs.push([i++, j++])
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++
    else j++
  }
  return pairs
}

type CvMark = 'new' | 'changed'

/**
 * Compares two lists of sibling elements, marking the after's. What is the same, all through and in
 * order, is matched first. Then what is the same all through but moved: a move marks nothing, since
 * the screen holds the same element, only elsewhere in its parent. The rest, in order, is paired by
 * shape, then by kind, and compared: their own text or style, then their children. An after element
 * left unpaired is new; a before element left unpaired was removed, which marks the after's parent
 * changed.
 */
function cvCompare(before: CvEl[], after: CvEl[], parent: CvEl | null, ctx: { memoBefore: Map<CvEl, string>; memoAfter: Map<CvEl, string>; marks: Map<CvEl, CvMark>; coarse: { hit: boolean } }): void {
  const deepBefore = before.map((el) => cvDeep(el, ctx.memoBefore))
  const deepAfter = after.map((el) => cvDeep(el, ctx.memoAfter))
  // past CV_PAIR_CAP pairs, sibling lists are not paired: quadratic work on a list of thousands would
  // stall video out. The same lists mark nothing; any difference marks the parent changed (or, at the
  // artboard's top, each after element), without saying which element: the page's note says so
  if (before.length * after.length > CV_PAIR_CAP) {
    if (deepBefore.length === deepAfter.length && deepBefore.every((key, i) => key === deepAfter[i])) return
    ctx.coarse.hit = true
    if (parent !== null) ctx.marks.set(parent, ctx.marks.get(parent) ?? 'changed')
    else for (const el of after) ctx.marks.set(el, 'changed')
    return
  }
  const same = cvLcs(deepBefore, deepAfter)
  // the moves: the same all through, out of order, across the whole list
  const movedBefore = new Set<number>(same.map(([i]) => i))
  const movedAfter = new Set<number>(same.map(([, j]) => j))
  for (let j = 0; j < after.length; j++) {
    if (movedAfter.has(j)) continue
    const i = deepBefore.findIndex((key, at) => !movedBefore.has(at) && key === deepAfter[j])
    if (i < 0) continue
    movedBefore.add(i)
    movedAfter.add(j)
  }
  // what is left, in order, across the whole list: paired by shape, then kind, and compared
  const restBefore = before.filter((_, i) => !movedBefore.has(i))
  const restAfter = after.filter((_, j) => !movedAfter.has(j))
  const paired = cvPairs(restBefore, restAfter, [cvShape, cvKind])
  for (const [x, y] of paired) {
    const was = restBefore[x]!
    const is = restAfter[y]!
    if (cvOwn(was) !== cvOwn(is)) ctx.marks.set(is, 'changed')
    cvCompare(was.children, is.children, is, ctx)
  }
  restAfter.forEach((el, y) => {
    if (!paired.some(([, at]) => at === y)) ctx.marks.set(el, 'new')
  })
  const removed = restBefore.some((_, x) => !paired.some(([at]) => at === x))
  if (removed && parent !== null && !ctx.marks.has(parent)) ctx.marks.set(parent, 'changed')
}

/** An element's path from the artboard's top: each index among its parent's elements, `0.2.1`. */
function cvPathOf(el: CvEl, top: CvEl[]): string {
  const steps: number[] = []
  for (let at: CvEl = el; ; ) {
    const up: CvEl | null = at.parent
    steps.unshift((up === null ? top : up.children).indexOf(at))
    if (up === null) break
    at = up
  }
  return steps.join('.')
}

/**
 * The after artboard with what changed since the before outlined: each changed or new element gets
 * `data-sigma-changed`, and the artboard's style draws the outline: in its helmet's first style, or
 * in a helmet of its own when it has none (the render moves every helmet's styles to the head). Both are drawings a model made:
 * a frame still to draw is never given here. Returns the artboard and the outlined paths, in
 * document order, and whether a list too long to pair was compared whole.
 */
export function cvOutline(before: string, after: string): { html: string; outlined: string[]; coarse: boolean } {
  const was = cvElements(before)
  const is = cvElements(after)
  const marks = new Map<CvEl, CvMark>()
  const coarse = { hit: false }
  cvCompare(was, is, null, { memoBefore: new Map(), memoAfter: new Map(), marks, coarse })
  if (marks.size === 0) return { html: after, outlined: [], coarse: coarse.hit }
  const order = [...marks].sort(([a], [b]) => a.start - b.start)
  let html = after
  for (const [el, mark] of [...order].reverse()) html = `${html.slice(0, el.nameEnd)} data-sigma-changed="${mark}"${html.slice(el.nameEnd)}`
  const helmet = html.indexOf('<helmet>')
  const style = helmet < 0 ? -1 : html.indexOf('</style>', helmet)
  const open = html.indexOf('<x-dc>') + '<x-dc>'.length
  html = style < 0 ? `${html.slice(0, open)}\n<helmet>\n<style>\n${CV_OUTLINE_CSS}\n</style>\n</helmet>${html.slice(open)}` : `${html.slice(0, style)}${CV_OUTLINE_CSS}\n${html.slice(style)}`
  return { html, outlined: order.map(([el]) => cvPathOf(el, is)), coarse: coarse.hit }
}

// ── the canvas ──

type CvState = { id: string; kind: string; artboard: string | null; treeHash: string | null }
type CvRecord = { platform: string; states: CvState[] }

/** A side's sigma.json, as far as the changes canvas reads it. */
function cvRecordOf(files: CvFiles): CvRecord | null {
  const raw = cvJson(files.get('sigma.json'))
  if (!cvIsRecord(raw) || typeof raw['platform'] !== 'string' || !Array.isArray(raw['states'])) return null
  const states = raw['states'].filter(cvIsRecord).flatMap((s): CvState[] =>
    typeof s['id'] === 'string' ? [{ id: s['id'], kind: typeof s['kind'] === 'string' ? s['kind'] : '', artboard: typeof s['artboard'] === 'string' ? s['artboard'] : null, treeHash: typeof s['treeHash'] === 'string' ? s['treeHash'] : null }] : [],
  )
  return { platform: raw['platform'], states }
}

/** A side's screens canvas index: its boards' frames, its installed systems. */
function cvIndexOf(files: CvFiles): { boards: Record<string, Record<string, unknown>>; systems: Record<string, unknown>[] } {
  const raw = cvJson(files.get(`${CV_SCREENS}/canvas.json`))
  const boards = cvIsRecord(raw) && cvIsRecord(raw['boards']) ? (raw['boards'] as Record<string, Record<string, unknown>>) : {}
  const systems = cvIsRecord(raw) && Array.isArray(raw['designSystems']) ? raw['designSystems'].filter(cvIsRecord) : []
  return { boards, systems }
}

/** The files of a side's installed systems: `ds/<folder>/…` → bytes. */
const cvSystemFiles = (files: CvFiles): CvFiles => new Map([...files].filter(([file]) => file.startsWith(`${CV_SCREENS}/ds/`)).map(([file, bytes]) => [file.slice(CV_SCREENS.length + 1), bytes]))

const cvSameFiles = (a: CvFiles, b: CvFiles): boolean => a.size === b.size && [...a].every(([file, bytes]) => b.get(file)?.equals(bytes) === true)

/** An artboard's links into its system's folder moved to another: `ds/<from>/` → `ds/<to>/`, only where a link starts. */
const cvRelink = (html: string, from: string, to: string): string => html.replace(new RegExp(`(["'(]\\s*(?:\\./)?)ds/${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'g'), `$1ds/${to}/`)

const cvSize = (board: Record<string, unknown> | undefined): { w: number; h: number } | null => (board && typeof board['w'] === 'number' && typeof board['h'] === 'number' ? { w: board['w'], h: board['h'] } : null)

/** A state's frame on one side, alone in its artboard: the artboard, its size, and whether it is still to draw; or why there is none. */
function cvSide(files: CvFiles, index: ReturnType<typeof cvIndexOf>, artboard: string, id: string): { html: string; w: number; h: number; toDraw: boolean } | string {
  const bytes = files.get(artboard)
  const board = cvSize(index.boards[artboard.slice(CV_SCREENS.length + 1)])
  if (bytes === undefined || board === null) return `its artboard ${artboard} is missing from the app canvas`
  const html = bytes.toString('utf8')
  const frame = cvFrame(html, id)
  if (frame === null) return `its artboard ${artboard} holds no frame of it`
  const sheet = cvFrameCount(html) > 1
  const size = sheet ? (cvFrameSize(frame.html) ?? board) : board
  return { html: cvAlone(html, frame.html, size), ...size, toDraw: frame.toDraw }
}

/**
 * The changes canvas for the apps' picks: its files (canvas.json, design.json, the artboards, the
 * systems installed) and each pick's outcome. `at`: when it is written. `synced`: the canvas an
 * earlier changes canvas was published as (its design.json's `canvas`), kept.
 */
export function changesCanvas(apps: readonly CvAppInput[], { at, synced = null }: { at: string; synced?: unknown }): CvCanvas {
  const files: CvFiles = new Map()
  const outcomes = new Map<string, CvOutcome>()
  const pages: { id: string; name: string }[] = []
  const boards: Record<string, Record<string, unknown>> = {}
  const order: string[] = []
  const notes: Record<string, Record<string, unknown>> = {}
  const sidecar: Record<string, Record<string, unknown>> = {}
  const systems: Record<string, unknown>[] = []
  const pageIds = new Set<string>()
  for (const input of apps) {
    let page = cvPageId(input.app)
    for (let n = 2; pageIds.has(page); n++) page = `${cvPageId(input.app).slice(0, 36)}-${n}`
    pageIds.add(page)
    const branch = cvRecordOf(input.branch)
    const main = typeof input.main === 'string' ? null : cvRecordOf(input.main)
    const branchIndex = cvIndexOf(input.branch)
    const mainIndex = typeof input.main === 'string' ? null : cvIndexOf(input.main)
    const branchSystems = cvSystemFiles(input.branch)
    const mainSystems = typeof input.main === 'string' ? new Map() : cvSystemFiles(input.main)
    // main's systems beside the branch's when they differ: its folders renamed <folder>-main
    const apart = mainSystems.size > 0 && !cvSameFiles(mainSystems, branchSystems)
    const mainFolder = (folder: string): string => (apart ? `${folder}-main` : folder)
    let usesMain = false
    let shownHere = false
    const left: string[] = []
    const coarse: string[] = []
    const toDraw: string[] = []
    const missing: string[] = []
    let y = 0
    for (const failed of input.failed) left.push(`- ${failed.title} (${failed.platform}): its capture failed: ${failed.why}`)
    for (const pick of input.picks) {
      const key = `${input.app}/${pick.platform}/${pick.id}`
      const not = (kind: 'component' | 'not-shown', why: string): void => {
        outcomes.set(key, { shown: false, kind, why })
        left.push(`- ${pick.title} (${pick.platform}): ${why}`)
      }
      if (branch === null) {
        not('not-shown', `the app has no canvas at ${input.rel}: run sigma init on main`)
        continue
      }
      if (branch.platform !== pick.platform) {
        not('not-shown', `the app canvas draws ${branch.platform} only`)
        continue
      }
      const state = branch.states.find((s) => s.id === pick.id)
      if (state === undefined) {
        not('not-shown', 'the app canvas does not draw it after the recapture')
        continue
      }
      if (state.kind !== 'screen' || state.artboard === null) {
        not('component', "a component's own story: the changes canvas shows screens, and the screens that render it show it")
        continue
      }
      const after = cvSide(input.branch, branchIndex, state.artboard, pick.id)
      if (typeof after === 'string') {
        not('not-shown', `${after}: run sigma init again`)
        continue
      }
      const ref = `sigma://${input.app}/${pick.platform}/${pick.id}`
      const afterName = cvBoardName(input.app, pick.id, 'after')
      const title = (branchIndex.boards[state.artboard.slice(CV_SCREENS.length + 1)]?.['title'] as string | undefined) ?? pick.title
      const was = main?.platform === pick.platform ? main.states.find((s) => s.id === pick.id && s.kind === 'screen' && s.artboard !== null) : undefined
      const before = was?.artboard && mainIndex ? cvSide(input.main as CvFiles, mainIndex, was.artboard, pick.id) : null
      // main's frame a model never drew is no before: the dashed box says nothing of how it looked. A
      // frame main's canvas lists but cannot give is none either; each is noted, with why
      if (before !== null && typeof before !== 'string' && before.toDraw) missing.push(`- ${title} (${pick.platform}): main's frame of it was never drawn`)
      if (typeof before === 'string') missing.push(`- ${title} (${pick.platform}): on main, ${before}`)
      const shownBefore = before !== null && typeof before !== 'string' && !before.toDraw ? before : null
      const noBefore =
        shownBefore !== null ? null : typeof input.main === 'string' ? "main's canvas not read" : typeof before === 'string' ? 'unreadable on main' : before !== null ? 'main never drew it' : pick.isNew ? 'none, a new screen' : "not on main's canvas"
      let beforeName: string | null = null
      let outlined: string[] = []
      let afterHtml = after.html
      if (shownBefore !== null && was?.artboard) {
        beforeName = cvBoardName(input.app, pick.id, 'before')
        let html = shownBefore.html
        if (apart) for (const folder of new Set([...mainSystems.keys()].map((file) => file.split('/')[1] ?? ''))) html = cvRelink(html, folder, mainFolder(folder))
        usesMain = true
        files.set(beforeName, Buffer.from(html))
        boards[beforeName] = { x: 0, y, w: shownBefore.w, h: shownBefore.h, title: `Before · ${title}`, page }
        order.push(beforeName)
        sidecar[beforeName] = { role: 'today', state: ref, route: null, source: { artboard: `${input.rel}/${was.artboard}`, treeHash: was.treeHash ?? pick.treeBefore ?? '' } }
        // only a frame a model drew is marked: one still to draw is its dashed box, as Sigma wrote it
        if (!after.toDraw) {
          const drawn = cvOutline(shownBefore.html, afterHtml)
          afterHtml = drawn.html
          outlined = drawn.outlined
          if (drawn.coarse) coarse.push(`- ${title} (${pick.platform}): a list too long to pair: the whole list is outlined`)
        }
      }
      // the brief of a frame still to draw, as `sigma to-draw` names it
      const briefs = input.briefs
      const brief = after.toDraw && briefs !== undefined && typeof briefs !== 'string' ? (briefs.get(pick.id) ?? null) : null
      if (after.toDraw) toDraw.push(`- ${title} (${pick.platform}): ${brief !== null ? `brief ${brief}` : typeof briefs === 'string' ? `its brief is not known: ${briefs}` : 'no brief: run sigma init again, or capture the state'}`)
      files.set(afterName, Buffer.from(afterHtml))
      const x = beforeName === null ? 0 : (shownBefore?.w ?? 0) + CV_GAP_X
      boards[afterName] = { x, y, w: after.w, h: after.h, title: `${beforeName === null && pick.isNew ? 'New' : 'After'} · ${title}`, page }
      order.push(afterName)
      sidecar[afterName] = { role: beforeName === null && pick.isNew ? 'new' : 'changed', state: ref, route: null }
      shownHere = true
      outcomes.set(key, { shown: true, before: beforeName === null ? null : `${CHANGES_DIR}/${beforeName}`, noBefore, after: `${CHANGES_DIR}/${afterName}`, artboard: state.artboard, w: after.w, h: after.h, outlined, toDraw: after.toDraw, brief })
      y += Math.max(after.h, shownBefore?.h ?? 0) + CV_GAP_Y
    }
    pages.push({ id: page, name: input.app })
    // where the before was read (a ref and its commit), or why there is none: each screen is then shown after only
    const whence = typeof input.main === 'string' ? [`No before: ${input.main}`] : input.mainFrom ? [`Before: ${input.mainFrom}`] : []
    const section = (heading: string, lines: string[]): string[] => (lines.length > 0 ? [heading, ...lines] : [])
    const lines = [...whence, ...section('To draw, by the model pass:', toDraw), ...section('No before:', missing), ...section('Outlined whole:', coarse), ...section('Left off:', left)]
    if (lines.length > 0) notes[`left-${page}`.slice(0, 40)] = { x: 0, y, w: 360, text: lines.join('\n'), page }
    // the systems the artboards link: the branch's, and main's beside it when it differs
    if (shownHere) {
      for (const [file, bytes] of branchSystems) files.set(file, bytes)
      for (const record of branchIndex.systems) systems.push(record)
      if (apart && usesMain && mainIndex) {
        for (const [file, bytes] of mainSystems) {
          const [, folder = '', ...rest] = file.split('/')
          files.set(['ds', mainFolder(folder), ...rest].join('/'), bytes)
        }
        for (const record of mainIndex.systems) {
          const folder = typeof record['namespace'] === 'string' ? record['namespace'] : ''
          systems.push({ ...record, title: `${typeof record['title'] === 'string' ? record['title'] : folder} (main)`, namespace: mainFolder(folder) })
        }
      }
    }
  }
  if (order.length === 0) notes['nothing'] = { x: pages.length > 0 ? 400 : 0, y: 0, w: 360, text: CV_NOTHING, ...(pages[0] ? { page: pages[0].id } : {}) }
  const index = { v: 3, createdOnFiles: { v: 1, at }, title: 'Changes', launch: { view: 'canvas' }, pages, boards, order, notes, designSystems: systems }
  files.set('canvas.json', Buffer.from(`${JSON.stringify(index, null, 2)}\n`))
  const design = { schema: 1, spec: null, canvas: cvIsRecord(synced) ? synced : null, assets: {}, boards: sidecar }
  files.set('design.json', Buffer.from(`${JSON.stringify(design, null, 2)}\n`))
  return { files, outcomes }
}

/** The canvas an earlier changes canvas was published as, from its design.json; null when none. */
export const cvSyncedOf = (dir: string): unknown => {
  const raw = cvJson(existsSync(join(dir, 'design.json')) ? readFileSync(join(dir, 'design.json')) : undefined)
  return cvIsRecord(raw) ? (raw['canvas'] ?? null) : null
}

/** Whether the process `pid` runs: a signal 0 it accepts, or one it refuses (EPERM, another user's). */
export function cvPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === 'EPERM'
  }
}

/**
 * When the process `pid` started, as a short tag: a hash of what `ps -o lstart=` says, read in UTC.
 * It tells a run from a later process the system gave its pid. Null when it does not run, or when
 * `ps` cannot say (a system without it): the caller then never takes a leftover for a stopped run's.
 */
export function cvStartOf(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null
  const read = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
  const at = read.status === 0 && typeof read.stdout === 'string' ? read.stdout.trim() : ''
  return at === '' ? null : createHash('sha256').update(at).digest('hex').slice(0, 8)
}

/** How a leftover or a lock is told live from stopped: the pid check, and the start of a pid. */
export type CvRunCheck = { alive?: (pid: number) => boolean; startOf?: (pid: number) => string | null }

/**
 * Whether the run named by a leftover or a lock still runs: its pid does, and, when the name says
 * when it started, the process with that pid started then (else the pid was given to another). A
 * start that cannot be read is taken as the same: what may be a live run's write is never touched.
 */
const cvRuns = (pid: number, start: string | null, { alive = cvPidAlive, startOf = cvStartOf }: CvRunCheck): boolean => {
  if (!alive(pid)) return false
  if (start === null) return true
  const now = startOf(pid)
  return now === null || now === start
}

/** A leftover's name after its prefix: `<pid>[-<start>][-<stamp>]`, the start 8 hex digits, the stamp Date.now(). */
function cvLeftoverName(rest: string): { pid: number; start: string | null; stamp: number | null } {
  const [pid = '', ...more] = rest.split('-')
  let start: string | null = null
  let stamp: number | null = null
  for (const part of more) {
    if (start === null && stamp === null && /^[0-9a-f]{8}$/.test(part)) start = part
    else if (/^\d+$/.test(part)) stamp = Number(part)
  }
  return { pid: /^\d+$/.test(pid) ? Number(pid) : Number.NaN, start, stamp }
}

/** This process in a leftover's name: its pid, and its start when `ps` can say it. */
const cvOwnName = (): string => {
  const start = cvStartOf(process.pid)
  return start === null ? `${process.pid}` : `${process.pid}-${start}`
}

/**
 * What a run killed mid-write left beside `dir` (as sigma init's initRecover puts right). The names
 * `.<name>.part-<pid>[-<start>]` and `.<name>.old-<pid>[-<start>][-<stamp>]` beside it are reserved
 * for cvWriteFolder: whatever holds one is taken for a leftover. A leftover whose run still runs (its
 * pid, started when its name says) is another write in progress, and is left alone. Of the rest, when
 * `dir` is gone, the newest old copy is put back, its publish record with it: newest by its name's
 * stamp (cvWriteFolder's Date.now()), else, for an old copy named before stamps, by its mtime, then
 * by name. Then every other leftover is removed. An entry gone, or one that is no folder, is never
 * put back.
 */
export function cvRecover(dir: string, check: CvRunCheck = {}): void {
  const parent = dirname(dir)
  const name = basename(dir)
  if (!existsSync(parent)) return
  const left: { entry: string; old: boolean; folder: boolean; when: number }[] = []
  for (const entry of readdirSync(parent)) {
    const old = entry.startsWith(`.${name}.old-`)
    if (!old && !entry.startsWith(`.${name}.part-`)) continue
    const { pid, start, stamp } = cvLeftoverName(entry.slice((old ? `.${name}.old-` : `.${name}.part-`).length))
    if (Number.isInteger(pid) && pid > 0 && cvRuns(pid, start, check)) continue
    let info
    try {
      info = lstatSync(join(parent, entry))
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue
      throw error
    }
    left.push({ entry, old, folder: info.isDirectory(), when: stamp ?? info.mtimeMs })
  }
  const [newest] = left.filter((l) => l.old && l.folder).sort((a, b) => b.when - a.when || (a.entry < b.entry ? 1 : a.entry > b.entry ? -1 : 0))
  if (!existsSync(dir) && newest !== undefined) renameSync(join(parent, newest.entry), dir)
  for (const { entry } of left) rmSync(join(parent, entry), { recursive: true, force: true })
}

/** How long a writer waits for another's lock by default, and how often it looks. */
const CV_LOCK_WAIT_MS = 60_000
const CV_LOCK_POLL_MS = 100
/** A lock with no owner written yet, older than this, was left by a writer that stopped in between. */
const CV_OWNERLESS_MS = 30_000

/** Waits `ms` here, the process held: the write it guards is synchronous. */
const cvSleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms))
}

/**
 * Takes the lock of the folder `dir`: `.<name>.lock` beside it, created only when absent (O_EXCL),
 * holding this process's pid and start. A live holder (its pid, started then) is waited for, up to
 * `wait` ms, then refused with an error. A holder that stopped, or whose pid another process has now,
 * loses its lock: it is moved aside, and put back if it turns out a new holder's. Returns the release.
 */
function cvLock(dir: string, wait: number, check: CvRunCheck): () => void {
  const file = join(dirname(dir), `.${basename(dir)}.lock`)
  const start = cvStartOf(process.pid)
  const own = `${process.pid}${start === null ? '' : ` ${start}`}\n`
  const deadline = Date.now() + wait
  mkdirSync(dirname(dir), { recursive: true })
  for (;;) {
    try {
      writeFileSync(file, own, { flag: 'wx' })
      return () => {
        try {
          if (readFileSync(file, 'utf8') === own) rmSync(file, { force: true })
        } catch {
          // gone already: nothing to release
        }
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    let text: string
    let mtime: number
    try {
      text = readFileSync(file, 'utf8')
      mtime = statSync(file).mtimeMs
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue
      throw error
    }
    const [pidText = '', holderStart = ''] = text.trim().split(/\s+/)
    const pid = /^\d+$/.test(pidText) ? Number(pidText) : 0
    const live = pid > 0 ? cvRuns(pid, /^[0-9a-f]{8}$/.test(holderStart) ? holderStart : null, check) : Date.now() - mtime < CV_OWNERLESS_MS
    if (!live) {
      // moved aside, never removed in place: a writer that took it meanwhile keeps it
      const aside = `${file}.broken-${process.pid}`
      try {
        renameSync(file, aside)
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') continue
        throw error
      }
      if (readFileSync(aside, 'utf8') !== text) {
        try {
          linkSync(aside, file)
        } catch {
          // a third writer took the place: the one moved aside is waited for no more
        }
      }
      rmSync(aside, { force: true })
      continue
    }
    if (Date.now() >= deadline) throw new Error(`another video out is writing the changes canvas ${dir} (${pid > 0 ? `pid ${pid}` : 'a writer starting up'}): run facts out again once it is done`)
    cvSleep(Math.min(CV_LOCK_POLL_MS, deadline - Date.now()))
  }
}

/**
 * How cvWriteFolder touches the disk: its renames and removals (a test's, to make one fail), where a
 * warning goes, how long it waits for another writer's lock (ms), and how it tells a run live.
 */
export type CvWriteIo = { rename?: (from: string, to: string) => void; remove?: (dir: string) => void; warn?: (line: string) => void; wait?: number } & CvRunCheck

/**
 * Writes the changes canvas whole, one writer at a time: under the folder's lock (cvLock), after
 * cvRecover. It is written into a dot folder beside `dir` (one no design tool reads,
 * `.<name>.part-<pid>-<start>`), the old folder is renamed aside (to
 * `.<name>.old-<pid>-<start>-<Date.now()>`, so the newest is known), the new one renamed in, then the
 * old one deleted. A rename that fails puts the old folder back; if that fails too, the error says
 * so, and the next run's recovery puts it back. An old folder that cannot be deleted once the new one
 * is in place is a warning: the canvas is written, and the next run's recovery removes it.
 */
export function cvWriteFolder(dir: string, files: CvFiles, { rename = renameSync, remove = (at: string) => rmSync(at, { recursive: true, force: true }), warn = () => {}, wait = CV_LOCK_WAIT_MS, ...check }: CvWriteIo = {}): void {
  const release = cvLock(dir, wait, check)
  try {
    cvRecover(dir, check)
    const named = cvOwnName()
    const part = join(dirname(dir), `.${basename(dir)}.part-${named}`)
    const old = join(dirname(dir), `.${basename(dir)}.old-${named}-${Date.now()}`)
    rmSync(part, { recursive: true, force: true })
    try {
      for (const [file, bytes] of files) {
        const target = join(part, ...file.split('/'))
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, bytes)
      }
      const had = existsSync(dir)
      if (had) rename(dir, old)
      try {
        rename(part, dir)
      } catch (error) {
        if (had) {
          try {
            rename(old, dir)
          } catch (restore) {
            const failed = error as Error
            failed.message = `${failed.message}; the old canvas could not be put back either, it waits in ${old} for the next run: ${(restore as Error).message}`
          }
        }
        throw error
      }
    } finally {
      rmSync(part, { recursive: true, force: true })
    }
    try {
      remove(old)
    } catch (error) {
      warn(`reel: the changes canvas is written, but its old copy ${old} could not be removed (the next run removes it): ${(error as Error).message}`)
    }
  } finally {
    release()
  }
}
