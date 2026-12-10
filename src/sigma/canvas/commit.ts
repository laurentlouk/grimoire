// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the app's canvas committed in the hub, one local commit (spec D6)
// ════════════════════════════════════════════════════════════════════════════
//
//  After `land`'s "commit the canvas?" (canvas/pr.ts) or a `sigma baseline --refresh` (gate/refresh.ts),
//  the app's design files are written in the hub's working tree. This makes the one commit:
//  1. A hub that is in no git repository is written and not committed, saying so.
//  2. Only the design folders of the apps the run drew are staged (`git add -A -- <folder>`), never
//     the hub whole. A hub with other staged changes is refused: they are the owner's, and are never
//     swept into a generated commit.
//  3. Nothing staged under those folders: no commit. Else one commit, named after the apps whose
//     folders changed, each with its app commit, and the branch it was drawn from:
//     `sigma: canvas of <app> at <sha7>, … (<branch>)`.
//  Pushing is the owner's: nothing here pushes.

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { someFiles } from '../reach.ts'

/** The commit made: its sha, message and files (from the hub repo's top). Or why none was: refused (other staged changes), or the hub is in no git repository. */
export type HubCommit = { committed: string; message: string; files: string[] } | { refused: string } | { uncommitted: string }

/** An app whose design folder a run drew: its name, its folder (absolute), and the app commit it was drawn from. */
export type DrawnApp = { name: string; dir: string; commit: string }

/** Runs git in `cwd`: its output, trimmed. */
const hubGit = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** The top of the git repository `dir` is in; null when it is in none. */
function hubTopOf(dir: string): string | null {
  try {
    return hubGit(dir, ['rev-parse', '--show-toplevel'])
  } catch {
    return null
  }
}

/** A folder's path from its repository's top, without a trailing `/`. */
const prefixOf = (dir: string): string => hubGit(dir, ['rev-parse', '--show-prefix']).replace(/\/+$/, '')

/** The paths of a `-z` listing. */
const pathsOf = (text: string): string[] => text.split('\0').filter((file) => file !== '')

/** The design folders of `apps` as pathspecs from the top: those that exist. */
const pathspecsOf = (apps: readonly DrawnApp[]): { app: DrawnApp; spec: string }[] => apps.filter((app) => existsSync(app.dir)).map((app) => ({ app, spec: prefixOf(app.dir) }))

/** Why the hub's design folders cannot be committed: other staged changes. Null when they can, or when the hub is in no git repository. */
export function canvasCommitBlock(hub: string, apps: readonly DrawnApp[]): string | null {
  const top = hubTopOf(hub)
  if (top === null) return null
  const specs = pathspecsOf(apps).map((entry) => entry.spec)
  const other = pathsOf(hubGit(top, ['diff', '--cached', '--name-only', '-z'])).filter((file) => !specs.some((spec) => file === spec || file.startsWith(`${spec}/`)))
  return other.length === 0 ? null : `the hub has other staged changes (${someFiles(other)}): commit or unstage them, then run again`
}

/**
 * Commits the design folders of `apps` in the hub, once, naming `branch`. `changed`: whether the run
 * wrote or removed a file, which is what a hub in no git repository can say. Null when nothing changed.
 */
export function commitCanvas(hub: string, apps: readonly DrawnApp[], branch: string, changed: boolean): HubCommit | null {
  const top = hubTopOf(hub)
  if (top === null) return changed ? { uncommitted: `${hub} is not in a git repository: the canvas is written, not committed` } : null
  const block = canvasCommitBlock(hub, apps)
  if (block !== null) return { refused: `${block}: the canvas is written, not committed` }
  const specs = pathspecsOf(apps)
  if (specs.length === 0) return null
  try {
    hubGit(top, ['add', '-A', '--', ...specs.map((entry) => entry.spec)])
    const files = pathsOf(hubGit(top, ['diff', '--cached', '--name-only', '-z', '--', ...specs.map((entry) => entry.spec)]))
    if (files.length === 0) return null
    const named = specs.filter(({ spec }) => files.some((file) => file.startsWith(`${spec}/`))).map(({ app }) => `${app.name} at ${app.commit.slice(0, 7)}`)
    const message = `sigma: canvas of ${named.join(', ')} (${branch})`
    hubGit(top, ['commit', '-q', '-m', message])
    return { committed: hubGit(top, ['rev-parse', 'HEAD']), message, files }
  } catch (error) {
    // An ignored design folder, a hook or a signing key that refuses: git's own words, and nothing swept in.
    const said = error instanceof Error && 'stderr' in error ? String((error as { stderr: unknown }).stderr).trim() : String(error)
    return { refused: `git could not commit the canvas (${said || 'no message'}): the canvas is written, not committed` }
  }
}
