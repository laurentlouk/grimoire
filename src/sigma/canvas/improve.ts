// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the code-improvement report: what the Design System flags
// ════════════════════════════════════════════════════════════════════════════
//
//  From what the catalog knows of each component (its level, what its file imports, who imports it)
//  and the boxes the canvas draws for it, three kinds of flag (spec D9):
//    layer        its file imports a component of a higher level (an atom using a molecule), in the
//                 order the config names the levels. `other`, and a level the config does not name,
//                 have no rank: they are never flagged, nor a reason to flag
//    look-alike   components that draw the same boxes (their frame, compared whole): likely
//                 duplicates. One flag names them all. A component that draws no box of its own
//                 (only its children, or no captured story) is compared with nothing
//    unused       no file imports it, stories and tests aside (the catalog's `usedBy`)
//  Each flag is written on the README of each component it names and listed in the system's
//  (system.ts). A report only: Sigma changes no code, and each fix is a change the owner chooses.

import type { ComponentEntry } from '../catalog/types.ts'
import { canonicalJson } from '../data/keys.ts'
import { byCodePoint } from '../types.ts'
import type { FrameItem } from './nodes.ts'

export type ImprovementKind = 'layer' | 'look-alike' | 'unused'

/** One flag: its kind, the design names of the components it is on, and what it says. */
export type Improvement = { kind: ImprovementKind; components: string[]; text: string }

/** What the report reads of a component: its design name, its catalog entry, the boxes it draws with no frame. */
export type ImprovementInput = { name: string; entry: ComponentEntry; frame: FrameItem[] | null }

/** How a flag is labelled in a README. */
export const IMPROVEMENT_LABEL: Record<ImprovementKind, string> = { layer: 'Layer', 'look-alike': 'Look-alike', unused: 'Unused' }

/** What every report section says first. */
export const IMPROVEMENTS_NOTE = "Sigma flags what the code's arrangement could improve. It changes no code: each fix is the owner's choice."

/** True when a frame holds a box of the component's own, not only places for its children. */
const drawsABox = (frame: readonly FrameItem[]): boolean => frame.some((item) => typeof item !== 'number')

/** `A`, `A and B`, `A, B and C`. */
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`)

/** The report's flags: layer breaks, then look-alikes, then unused components, each kind in the components' order. */
export function codeImprovements(components: readonly ImprovementInput[], levels: readonly string[]): Improvement[] {
  const byId = new Map(components.map((component) => [component.entry.id, component]))
  const rank = (level: string): number => levels.indexOf(level)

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
    if (component.frame === null || !drawsABox(component.frame)) continue
    const key = canonicalJson(component.frame)
    alike.set(key, [...(alike.get(key) ?? []), component.name])
  }
  const lookAlikes: Improvement[] = [...alike.values()].filter((names) => names.length > 1).map((names) => ({ kind: 'look-alike' as const, components: names, text: `${listed(names)} draw the same boxes: likely duplicates.` }))

  const unused: Improvement[] = components.filter((component) => component.entry.usedBy.length === 0).map((component) => ({ kind: 'unused' as const, components: [component.name], text: `no file imports ${component.name}, stories and tests aside.` }))

  return [...layers, ...lookAlikes, ...unused]
}

/** A README's "Code improvements" section for `improvements`; no lines when there are none. */
export function improvementsSection(improvements: readonly Improvement[]): string[] {
  if (improvements.length === 0) return []
  return ['', '## Code improvements', '', IMPROVEMENTS_NOTE, '', ...improvements.map((improvement) => `- **${IMPROVEMENT_LABEL[improvement.kind]}:** ${improvement.text}`)]
}
