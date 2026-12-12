// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a drawn frame corrected where its tree changed, with no model
// ════════════════════════════════════════════════════════════════════════════
//
//  A model draws a frame once. When the code then changes one colour, the frame is not drawn again:
//  the two trees, the one the drawing was made from and the one the code gives now, are walked side by
//  side, and each difference is written into the drawn element that states it (spec
//  2026-12-12-sigma-atomic-update D3). Each drawn element carries its tree element's reference
//  (refs.ts), so the element is found, never guessed.
//
//  Pure: it returns the corrected frame, or why it cannot be corrected, and then a model draws the
//  frame again from its brief. It corrects:
//    • a style, where the drawn element states the old value, as a token (`var(--brand)`), a literal or
//      one part of a shorthand (`border: 1px solid …`): the new value's token when one has it;
//    • a text, where the element holds the old one in one run;
//    • an image, where the element draws the old file;
//    • a gradient's stop colours;
//    • an icon's colours, across its svg, when each old one has one new one there;
//    • a place or a size the drawing states in points, where it is the old box's;
//    • the references, when an owner or a testID changed name.
//  It never guesses: an element added or removed, a paint the drawing does not state as the old tree
//  does, a text split over several runs, each leaves the frame to the model. What it could not tell (a
//  layout style the drawing expresses another way) is checked after: the corrected frame is drawn
//  and compared, box by box and with its screenshot, before it is kept (atomic.ts).

import { parseCssColor } from '../css-color.ts'
import { canonicalJson } from '../data/keys.ts'
import type { Box, CollectedTree, TreeNode } from '../types.ts'
import { canvasEscape } from './style.ts'

/** One side of a change: a tree, each element's reference, the frame's box in the tree's points, and the file in the system of each asset CDN image and each bundled one. */
export type PatchSide = { tree: CollectedTree; refs: ReadonlyMap<TreeNode, string>; frame: Box; image: (address: string) => string | null; asset: (file: string) => string | null }

/** What each side says of one drawn element's box, in the frame's points (null when it has none), by its reference now; `from`: its reference then. */
export type PatchBoxes = Record<string, { from: string; was: Box | null; is: Box | null }>

/** A corrected frame: its HTML, the elements whose content changed, and every drawn element's box before and after. */
export type FramePatch = { frame: string; touched: string[]; boxes: PatchBoxes }

/** The tokens of a system by name, without their `--`. */
export type TokenValues = ReadonlyMap<string, string>

// ── the tokens ──

/** A custom property's name as CSS writes it, read: `\.` is `.`. */
const ptUnescaped = (name: string): string => name.replace(/\\(.)/g, '$1')

/** A token's name as a drawing writes it in `var(--…)`. */
const ptEscaped = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, (char) => `\\${char}`)

/** The tokens a `tokens.css` declares, by name. */
export function tokensOfCss(css: string): Map<string, string> {
  const tokens = new Map<string, string>()
  for (const [, name = '', value = ''] of css.matchAll(/^\s*--((?:\\.|[^\s:;{}])+)\s*:\s*([^;]*);/gm)) if (!tokens.has(ptUnescaped(name))) tokens.set(ptUnescaped(name), value.trim())
  return tokens
}

const PT_VAR = /var\(\s*--((?:\\.|[^\s,()])+)\s*(?:,[^()]*)?\)/g

/**
 * A drawing that says what it said when its tokens change: each `var(--…)` whose token went, or has
 * another value in the new system, becomes the token that has the old value now, else that value
 * itself. So a token the code renames, or that nothing captured uses any more, never leaves a kept
 * drawing without its colour, and one given another value never recolours an element whose tree did
 * not change. A drawing that names none of them comes back as it is.
 */
export function healTokens(html: string, was: TokenValues, is: TokenValues): string {
  const moved = new Map<string, string>()
  for (const [name, value] of was) {
    if (is.get(name) === value) continue
    const family = name.replace(/-.*$/, '')
    const same = [...is].filter(([, held]) => held === value)
    const named = same.find(([other]) => other.replace(/-.*$/, '') === family) ?? same[0]
    moved.set(name, named === undefined ? canvasEscape(value) : `var(--${ptEscaped(named[0])})`)
  }
  return moved.size === 0 ? html : html.replace(PT_VAR, (whole, written: string) => moved.get(ptUnescaped(written)) ?? whole)
}

// ── the drawn frame, read ──

/** One element of a drawn frame: its opening tag, where its content ends, its `style` value, and its parent. */
type DrawnElement = { ref: string | null; tag: string; open: number; inner: number; close: number; end: number; style: { start: number; end: number; quote: string } | null; parent: DrawnElement | null }
type DrawnRun = { start: number; end: number; parent: DrawnElement }
type DrawnFrame = { root: DrawnElement; elements: DrawnElement[]; byRef: Map<string, DrawnElement>; runs: DrawnRun[] }

const PT_VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/** Text as HTML holds it, read. */
const ptDecoded = (text: string): string =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** A frame's elements and runs of text with where each is in the HTML; null when it does not nest. */
function readFrame(html: string): DrawnFrame | null {
  const tags = /<!--[\s\S]*?-->|<\/([A-Za-z][\w:-]*)\s*>|<([A-Za-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g
  const elements: DrawnElement[] = []
  const byRef = new Map<string, DrawnElement>()
  const runs: DrawnRun[] = []
  const stack: DrawnElement[] = []
  let at = 0
  for (let found = tags.exec(html); found !== null; found = tags.exec(html)) {
    const parent = stack[stack.length - 1] ?? null
    if (parent !== null && html.slice(at, found.index).trim() !== '') runs.push({ start: at, end: found.index, parent })
    at = found.index + found[0].length
    const [whole, closing, name, attributes = ''] = found
    if (closing !== undefined) {
      const closed = stack.pop()
      if (closed === undefined || closed.tag !== closing.toLowerCase()) return null
      closed.close = found.index
      closed.end = at
      continue
    }
    if (name === undefined) continue
    const from = found.index + 1 + name.length
    const style = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes)
    const ref = /(?:^|\s)data-sigma-ref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes)
    const styled = style === null ? null : { end: from + style.index + style[0].length - 1, length: (style[1] ?? style[2] ?? '').length, quote: style[1] === undefined ? "'" : '"' }
    const element: DrawnElement = {
      ref: ref === null ? null : ptDecoded(ref[1] ?? ref[2] ?? ''),
      tag: name.toLowerCase(),
      open: found.index,
      inner: at,
      close: at,
      end: at,
      style: styled === null ? null : { start: styled.end - styled.length, end: styled.end, quote: styled.quote },
      parent,
    }
    elements.push(element)
    // One element per reference: two would leave which one to correct a guess.
    if (element.ref !== null) {
      if (byRef.has(element.ref)) return null
      byRef.set(element.ref, element)
    }
    if (!whole.endsWith('/>') && !PT_VOID.has(element.tag)) stack.push(element)
  }
  const [root] = elements
  return root === undefined || stack.length > 0 ? null : { root, elements, byRef, runs }
}

// ── the values ──

/** The parts of a CSS value that can each state one value of the tree: a token, a colour, a number with its unit, a word. */
const PT_ATOM = /var\((?:\\.|[^()])*\)|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-fA-F]{3,8}\b|-?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?|'[^']*'|"[^"]*"|[A-Za-z][\w-]*/g

/** The style numbers CSS writes with no unit. */
const PT_UNITLESS = new Set(['opacity', 'zIndex', 'flex', 'flexGrow', 'flexShrink', 'fontWeight', 'aspectRatio', 'order', 'scale', 'scaleX', 'scaleY'])

/** The styles that place and size an element and paint nothing: one the drawing states another way shows in the boxes. */
const PT_LAYOUT =
  /^(?:width|height|min(?:Width|Height)|max(?:Width|Height)|flex\w*|align\w*|justify\w*|gap|rowGap|columnGap|padding\w*|margin\w*|position|top|left|right|bottom|start|end|inset\w*|overflow\w*|display|zIndex|aspectRatio|direction|boxSizing|pointerEvents|order|whiteSpace|textAlignVertical|includeFontPadding)$/

/** The styles with no CSS of their own: a change to one is the model's to draw. */
const PT_NATIVE = /^(?:shadow(?:Color|Offset|Opacity|Radius)|elevation|tintColor|resizeMode|overlayColor|borderCurve|backfaceVisibility|textShadow(?:Color|Offset|Radius))$/

const ptKebab = (name: string): string => name.replace(/([A-Z])/g, '-$1').toLowerCase()

/** The CSS properties a drawing may state a style in: its own first, then the shorthands that hold it. */
function statedIn(key: string): { own: string[]; within: string[] } {
  if (key === 'borderStyle') return { own: ['border-style'], within: ['border'] }
  if (key === 'backgroundColor') return { own: ['background-color'], within: ['background'] }
  if (key === 'fontSize' || key === 'fontWeight' || key === 'lineHeight' || key === 'fontFamily' || key === 'fontStyle') return { own: [ptKebab(key)], within: ['font'] }
  if (key === 'flexGrow' || key === 'flexShrink' || key === 'flexBasis') return { own: [ptKebab(key)], within: ['flex'] }
  if (key === 'textDecorationLine') return { own: ['text-decoration-line'], within: ['text-decoration'] }
  return { own: [ptKebab(key)], within: [] }
}

/** A CSS value with its tokens read. */
const ptResolved = (text: string, tokens: TokenValues): string => text.replace(PT_VAR, (whole, name: string) => tokens.get(ptUnescaped(name)) ?? whole)

const ptNumber = (text: string): { value: number; unit: string } | null => {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec(text.trim())
  return match === null ? null : { value: Number(match[1]), unit: (match[2] ?? '').toLowerCase() }
}

/** A tree's value as a drawing would write it: points as `px`, the rest as it is; null for one that is no single value. */
function cssOf(key: string, value: unknown): string | null {
  if (typeof value === 'number') return `${Math.round(value * 10000) / 10000}${PT_UNITLESS.has(key) ? '' : 'px'}`
  return typeof value === 'string' ? value : null
}

/** Whether a part of a CSS value states `value` of the tree: the same colour, the same number (a hundredth apart), the same word. */
function states(atom: string, key: string, value: string | number, tokens: TokenValues): boolean {
  const resolved = ptResolved(atom, tokens).trim()
  if (typeof value === 'number') {
    const number = ptNumber(resolved)
    return number !== null && (number.unit === '' || number.unit === 'px') && Math.abs(number.value - value) <= 0.02
  }
  const colour = parseCssColor(value)
  if (colour !== null) return parseCssColor(resolved) === colour
  const [a, b] = [ptNumber(resolved), ptNumber(value)]
  if (a !== null && b !== null) return (a.unit === b.unit || (a.unit === '' && b.unit === 'px') || (a.unit === 'px' && b.unit === '')) && Math.abs(a.value - b.value) <= 0.02
  const word = (text: string): string => text.replace(/["']/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (key === 'fontFamily') return word(resolved).split(',')[0]?.trim() === word(value).split(',')[0]?.trim()
  return word(resolved) === word(value)
}

/** The CSS of a new value: the token that has it, when the drawing named the old one by a token or it is a colour; else the value. */
function writtenAs(atom: string, key: string, value: string | number, tokens: TokenValues): string | null {
  const css = cssOf(key, value)
  if (css === null) return null
  const colour = parseCssColor(css)
  const token = /^var\(\s*--((?:\\.|[^\s,()])+)/.exec(atom)?.[1]
  if (colour !== null) {
    const named = [...tokens].find(([name, held]) => !name.startsWith('font-') && parseCssColor(held) === colour)
    return named === undefined ? css : `var(--${ptEscaped(named[0])})`
  }
  if (token !== undefined) {
    // `radius-9999` → another of the `radius-` scale, when one has the new value.
    const family = ptUnescaped(token).replace(/-[^-]*$/, '-')
    const named = [...tokens].find(([name, held]) => name.startsWith(family) && held === css)
    if (named !== undefined) return `var(--${ptEscaped(named[0])})`
  }
  // Written with no unit, so is the new one; but a `0` needs none, and what takes its place does.
  const number = ptNumber(atom)
  return typeof value === 'number' && number !== null && number.unit === '' && number.value !== 0 ? css.replace(/px$/, '') : css
}

// ── the changes of one element ──

/** Why a frame cannot be corrected. */
class NotPatchable extends Error {}

/** A declaration block, read as `[property, value]` in its order, and written back. */
class InlineStyle {
  list: [string, string][]
  edited = false
  constructor(text: string) {
    this.list = []
    let depth = 0
    let quote = ''
    let part = ''
    const push = (): void => {
      const colon = part.indexOf(':')
      if (colon > 0) this.list.push([part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim()])
      part = ''
    }
    for (const char of text) {
      if (quote !== '') quote = char === quote ? '' : quote
      else if (char === '"' || char === "'") quote = char
      else if (char === '(') depth += 1
      else if (char === ')') depth -= 1
      if (char === ';' && depth === 0 && quote === '') push()
      else part += char
    }
    push()
  }
  get(property: string): string | undefined {
    return this.list.findLast(([name]) => name === property)?.[1]
  }
  set(property: string, value: string): void {
    const at = this.list.findLastIndex(([name]) => name === property)
    if (at < 0) this.list.push([property, value])
    else this.list[at] = [property, value]
    this.edited = true
  }
  remove(property: string): void {
    this.list = this.list.filter(([name]) => name !== property)
    this.edited = true
  }
  text(): string {
    return this.list.map(([property, value]) => `${property}: ${value}`).join('; ')
  }
}

/** Whether two values are the same, whatever the order of their fields: a kept tree reads back with its keys sorted. */
const ptSame = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b)

/** A value's leaves, in order, each under the name that says its unit; null when it holds something else. */
function leavesOf(key: string, value: unknown): { key: string; value: string | number }[] | null {
  if (typeof value === 'number' || typeof value === 'string') return [{ key, value }]
  if (value === null || typeof value !== 'object') return null
  const leaves: { key: string; value: string | number }[] = []
  for (const [name, inner] of Object.entries(value)) {
    const found = leavesOf(Array.isArray(value) ? key : name, inner)
    if (found === null) return null
    leaves.push(...found)
  }
  return leaves
}

/** Writes one changed style into the drawn element's declarations; false when the drawing states it in none. */
function patchStyle(style: InlineStyle, key: string, was: unknown, is: unknown, tokens: TokenValues): boolean {
  const { own, within } = statedIn(key)
  if (was === undefined || was === null) {
    if (is === undefined || is === null) return true
    const css = typeof is === 'number' || typeof is === 'string' ? writtenAs('', key, is, tokens) : null
    if (css === null || PT_NATIVE.test(key)) return false
    // Stated already, by its own property or in a shorthand, as a drawing made from the screenshot may; else a value of its own is another.
    const declared = [...own, ...within].flatMap((property) => (style.get(property) === undefined ? [] : [style.get(property) ?? '']))
    if (declared.length > 0) return declared.some((value) => states(value, key, is as string | number, tokens) || [...value.matchAll(PT_ATOM)].some(([atom]) => states(atom, key, is as string | number, tokens)))
    for (const property of own) style.set(property, css)
    return true
  }
  const [before, after] = [leavesOf(key, was), is === undefined || is === null ? null : leavesOf(key, is)]
  if (is === undefined || is === null) {
    // Taken away: only a declaration of its own, that states it, goes.
    if (typeof was !== 'number' && typeof was !== 'string') return false
    const held = own.filter((property) => style.get(property) !== undefined)
    if (held.length === 0 || !held.every((property) => states(style.get(property) ?? '', key, was, tokens))) return false
    for (const property of held) style.remove(property)
    return true
  }
  if (before === null || after === null || before.length !== after.length || before.some((leaf, index) => leaf.key !== after[index]?.key)) return false
  const changed = before.flatMap((leaf, index) => (leaf.value === after[index]?.value ? [] : [{ key: leaf.key, was: leaf.value, is: after[index]?.value as string | number }]))
  const held = own.filter((property) => style.get(property) !== undefined)
  const properties = held.length > 0 ? held : within.filter((property) => style.get(property) !== undefined).slice(0, 1)
  if (properties.length === 0) return false
  // What each property becomes, written only once every one of them states the old value.
  const next = new Map<string, string>()
  for (const property of properties) {
    let value = style.get(property) ?? ''
    for (const change of changed) {
      // A font family is a list, its whole value one.
      if (change.key === 'fontFamily' && property === 'font-family') {
        if (states(value, 'fontFamily', change.is, tokens)) continue
        if (!states(value, 'fontFamily', change.was, tokens)) return false
        const named = [...tokens].find(([name, stack]) => name.startsWith('font-') && states(stack, 'fontFamily', change.is, tokens))
        value = named === undefined ? `'${String(change.is).replace(/['"\\;{}<>]/g, '')}', system-ui, sans-serif` : `var(--${ptEscaped(named[0])})`
        continue
      }
      const atoms = [...value.matchAll(PT_ATOM)]
      const stating = atoms.filter(([atom]) => states(atom, change.key, change.was, tokens))
      const already = atoms.filter(([atom]) => states(atom, change.key, change.is, tokens))
      // A token whose own value changed already states the new one.
      if (stating.length === 0 && already.length === 1) continue
      const [atom] = stating
      if (atom === undefined || stating.length > 1) return false
      const css = writtenAs(atom[0], change.key, change.is, tokens)
      if (css === null) return false
      value = `${value.slice(0, atom.index)}${css}${value.slice(atom.index + atom[0].length)}`
    }
    next.set(property, value)
  }
  for (const [property, value] of next) if (style.get(property) !== value) style.set(property, value)
  return true
}

// ── a style given side by side ──

/** A style the tree gives by side and CSS by one shorthand: its shorthand, and each side's own property, in the order the shorthand lists them. */
type SidedStyle = { family: string; shorthand: string; own: readonly string[]; sidesOf: (key: string) => readonly number[] | null }

const PT_EDGES = ['top', 'right', 'bottom', 'left'] as const
const PT_EDGE_KEYS: Record<string, readonly number[]> = { '': [0, 1, 2, 3], Vertical: [0, 2], Horizontal: [1, 3], Top: [0], Right: [1], Bottom: [2], Left: [3], End: [1], Start: [3] }
const PT_CORNER_KEYS: Record<string, readonly number[]> = { '': [0, 1, 2, 3], TopLeft: [0], TopRight: [1], BottomRight: [2], BottomLeft: [3] }
const PT_GAP_KEYS: Record<string, readonly number[]> = { gap: [0, 1], rowGap: [0], columnGap: [1] }

/** A key's sides, by the words `pattern` finds between its first and its last. */
const ptSides = (pattern: RegExp, sides: Record<string, readonly number[]>) => (key: string): readonly number[] | null => {
  const match = pattern.exec(key)
  return match === null ? null : (sides[match[1] ?? ''] ?? null)
}

const PT_SIDED: readonly SidedStyle[] = [
  ...['padding', 'margin'].map((family): SidedStyle => ({ family, shorthand: family, own: PT_EDGES.map((edge) => `${family}-${edge}`), sidesOf: ptSides(new RegExp(`^${family}(Vertical|Horizontal|Top|Right|Bottom|Left|Start|End)?$`), PT_EDGE_KEYS) })),
  { family: 'borderRadius', shorthand: 'border-radius', own: ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius`), sidesOf: ptSides(/^border(TopLeft|TopRight|BottomRight|BottomLeft)?Radius$/, PT_CORNER_KEYS) },
  ...['Width', 'Color'].map((part): SidedStyle => ({ family: `border${part}`, shorthand: `border-${part.toLowerCase()}`, own: PT_EDGES.map((edge) => `border-${edge}-${part.toLowerCase()}`), sidesOf: ptSides(new RegExp(`^border(Top|Right|Bottom|Left|Start|End)?${part}$`), PT_EDGE_KEYS) })),
  { family: 'gap', shorthand: 'gap', own: ['row-gap', 'column-gap'], sidesOf: (key) => PT_GAP_KEYS[key] ?? null },
]

/** What a tree's style gives each side: the key that names the fewest sides wins, as React Native reads them; undefined for a side none gives. */
function sideValues(style: Readonly<Record<string, unknown>>, sided: SidedStyle): unknown[] {
  const values: unknown[] = sided.own.map(() => undefined)
  const given = Object.entries(style).flatMap(([key, value]) => {
    const sides = value === undefined || value === null ? null : sided.sidesOf(key)
    return sides === null ? [] : [{ sides, value }]
  })
  for (const { sides, value } of given.sort((a, b) => b.sides.length - a.sides.length)) for (const side of sides) values[side] = value
  return values
}

/** The parts of a shorthand, at its spaces; null for a second axis (`8px / 4px`) or more parts than sides. */
function shorthandSides(value: string, count: number): string[] | null {
  const parts = value.match(/(?:[^\s(]+(?:\((?:[^()]|\([^()]*\))*\))?)+/g) ?? []
  const [a] = parts
  if (a === undefined || parts.length > count || parts.some((part) => part.includes('/') && !part.includes('('))) return null
  const b = parts[1] ?? a
  return count === 2 ? [a, b] : [a, b, parts[2] ?? a, parts[3] ?? b]
}

/** A shorthand's sides as CSS writes them, no part it can leave out. */
function shorthandOf(sides: readonly string[]): string {
  const parts = [...sides]
  if (parts.length === 4 && parts[3] === parts[1]) parts.pop()
  if (parts.length === 3 && parts[2] === parts[0] && sides.length === 4) parts.pop()
  if (parts.length === 2 && parts[1] === parts[0]) parts.pop()
  return parts.join(' ')
}

/**
 * Writes the sides of one style that changed, and those alone: a shorthand that gives several is read
 * side by side (`padding: 16px` with its left and right at 8 becomes `16px 8px`). False when the
 * drawing does not state a side that changed as the old tree did, or states it with others that did not.
 */
function patchSides(style: InlineStyle, sided: SidedStyle, was: Readonly<Record<string, unknown>>, is: Readonly<Record<string, unknown>>, tokens: TokenValues): boolean {
  const colour = sided.family === 'borderColor'
  // No padding, gap, width or radius is 0; a border with no colour of its own takes the text's.
  const read = (values: unknown[]): unknown[] => (colour ? values : values.map((value) => value ?? 0))
  const [before, after] = [read(sideValues(was, sided)), read(sideValues(is, sided))]
  const changed = sided.own.flatMap((_, side) => (ptSame(before[side] ?? null, after[side] ?? null) ? [] : [side]))
  if (changed.length === 0) return true
  if (style.list.some(([property]) => /^(?:padding|margin|border)-(?:inline|block|start|end)/.test(property))) return false
  const every = changed.length === sided.own.length && changed.every((side) => ptSame(before[side] ?? null, before[0] ?? null) && ptSame(after[side] ?? null, after[0] ?? null))
  const edge = (side: number): string => (sided.family.startsWith('border') && sided.family !== 'borderRadius' ? `border-${PT_EDGES[side] ?? ''}` : '')
  const next = new InlineStyle('')
  next.list = style.list.map(([property, value]) => [property, value])
  const wholes = new Set<string>()
  for (const side of changed) {
    const [old, now] = [before[side], after[side]]
    if (now === undefined) {
      // The border went with its colour, or its colour is no longer said.
      const width = sideValues(is, PT_SIDED.find((other) => other.family === 'borderWidth') as SidedStyle)[side]
      if (width === undefined || width === 0) continue
      return false
    }
    if (typeof now !== 'number' && typeof now !== 'string') return false
    const own = sided.own[side] as string
    const at = next.list.findLastIndex(([property]) => property === own || property === sided.shorthand || (edge(side) !== '' && (property === edge(side) || property === 'border')))
    const [property, value] = next.list[at] ?? [null, '']
    const written = (part: string): string | null => (states(part, sided.family, now, tokens) ? part : old !== undefined && (typeof old === 'number' || typeof old === 'string') && states(part, sided.family, old, tokens) ? writtenAs(part, sided.family, now, tokens) : null)
    if (property === null) {
      // Stated nowhere: nothing to say otherwise when the side had none.
      if (old !== undefined && old !== 0) return false
      const css = writtenAs('', sided.family, now, tokens)
      if (css === null) return false
      next.set(every ? sided.shorthand : own, css)
      // CSS draws no border without a style, and the tree gives a width alone.
      const line = every ? 'border-style' : `${edge(side)}-style`
      if (sided.family === 'borderWidth' && next.get('border-style') === undefined && next.get(line) === undefined) next.set(line, 'solid')
      if (every) break
    } else if (property === own) {
      const css = written(value)
      if (css === null) return false
      next.set(own, css)
    } else if (property === sided.shorthand) {
      const sides = shorthandSides(value, sided.own.length)
      const css = sides === null ? null : written(sides[side] ?? '')
      if (sides === null || css === null) return false
      sides[side] = css
      next.list[at] = [property, shorthandOf(sides)]
    } else {
      // `border: 1px solid …` says all four sides at once: only a change of all four fits it.
      if (property === 'border' && !every) return false
      if (wholes.has(property)) continue
      const atoms = [...value.matchAll(PT_ATOM)]
      const stating = atoms.filter(([atom]) => old !== undefined && (typeof old === 'number' || typeof old === 'string') && states(atom, sided.family, old, tokens))
      const [atom] = stating
      if (atom === undefined ? atoms.filter(([part]) => states(part, sided.family, now, tokens)).length !== 1 : stating.length > 1) return false
      if (atom !== undefined) {
        const css = writtenAs(atom[0], sided.family, now, tokens)
        if (css === null) return false
        next.list[at] = [property, `${value.slice(0, atom.index)}${css}${value.slice(atom.index + atom[0].length)}`]
      }
      wholes.add(property)
    }
  }
  if (next.text() !== style.text()) {
    style.list = next.list
    style.edited = true
  }
  return true
}

/** The layout styles that place an element's own text in it: its box stays where it was when they change. */
const PT_INSIDE = /^(?:padding\w*|align(?:Items|Content)|justifyContent|flexDirection|textAlignVertical|whiteSpace|display|gap|rowGap|columnGap)$/

// ── an icon ──

/** What each paint of an svg's elements was and is, `currentColor` read, for one of `fill`, `stroke` and a gradient's `stop`; null when one old colour became two. */
function iconColours(was: TreeNode, is: TreeNode, use: 'fill' | 'stroke' | 'stop'): Map<string, string> | null {
  const colours = new Map<string, string>()
  const read = (node: TreeNode, current: string | undefined): string | undefined => (node.svg?.[use] === 'currentColor' ? (current ?? 'currentColor') : node.svg?.[use])
  const visit = (before: TreeNode, after: TreeNode, currentThen: string | undefined, currentNow: string | undefined): boolean => {
    const [then, now] = [before.svg?.color ?? currentThen, after.svg?.color ?? currentNow]
    const [old, next] = [read(before, then), read(after, now)]
    if ((old === undefined) !== (next === undefined)) return false
    if (old !== undefined && next !== undefined) {
      if ((colours.get(old) ?? next) !== next) return false
      colours.set(old, next)
    }
    return before.children.every((child, index) => visit(child, after.children[index] as TreeNode, then, now))
  }
  return visit(was, is, undefined, undefined) ? colours : null
}

/** Whether an element opens an svg: the first of its own that says what it draws. */
const opensSvg = (node: TreeNode, parent: TreeNode | undefined): boolean => node.svg !== undefined && parent?.svg === undefined

/** An element and everything under it. */
const ptUnder = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(ptUnder)]

// ── the frame ──

type PatchPair = { was: TreeNode; is: TreeNode }

/** The two trees' elements in pairs, in document order. Throws when one has an element the other has not. */
function pairsOf(was: TreeNode, is: TreeNode, refOf: (node: TreeNode) => string): PatchPair[] {
  if (was.type !== is.type) throw new NotPatchable(`${refOf(was)} is now a ${is.type}`)
  if (was.children.length !== is.children.length) throw new NotPatchable(`${refOf(was)} holds ${is.children.length} elements, and held ${was.children.length}`)
  return [{ was, is }, ...was.children.flatMap((child, index) => pairsOf(child, is.children[index] as TreeNode, refOf))]
}

/** A file's path as an address, in an attribute or in `url(…)` with quotes or none. */
const ptAddress = (file: string): string => encodeURI(file).replace(/['()]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)

const ptWords = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Whether two boxes share any area. */
const ptMeets = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** A box in the frame's points. */
const ptWithin = (box: Box | null, frame: Box): Box | null => (box === null ? null : { x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height })

/** The gradients' stop colours that changed, old to new; null when anything else of them did. */
function stopColours(was: TreeNode['gradients'], is: TreeNode['gradients']): Map<string, string> | null {
  const [before, after] = [was ?? [], is ?? []]
  if (before.length !== after.length) return null
  const colours = new Map<string, string>()
  for (const [index, gradient] of before.entries()) {
    const next = after[index]
    if (next === undefined || gradient.stops.length !== next.stops.length) return null
    const bare = (value: typeof gradient): unknown => ({ ...value, stops: value.stops.map(({ color: _color, ...stop }) => stop) })
    if (!ptSame(bare(gradient), bare(next))) return null
    for (const [at, stop] of gradient.stops.entries()) {
      const colour = next.stops[at]?.color ?? ''
      if ((colours.get(stop.color) ?? colour) !== colour) return null
      colours.set(stop.color, colour)
    }
  }
  return colours
}

/**
 * The frame a model drew from `was`, corrected to `is`. `tokens`: the system's as it is now (a drawing
 * whose token went is healed first, `healTokens`). Returns why when the change is a model's to draw.
 */
export function patchFrame(input: { drawn: string; was: PatchSide; is: PatchSide; tokens: TokenValues }): FramePatch | { refused: string } {
  try {
    return correctFrame(input)
  } catch (error) {
    if (error instanceof NotPatchable) return { refused: error.message }
    throw error
  }
}

function correctFrame({ drawn, was, is, tokens }: { drawn: string; was: PatchSide; is: PatchSide; tokens: TokenValues }): FramePatch {
  const refOf = (node: TreeNode): string => was.refs.get(node) ?? node.type
  const pairs = pairsOf(was.tree.root, is.tree.root, refOf)
  if (!ptSame(was.tree.window, is.tree.window)) throw new NotPatchable('its window changed')
  const read = readFrame(drawn)
  if (read === null) throw new NotPatchable('its drawing does not read: a tag is not closed, or two elements carry one reference')
  const edits: { start: number; end: number; text: string }[] = []
  const styles = new Map<DrawnElement, InlineStyle>()
  const styleOf = (element: DrawnElement): InlineStyle => {
    const known = styles.get(element)
    if (known !== undefined) return known
    const style = new InlineStyle(element.style === null ? '' : ptDecoded(drawn.slice(element.style.start, element.style.end)))
    styles.set(element, style)
    return style
  }
  /** The parts of the drawing that are the element's own: its tag and what it holds, less the elements that carry a reference of their own. */
  const ownParts = (element: DrawnElement): { start: number; end: number }[] => {
    const inner = read.elements.filter((other) => other !== element && other.ref !== null && other.open >= element.inner && other.end <= element.close)
    const parts: { start: number; end: number }[] = []
    let at = element.open
    for (const other of inner) {
      if (other.open < at) continue
      parts.push({ start: at, end: other.open })
      at = other.end
    }
    parts.push({ start: at, end: element.end })
    return parts
  }

  const boxes: PatchBoxes = {}
  const touched = new Set<string>()
  const parents = new Map<TreeNode, TreeNode>()
  for (const { was: node } of pairs) for (const child of node.children) parents.set(child, node)
  const pairOf = new Map(pairs.map((pair) => [pair.was, pair]))
  /** The box a drawn element is placed in: its nearest drawn ancestor's, else the frame. */
  const placedIn = (node: TreeNode): { was: Box; is: Box } => {
    for (let at = parents.get(node); at !== undefined; at = parents.get(at)) {
      const pair = pairOf.get(at)
      if (pair !== undefined && pair.was.box !== null && pair.is.box !== null && read.byRef.has(refOf(at))) return { was: pair.was.box, is: pair.is.box }
    }
    return { was: was.frame, is: is.frame }
  }

  for (const pair of pairs) {
    const ref = refOf(pair.was)
    const refNow = is.refs.get(pair.is) ?? ref
    const element = read.byRef.get(ref)
    const keys = [...new Set([...Object.keys(pair.was.style), ...Object.keys(pair.is.style)])].filter((key) => !ptSame(pair.was.style[key], pair.is.style[key]))
    const textChanged = pair.was.text !== pair.is.text
    const imagesChanged = !ptSame(pair.was.images ?? [], pair.is.images ?? [])
    const assetChanged = !ptSame(pair.was.asset ?? null, pair.is.asset ?? null)
    const gradientsChanged = !ptSame(pair.was.gradients ?? [], pair.is.gradients ?? [])
    // An icon is corrected whole, from its svg; a tree captured before Sigma recorded its marks says nothing of them.
    const svg = opensSvg(pair.was, parents.get(pair.was)) && pair.is.svg !== undefined && !ptSame(ptUnder(pair.was).map((node) => node.svg), ptUnder(pair.is).map((node) => node.svg))
    const paints = keys.some((key) => !PT_LAYOUT.test(key)) || textChanged || imagesChanged || assetChanged || gradientsChanged || svg
    const content = paints || keys.length > 0
    if (element === undefined) {
      // Left out of the drawing: outside its frame, or part of another element's. Only a paint that shows there matters, or one the capture measured no box of.
      const shows = (box: Box | null, frame: Box): boolean => box === null || (box.width > 0 && box.height > 0 && ptMeets(box, frame))
      if (paints && (shows(pair.was.box, was.frame) || shows(pair.is.box, is.frame))) throw new NotPatchable(`${ref} changed, and the drawing has no element of it`)
      continue
    }
    if (refNow !== ref) {
      const tag = drawn.slice(element.open, element.inner)
      const written = /(\sdata-sigma-ref\s*=\s*)(?:"[^"]*"|'[^']*')/i.exec(tag)
      if (written !== null) edits.push({ start: element.open + written.index + (written[1] ?? '').length, end: element.open + written.index + written[0].length, text: `"${canvasEscape(refNow)}"` })
    }
    boxes[refNow] = { from: ref, was: ptWithin(pair.was.box, was.frame), is: ptWithin(pair.is.box, is.frame) }
    if (content) touched.add(refNow)

    const holdsText = (pair.was.text ?? pair.is.text) !== null
    const sides = new Map<string, boolean>()
    for (const key of keys) {
      const sided = PT_SIDED.find((style) => style.sidesOf(key) !== null)
      if (sided === undefined) {
        if (patchStyle(styleOf(element), key, pair.was.style[key], pair.is.style[key], tokens)) continue
      } else {
        const known = sides.get(sided.family) ?? patchSides(styleOf(element), sided, pair.was.style, pair.is.style, tokens)
        sides.set(sided.family, known)
        if (known) continue
      }
      // A layout stated another way is the boxes' to check, but where it places the element's own text: no box says that.
      // A paint the drawing does not state is a guess.
      if (!PT_LAYOUT.test(key) || (holdsText && PT_INSIDE.test(key))) throw new NotPatchable(`${ref}: the drawing does not state its ${key} (${JSON.stringify(pair.was.style[key])}) as the captured tree did`)
    }

    if (textChanged) {
      const own = read.runs.filter((run) => {
        for (let at: DrawnElement | null = run.parent; at !== null; at = at.parent) if (at.ref !== null) return at === element
        return false
      })
      const [run] = own
      // A paragraph whose words are all its spans': each span is corrected on its own.
      const spans = own.length === 0 && pair.was.children.some((child, index) => child.text !== pair.is.children[index]?.text && read.byRef.has(refOf(child)))
      if (!spans) {
        const before = run === undefined ? '' : ptDecoded(drawn.slice(run.start, run.end))
        const [old, next] = [pair.was.text ?? '', pair.is.text ?? '']
        const upper = ptWords(before) !== ptWords(old) && ptWords(before) === ptWords(old).toUpperCase()
        if (run === undefined || own.length > 1 || next.trim() === '' || (ptWords(before) !== ptWords(old) && !upper)) throw new NotPatchable(`${ref}: the drawing does not hold its text ${JSON.stringify(old)} in one run`)
        const text = upper ? next.toUpperCase() : next
        const kept = /^(\s*)[\s\S]*?(\s*)$/.exec(drawn.slice(run.start, run.end))
        edits.push({ start: run.start, end: run.end, text: `${kept?.[1] ?? ''}${canvasEscape(text.trim())}${kept?.[2] ?? ''}` })
      }
    }

    if (imagesChanged || assetChanged) {
      const files: [string | null, string | null][] = []
      const [before, after] = [pair.was.images ?? [], pair.is.images ?? []]
      if (before.length !== after.length) throw new NotPatchable(`${ref} draws ${after.length} images, and drew ${before.length}`)
      before.forEach((address, index) => address !== after[index] && files.push([was.image(address), is.image(after[index] ?? '')]))
      if (assetChanged) {
        const [old, next] = [pair.was.asset, pair.is.asset]
        if (old === undefined || next === undefined || old.resizeMode !== next.resizeMode) throw new NotPatchable(`${ref} draws its image another way`)
        files.push([was.asset(old.file), is.asset(next.file)])
      }
      if (files.some(([, next], index) => next !== null && files.some(([old], other) => other !== index && old === next))) throw new NotPatchable(`${ref}: its images changed places`)
      for (const [old, next] of files) {
        if (old === next && old !== null) continue
        if (old === null || next === null) throw new NotPatchable(`${ref}: an image of it has no copy in the system`)
        const names = [...new Set([old, encodeURI(old), ptAddress(old), canvasEscape(old)])]
        let swapped = 0
        for (const part of ownParts(element)) {
          for (const name of names) {
            for (let at = drawn.indexOf(name, part.start); at >= 0 && at + name.length <= part.end; at = drawn.indexOf(name, at + name.length)) {
              const styled = read.elements.find((other) => other.style !== null && at >= other.style.start && at < other.style.end)
              if (styled === undefined) edits.push({ start: at, end: at + name.length, text: ptAddress(next) })
              else {
                // Read with its entities: the name is there as the drawing wrote it, or as an address.
                const style = styleOf(styled)
                for (const [property, value] of style.list) for (const form of new Set([old, encodeURI(old), ptAddress(old)])) if (value.includes(form)) style.set(property, value.replaceAll(form, ptAddress(next)))
              }
              swapped += 1
            }
          }
        }
        if (swapped === 0) throw new NotPatchable(`${ref}: the drawing does not draw its image ${old}`)
      }
    }

    if (gradientsChanged) {
      const colours = stopColours(pair.was.gradients, pair.is.gradients)
      if (colours === null) throw new NotPatchable(`${ref}: its gradient changed in more than its colours`)
      const changed = [...colours].filter(([old, next]) => old !== next)
      const recoloured = (text: string, seen: Set<string>): string =>
        text.replace(PT_ATOM, (atom) => {
          const match = changed.find(([old]) => parseCssColor(old) !== null && states(atom, 'color', old, tokens))
          if (match === undefined) return atom
          seen.add(match[0])
          return writtenAs(atom, 'color', match[1], tokens) ?? atom
        })
      const seen = new Set<string>()
      const already = new Set<string>()
      const note = (text: string): void => {
        for (const [atom] of text.matchAll(PT_ATOM)) for (const [old, next] of changed) if (parseCssColor(next) !== null && states(atom, 'color', next, tokens)) already.add(old)
      }
      for (const [property, value] of styleOf(element).list) {
        if (!/gradient\(/.test(value)) continue
        note(value)
        const next = recoloured(value, seen)
        if (next !== value) styleOf(element).set(property, next)
      }
      for (const part of ownParts(element)) {
        for (const stop of read.elements.filter((other) => other.open >= part.start && other.end <= part.end && other !== element)) {
          if (stop.tag === 'stop') {
            const tag = drawn.slice(stop.open, stop.inner)
            note(tag)
            const next = tag.replace(/((?:stop-color)\s*[:=]\s*["']?)([^;"']+)/gi, (_, named: string, value: string) => `${named}${recoloured(value, seen)}`)
            if (next !== tag) edits.push({ start: stop.open, end: stop.inner, text: next })
          } else if (stop.ref === null && stop.style !== null) {
            const style = styleOf(stop)
            for (const [property, value] of style.list) {
              if (!/gradient\(/.test(value)) continue
              note(value)
              const next = recoloured(value, seen)
              if (next !== value) style.set(property, next)
            }
          }
        }
      }
      const missed = changed.find(([old]) => !seen.has(old) && !already.has(old))
      if (missed !== undefined) throw new NotPatchable(`${ref}: the drawing does not state its gradient's ${missed[0]}`)
    }

    if (svg) {
      const [before, after] = [ptUnder(pair.was), ptUnder(pair.is)]
      if (before.some((node, index) => node.svg?.shape !== after[index]?.svg?.shape)) throw new NotPatchable(`${ref}: its icon's outline changed`)
      const within = read.elements.filter((other) => other.open >= element.open && other.end <= element.end)
      for (const use of ['fill', 'stroke', 'stop'] as const) {
        const property = use === 'stop' ? 'stop-color' : use
        const colours = iconColours(pair.was, pair.is, use)
        if (colours === null) throw new NotPatchable(`${ref}: its icon's ${use} changed in more than one way`)
        const changed = [...colours].filter(([old, next]) => old !== next)
        if (changed.length === 0) continue
        if (changed.some((pairOf) => pairOf.some((colour) => parseCssColor(colour) === null))) throw new NotPatchable(`${ref}: its icon's ${use} is no colour on one side`)
        const seen = new Set<string>()
        const next = (value: string): string | null => {
          const match = changed.find(([old]) => states(value.trim(), 'color', old, tokens))
          if (match === undefined) return null
          seen.add(match[0])
          return writtenAs(value.trim(), 'color', match[1], tokens)
        }
        for (const other of within) {
          const attribute = new RegExp(`(\\s${property}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'i').exec(drawn.slice(other.open, other.inner))
          const stated = attribute === null ? null : next(ptDecoded(attribute[2] ?? attribute[3] ?? ''))
          if (attribute !== null && stated !== null) edits.push({ start: other.open + attribute.index + (attribute[1] ?? '').length, end: other.open + attribute.index + attribute[0].length, text: `"${canvasEscape(stated)}"` })
          const held = other.style === null ? undefined : styleOf(other).get(property)
          const styled = held === undefined ? null : next(held)
          if (styled !== null) styleOf(other).set(property, styled)
        }
        const missed = changed.find(([old]) => !seen.has(old))
        if (missed !== undefined) throw new NotPatchable(`${ref}: the drawing does not state its icon's ${use} ${missed[0]}`)
      }
    }

    // A size or a place the drawing states in points, taken from the old box: the new box's.
    const [old, next] = [pair.was.box, pair.is.box]
    if (old !== null && next !== null && element.style !== null) {
      const around = placedIn(pair.was)
      const points: [string, number, number][] = [
        ['width', old.width, next.width],
        ['height', old.height, next.height],
        ['left', old.x - around.was.x, next.x - around.is.x],
        ['top', old.y - around.was.y, next.y - around.is.y],
      ]
      for (const [property, before, after] of points) {
        if (Math.abs(before - after) <= 0.02 || keys.includes(property)) continue
        const held = styleOf(element).get(property)
        const stated = held === undefined ? null : ptNumber(ptResolved(held, tokens))
        // The code's own style, unchanged, is not the old box's.
        const fromCode = pair.is.style[property]
        if (stated === null || stated.unit === '%' || Math.abs(stated.value - before) > 0.02 || (typeof fromCode === 'number' && Math.abs(fromCode - stated.value) <= 0.02)) continue
        styleOf(element).set(property, `${Math.round(after * 10000) / 10000}px`)
      }
    }
  }

  // A component's frame is the box its story shows it in: a size of its own.
  if (was.frame.width !== is.frame.width || was.frame.height !== is.frame.height) {
    const style = styleOf(read.root)
    for (const [property, before, after] of [['width', was.frame.width, is.frame.width], ['height', was.frame.height, is.frame.height]] as const) {
      if (before === after) continue
      const stated = ptNumber(style.get(property) ?? '')
      if (stated === null || Math.abs(stated.value - before) > 0.02) throw new NotPatchable(`the frame's ${property} is not stated as ${before}px`)
      style.set(property, `${after}px`)
    }
  }

  for (const [element, style] of styles) {
    if (!style.edited) continue
    const text = canvasEscape(style.text())
    if (element.style !== null) {
      edits.push({ start: element.style.start, end: element.style.end, text: element.style.quote === '"' ? text : text.replace(/'/g, '&#39;') })
      continue
    }
    const at = element.open + 1 + element.tag.length
    edits.push({ start: at, end: at, text: ` style="${text}"` })
  }
  edits.sort((a, b) => b.start - a.start || b.end - a.end)
  let frame = drawn
  let last = Number.POSITIVE_INFINITY
  for (const edit of edits) {
    if (edit.end > last) throw new NotPatchable('two changes meet in one place of the drawing')
    frame = `${frame.slice(0, edit.start)}${edit.text}${frame.slice(edit.end)}`
    last = edit.start
  }
  return { frame, touched: [...touched], boxes }
}
