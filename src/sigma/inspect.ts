import { elementPaths } from './refs.ts'
import type { Box, CollectedTree, TreeNode } from './types.ts'

type Sides = {
  top: number | null
  right: number | null
  bottom: number | null
  left: number | null
}

/** One element as the inspect panel shows it. Elements without a box are left out. */
export type FlatNode = {
  id: number
  parent: number | null
  label: string
  /** The element path of its reference (refs.ts): what "copy for Claude" copies. */
  path: string
  type: string
  /** Window points. */
  box: Box
  /** Screenshot pixels: points times the device density, rounded. */
  pixels: { left: number; top: number; width: number; height: number }
  testID: string | null
  className: string | null
  owners: string[]
  text: string | null
  spacing: { padding: Sides; margin: Sides }
  colors: {
    background: string | null
    text: string | null
    border: string | null
  }
  font: {
    family: string | null
    size: number | null
    weight: string | null
    lineHeight: number | null
    letterSpacing: number | null
  }
  borderWidth: number | null
  borderRadius: number | null
  /** The flattened style exactly as collected. */
  style: Record<string, unknown>
}

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null)

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/**
 * One side of a box-model shorthand family: the most specific key wins
 * (`paddingLeft`, then `paddingHorizontal`, then `padding`).
 */
const side = (style: Record<string, unknown>, family: 'padding' | 'margin', edge: 'Top' | 'Right' | 'Bottom' | 'Left'): number | null => {
  const axis = edge === 'Top' || edge === 'Bottom' ? 'Vertical' : 'Horizontal'
  return num(style[`${family}${edge}`]) ?? num(style[`${family}${axis}`]) ?? num(style[family])
}

const sides = (style: Record<string, unknown>, family: 'padding' | 'margin'): Sides => ({
  top: side(style, family, 'Top'),
  right: side(style, family, 'Right'),
  bottom: side(style, family, 'Bottom'),
  left: side(style, family, 'Left'),
})

/** Every element that has a box, parents before children, with a number each. */
export const flattenTree = (tree: CollectedTree): FlatNode[] => {
  const scale = tree.window.scale
  const paths = elementPaths(tree)
  const out: FlatNode[] = []

  const visit = (node: TreeNode, parent: number | null) => {
    let id = parent
    if (node.box) {
      id = out.length
      const { x, y, width, height } = node.box
      const { style } = node
      out.push({
        id,
        parent,
        label: node.testID ?? node.text ?? node.type,
        path: paths.get(node) ?? '',
        type: node.type,
        box: node.box,
        pixels: {
          left: Math.round(x * scale),
          top: Math.round(y * scale),
          width: Math.round(width * scale),
          height: Math.round(height * scale),
        },
        testID: node.testID,
        className: node.className,
        owners: node.owners,
        text: node.text,
        spacing: {
          padding: sides(style, 'padding'),
          margin: sides(style, 'margin'),
        },
        colors: {
          background: str(style.backgroundColor),
          text: str(style.color),
          border: str(style.borderColor),
        },
        font: {
          family: str(style.fontFamily),
          size: num(style.fontSize),
          weight: str(style.fontWeight),
          lineHeight: num(style.lineHeight),
          letterSpacing: num(style.letterSpacing),
        },
        borderWidth: num(style.borderWidth),
        borderRadius: num(style.borderRadius),
        style,
      })
    }
    node.children.forEach((child) => visit(child, id))
  }
  visit(tree.root, null)
  return out
}
