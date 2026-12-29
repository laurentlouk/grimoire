// grimoire · can this machine do a run's work? A locked signing key, an unreachable remote or a tool that
// is not there stalls every conversation in turn, at night with nobody to unlock it. These are the build
// loop's own checks (workflows/README.md, "Environment checks"), for a run that conversations build:
//
//   commit:<repo>   a signed, empty commit in a scratch worktree, thrown away
//   remote:<repo>   origin answers
//   push:<repo>     origin takes a push (a dry run: it sends nothing)
//   gh              the forge's CLI is signed in
//   <name>          each of the config's environmentChecks whose `when` has this moment
//   hook            the config's requireHook
//
// They run at once, each under its own limit. One that fails is run once more: a blip is no failure.
// Used by scripts/conduct.mjs (`check`, and `init`). Plain Node, no dependencies.
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

const LIMIT = 30 // seconds, as the loop's
const MAX = 85
const BUILT_IN = /^(commit:|remote:|push:|shell:|power$|gh$|hook$)/

/** Runs a command, its whole process group killed at the limit. → { code (142: timed out), out } */
export function run(cmd, args, seconds, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } })
    let out = '', late = false
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out = (out + d).slice(-2000) })
    const timer = setTimeout(() => { late = true; try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } }, seconds * 1000)
    const end = (code) => { clearTimeout(timer); resolve({ code: late ? 142 : code, out: out.trim() }) }
    child.on('error', (e) => { out = e.message; end(127) })
    child.on('close', (code) => end(code ?? 1))
  })
}

async function signedCommit(repo, seconds) {
  const dir = mkdtempSync(path.join(tmpdir(), 'grimoire-env-')), tree = path.join(dir, 'wt')
  const git = (...a) => run('git', ['-C', repo, ...a], seconds)
  try {
    const made = await git('worktree', 'add', '--detach', '--no-checkout', '-q', tree, 'HEAD')
    return made.code ? made : await run('git', ['-C', tree, '-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '-q', '-m', 'grimoire-env-probe'], seconds)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    await git('worktree', 'prune') // its folder is gone: git forgets it
  }
}

/** The checks for these repositories ({name, path}) at this moment ('start' or 'stall'): [{ name, fix, go }]. */
export function checksFor(repos, config, when) {
  const out = []
  if (config.builtinEnvChecks !== false) {
    for (const r of repos) {
      out.push({ name: `commit:${r.name}`, fix: 'unlock or approve the commit-signing agent, and keep it unlocked', go: () => signedCommit(r.path, LIMIT) })
      out.push({ name: `remote:${r.name}`, fix: 'check the network, and the SSH agent or the credential helper', go: () => run('git', ['-C', r.path, 'ls-remote', 'origin', 'HEAD'], LIMIT) })
      out.push({ name: `push:${r.name}`, fix: 'give this machine\'s account the right to push there', go: () => run('git', ['-C', r.path, '-c', 'core.hooksPath=/dev/null', 'push', '--dry-run', '--no-verify', '--porcelain', 'origin', 'HEAD:refs/heads/grimoire-env-probe'], LIMIT) })
    }
    if (repos.length) out.push({ name: 'gh', fix: 'sign in with gh auth login', go: () => run(process.env.GRIMOIRE_GH || 'gh', ['auth', 'status'], LIMIT) })
  }
  const hook = config.requireHook
  if (when === 'start' && hook && typeof hook.check === 'string') out.push({ name: 'hook', fix: hook.fix || `install ${hook.name || 'the hook the config requires'}`, go: () => run('sh', ['-c', hook.check], LIMIT) })
  for (const c of Array.isArray(config.environmentChecks) ? config.environmentChecks : []) {
    if (!c || typeof c.name !== 'string' || typeof c.run !== 'string' || BUILT_IN.test(c.name)) continue
    if (!(Array.isArray(c.when) ? c.when : ['start', 'stall']).includes(when)) continue
    const seconds = Number.isFinite(c.timeoutSec) && c.timeoutSec > 0 ? Math.min(c.timeoutSec, MAX) : LIMIT
    out.push({ name: c.name, fix: typeof c.fix === 'string' ? c.fix : 'see environmentChecks in grimoire.config.json', go: () => run('sh', ['-c', c.run], seconds) })
  }
  return out
}

/** Runs them all, a failed one once more. → [{ name, ok, transient, code, out, fix }] */
export async function runChecks(checks) {
  return Promise.all(checks.map(async ({ name, fix, go }) => {
    const first = await go()
    const last = first.code === 0 ? first : await go()
    return { name, fix, ok: last.code === 0, transient: first.code !== 0 && last.code === 0, code: last.code, out: last.out }
  }))
}
export const checkLine = (r) => (r.ok ? `ok      ${r.name}${r.transient ? ' (on the second try)' : ''}`
  : `FAILED  ${r.name}: ${r.code === 142 ? 'it did not answer in time' : r.out.split('\n').filter(Boolean).at(-1) || `exit ${r.code}`}. To fix: ${r.fix}`)

/** On battery, a laptop may sleep in the middle of a run. macOS only; said, never a failure. */
export async function battery() {
  const r = await run('pmset', ['-g', 'batt'], 5)
  return r.code === 0 && /Battery Power/.test(r.out)
}
