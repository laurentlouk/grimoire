// grimoire · the project's roots, for the pick hooks: the session's folder (the payload's cwd),
// CLAUDE_PROJECT_DIR, and every git worktree of their repositories. The guard protects
// docs/prototypes/*/pick.json in these only (guard.mjs), so the pick gate (pick-gate.mjs) reads a
// pick, and the pick record (pick-record.mjs) writes one, only inside them. Paths compare by their
// real path, case folded on macOS and Windows.
import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'

const FOLD = process.platform === 'darwin' || process.platform === 'win32'
const key = (p) => (FOLD ? p.toLowerCase() : p)

/** The real path of `p`, through its nearest existing ancestor when it does not exist yet. */
function real(p) {
  let d = path.resolve(p)
  const rest = []
  while (!existsSync(d)) {
    const up = path.dirname(d)
    if (up === d) return path.resolve(p)
    rest.unshift(path.basename(d))
    d = up
  }
  try { return path.join(realpathSync(d), ...rest) } catch { return path.resolve(p) }
}

function worktrees(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'worktree', 'list', '--porcelain'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
    return out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length))
  } catch { return [] }
}

/** The project's roots, as real paths: cwd, CLAUDE_PROJECT_DIR, and the git worktrees of their repositories. */
export function projectRoots(cwd, env = process.env) {
  const bases = [cwd, env.CLAUDE_PROJECT_DIR].filter((d) => typeof d === 'string' && path.isAbsolute(d))
  const out = []
  for (const base of bases) {
    for (const d of [base, ...worktrees(base)]) {
      const r = real(d)
      if (!out.some((o) => key(o) === key(r))) out.push(r)
    }
  }
  return out
}

/** Whether `p` is one of the roots or sits inside one, by its real path. */
export function withinRoots(p, roots) {
  const r = key(real(p))
  return roots.some((root) => { const k = key(root); return r === k || r.startsWith(k.endsWith(path.sep) ? k : k + path.sep) })
}
