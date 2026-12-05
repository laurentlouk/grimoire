import { createHash } from 'node:crypto'
import type { NormalizeColor } from '../toolchain.ts'
import { byCodePoint, type CollectedGradient, type CollectedTree, type Platform, type TreeNode } from '../types.ts'
import type { DeclaredFontFace, DeclaredTokens, TextStyleValue } from './declared-tokens.ts'
import type { FluidToken } from './web-theme.ts'

/**
 * The token inventory: every font, text style, colour, paint,
 * radius, spacing and border width the captures draw, each named after the
 * token the code declares for it when there is one, so what diverges is
 * visible: a colour no constant or Tailwind name covers, a text style no Text
 * variant matches, a value off the Tailwind scale. Values only the source
 * writes (a state no story captures) are listed too, from the static scan.
 */

export type TokenName = {
  name: string
  source: 'text-style' | 'tailwind-config' | 'tailwind-palette' | 'constant' | 'ramp'
  file: string | null
}

export type TokenUse = {
  /** Elements drawing it, per platform (platforms with none left out). */
  count: Partial<Record<Platform, number>>
  /** Catalog component ids whose elements draw it, sorted. */
  components: string[]
  /** Story ids whose capture shows it, sorted. */
  stories: string[]
}

export type ColorRole = 'background' | 'border' | 'gradient' | 'shadow' | 'text' | 'tint'

export type ColorToken = {
  /** `#rrggbbaa`, lower case. */
  id: string
  /** Every way the code and the captures write it, sorted. */
  spellings: string[]
  names: TokenName[]
  roles: ColorRole[]
  use: TokenUse
  /** Source files that write it as a literal, sorted. */
  files: string[]
  /** Ids of colours too close to tell apart from it. */
  near: string[]
}

export type TextStyleToken = {
  /** `family|size|weight|lineHeight|letterSpacing`, empty for what is unset. */
  id: string
  style: TextStyleValue & { fontWeight: string }
  names: TokenName[]
  /** The embedded font file that draws it; null for the system font or a family the app does not embed. */
  face: string | null
  /** A text drawn in it, to show as its specimen. */
  sample: string | null
  use: TokenUse
}

export type FontToken = DeclaredFontFace & { use: TokenUse }

export type PaintLayer =
  | { kind: 'color'; color: string; opacity: number }
  | {
      kind: 'gradient'
      gradient: CollectedGradient
      /** The box of the element that draws it: a `userSpaceOnUse` gradient is sized to it. */
      box: { width: number; height: number }
      opacity: number
    }
  | {
      kind: 'texture'
      file: string
      resizeMode: string
      /** The image's size in points (one tile when it repeats). */
      width: number
      height: number
      opacity: number
    }

export type PaintToken = {
  id: string
  /** A fill (layers stacked bottom first) or a gradient outline. */
  role: 'fill' | 'stroke'
  /** The size it was first seen at, to draw it as drawn. */
  box: { width: number; height: number }
  layers: PaintLayer[]
  /** The declared gradients whose colours it repeats. */
  names: TokenName[]
  use: TokenUse
}

export type ScaleToken = { value: number; onScale: boolean; use: TokenUse }

/** What a component draws that no token covers. */
export type Divergence = {
  componentId: string
  colors: string[]
  textStyles: string[]
  paints: string[]
  radii: number[]
  spacing: number[]
}

export type TokenInventory = {
  fonts: FontToken[]
  textStyles: TextStyleToken[]
  colors: ColorToken[]
  paints: PaintToken[]
  radii: ScaleToken[]
  spacing: ScaleToken[]
  borderWidths: ScaleToken[]
  divergences: Divergence[]
  /** On the web: the declared tokens whose value depends on the viewport, resolved at each captured one. Absent on React Native. */
  fluid?: FluidToken[]
}

export type InventoryInput = {
  trees: { storyId: string; platform: Platform; tree: CollectedTree }[]
  declared: DeclaredTokens
  /** The catalog component an element belongs to, from its owner chain. */
  componentOf: (owners: string[]) => string | null
  /** Tailwind's default palette, `gray-800` → `#1f2937`. */
  palette: Record<string, string>
  /** Colour literals per source file (the catalog's static scan). */
  staticColors: { file: string; colors: string[] }[]
  /** A bundled image's size in points. */
  textureSize: (file: string) => { width: number; height: number }
  /** The Tailwind scales, in points. */
  scales: { spacing: number[]; radius: number[]; borderWidth: number[] }
  /** The project's colour parser (React Native's own). */
  normalizeColor: NormalizeColor
}

/** `#rrggbbaa`, or null for what is not a colour (as `normalizeColor` parses it) or is fully transparent. */
export const colorId = (value: unknown, normalizeColor: NormalizeColor): string | null => {
  if (typeof value !== 'string') return null
  const parsed = normalizeColor(value.trim())
  if (parsed === null || parsed === undefined) return null
  if ((parsed & 0xff) === 0) return null
  return `#${(parsed >>> 0).toString(16).padStart(8, '0')}`
}

const COLOR_ROLES: [RegExp, ColorRole][] = [
  [/^backgroundColor$/, 'background'],
  [/^border(Top|Right|Bottom|Left|Start|End|Block|BlockStart|BlockEnd)?Color$/, 'border'],
  [/^(color|textShadowColor|textDecorationColor)$/, 'text'],
  [/^shadowColor$/, 'shadow'],
  [/^(tintColor|overlayColor)$/, 'tint'],
]

const SPACING = /^(padding|margin)(Top|Right|Bottom|Left|Horizontal|Vertical|Start|End)?$|^(gap|rowGap|columnGap)$/
const RADIUS = /^border(TopLeft|TopRight|BottomLeft|BottomRight|TopStart|TopEnd|BottomStart|BottomEnd)?Radius$/
const BORDER_WIDTH = /^border(Top|Right|Bottom|Left|Start|End)?Width$/

/** Usage being gathered: counts per platform and the sets behind `components` / `stories`. */
class Use {
  count: Partial<Record<Platform, number>> = {}
  components = new Set<string>()
  stories = new Set<string>()
  /** Order of first sight, the tie-break after the total count. */
  readonly order: number
  constructor(order: number) {
    this.order = order
  }
  add(platform: Platform, storyId: string, component: string | null) {
    this.count[platform] = (this.count[platform] ?? 0) + 1
    this.stories.add(storyId)
    if (component) this.components.add(component)
  }
  get total(): number {
    return Object.values(this.count).reduce((sum, n) => sum + n, 0)
  }
  toJSON(): TokenUse {
    return {
      count: { ...this.count },
      components: [...this.components].sort(byCodePoint),
      stories: [...this.stories].sort(byCodePoint),
    }
  }
}

/** A map of tokens being gathered, keyed by id, in order of first sight. */
class Tally<T> {
  private entries = new Map<string, { value: T; use: Use }>()
  get(id: string, create: () => T): { value: T; use: Use } {
    let entry = this.entries.get(id)
    if (!entry) {
      entry = { value: create(), use: new Use(this.entries.size) }
      this.entries.set(id, entry)
    }
    return entry
  }
  has(id: string): boolean {
    return this.entries.has(id)
  }
  /** Most used first, then in order of first sight. */
  sorted(): { id: string; value: T; use: Use }[] {
    return [...this.entries].map(([id, entry]) => ({ id, ...entry })).sort((a, b) => b.use.total - a.use.total || a.use.order - b.use.order)
  }
}

// --- colour distance (CIE76 over Lab) ---------------------------------------

const channels = (id: string): [number, number, number, number] => {
  const n = Number.parseInt(id.slice(1), 16)
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, (n & 0xff) / 255]
}

const lab = (id: string): [number, number, number, number] => {
  const [r, g, b, a] = channels(id)
  const linear = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)]
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047
  const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z)), a]
}

/** Below this Lab distance two colours read as the same one. */
const NEAR_DELTA_E = 3
const NEAR_ALPHA = 0.05

const nearPairs = (ids: string[]): Map<string, string[]> => {
  const labs = ids.map(lab)
  const near = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const [l1, a1, b1, alpha1] = labs[i] as [number, number, number, number]
      const [l2, a2, b2, alpha2] = labs[j] as [number, number, number, number]
      if (Math.abs(alpha1 - alpha2) > NEAR_ALPHA) continue
      if (Math.hypot(l1 - l2, a1 - a2, b1 - b2) >= NEAR_DELTA_E) continue
      near.get(ids[i] as string)?.push(ids[j] as string)
      near.get(ids[j] as string)?.push(ids[i] as string)
    }
  return near
}

// --- typography --------------------------------------------------------------

const WEIGHT_WORDS: Record<string, string> = { normal: '400', bold: '700' }

const weightOf = (value: unknown): string => {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return WEIGHT_WORDS[value] ?? value
  return '400'
}

const finiteNumber = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const nonEmptyString = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

const textStyleId = (style: TextStyleToken['style']): string =>
  [style.fontFamily ?? '', style.fontSize, style.fontWeight, style.lineHeight ?? '', style.letterSpacing ?? ''].join('|')

const TEXT_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fontStyle']

/**
 * The font file that draws `family` at `weight`: a name it is registered
 * under, else the nearest weight of that family (as both platforms pick),
 * the right slant first. Null for no family (the system font) or one the
 * app does not embed.
 */
const faceFor = (fonts: DeclaredFontFace[], family: string | null, weight: string, italic: boolean): DeclaredFontFace | null => {
  if (family === null) return null
  const registered = fonts.find((font) => font.registeredAs.includes(family))
  if (registered) return registered
  const target = Number.parseInt(weight, 10) || 400
  const candidates = fonts.filter((font) => font.family === family)
  if (candidates.length === 0) return null
  return [...candidates].sort(
    (a, b) => Number(a.italic !== italic) - Number(b.italic !== italic) || Math.abs(a.weight - target) - Math.abs(b.weight - target),
  )[0] as DeclaredFontFace
}

const sameTextStyle = (measured: TextStyleToken['style'], declared: TextStyleValue): boolean =>
  measured.fontFamily === declared.fontFamily &&
  measured.fontSize === declared.fontSize &&
  measured.fontWeight === weightOf(declared.fontWeight ?? undefined) &&
  measured.lineHeight === declared.lineHeight &&
  measured.letterSpacing === declared.letterSpacing

// --- paints ------------------------------------------------------------------

/** How much of `outer` the child must cover to count as a layer of it. */
const COVER_RATIO = 0.9

const covers = (child: TreeNode, parent: TreeNode): boolean => {
  const a = parent.box
  const b = child.box
  if (!a || !b || a.width <= 0 || a.height <= 0) return false
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return false
  return (w * h) / (a.width * a.height) >= COVER_RATIO
}

const sizeOf = (node: TreeNode) => ({
  width: node.box?.width ?? 0,
  height: node.box?.height ?? 0,
})

const roundTo3 = (value: number): number => Math.round(value * 1000) / 1000

const opacityOf = (node: TreeNode): number => finiteNumber(node.style.opacity) ?? 1

/** True when the layers hold more than flat colours. */
const isComposite = (layers: PaintLayer[]): boolean => layers.some((layer) => layer.kind !== 'color')

const paintIdOf = (role: string, layers: PaintLayer[]): string =>
  createHash('sha1')
    .update(JSON.stringify([role, layers.map((layer) => ({ ...layer, box: undefined }))]))
    .digest('hex')
    .slice(0, 12)

const onScale = (scale: number[], value: number): boolean => scale.some((step) => Math.abs(step - Math.abs(value)) < 0.01)

export const buildTokenInventory = (input: InventoryInput): TokenInventory => {
  const { declared } = input
  const idOf = (value: unknown): string | null => colorId(value, input.normalizeColor)

  const colors = new Tally<{ spellings: Set<string>; roles: Set<ColorRole> }>()
  const textStyles = new Tally<{ style: TextStyleToken['style']; face: string | null; sample: string | null }>()
  const paints = new Tally<{ role: 'fill' | 'stroke'; box: { width: number; height: number }; layers: PaintLayer[] }>()
  const radii = new Tally<number>()
  const spacing = new Tally<number>()
  const borderWidths = new Tally<number>()
  const faceUse = new Map<string, Use>(declared.fonts.map((font, index) => [font.file, new Use(index)]))

  // A texture is an image the app tiles somewhere; a photo or an icon is content.
  const tiled = new Set<string>()
  const noteTiled = (node: TreeNode) => {
    if (node.asset?.resizeMode === 'repeat') tiled.add(node.asset.file)
    node.children.forEach(noteTiled)
  }
  for (const { tree } of input.trees) noteTiled(tree.root)

  const newColor = () => ({ spellings: new Set<string>(), roles: new Set<ColorRole>() })

  const noteColor = (value: unknown, role: ColorRole, at: { platform: Platform; storyId: string; component: string | null }) => {
    const id = idOf(value)
    if (id === null || typeof value !== 'string') return
    const entry = colors.get(id, newColor)
    entry.value.spellings.add(value)
    entry.value.roles.add(role)
    entry.use.add(at.platform, at.storyId, at.component)
  }

  /** The layers an element paints, its covering children's included, and the children it took. */
  const stackOf = (node: TreeNode): { layers: PaintLayer[]; taken: Set<TreeNode> } => {
    const layers: PaintLayer[] = []
    const taken = new Set<TreeNode>()
    const background = idOf(node.style.backgroundColor)
    if (background) layers.push({ kind: 'color', color: background, opacity: 1 })
    for (const gradient of node.gradients ?? []) if (gradient.paint === 'fill') layers.push({ kind: 'gradient', gradient, box: sizeOf(node), opacity: 1 })
    if (node.asset && tiled.has(node.asset.file)) {
      const size = input.textureSize(node.asset.file)
      layers.push({ kind: 'texture', file: node.asset.file, resizeMode: node.asset.resizeMode, ...size, opacity: 1 })
    }
    for (const child of node.children) {
      if (!covers(child, node)) continue
      const inner = stackOf(child)
      if (!isComposite(inner.layers)) continue
      const opacity = opacityOf(child)
      taken.add(child)
      for (const t of inner.taken) taken.add(t)
      for (const layer of inner.layers) layers.push({ ...layer, opacity: roundTo3(layer.opacity * opacity) })
    }
    return { layers, taken }
  }

  for (const { storyId, platform, tree } of input.trees) {
    const taken = new Set<TreeNode>()

    const visit = (node: TreeNode, inherited: Record<string, unknown>) => {
      const component = input.componentOf(node.owners)
      const at = { platform, storyId, component }
      const { style } = node

      for (const [key, value] of Object.entries(style)) {
        const role = COLOR_ROLES.find(([pattern]) => pattern.test(key))?.[1]
        if (role) noteColor(value, role, at)
        const n = finiteNumber(value)
        if (n === null || n === 0) continue
        if (SPACING.test(key)) spacing.get(String(n), () => n).use.add(platform, storyId, component)
        else if (RADIUS.test(key)) radii.get(String(n), () => n).use.add(platform, storyId, component)
        else if (BORDER_WIDTH.test(key)) borderWidths.get(String(n), () => n).use.add(platform, storyId, component)
      }
      for (const gradient of node.gradients ?? []) if (gradient.paint !== 'unused') for (const stop of gradient.stops) noteColor(stop.color, 'gradient', at)

      let textStyle = inherited
      // A React Native text is a `…Text` host; a web element is a text when it holds text of its own
      // (its computed type is already inherited, so nothing is carried down).
      if (/Text$/.test(node.type) || (platform === 'web' && node.text !== null)) {
        textStyle = platform === 'web' ? {} : { ...inherited }
        for (const key of TEXT_KEYS) if (style[key] !== undefined) textStyle[key] = style[key]
        if (node.text !== null) {
          const measured: TextStyleToken['style'] = {
            fontFamily: nonEmptyString(textStyle.fontFamily),
            fontSize: finiteNumber(textStyle.fontSize) ?? 14,
            fontWeight: weightOf(textStyle.fontWeight),
            lineHeight: finiteNumber(textStyle.lineHeight),
            letterSpacing: finiteNumber(textStyle.letterSpacing),
          }
          const face = faceFor(declared.fonts, measured.fontFamily, measured.fontWeight, textStyle.fontStyle === 'italic')
          const entry = textStyles.get(textStyleId(measured), () => ({
            style: measured,
            face: face?.file ?? null,
            sample: node.text,
          }))
          entry.use.add(platform, storyId, component)
          if (face) faceUse.get(face.file)?.add(platform, storyId, component)
        }
      }

      for (const gradient of node.gradients ?? [])
        if (gradient.paint === 'stroke') {
          const layers: PaintLayer[] = [{ kind: 'gradient', gradient, box: sizeOf(node), opacity: 1 }]
          paints.get(paintIdOf('stroke', layers), () => ({ role: 'stroke', box: sizeOf(node), layers })).use.add(platform, storyId, component)
        }

      if (!taken.has(node)) {
        const stack = stackOf(node)
        if (isComposite(stack.layers)) {
          for (const t of stack.taken) taken.add(t)
          paints.get(paintIdOf('fill', stack.layers), () => ({ role: 'fill', box: sizeOf(node), layers: stack.layers })).use.add(platform, storyId, component)
        }
      }

      for (const child of node.children) visit(child, textStyle)
    }
    visit(tree.root, {})
  }

  // Colours only the source writes.
  const filesOf = new Map<string, Set<string>>()
  for (const { file, colors: literals } of input.staticColors)
    for (const literal of literals) {
      const id = idOf(literal)
      if (id === null) continue
      colors.get(id, newColor).value.spellings.add(literal)
      const files = filesOf.get(id) ?? new Set<string>()
      files.add(file)
      filesOf.set(id, files)
    }

  // Names.
  const colorNames = new Map<string, TokenName[]>()
  const addName = (value: string, name: TokenName) => {
    const id = idOf(value)
    if (id === null) return
    colorNames.set(id, [...(colorNames.get(id) ?? []), name])
  }
  for (const color of declared.tailwindColors) addName(color.value, { name: color.name, source: 'tailwind-config', file: color.file })
  for (const color of declared.constantColors) addName(color.value, { name: color.name, source: 'constant', file: color.file })
  for (const [name, value] of Object.entries(input.palette)) addName(value, { name, source: 'tailwind-palette', file: null })

  const rampKey = (stops: string[]) => stops.map(idOf).join(',')
  const rampNames = new Map<string, TokenName[]>()
  for (const ramp of declared.ramps) {
    const key = rampKey(ramp.stops)
    rampNames.set(key, [...(rampNames.get(key) ?? []), { name: ramp.name, source: 'ramp', file: ramp.file }])
  }

  const sortedColors = colors.sorted()
  const near = nearPairs(sortedColors.map((c) => c.id))
  const colorTokens: ColorToken[] = sortedColors.map(({ id, value, use }) => ({
    id,
    spellings: [...value.spellings].sort(byCodePoint),
    names: colorNames.get(id) ?? [],
    roles: [...value.roles].sort(byCodePoint),
    use: use.toJSON(),
    files: [...(filesOf.get(id) ?? [])].sort(byCodePoint),
    near: near.get(id) ?? [],
  }))

  const textStyleTokens: TextStyleToken[] = textStyles.sorted().map(({ id, value, use }) => ({
    id,
    style: value.style,
    names: declared.textStyles
      .filter((declaredStyle) => sameTextStyle(value.style, declaredStyle.style))
      .map((declaredStyle) => ({ name: declaredStyle.name, source: 'text-style' as const, file: declaredStyle.file })),
    face: value.face,
    sample: value.sample,
    use: use.toJSON(),
  }))

  const paintTokens: PaintToken[] = paints.sorted().map(({ id, value, use }) => {
    const names = value.layers.flatMap((layer) =>
      layer.kind === 'gradient' ? (rampNames.get(rampKey(layer.gradient.stops.map((stop) => stop.color))) ?? []) : [],
    )
    return { id, role: value.role, box: value.box, layers: value.layers, names, use: use.toJSON() }
  })

  const scaleTokens = (tally: Tally<number>, scale: number[]): ScaleToken[] =>
    tally
      .sorted()
      .map(({ value, use }) => ({ value, onScale: onScale(scale, value), use: use.toJSON() }))
      .sort((a, b) => a.value - b.value)

  const radiusTokens = scaleTokens(radii, input.scales.radius)
  const spacingTokens = scaleTokens(spacing, input.scales.spacing)

  // What each component draws that no token covers.
  const divergence = new Map<string, Divergence>()
  const diverge = (components: string[], add: (d: Divergence) => void) => {
    for (const componentId of components) {
      const entry = divergence.get(componentId) ?? {
        componentId,
        colors: [],
        textStyles: [],
        paints: [],
        radii: [],
        spacing: [],
      }
      add(entry)
      divergence.set(componentId, entry)
    }
  }
  for (const color of colorTokens) if (color.names.length === 0) diverge(color.use.components, (d) => d.colors.push(color.id))
  for (const style of textStyleTokens) if (style.names.length === 0) diverge(style.use.components, (d) => d.textStyles.push(style.id))
  for (const paint of paintTokens) if (paint.names.length === 0) diverge(paint.use.components, (d) => d.paints.push(paint.id))
  for (const radius of radiusTokens) if (!radius.onScale) diverge(radius.use.components, (d) => d.radii.push(radius.value))
  for (const step of spacingTokens) if (!step.onScale) diverge(step.use.components, (d) => d.spacing.push(step.value))

  return {
    fonts: declared.fonts.map((font) => ({
      ...font,
      use: (faceUse.get(font.file) as Use).toJSON(),
    })),
    textStyles: textStyleTokens,
    colors: colorTokens,
    paints: paintTokens,
    radii: radiusTokens,
    spacing: spacingTokens,
    borderWidths: scaleTokens(borderWidths, input.scales.borderWidth),
    divergences: [...divergence.values()].sort((a, b) => byCodePoint(a.componentId, b.componentId)),
  }
}

/** `ForwardRef(Button)`, `Memo(Pill)` → the name inside. */
const innerName = (owner: string): string => {
  const match = /\(([^()]+)\)$/.exec(owner)
  return match?.[1] ?? owner
}

/**
 * Ties an element to the innermost catalog component in its owner chain
 * (the component that drew it), by the name the catalog shows it under or
 * the name its file exports it as.
 */
export const ownerResolver = (components: { id: string; name: string; exportName: string }[]): ((owners: string[]) => string | null) => {
  const byName = new Map<string, string>()
  for (const component of components) {
    if (!byName.has(component.name)) byName.set(component.name, component.id)
    if (component.exportName !== 'default' && !byName.has(component.exportName)) byName.set(component.exportName, component.id)
  }
  return (owners) => {
    for (let i = owners.length - 1; i >= 0; i--) {
      const id = byName.get(innerName(owners[i] as string))
      if (id) return id
    }
    return null
  }
}
