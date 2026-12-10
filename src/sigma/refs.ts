// ════════════════════════════════════════════════════════════════════════════
//  sigma · element references: what each element of the app's canvas carries
// ════════════════════════════════════════════════════════════════════════════
//
//  A reference names one element of one captured state. `sigma init` gives it to the model that draws
//  each frame, in the screens canvas and the Design System's previews (canvas/brief.ts), which writes
//  it on the element it draws (`data-sigma-ref`); the inspect view of the board shows it, and
//  `sigma_resolve` turns it into file:line (mcp/tools.ts):
//
//      sigma://<app>/<platform>/<state id>#<element path>
//
//  - app: the app's name in the hub's `sigma` block; platform: ios, android or web; state id: the
//    story or page id of the manifest. App and state are percent-encoded (encodeURIComponent).
//  - The element path walks the element tree from an anchor down, one segment per element:
//    - It starts at the element's nearest ancestor (or itself) whose testID is unique in the tree,
//      written `@<testID>`; with none, at the root's first child level.
//    - A segment is the element's host type, `RCTView`, `div`. Where the element's innermost owner
//      component differs from its parent's (a component boundary), the owner comes first:
//      `Card:RCTView`.
//    - Among siblings with the same segment, the n-th (from 0) is written `[n]`; the first has none.
//    - Every name is percent-encoded, so `/`, `[`, `#`, `@`, `:` and spaces never clash.
//  The path is computed from the tree alone, so a recapture of unchanged code gives every element
//  the same path, and a change elsewhere in the screen moves no testID-anchored path.

import type { Platform, CollectedTree, TreeNode } from './types.ts'

export type ElementRef = { app: string; platform: Platform; state: string; path: string }

const enc = (text: string): string => encodeURIComponent(text)
/** Decoded, or null for a malformed escape (`%zz`). */
const dec = (text: string): string | null => {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

const innermost = (node: TreeNode): string | null => node.owners[node.owners.length - 1] ?? null

/** An element's own segment name, before its index: `Owner:type` at a component boundary, else `type`. */
const segmentName = (node: TreeNode, parent: TreeNode | null): string => {
  const owner = innermost(node)
  const parentOwner = parent === null ? null : innermost(parent)
  return owner !== null && owner !== parentOwner ? `${enc(owner)}:${enc(node.type)}` : enc(node.type)
}

/** The testIDs that name exactly one element of the tree. */
const uniqueTestIds = (root: TreeNode): Set<string> => {
  const counts = new Map<string, number>()
  const visit = (node: TreeNode): void => {
    if (node.testID !== null) counts.set(node.testID, (counts.get(node.testID) ?? 0) + 1)
    node.children.forEach(visit)
  }
  visit(root)
  return new Set([...counts].filter(([, count]) => count === 1).map(([id]) => id))
}

/** Each child's segment, with its index among the siblings of the same name. */
const childSegments = (parent: TreeNode): string[] => {
  const seen = new Map<string, number>()
  return parent.children.map((child) => {
    const name = segmentName(child, parent)
    const index = seen.get(name) ?? 0
    seen.set(name, index + 1)
    return index === 0 ? name : `${name}[${index}]`
  })
}

/** The element path of every element of the tree, in tree order. */
export function elementPaths(tree: CollectedTree): Map<TreeNode, string> {
  const unique = uniqueTestIds(tree.root)
  const paths = new Map<TreeNode, string>()
  const visit = (node: TreeNode, inherited: string | null, segment: string): void => {
    const own = node.testID !== null && unique.has(node.testID) ? `@${enc(node.testID)}` : inherited === null ? segment : `${inherited}/${segment}`
    paths.set(node, own)
    const segments = childSegments(node)
    node.children.forEach((child, index) => visit(child, own, segments[index] ?? ''))
  }
  visit(tree.root, null, segmentName(tree.root, null))
  return paths
}

/** The reference of every element of the tree of `state`, in tree order. */
export function elementRefs(app: string, platform: Platform, state: string, tree: CollectedTree): Map<TreeNode, string> {
  return new Map([...elementPaths(tree)].map(([node, path]) => [node, formatRef({ app, platform, state, path })]))
}

/** The element an element path names in the tree, or null when it names none. */
export function resolveElementPath(tree: CollectedTree, elementPath: string): TreeNode | null {
  if (elementPath === '') return null
  const [first = '', ...rest] = elementPath.split('/')
  let current: TreeNode | null = null
  if (first.startsWith('@')) {
    const id = dec(first.slice(1))
    if (id === null || !uniqueTestIds(tree.root).has(id)) return null
    const find = (node: TreeNode): TreeNode | null => (node.testID === id ? node : node.children.reduce<TreeNode | null>((found, child) => found ?? find(child), null))
    current = find(tree.root)
  } else {
    current = segmentName(tree.root, null) === first ? tree.root : null
  }
  for (const segment of rest) {
    if (current === null) return null
    const segments = childSegments(current)
    const at = segments.indexOf(segment)
    current = at < 0 ? null : (current.children[at] ?? null)
  }
  return current
}

const SHAPE = 'a Sigma reference is sigma://<app>/<platform>/<state>#<element path>'

/** The reference as text. */
export const formatRef = (ref: ElementRef): string => `sigma://${enc(ref.app)}/${ref.platform}/${enc(ref.state)}#${ref.path}`

/** A reference read back from text: the first word of it, so a pasted summary after it is ignored. */
export function parseRef(text: string): ElementRef {
  const trimmed = text.trim()
  const word = trimmed.split(/\s+/)[0] ?? ''
  const fail = (reason: string): never => {
    throw new Error(`${reason}: ${trimmed}`)
  }
  if (!word.startsWith('sigma://')) fail('a Sigma reference starts with sigma://')
  const hash = word.indexOf('#')
  if (hash < 0 || hash === word.length - 1) fail('a Sigma reference names an element after #')
  const parts = word.slice('sigma://'.length, hash).split('/')
  const [app, platform, state] = parts
  if (parts.length !== 3 || !app || !platform || !state) return fail(SHAPE)
  if (platform !== 'ios' && platform !== 'android' && platform !== 'web') return fail('a Sigma reference names its platform: ios, android or web')
  const appName = dec(app)
  const stateId = dec(state)
  if (appName === null || stateId === null) return fail(SHAPE)
  return { app: appName, platform, state: stateId, path: word.slice(hash + 1) }
}
