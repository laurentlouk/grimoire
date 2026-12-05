#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  sigma · the PreToolUse hook a hub registers: no UI PR without a fresh `sigma gate` stamp
// ════════════════════════════════════════════════════════════════════════════
//
//  Registered on Bash in the hub's .claude/settings.json (docs: skills/sigma/SKILL.md, "The gate"):
//
//    node <this file> --hub "$CLAUDE_PROJECT_DIR"
//
//  It reads Claude Code's PreToolUse payload on stdin. A command that is not `gh pr create` leaves
//  at once (exit 0). For one that is, it finds the checkout gh runs in (the last `cd`, else the
//  session's cwd, which a `cd` it cannot resolve falls back to; `-R/--repo` naming a repo the hub's
//  sigma block does not list lets it through),
//  the apps of the hub's sigma block in that repo (matched by `origin`, so a linked worktree is its
//  repo), and the branch's changes against origin/main. When they touch an app's UI paths (its
//  `gate.paths` globs, else the folders and token files its build config names), it asks for the
//  stamp `sigma gate` writes, `.sigma-green` at the repo's top: the committed tree's hash, the app
//  among those it certifies, and a clean worktree. Otherwise it blocks (exit 2) and says what to run.
//
//  Once it knows the command is a `gh pr create`, anything unexpected blocks: exit 2 is the only
//  code Claude Code reads as a block, and a crash must not read as a yes. It reads the command's own
//  words: quoted text and heredoc bodies are never taken for a command.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STAMP_FILE, matchesGlobs, parseStamp, uiGlobsOf } from '../gate/stamp.ts'

type Payload = { command: string; cwd: string }

/** The command's simple commands, each its words, quotes removed; heredoc bodies skipped. */
export function shellCommands(command: string): string[][] {
  const commands: string[][] = []
  let words: string[] = []
  let word: string | null = null
  const heredocs: { delimiter: string; strip: boolean }[] = []
  const endWord = (): void => {
    if (word !== null) words.push(word)
    word = null
  }
  const endCommand = (): void => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }
  for (let at = 0; at < command.length; at++) {
    const char = command[at] ?? ''
    if (char === '\n') {
      endCommand()
      // Heredoc bodies follow the line that opened them.
      for (const { delimiter, strip } of heredocs.splice(0)) {
        for (;;) {
          const next = command.indexOf('\n', at + 1)
          const line = command.slice(at + 1, next === -1 ? command.length : next)
          at = next === -1 ? command.length : next
          if ((strip ? line.trim() : line) === delimiter || next === -1) break
        }
      }
      continue
    }
    if (char === '\\' && at + 1 < command.length) {
      word = (word ?? '') + (command[at + 1] ?? '')
      at++
    } else if (char === "'") {
      const close = command.indexOf("'", at + 1)
      word = (word ?? '') + command.slice(at + 1, close === -1 ? command.length : close)
      at = close === -1 ? command.length : close
    } else if (char === '"') {
      let text = ''
      for (at++; at < command.length && command[at] !== '"'; at++) {
        if (command[at] === '\\' && at + 1 < command.length) at++
        text += command[at] ?? ''
      }
      word = (word ?? '') + text
    } else if (char === '<' && command[at + 1] === '<' && command[at + 2] !== '<') {
      endWord()
      at += 2
      const strip = command[at] === '-'
      if (strip) at++
      while (command[at] === ' ' || command[at] === '\t') at++
      const match = /^(['"]?)([^\s'";&|<>]+)\1/.exec(command.slice(at))
      if (match !== null) {
        heredocs.push({ delimiter: match[2] ?? '', strip })
        at += match[0].length - 1
      } else at--
    } else if (char === ';' || char === '|' || char === '&') {
      endCommand()
      if ((char === '|' || char === '&') && command[at + 1] === char) at++
    } else if (char === ' ' || char === '\t') endWord()
    else word = (word ?? '') + char
  }
  endCommand()
  return commands
}

/** What a command does that the hook cares about: the `cd` targets in order, and the `gh pr create` and its `--repo` values. */
export function readCommand(command: string): { cds: string[]; prCreate: boolean; repos: string[] } {
  const cds: string[] = []
  const repos: string[] = []
  let prCreate = false
  for (const words of shellCommands(command)) {
    const at = words.findIndex((entry) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(entry))
    const argv = at === -1 ? [] : words.slice(at)
    const program = path.basename(argv[0] ?? '')
    if (program === 'cd' && argv[1] !== undefined) cds.push(argv[1])
    if (program === 'gh' && argv[1] === 'pr' && argv[2] === 'create') {
      prCreate = true
      for (let index = 3; index < argv.length; index++) {
        const arg = argv[index] ?? ''
        if ((arg === '-R' || arg === '--repo') && argv[index + 1] !== undefined) repos.push(argv[++index] ?? '')
        else if (arg.startsWith('--repo=')) repos.push(arg.slice('--repo='.length))
      }
    }
  }
  return { cds, prCreate, repos }
}

/** `owner/name` of a remote URL or a `--repo` value (`[HOST/]OWNER/REPO`), lower case. */
export const repoSlug = (value: string): string =>
  value
    .trim()
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .replace(/:/g, '/')
    .split('/')
    .slice(-2)
    .join('/')
    .toLowerCase()

const git = (dir: string, args: string[]): string | null => {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim()
  } catch {
    return null
  }
}

/** A checkout: its top folder, and what names its repo (its origin, else its shared git folder). */
type Checkout = { top: string; identity: string }

function checkoutOf(dir: string): Checkout | null {
  if (!existsSync(dir)) return null
  const top = git(dir, ['rev-parse', '--show-toplevel'])
  if (top === null || top === '') return null
  const origin = git(top, ['remote', 'get-url', 'origin'])
  if (origin !== null && origin !== '') return { top, identity: repoSlug(origin) }
  const common = git(top, ['rev-parse', '--git-common-dir'])
  return { top, identity: common === null ? top : path.resolve(top, common) }
}

type GatedApp = { name: string; checkout: Checkout; prefix: string; globs: string[] }

const objectOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const readJsonFile = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The apps of the hub's sigma block whose folder is there: their repo, their folder in it, their UI globs. */
function gatedApps(hub: string): GatedApp[] {
  const config = objectOf(readJsonFile(path.join(hub, 'grimoire.config.json')))
  const block = objectOf(config['sigma'])
  const repos = new Map((Array.isArray(config['repos']) ? config['repos'] : []).map((entry) => [objectOf(entry)['name'], objectOf(entry)['path']] as const))
  return (Array.isArray(block['apps']) ? block['apps'] : []).flatMap((value): GatedApp[] => {
    const entry = objectOf(value)
    const { name, repo, build } = entry
    if (typeof name !== 'string' || typeof repo !== 'string') return []
    const repoPath = repo === '.' ? '.' : repos.get(repo)
    const root = path.resolve(hub, typeof repoPath === 'string' ? repoPath : repo)
    const checkout = checkoutOf(root)
    if (checkout === null) return []
    const buildConfig = typeof build === 'string' ? readJsonFile(path.resolve(hub, build)) : null
    return [{ name, checkout, prefix: git(root, ['rev-parse', '--show-prefix']) ?? '', globs: uiGlobsOf(entry, buildConfig) }]
  })
}

/** The sigma command beside this hook (tools/sigma/sigma.mjs), when it runs from grimoire; a placeholder when a hub copied it. */
const SIGMA_CLI = ((): string => {
  const beside = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'sigma.mjs')
  return existsSync(beside) ? beside : '<grimoire>/tools/sigma/sigma.mjs'
})()

/** Why the PR may not be opened; null when it may. */
function verdict(payload: Payload, hub: string): string | null {
  const { cds, prCreate, repos: repoFlags } = readCommand(payload.command)
  if (!prCreate) return null
  const apps = gatedApps(hub)
  if (apps.length === 0) return null
  // Where gh runs: each cd from the last place, starting at the session's cwd. A cd the hook cannot
  // resolve (a variable, a command substitution, a folder that is not there) sends it back to the
  // session's cwd, as the hub's other gates do: never to a pass.
  const start = payload.cwd || process.cwd()
  const dir = cds.reduce((from, target) => {
    if (/[$`]/.test(target)) return start
    const next = path.resolve(from, target.replace(/^~(?=$|\/)/, process.env['HOME'] ?? '~'))
    return existsSync(next) ? next : start
  }, start)
  const here = checkoutOf(dir)
  let target: Checkout
  if (repoFlags.length > 0) {
    const named = new Set(repoFlags.map(repoSlug))
    const identity = apps.map((app) => app.checkout.identity).find((candidate) => named.has(candidate))
    if (identity === undefined) return null
    if (here === null || here.identity !== identity) return `could not tell which checkout of ${identity} this PR is from: run it as \`cd /abs/path/to/the/worktree && gh pr create …\``
    target = here
  } else {
    if (here === null || !apps.some((app) => app.checkout.identity === here.identity)) return null
    target = here
  }
  const inRepo = apps.filter((app) => app.checkout.identity === target.identity)
  const base = ['origin/main', 'main'].find((ref) => git(target.top, ['rev-parse', '--verify', '--quiet', ref]) !== null)
  // NUL-separated, so a path git would quote (an accent) is read as it is; no rename detection, so a
  // file moved out of the UI paths counts at its old place too.
  const diff = base === undefined ? null : git(target.top, ['diff', '-z', '--name-only', '--no-renames', `${base}...HEAD`])
  if (diff === null || base !== 'origin/main') return `could not compute the branch's changes against origin/main in ${target.top}: fetch origin, or run \`git update-ref refs/remotes/origin/main <main's commit>\``
  const changed = diff.split('\0').filter((file) => file !== '')
  const touched = inRepo.flatMap((app) => {
    const files = changed.filter((file) => file.startsWith(app.prefix)).map((file) => file.slice(app.prefix.length)).filter((file) => matchesGlobs(file, app.globs))
    return files.length === 0 ? [] : [{ app, files }]
  })
  if (touched.length === 0) return null
  const tree = git(target.top, ['rev-parse', 'HEAD^{tree}'])
  const dirty = git(target.top, ['status', '--porcelain'])
  const stampFile = path.join(target.top, STAMP_FILE)
  const stamp = existsSync(stampFile) ? parseStamp(readFileSync(stampFile, 'utf8')) : null
  const reasons: string[] = []
  if (stamp === null) reasons.push(`no ${STAMP_FILE} stamp`)
  else if (stamp.tree !== tree) reasons.push(`${STAMP_FILE} is for another tree (run the gate again after your last commit)`)
  else {
    const missing = touched.map(({ app }) => app.name).filter((name) => !stamp.apps.includes(name))
    if (missing.length > 0) reasons.push(`${STAMP_FILE} certifies ${stamp.apps.join(', ') || 'no app'}, not ${missing.join(', ')}`)
  }
  if (dirty === null || dirty !== '') reasons.push('the worktree has uncommitted changes')
  if (reasons.length === 0) return null
  const what = touched.map(({ app, files }) => `${app.name} (${files.slice(0, 3).join(', ')}${files.length > 3 ? `, and ${files.length - 3} more` : ''})`).join(', ')
  return `this branch changes the UI of ${what}, so its board must be captured and published on the exact committed tree first. Commit everything, then run \`node ${SIGMA_CLI} gate --hub ${hub} --lock-wait 1800\` and retry. [repo ${target.top}: ${reasons.join('; ')}]`
}

function main(): number {
  const at = process.argv.indexOf('--hub')
  const hub = path.resolve(at >= 0 ? (process.argv[at + 1] ?? '') : (process.env['CLAUDE_PROJECT_DIR'] ?? process.cwd()))
  let raw = ''
  try {
    raw = readFileSync(0, 'utf8')
  } catch {
    return 0
  }
  let payload: Payload
  try {
    const value = objectOf(JSON.parse(raw))
    payload = { command: String(objectOf(value['tool_input'])['command'] ?? ''), cwd: typeof value['cwd'] === 'string' ? value['cwd'] : '' }
  } catch {
    return 0
  }
  // Cheap filter, looser than the reading below: nothing without these words in order can be a `gh pr create`.
  if (!/gh\b[\s\S]*\bpr\b[\s\S]*\bcreate\b/.test(payload.command)) return 0
  try {
    const why = verdict(payload, hub)
    if (why === null) return 0
    process.stderr.write(`BLOCKED by the Sigma gate: ${why}\n`)
    return 2
  } catch (error) {
    process.stderr.write(`BLOCKED by the Sigma gate: the hook could not check this PR (${error instanceof Error ? error.message : String(error)}); fix it rather than bypass it.\n`)
    return 2
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main()
