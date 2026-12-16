// ═════════════════════════════════════════════════════════════════
//  sigma · canvas · insets: the rows of a capture the device draws, not the app
// ═════════════════════════════════════════════════════════════════
//
//  A phone's capture holds the status bar and the home indicator. A comparison leaves them out: the
//  brief of a frame (brief.ts), and a design's artboard beside what was built (src/design/match.ts).

import type { CollectedTree, TreeNode } from '../types.ts'

/** The rows and columns the compare leaves out, in points: the status bar and the home indicator. */
export type LeftOut = { top: number; right: number; bottom: number; left: number; from: 'safe area view' | 'given' }

/** Every node of a tree. */
const insetNodes = (node: TreeNode): TreeNode[] => [node, ...node.children.flatMap(insetNodes)]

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
  for (const node of insetNodes(tree.root)) {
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
