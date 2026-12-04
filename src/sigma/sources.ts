// ════════════════════════════════════════════════════════════════════════════
//  sigma · where a component is declared: the `file:line` a reference resolves an owner to
// ════════════════════════════════════════════════════════════════════════════
//
//  The element tree names each element's owner components by name. A name is found in the app's
//  own source by the line that declares it (`function Name`, `const Name =`, `class Name`), read
//  as text, so it needs no compiler and follows the code as it is now. A name nobody in the app
//  declares (a library's `View`, an anonymous `Animated(Anonymous)`) resolves to null.

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export type SourceLocation = { file: string; line: number }

/** Never read, at any depth. */
const NEVER = new Set(['node_modules', '.git', '.next', '.expo', '.turbo', '.vercel', 'dist', 'build', 'coverage', 'Pods', '.worktrees', '.grimoire'])
/** Native projects, at the app root. */
const NATIVE_PROJECTS = new Set(['ios', 'android'])
const SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/
const DECLARATION = /\b(?:function\*?\s+|class\s+|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/g

const isSecondary = (file: string): boolean => /\.(stories|test|spec)\.[cm]?[jt]sx?$/.test(file) || /(^|\/)__[a-z-]+__\//.test(file) || /(^|\/)\.storybook\//.test(file)

/** Every source file of the app, `/`-separated and relative to `root`. */
function sourceFiles(root: string, skipAtRoot: ReadonlySet<string>): string[] {
  const found: string[] = []
  const visit = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(path.join(root, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const rel = dir === '' ? entry.name : `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        const atRoot = dir === ''
        if (NEVER.has(entry.name) || (atRoot && (NATIVE_PROJECTS.has(entry.name) || skipAtRoot.has(entry.name)))) continue
        visit(rel)
      } else if (SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts')) found.push(rel)
    }
  }
  visit('')
  return found.sort()
}

/**
 * Where each name is declared in the app at `root`. When several files declare it: the one
 * `prefer` names for it (the catalog's file), then app code before stories and tests, then the
 * shorter path, then the first by name.
 */
export function findDeclarations(root: string, names: Iterable<string>, options: { prefer?: ReadonlyMap<string, string>; skipAtRoot?: readonly string[] } = {}): Map<string, SourceLocation | null> {
  const wanted = new Set([...names])
  const result = new Map<string, SourceLocation | null>([...wanted].map((name) => [name, null]))
  const searched = new Set([...wanted].filter((name) => IDENTIFIER.test(name)))
  if (searched.size === 0) return result
  const candidates = new Map<string, SourceLocation[]>()
  for (const file of sourceFiles(root, new Set(options.skipAtRoot ?? []))) {
    let text: string
    try {
      text = readFileSync(path.join(root, file), 'utf8')
    } catch {
      continue
    }
    const lines = text.split('\n')
    lines.forEach((line, index) => {
      for (const match of line.matchAll(DECLARATION)) {
        const name = match[1] ?? ''
        if (!searched.has(name)) continue
        const list = candidates.get(name) ?? []
        if (!list.some((found) => found.file === file)) list.push({ file, line: index + 1 })
        candidates.set(name, list)
      }
    })
  }
  const prefer = options.prefer ?? new Map<string, string>()
  for (const [name, list] of candidates) {
    const rank = (found: SourceLocation): [number, number, number] => [found.file === prefer.get(name) ? 0 : 1, isSecondary(found.file) ? 1 : 0, found.file.split('/').length]
    const best = [...list].sort((a, b) => {
      const [ra, rb] = [rank(a), rank(b)]
      for (let at = 0; at < ra.length; at++) if ((ra[at] ?? 0) !== (rb[at] ?? 0)) return (ra[at] ?? 0) - (rb[at] ?? 0)
      return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
    })[0]
    result.set(name, best ?? null)
  }
  return result
}
