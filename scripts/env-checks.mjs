// grimoire · can this machine do a run's work? A locked signing key, an unreachable remote or a tool that
// is not there stalls every conversation in turn, at night with nobody to unlock it. These are the build
// loop's own checks (workflows/README.md, "Environment checks"), for a run that conversations build:
//
//   clone:<repo>    the checkout is there, a repository of its own, with a commit (said only when it is not)
//   commit:<repo>   a signed, empty commit in a scratch worktree, thrown away
//   remote:<repo>   origin answers
//   push:<repo>     origin takes a push (a dry run: it sends nothing)
//   gh              the forge's CLI is signed in
//   <name>          each of the config's environmentChecks whose `when` has this moment, from the project's root
//   hook            the config's requireHook
//
// They run at once, each under its own limit, and all of them under one deadline, so the answer comes
// inside the two minutes a shell call has. One that fails is run once more when there is time: a blip is
// no failure. What a check started is stopped with it, and so is everything when this is interrupted.
// Used by scripts/conduct.mjs (`check`, `init`, `add`, `replan`). Plain Node, no dependencies.
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { constants, tmpdir } from 'node:os'
import path from 'node:path'

const LIMIT = 30 // seconds a check has, as the loop's
const MAX = 85
export const DEADLINE = 90 // and all of them together
const BUILT_IN = /^(clone:|commit:|remote:|push:|shell:|power$|gh$|hook$)/

const groups = new Set() // what runs now, by the pid of its group
const outputs = new Set() // the folders their output goes to
const scratch = new Map() // folder → the repository its worktree is registered in
const kill = (pid) => { try { process.kill(-pid, 'SIGKILL') } catch { /* gone */ } }

/**
 * Runs a command under a time limit. → { code (142: timed out), out }
 * Its output goes to a file, and its own exit ends the wait: a daemon it leaves behind holds a pipe
 * open for good, and would hold the answer with it.
 */
export function run(cmd, args, seconds, { cwd, env = {} } = {}) {
  return new Promise((resolve) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'grimoire-env-out-')), file = path.join(dir, 'out'), fd = openSync(file, 'w', 0o600)
    outputs.add(dir)
    const child = spawn(cmd, args, { cwd, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', ...env } })
    closeSync(fd)
    if (child.pid) groups.add(child.pid)
    let ended = false
    const end = (code, said) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      if (child.pid) { kill(child.pid); groups.delete(child.pid) }
      const out = said ?? readFileSync(file, 'utf8').slice(-4000)
      rmSync(dir, { recursive: true, force: true })
      outputs.delete(dir)
      resolve({ code, out: out.trim() })
    }
    const timer = setTimeout(() => end(142), seconds * 1000)
    child.on('error', (e) => end(127, e.message))
    child.on('exit', (code) => end(code ?? 1))
  })
}

const drop = (dir) => { const repo = scratch.get(dir); scratch.delete(dir); rmSync(dir, { recursive: true, force: true }); spawnSync('git', ['-C', repo, 'worktree', 'prune']) } // its folder is gone: git forgets it
async function signedCommit(repo, seconds) {
  const dir = mkdtempSync(path.join(tmpdir(), 'grimoire-env-')), tree = path.join(dir, 'wt')
  scratch.set(dir, repo)
  const until = Date.now() + seconds * 1000
  try {
    const made = await run('git', ['-C', repo, 'worktree', 'add', '--detach', '--no-checkout', '-q', tree, 'HEAD'], seconds)
    return made.code ? made : await run('git', ['-C', tree, '-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '-q', '-m', 'grimoire-env-probe'], Math.max(1, (until - Date.now()) / 1000))
  } finally { drop(dir) }
}

/** Why a checkout cannot be used, or null. An empty folder inside another repository would answer as that one. */
function noClone(dir) {
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null }
  // at a repository's top, the way down to here is empty: no path is compared, so its case does not matter
  if (git('rev-parse', '--show-prefix') !== '') return 'there is no clone there'
  return git('rev-parse', '-q', '--verify', 'HEAD') === null ? 'the clone has no commit' : null
}

/** The checks for these repositories ({name, path}) at this moment ('start' or 'stall'): [{ name, fix, seconds, go(seconds) }]. */
export function checksFor(repos, config, when, root) {
  const out = []
  const check = (name, fix, go, seconds = LIMIT) => out.push({ name, fix, seconds, go })
  if (config.builtinEnvChecks !== false) {
    for (const r of repos) {
      const git = (...a) => (s) => run('git', ['-C', r.path, ...a], s)
      const missing = noClone(r.path)
      if (missing) { check(`clone:${r.name}`, `clone ${r.name} at ${r.path}`, async () => ({ code: 1, out: missing })); continue }
      check(`commit:${r.name}`, 'unlock or approve the commit-signing agent, and keep it unlocked', (s) => signedCommit(r.path, s))
      check(`remote:${r.name}`, 'check the network, and the SSH agent or the credential helper', git('ls-remote', 'origin', 'HEAD'))
      check(`push:${r.name}`, 'give this machine\'s account the right to push there', git('-c', 'core.hooksPath=/dev/null', 'push', '--dry-run', '--no-verify', '--porcelain', 'origin', 'HEAD:refs/heads/grimoire-env-probe'))
    }
    if (repos.length) check('gh', 'sign in with gh auth login', (s) => run(process.env.GRIMOIRE_GH || 'gh', ['auth', 'status'], s))
  }
  const hook = config.requireHook
  if (when === 'start' && hook && typeof hook.check === 'string') check('hook', hook.fix || `install ${hook.name || 'the hook the config requires'}`, (s) => run('sh', ['-c', hook.check], s, { cwd: root }))
  for (const c of Array.isArray(config.environmentChecks) ? config.environmentChecks : []) {
    if (!c || typeof c.name !== 'string' || typeof c.run !== 'string' || BUILT_IN.test(c.name)) continue
    if (!(typeof c.when === 'string' ? [c.when] : Array.isArray(c.when) ? c.when : ['start', 'stall']).includes(when)) continue
    check(c.name, typeof c.fix === 'string' ? c.fix : 'see environmentChecks in grimoire.config.json', (s) => run('sh', ['-c', c.run], s, { cwd: root }), Number.isFinite(c.timeoutSec) && c.timeoutSec > 0 ? Math.min(c.timeoutSec, MAX) : LIMIT)
  }
  return out
}

/** Runs them all under one deadline, a failed one once more while there is time. → [{ name, ok, transient, code, out, fix }] */
export async function runChecks(checks, deadline = DEADLINE) {
  const until = Date.now() + deadline * 1000, left = () => (until - Date.now()) / 1000
  const stop = (signal) => {
    for (const pid of groups) kill(pid)
    for (const dir of [...scratch.keys()]) drop(dir)
    for (const dir of outputs) rmSync(dir, { recursive: true, force: true })
    process.exit(128 + constants.signals[signal])
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  for (const s of signals) process.on(s, stop)
  try {
    return await Promise.all(checks.map(async ({ name, fix, seconds, go }) => {
      const first = await go(Math.min(seconds, left()))
      const last = first.code === 0 || left() < 2 ? first : await go(Math.min(seconds, left()))
      return { name, fix, ok: last.code === 0, transient: first.code !== 0 && last.code === 0, code: last.code, out: last.out }
    }))
  } finally { for (const s of signals) process.off(s, stop) }
}

/** The line that says why: git's own "fatal:" one, never the advice it ends on, and ssh's above it when git only says that it could not read. */
const reason = (out) => {
  const l = out.split('\n').map((x) => x.trim()).filter(Boolean), at = l.findIndex((x) => /^(fatal|error|gpg):/i.test(x))
  const said = at < 0 ? l.at(-1) : at > 0 && /could not read from remote/i.test(l[at]) ? l[at - 1] : l[at]
  return said?.replace(/\.+$/, '')
}
export const checkLine = (r) => (r.ok ? `ok      ${r.name}${r.transient ? ' (on the second try)' : ''}`
  : `FAILED  ${r.name}: ${r.code === 142 ? 'it did not answer in time' : reason(r.out) || `exit ${r.code}`}. To fix: ${r.fix}`)

/** On battery, a laptop may sleep in the middle of a run. macOS only; said, never a failure. */
export async function battery() {
  const r = await run('pmset', ['-g', 'batt'], 5)
  return r.code === 0 && /Battery Power/.test(r.out)
}
