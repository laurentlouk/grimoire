// grimoire · the project's roots, one rule for the guard's pick rule (guard.mjs), the pick gate
// (pick-gate.mjs) and the pick record (pick-record.mjs). The base is CLAUDE_PROJECT_DIR when it is
// absolute, else the payload's cwd; the roots are that base and the git worktrees of its own
// repository. The guard protects <root>/docs/prototypes/<id>/pick.json in these roots, so the gate
// trusts, and the record writes, a pick only in such a folder. Paths compare as given and by their
// real path, case folded on macOS and Windows.
import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'

const FOLD = process.platform === 'darwin' || process.platform === 'win32'
const key = (p) => (FOLD ? p.toLowerCase() : p)
/** A prototype's id: one folder name, as the prototype skill makes it. Never `.` or `..`. */
export const PROTOTYPE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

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

/** The base: CLAUDE_PROJECT_DIR when absolute, else cwd when absolute, else the process's folder. */
export function pickBase(cwd, env = process.env) {
  const dir = env.CLAUDE_PROJECT_DIR
  if (typeof dir === 'string' && path.isAbsolute(dir)) return dir
  return typeof cwd === 'string' && path.isAbsolute(cwd) ? cwd : process.cwd()
}

/** The project's roots: the base and its repository's git worktrees, each as given and as its real path. */
export function projectRoots(cwd, env = process.env) {
  const base = pickBase(cwd, env)
  const out = []
  for (const d of [base, ...worktrees(base)]) {
    for (const p of [path.resolve(d), real(d)]) if (!out.some((o) => key(o) === key(p))) out.push(p)
  }
  return out
}

const relTo = (p, root) => {
  const c = key(p), r = key(root)
  if (c === r) return ''
  const pre = r.endsWith(path.sep) ? r : r + path.sep
  return c.startsWith(pre) ? c.slice(pre.length).split(path.sep).join('/') : null
}

/** Every reading of `p` (as given, and its real path) relative to a root that holds it, '/'-separated, folded. */
export function relsIn(p, roots) {
  const out = new Set()
  for (const c of new Set([path.resolve(p), real(p)])) for (const root of roots) { const rel = relTo(c, root); if (rel !== null) out.add(rel) }
  return [...out]
}

/** Whether `p`, by its real path, is one of the roots or sits inside one. */
export function withinRoots(p, roots) {
  const r = real(p)
  return roots.some((root) => relTo(r, root) !== null)
}

/** Whether `dir`, by its real path, is exactly <root>/docs/prototypes/<id>: the folder whose pick.json the guard protects. */
export function isPickFolder(dir, id, roots) {
  if (!PROTOTYPE_ID.test(id)) return false
  const r = real(dir), want = key(`docs/prototypes/${id}`)
  return roots.some((root) => relTo(r, root) === want)
}
