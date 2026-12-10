// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the code-improvement report: what the Design System flags
// ════════════════════════════════════════════════════════════════════════════
//
//  From what the catalog knows of each component (its level, what its file imports, who imports it)
//  and what the canvas draws for it, three kinds of flag (spec D9):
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
import type { FrameItem, PlacedNode } from './nodes.ts'
import { OUTER_PROPERTIES } from './style.ts'

export type ImprovementKind = 'layer' | 'look-alike' | 'unused'

/** One flag: its kind, the design names of the components it is on, and what it says. */
export type Improvement = { kind: ImprovementKind; components: string[]; text: string }

/**
 * What the report reads of a component: its design name, its catalog entry, the boxes it draws with
 * no frame, and what its reference story renders (`renderedLookOf`), null when no story draws it.
 */
export type ImprovementInput = { name: string; entry: ComponentEntry; frame: FrameItem[] | null; look: string | null }

/** How a flag is labelled in a README. */
export const IMPROVEMENT_LABEL: Record<ImprovementKind, string> = { layer: 'Layer', 'look-alike': 'Look-alike', unused: 'Unused' }

/** What every Unused flag ends with: what is not an import. */
const NOT_A_USE = 'a component only stories, config or native code reach counts as unused.'

/** What every report section says first. */
export const IMPROVEMENTS_NOTE = "Sigma flags what the code's arrangement could improve. It changes no code: each fix is the owner's choice."

/** The level the web catalog gives a route's page: the framework loads it, nothing imports it. */
const ROUTE_PAGE_LEVEL = 'routes'

/** The layout every box of a frame gets (canvas/nodes.ts): a box with only these is a bare wrapper. */
const LAYOUT_DEFAULTS: Record<string, string> = { display: 'flex', flexDirection: 'column', boxSizing: 'border-box', position: 'relative', flexGrow: '1', flexShrink: '0' }

/** True when a frame holds a box of the component's own with a style beyond the layout every box gets. */
const stylesABox = (frame: readonly FrameItem[]): boolean =>
  frame.some((item) => typeof item !== 'number' && (Object.entries(item.s).some(([key, value]) => LAYOUT_DEFAULTS[key] !== value) || item.a !== undefined || stylesABox(item.c ?? [])))

/**
 * What a placed node renders, its words and references aside: its styles, hosts, images and the
 * components it starts. At the instance's root (`root`), what places it in the story is aside too,
 * except a native host's size, which is what it draws (markup.ts keeps it too).
 */
const shapeOf = (node: PlacedNode, startsAfter: number, designName: (id: string) => string, root = false): unknown => ({
  css: root ? node.css.filter(([property]) => !OUTER_PROPERTIES.has(property) || (node.native !== undefined && (property === 'width' || property === 'height'))) : node.css,
  instances: (node.instances ?? []).slice(startsAfter).map(designName),
  text: node.text !== undefined,
  native: node.native ?? null,
  asset: node.asset?.src ?? null,
  images: (node.images ?? []).map((image) => image.src),
  children: (node.children ?? []).map((child) => shapeOf(child, 0, designName)),
})

/**
 * What one instance of a component renders, as a key two look-alikes share: the instance's whole tree
 * (`at`: where the component starts in its node's `instances`; the components started inside it on the
 * same node count, the ones around it do not).
 */
export const renderedLookOf = (instance: { node: PlacedNode; at: number }, designName: (id: string) => string): string => canonicalJson(shapeOf(instance.node, instance.at + 1, designName, true))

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
    if (component.look === null || component.frame === null || !stylesABox(component.frame)) continue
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
