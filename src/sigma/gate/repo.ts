// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · an app's repo, as the gate and the baseline read it from git
// ════════════════════════════════════════════════════════════════════════════

import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export type RepoState = {
  /** The repo's top folder, absolute. */
  top: string
  /** The app's folder in the repo, `/`-ended (`apps/web/`), or empty at its top. */
  prefix: string
  /** The checked-out branch; null when HEAD is detached. */
  branch: string | null
  commit: string
  /** The committed tree's hash: what a stamp certifies. */
  tree: string
  /** `git status --porcelain` lines: uncommitted changes, untracked files included. */
  dirty: string[]
}

const gitIn = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** The repo the folder `dir` is in; throws, naming it, when it is in none. */
export function repoState(dir: string): RepoState {
  let top: string
  try {
    top = gitIn(dir, ['rev-parse', '--show-toplevel']).trim()
  } catch {
    throw new Error(`${dir} is not in a git repository`)
  }
  const branch = gitIn(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  return {
    top,
    prefix: gitIn(dir, ['rev-parse', '--show-prefix']).trim(),
    branch: branch === 'HEAD' ? null : branch,
    commit: gitIn(dir, ['rev-parse', 'HEAD']).trim(),
    tree: gitIn(dir, ['rev-parse', 'HEAD^{tree}']).trim(),
    dirty: gitIn(dir, ['status', '--porcelain']).split('\n').filter((line) => line !== ''),
  }
}

/** The commit `ref` names in the repo at `dir`; null when it names none. */
export function commitOf(dir: string, ref: string): string | null {
  try {
    return gitIn(dir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).trim() || null
  } catch {
    return null
  }
}

/** Where HEAD left `ref` (`git merge-base HEAD <ref>`); null when there is no such ref or no common commit. */
export function mergeBase(dir: string, ref: string): string | null {
  try {
    return gitIn(dir, ['merge-base', 'HEAD', ref]).trim() || null
  } catch {
    return null
  }
}

/** How each file of the app at `dir` changed since `since` (A, M, D, R…, from `--name-status`), relative to the app; null when git cannot compare. */
export function changesSince(dir: string, since: string): { status: string; file: string }[] | null {
  try {
    return gitIn(dir, ['diff', '--name-status', '--relative', since, '--', '.'])
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [status = '', ...files] = line.split('\t')
        return { status: status.charAt(0), file: files[files.length - 1] ?? '' }
      })
  } catch {
    return null
  }
}

/** Keeps `file` (relative to the repo's top) out of git through the repo's own `info/exclude`, unless git already ignores it. */
export function excludeLocally(top: string, file: string): void {
  try {
    gitIn(top, ['check-ignore', '-q', file])
    return
  } catch {
    // Not ignored yet.
  }
  const exclude = path.resolve(top, gitIn(top, ['rev-parse', '--git-path', 'info/exclude']).trim())
  mkdirSync(path.dirname(exclude), { recursive: true })
  const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  appendFileSync(exclude, `${current === '' || current.endsWith('\n') ? '' : '\n'}# sigma gate's stamp\n/${file}\n`)
}
