// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the code-improvement report: what the Design System flags
// ════════════════════════════════════════════════════════════════════════════
//
//  From what the catalog knows of each component (its level, what its file imports, who imports it)
//  and what its stories' trees render, three kinds of flag (spec D9):
//    layer        its file imports a component of a higher level (an atom using a molecule). The
//                 config's level order is the rank, low to high: atoms first. `other`, `routes` and
//                 a level the config does not name have no rank: never flagged, nor a reason to flag
//    look-alike   components whose reference story renders the same tree: the same boxes with the
//                 same styles, and in them the same components and hosts with the same styles, text
//                 aside (its words differ from story to story), and where the story places the
//                 component aside (its position, margins and size). The reference story is the one
//                 named Default, else the first that draws it. One flag names them all. A component
//                 whose boxes carry only the layout every box gets (a bare wrapper), or that draws no
//                 box of its own, or has no captured story, is compared with nothing
//    unused       nothing imports it, stories and tests aside (the issue's rule: an import, not a
//                 screen, is the use). Uses start from the files that are no component (screens,
//                 hooks, the app's entry) and from route pages, which the framework loads; a component
//                 imported only by components nothing uses is unused too, a cycle of them included.
//                 Route pages (level `routes`, or a file under the routes folder) are never flagged.
//                 An import is static, or `import()` / `require()` of a literal path (catalog/usage.ts);
//                 a computed path and `export { X } from` are not, and a file that only exports an
//                 import again passes it on. Stories, config and native code are not imports: a
//                 component only they reach is flagged, and its flag says so
//  Each flag is written on the README of each component it names and listed in the system's
//  (system.ts). A report only: Sigma changes no code, and each fix is a change the owner chooses.

import type { ComponentEntry } from '../catalog/types.ts'
import { canonicalJson } from '../data/keys.ts'
import { byCodePoint } from '../types.ts'
import type { TreeNode } from '../types.ts'
import { isNativeOnly } from './style.ts'

export type ImprovementKind = 'layer' | 'look-alike' | 'unused'

/** One flag: its kind, the design names of the components it is on, and what it says. */
export type Improvement = { kind: ImprovementKind; components: string[]; text: string }

/**
 * What the report reads of a component: its design name, its catalog entry, whether its reference
 * story shows a box of its own with a style (`styledBoxOf`), and what that story renders
 * (`renderedLookOf`), null when no story shows it.
 */
export type ImprovementInput = { name: string; entry: ComponentEntry; styled: boolean; look: string | null }

/** How a flag is labelled in a README. */
export const IMPROVEMENT_LABEL: Record<ImprovementKind, string> = { layer: 'Layer', 'look-alike': 'Look-alike', unused: 'Unused' }

/** What every Unused flag ends with: what is not an import. */
const NOT_A_USE = 'a component only stories, config or native code reach counts as unused.'

/** What every report section says first. */
export const IMPROVEMENTS_NOTE = "Sigma flags what the code's arrangement could improve. It changes no code: each fix is the owner's choice."

/** The level the web catalog gives a route's page: the framework loads it, nothing imports it. */
const ROUTE_PAGE_LEVEL = 'routes'

/** The style keys that place an element in its parent: where a story puts a component, not what it draws. */
const OUTER_KEYS = new Set([
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'start',
  'end',
  'zIndex',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'alignSelf',
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'marginHorizontal',
  'marginVertical',
  'marginStart',
  'marginEnd',
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'aspectRatio',
])

/** How the report tells the catalog components of a tree: by owner name, and their design names. */
export type LookContext = {
  /** The catalog component an owner name stands for (`Memo(Pill)` → Pill's entry), or null. */
  componentNamed: (owner: string) => { id: string } | null
  designName: (componentId: string) => string
  /**
   * A web app's tree: an element's text is its own words, so any element with text is a text, and
   * the elements in it are still walked (spec 2026-12-11-sigma-web-canvas W9).
   */
  web?: boolean
}

/** A component's instance in a story's tree: the node it starts at, where in the node's started components, and the components its parent is inside. */
export type LookInstance = { node: TreeNode; at: number; parentKeys: ReadonlySet<string> }

/** The catalog components a node is inside (keyed by its owner chain up to each), and those that start at it, outermost first. */
function startedAt(node: TreeNode, parentKeys: ReadonlySet<string>, context: LookContext): { keys: Set<string>; started: string[] } {
  const keys = new Set<string>()
  const started: string[] = []
  node.owners.forEach((owner, index) => {
    const component = context.componentNamed(owner)
    if (component === null) return
    const key = node.owners.slice(0, index + 1).join('\u0001')
    keys.add(key)
    if (!parentKeys.has(key)) started.push(component.id)
  })
  return { keys, started }
}

/** A text element: natively, its paragraph is one block of text; on the web, any element with words of its own. */
const isTextHost = (node: TreeNode, context: LookContext): boolean => node.text !== null && (context.web === true || /Text$/.test(node.type) || node.children.length === 0)

/** Whether a text's children are its own words, walked no further: natively, never on the web. */
const endsAtText = (node: TreeNode, context: LookContext): boolean => context.web !== true && isTextHost(node, context)

/** The topmost nodes of a tree where an instance of `componentId` starts, in document order. */
export function instancesIn(root: TreeNode, componentId: string, context: LookContext, parentKeys: ReadonlySet<string> = new Set()): LookInstance[] {
  const { keys, started } = startedAt(root, parentKeys, context)
  const at = started.indexOf(componentId)
  if (at >= 0) return [{ node: root, at, parentKeys }]
  return endsAtText(root, context) ? [] : root.children.flatMap((child) => instancesIn(child, componentId, context, keys))
}

/**
 * What a node renders, its words and references aside: its styles, hosts, images and the components
 * it starts. At the instance's root (`root`), what places it in the story is aside too, except a
 * native host's size, which is what it draws.
 */
const shapeOf = (node: TreeNode, parentKeys: ReadonlySet<string>, startsAfter: number, context: LookContext, root = false): unknown => {
  const { keys, started } = startedAt(node, parentKeys, context)
  const native = isNativeOnly(node.type)
  const style = Object.fromEntries(Object.entries(node.style).filter(([key]) => !root || !OUTER_KEYS.has(key) || (native && (key === 'width' || key === 'height'))))
  const text = isTextHost(node, context)
  return {
    style,
    instances: started.slice(startsAfter).map(context.designName),
    text,
    native: native ? node.type : null,
    asset: node.asset?.file ?? null,
    images: node.images ?? [],
    children: endsAtText(node, context) ? [] : node.children.map((child) => shapeOf(child, keys, 0, context)),
  }
}

/**
 * What one instance of a component renders, as a key two look-alikes share: the instance's whole tree
 * (`at`: where the component starts in its node's started components; the components started inside
 * it on the same node count, the ones around it do not).
 */
export const renderedLookOf = (instance: { node: TreeNode; at: number; parentKeys?: ReadonlySet<string> }, context: LookContext): string =>
  canonicalJson(shapeOf(instance.node, instance.parentKeys ?? new Set(), instance.at + 1, context, true))

/**
 * Whether an instance shows a box of the component's own with a style: a box no component inside it
 * starts, not a text, with a style key past where the story places it (at the root), a bundled image,
 * or a native host. A bare wrapper, or a component that only passes on to another, shows none.
 */
export function styledBoxOf(instance: { node: TreeNode; at: number; parentKeys?: ReadonlySet<string> }, context: LookContext): boolean {
  const visit = (node: TreeNode, parentKeys: ReadonlySet<string>, startsAfter: number, root: boolean): boolean => {
    const { keys, started } = startedAt(node, parentKeys, context)
    // A component started inside it here draws this box and what it holds.
    if (started.length > startsAfter || endsAtText(node, context)) return false
    // A text's style sets its words; on the web, the elements in it may still draw a box.
    if (!isTextHost(node, context)) {
      if (isNativeOnly(node.type) || node.asset !== undefined) return true
      if (Object.keys(node.style).some((key) => !root || !OUTER_KEYS.has(key))) return true
    }
    return node.children.some((child) => visit(child, keys, 0, false))
  }
  return visit(instance.node, instance.parentKeys ?? new Set(), instance.at + 1, true)
}

/** `A`, `A and B`, `A, B and C`. */
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`)

/** Where the report reads the project's layout: the levels, low to high, and the routes folder. */
export type ImprovementLayout = { levels: readonly string[]; routesDir: string }

/** The report's flags: layer breaks, then look-alikes, then unused components, each kind in the components' order. */
export function codeImprovements(components: readonly ImprovementInput[], layout: ImprovementLayout): Improvement[] {
  const byId = new Map(components.map((component) => [component.entry.id, component]))
  const rank = (level: string): number => layout.levels.indexOf(level)
  const routesDir = layout.routesDir.replace(/\/+$/, '')
  const isRoute = (entry: ComponentEntry): boolean => entry.level === ROUTE_PAGE_LEVEL || (routesDir !== '' && entry.file.startsWith(`${routesDir}/`))

  const layers: Improvement[] = components.flatMap((component) => {
    const own = rank(component.entry.level)
    if (own < 0) return []
    const higher = [...new Set(component.entry.composes)]
      .flatMap((id) => {
        const target = byId.get(id)
        return target !== undefined && rank(target.entry.level) > own ? [target] : []
      })
      .sort((a, b) => rank(a.entry.level) - rank(b.entry.level) || byCodePoint(a.name, b.name))
    if (higher.length === 0) return []
    const imported = listed(higher.map((target) => `${target.name}, in ${target.entry.level}`))
    return [{ kind: 'layer' as const, components: [component.name], text: `${component.name}, in ${component.entry.level}, imports ${imported}: a higher layer.` }]
  })

  const alike = new Map<string, string[]>()
  for (const component of components) {
    if (component.look === null || !component.styled) continue
    alike.set(component.look, [...(alike.get(component.look) ?? []), component.name])
  }
  const lookAlikes: Improvement[] = [...alike.values()].filter((names) => names.length > 1).map((names) => ({ kind: 'look-alike' as const, components: names, text: `${listed(names)} draw the same tree: likely duplicates.` }))

  // Used: a route page, a component a file that is no component imports, and what a used one imports.
  const used = new Set(components.filter((component) => isRoute(component.entry) || component.entry.usedBy.some((use) => use.componentIds.length === 0)).map((component) => component.entry.id))
  for (let grew = true; grew; ) {
    grew = false
    for (const component of components) {
      if (used.has(component.entry.id) || !component.entry.usedBy.some((use) => use.componentIds.some((id) => used.has(id)))) continue
      used.add(component.entry.id)
      grew = true
    }
  }
  const unused: Improvement[] = components
    .filter((component) => !used.has(component.entry.id))
    .map((component) => {
      const importers = [...new Set(component.entry.usedBy.flatMap((use) => use.componentIds))].map((id) => byId.get(id)?.name ?? id).sort(byCodePoint)
      const text =
        importers.length === 0
          ? `nothing imports ${component.name}, stories and tests aside; ${NOT_A_USE}`
          : `only components nothing uses import ${component.name} (${listed(importers)}), stories and tests aside; ${NOT_A_USE}`
      return { kind: 'unused' as const, components: [component.name], text }
    })

  return [...layers, ...lookAlikes, ...unused]
}

/** A README's "Code improvements" section for `improvements`; no lines when there are none. */
export function improvementsSection(improvements: readonly Improvement[]): string[] {
  if (improvements.length === 0) return []
  return ['', '## Code improvements', '', IMPROVEMENTS_NOTE, '', ...improvements.map((improvement) => `- **${IMPROVEMENT_LABEL[improvement.kind]}:** ${improvement.text}`)]
}
