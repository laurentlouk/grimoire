// ════════════════════════════════════════════════════════════════════════════
//  sigma · the code a capture was made from
// ════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto'
import type { RunFn } from './types.ts'

export type GitInfo = {
  commit: string
  /** The committed tree's hash (what the stamp gates certify). */
  treeHash: string
  dirty: boolean
  /**
   * Identifies the code a capture was made from, uncommitted changes included. Left out: the
   * quarantine file. It says which stories to skip, never what a captured story looks like, so
   * changing it must not invalidate captures.
   */
  versionKey: string
}

const sha16 = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16)

/**
 * The repository `run` runs git in. `excluded` is the quarantine file, relative to that
 * directory (git's pathspecs are), or null when it lives outside the repository.
 */
export const readGitInfo = async (run: RunFn, excluded: string | null): Promise<GitInfo> => {
  const git = async (...args: string[]): Promise<string> => (await run('git', args)).toString()
  const commit = (await git('rev-parse', 'HEAD')).trim()
  const treeHash = (await git('rev-parse', 'HEAD^{tree}')).trim()
  const dirty = (await git('status', '--porcelain')).trim() !== ''

  const files = (await git('ls-tree', '-r', 'HEAD')).split('\n').filter((line) => line !== '' && (excluded === null || !line.endsWith(`\t${excluded}`)))
  const base = sha16(`${files.join('\n')}\n`)

  const except = excluded === null ? ['--', '.'] : ['--', '.', `:!${excluded}`]
  const status = await git('status', '--porcelain', ...except)
  if (status.trim() === '') return { commit, treeHash, dirty, versionKey: base }
  const diff = await git('diff', 'HEAD', ...except)
  // `git diff` leaves untracked files out, and the status only names them: hash their contents
  // too, so editing a new story changes the version.
  const untracked = (await git('ls-files', '--others', '--exclude-standard', '-z', ...except)).split('\0').filter((file) => file !== '')
  const contents =
    untracked.length === 0
      ? ''
      : `\n${(await git('hash-object', '--', ...untracked))
          .trim()
          .split('\n')
          .map((hash, index) => `${untracked[index]} ${hash.trim()}`)
          .join('\n')}`
  return { commit, treeHash, dirty, versionKey: `${base}+${sha16(`${status}\n${diff}${contents}`)}` }
}
