// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a drawn tree as Design markup: a component preview's layout and copy stay markup
// ════════════════════════════════════════════════════════════════════════════
//
//  What the Design type mounts (its "Mounting a design system's components"): a catalog component
//  is `<x-import component-from-global-scope="Ns.Comp">`, its element content its children, a nested
//  `x-import` a child component. So an instance's content is markup:
//    • text, as escaped literal text in the element it is set in, editable on the canvas;
//    • a nested catalog instance, as a nested `x-import`;
//    • a native-only placeholder and a CDN image, as elements: the image's copy in the system, or a
//      picture slot where it is not copied (a canvas loads no image from another host).
//  What markup cannot say is the instance's own boxes: the hosts the component itself renders
//  around that content. They go to the component as one prop, `frame`: their styles, and in each
//  the number of content elements placed there, in document order (nodes.ts `FrameItem`). That is
//  styles and numbers only. The script's values hold frames, and text only where the template would
//  read it as a hole (`{{`).
//  A node outside every instance is a `<div>` with its style; one where instances start is wrapped
//  in a `<div>` that places it, since an `x-import` keeps only its position and size.
//  Every element drawn carries the `sigma://` reference of the tree element it draws (refs.ts), so a
//  reference copied from the canvas leads `sigma_resolve` to the code: an element as its
//  `data-sigma-ref` attribute, a box a component draws as its frame's `r`, which the bundle writes as
//  the same attribute. Where an instance starts, its wrapper `<div>` carries the reference, and the
//  box or text it starts with does not again: each reference is on one element.

import { assetSize, canvasEscape, styleObject, type FrameItem, type FrameNode, type PlacedNode } from './nodes.ts'
import { OUTER_PROPERTIES, inlineCss, type CssDeclaration } from './style.ts'

/**
 * A CDN image over the element it is drawn in: its copy in the system, from the page (`base`), or,
 * when it is not copied, the Design type's picture slot of the same box, labelled with its file name.
 */
const dcImage = (image: NonNullable<PlacedNode['images']>[number], base: string): string =>
  image.src === null
    ? `<div data-picture-slot${image.fit === 'contain' ? '="contain"' : ''} style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background-color: #e6e6e6; color: #555555; font-family: sans-serif; font-size: 12px">${canvasEscape(image.label)}</div>`
    : `<img src="${canvasEscape(`${base}${image.src}`)}" alt="" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: ${image.fit}">`

/** The element's reference as an attribute, when it has one. */
const refAttribute = (node: PlacedNode): string[] => (node.ref === undefined ? [] : [`data-sigma-ref="${canvasEscape(node.ref)}"`])

/** Consecutive places merged: `[1, 1, {…}, 2]` → `[2, {…}, 2]`. */
const dcMergePlaces = (items: readonly FrameItem[]): FrameItem[] => {
  const merged: FrameItem[] = []
  for (const item of items) {
    const last = merged[merged.length - 1]
    if (typeof item === 'number' && typeof last === 'number') merged[merged.length - 1] = last + item
    else merged.push(item)
  }
  return merged
}

/** Writes markup for drawn nodes: its lines, the values its script gives, and the asset rules its style needs. */
export class CanvasMarkup {
  readonly lines: string[] = []
  readonly values: Record<string, unknown> = {}
  readonly assetRules: string[] = []
  /** Each `x-import` written, in order: its component and its frame. */
  readonly mounted: { component: string; frame: FrameItem[] }[] = []
  private readonly assetClasses = new Map<string, string>()
  private next = 1
  private readonly namespace: string
  private readonly designName: (componentId: string) => string
  private readonly assetBase: string

  /** `assetBase`: where the system's files are from the page (`ds/<folder>/`, `../../`). */
  constructor(namespace: string, designName: (componentId: string) => string, assetBase: string) {
    this.namespace = namespace
    this.designName = designName
    this.assetBase = assetBase
  }

  private value(prefix: string, value: unknown): string {
    const id = `${prefix}${this.next++}`
    this.values[id] = value
    return id
  }

  private assetClass(asset: NonNullable<PlacedNode['asset']>): string {
    const rule = `background-image:url('${this.assetBase}${asset.src}');background-size:${assetSize(asset)};background-repeat:${asset.repeat ? 'repeat' : 'no-repeat'};background-position:${asset.repeat ? '0 0' : 'center'}`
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

  /** `node` outside every instance: a `<div>` with its style and what it holds, or the instances that start there. */
  element(node: PlacedNode, depth: number): void {
    if (node.instances !== undefined && node.instances.length > 0) this.instance(node, 0, depth)
    else this.host(node, node.css, depth)
  }

  /** A host as an element with the declarations `css`; `referenced` false when its instance's wrapper carries its reference. */
  private host(node: PlacedNode, css: readonly CssDeclaration[], depth: number, referenced = true): void {
    const pad = '  '.repeat(depth)
    const attributes = [
      ...(node.asset === undefined ? [] : [`class="${this.assetClass(node.asset)}"`]),
      ...(node.native === undefined ? [] : [`data-native="${canvasEscape(node.native)}"`]),
      ...(node.note === undefined ? [] : [`data-sigma-note="${canvasEscape(node.note)}"`]),
      ...(referenced ? refAttribute(node) : []),
      `style="${canvasEscape(inlineCss(css))}"`,
    ].join(' ')
    const images = (node.images ?? []).map((image) => dcImage(image, this.assetBase))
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

  /**
   * The instances that start at `node`, from its `from`th on, each an `x-import` inside the one
   * before, in a `<div>` placed as `node` is placed. The innermost holds `node`'s content as markup.
   */
  instance(node: PlacedNode, from: number, depth: number): void {
    const ids = (node.instances ?? []).slice(from)
    const pad = (level: number): string => '  '.repeat(depth + level)
    const place: CssDeclaration[] = [['display', 'flex'], ['flex-direction', 'column'], ['box-sizing', 'border-box'], ...node.css.filter(([property]) => OUTER_PROPERTIES.has(property))]
    this.lines.push(`${pad(0)}<div ${[...refAttribute(node), `style="${canvasEscape(inlineCss(place))}"`].join(' ')}>`)
    const frames = ids.map((component, index) => {
      const id = this.value('f', [1])
      const mount = { component, frame: [1] as FrameItem[] }
      this.mounted.push(mount)
      this.lines.push(`${pad(1 + index)}<x-import component-from-global-scope="${this.namespace}.${this.designName(component)}" frame="{{ ${id} }}">`)
      return { id, mount }
    })
    const innermost = frames[frames.length - 1]
    const frame = dcMergePlaces(this.own(node, true, depth + 1 + ids.length))
    if (innermost !== undefined) {
      this.values[innermost.id] = frame
      innermost.mount.frame = frame
    }
    for (let index = ids.length - 1; index >= 0; index--) this.lines.push(`${pad(1 + index)}</x-import>`)
    this.lines.push(`${pad(0)}</div>`)
  }

  /**
   * What `node` adds to the instance it is in: a box the component draws (a frame node), or a place
   * for the content it writes here as markup (a number: how many elements).
   */
  private own(node: PlacedNode, root: boolean, depth: number): FrameItem[] {
    if (!root && node.instances !== undefined && node.instances.length > 0) {
      this.instance(node, 0, depth)
      return [1]
    }
    if (node.text !== undefined || node.native !== undefined) {
      // Text and placeholders are markup; at the instance's root, its wrapper places them.
      const css = root ? node.css.filter(([property]) => !OUTER_PROPERTIES.has(property) || (node.native !== undefined && (property === 'width' || property === 'height'))) : node.css
      this.host(node, css, depth, !root)
      return [1]
    }
    const frame: FrameNode = { s: root ? styleObject(node.css, OUTER_PROPERTIES, [['position', 'relative'], ['flex-grow', '1']]) : styleObject(node.css) }
    if (node.asset !== undefined) frame.a = { src: node.asset.src, size: assetSize(node.asset), repeat: node.asset.repeat }
    if (node.note !== undefined) frame.z = node.note
    // At the instance's root the wrapper carries the reference: one element per reference.
    if (node.ref !== undefined && !root) frame.r = node.ref
    const places: FrameItem[] = []
    for (const image of node.images ?? []) {
      this.lines.push(`${'  '.repeat(depth)}${dcImage(image, this.assetBase)}`)
      places.push(1)
    }
    for (const child of node.children ?? []) places.push(...this.own(child, false, depth))
    if (places.length > 0) frame.c = dcMergePlaces(places)
    return [frame]
  }
}
