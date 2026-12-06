#!/usr/bin/env node
// grimoire · PreToolUse guard. A seatbelt for unattended agents, not a sandbox.
//
// Reads the PreToolUse payload on stdin ({ tool_name, tool_input, cwd, agent_id?,
// agent_type?, scratchpad_dir? }) and blocks a narrow set of irreversible actions:
//   Bash                  · git push to a protected branch (or --mirror / --all)
//                         · git branch -d/-D and git worktree remove of a protected branch
//                         · recursive rm of /, ~, $HOME, ., .., *, the project's .git, or a
//                           path outside the project (temp dirs excepted)
//   Write/Edit/MultiEdit/ · the project's .claude/settings.json, .claude/settings.local.json,
//   NotebookEdit            .claude/hooks/ and guard.protectedPaths (override: GRIMOIRE_GUARD_ALLOW=1)
//                         · <memoryDir>/ when a named roster agent (not crystallize) writes it
//                         · the same paths in every linked git worktree of the project's repository
//   mcp__<server>__<tool> · a <tool> whose first known verb is a write, when a read-only agent (a
//                           scout, the reviewer) calls it (override: GRIMOIRE_GUARD_ALLOW=1)
//   Bash and the writes   · docs/prototypes/<id>/pick.json, which only the pick hook writes: this
//                           rule has no switch (guard.enabled: false and GRIMOIRE_GUARD_ALLOW=1 leave it on)
//
// Deny = exit 2 with one line on stderr (Claude Code shows it to the agent and skips the call).
// Everything else, including malformed input or config and any internal error, exits 0
// silently: the guard fails open, so it can never wedge a session. The pick rule alone fails
// closed: its own error on a call that mentions prototypes or pick refuses the call.
import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { readConfig } from '../../scripts/project-config.mjs'

const DEFAULT_BRANCHES = ['main', 'master', 'trunk', 'develop', 'release/*']
const PROTECTED_FILES = ['.claude/settings.json', '.claude/settings.local.json']
// `.claude/hooks/`, not a root `hooks/`: many app layouts keep source code in a root `hooks/`.
const PROTECTED_DIRS = ['.claude/hooks/']
// The plugin's read-only agents: its scouts and the reviewer. They may not call an MCP tool whose
// name leads with a write verb; the main session applies writes. The implementers (the specialists,
// every repo's owning agent) write by design, so they are not here.
const READ_ONLY_AGENTS = [
  'reviewer', 'codebase-scout', 'reference-scout', 'contract-checker', 'tracker-scout', 'design-scout',
  'security-scout', 'perf-scout',
]
// Agents that must never write memory: the read-only agents and the specialists, plus every repo's
// owning agent from grimoire.config.json. crystallize runs as a generic subagent (or in the
// main session), so an allow-list by agent_type is impossible; a deny-list of known names is.
const ROSTER_AGENTS = [...READ_ONLY_AGENTS, 'migration-engineer', 'test-engineer']
// Connector tool names are opaque per account, so the MCP rule reads the tool's words: the first
// known verb decides, a read allows and a write denies, and a name with no known verb passes.
const READ_VERBS = new Set([
  'get', 'list', 'search', 'read', 'fetch', 'find', 'query', 'view', 'show', 'describe', 'count', 'aggregate',
  'lookup', 'check', 'status', 'inspect', 'analyze', 'explain', 'export', 'download',
])
const WRITE_VERBS = new Set([
  'save', 'create', 'update', 'delete', 'send', 'reply', 'forward', 'merge', 'set', 'add', 'remove', 'mark',
  'share', 'unshare', 'submit', 'resolve', 'retire', 'restore', 'trash', 'untrash', 'label', 'unlabel', 'respond',
  'archive', 'unarchive', 'assign', 'move', 'upload', 'publish', 'post', 'edit', 'write', 'patch', 'put', 'insert',
  'upsert', 'apply', 'approve', 'decline', 'cancel', 'close', 'reopen', 'comment', 'schedule', 'invite', 'transfer',
  'buy', 'purchase', 'pay', 'deploy', 'rollback', 'promote', 'revoke', 'rename', 'change', 'modify', 'toggle',
  'enable', 'disable', 'exec', 'execute', 'run', 'invoke',
  'pause', 'unpause', 'stop', 'kill', 'start', 'restart', 'reset', 'clear', 'purge', 'activate', 'deactivate',
  'invalidate', 'accept', 'reject', 'grant', 'attach', 'detach', 'link', 'unlink', 'subscribe', 'unsubscribe',
  'import', 'sync', 'stage', 'record', 'generate',
])
// Left out on purpose: `issue`, `verify` and `test` read as nouns or reads too often.
const FOLD = process.platform === 'darwin' || process.platform === 'win32'

class Deny extends Error {}
const deny = (msg) => { throw new Deny(`grimoire guard: ${msg}`) }
// The subagent's bare name (`grimoire:reviewer` → `reviewer`); '' in the main session.
const agentOf = (input) => (typeof input.agent_type === 'string' ? input.agent_type.replace(/^.*:/, '') : '')

// The project's config as every checkout sees it: a linked worktree without its own file reads
// the main checkout's (project-config.mjs), so protectedBranches set on main still protect there.
function loadConfig(projectDir) {
  const cfg = readConfig(projectDir)
  const g = cfg.guard && typeof cfg.guard === 'object' && !Array.isArray(cfg.guard) ? cfg.guard : {}
  const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : null)
  const branches = strs(g.protectedBranches) || [...DEFAULT_BRANCHES]
  if (typeof cfg.baseBranch === 'string' && cfg.baseBranch.trim()) branches.push(cfg.baseBranch.trim().replace(/^origin\//, ''))
  const memoryDir = [g.memoryDir, cfg.memoryDir, 'memory'].find((v) => typeof v === 'string' && v.trim())
  const repoAgents = [
    ...(Array.isArray(cfg.repos) ? cfg.repos.map((r) => r && r.agent) : []),
    ...(Array.isArray(cfg.specialists) ? cfg.specialists.map((sp) => sp && sp.agent) : []),
  ].filter((a) => typeof a === 'string')
  return {
    enabled: g.enabled !== false,
    branches,
    protectedPaths: strs(g.protectedPaths) || [],
    memoryDir: memoryDir.trim().replace(/^\.\//, '').replace(/\/+$/, ''),
    memoryDenied: new Set([...ROSTER_AGENTS, ...repoAgents, ...(strs(g.memoryDeniedAgents) || [])]),
    // A project's own agent may share a plugin agent's bare name (`reviewer`): the config naming it
    // exempts it. Read only for an agent_type without a namespace (see checkMcp).
    readOnly: new Set(READ_ONLY_AGENTS.filter((a) => !repoAgents.includes(a))),
  }
}

// ─────────────────────────────── paths ───────────────────────────────
const norm = (p) => { const r = path.resolve(p); return FOLD ? r.toLowerCase() : r }
const inside = (child, parent) => { const c = norm(child), p = norm(parent); return c !== p && c.startsWith(p.endsWith(path.sep) ? p : p + path.sep) }
const same = (a, b) => norm(a) === norm(b)
const real = (p) => { try { return realpathSync(p) } catch { return path.resolve(p) } }

// ─────────────────────────────── shell tokenizer ───────────────────────────────
// Quote-aware split of a command string into simple commands (arrays of words).
// Quoted text is one literal word; $(…) and `…` bodies are collected and analyzed as
// commands of their own; heredoc bodies are dropped; # comments skipped. A redirection's
// target leaves the words: an output one (>, >>, >|, &>, <>) is kept in `writes`, aligned
// with `segments`, for the pick rule.
function parseShell(src) {
  const segments = [], subs = [], writes = []
  let words = [], word = '', inWord = false, discard = false, output = false, outs = [], heredocs = []
  const flush = () => {
    if (inWord) { if (discard) { discard = false; if (output) outs.push(word); output = false } else words.push(word) }
    word = ''; inWord = false
  }
  const endSeg = () => { flush(); if (words.length || outs.length) { segments.push(words); writes.push(outs) } words = []; outs = [] }
  const capture = (i, open, close) => { // i at first char after the opener; returns [body, next i]
    let depth = 1, j = i, q = null, docs = []
    for (; j < src.length; j++) {
      const ch = src[j]
      if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"') j++; continue }
      if (ch === '\\') { j++; continue }
      if (open !== close && ch === '<' && src[j + 1] === '<' && src[j + 2] !== '<') { // heredoc: its body is opaque
        const m = /^<<(-?)[ \t]*(['"]?)([^\s'";&|<>()]+)\2/.exec(src.slice(j))
        if (m) { docs.push({ delim: m[3], strip: !!m[1] }); j += m[0].length - 1; continue }
      }
      if (ch === '\n' && docs.length) {
        for (const h of docs) {
          while (j < src.length) {
            const nl = src.indexOf('\n', j + 1), end = nl < 0 ? src.length : nl
            const line = src.slice(j + 1, end)
            j = end
            if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) break
          }
        }
        docs = []
        continue
      }
      if (open !== close && (ch === "'" || ch === '"')) { q = ch; continue }
      if (open !== close && ch === open) depth++
      else if (ch === close && --depth === 0) break
    }
    return [src.slice(i, j), j + 1]
  }
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t' || c === '\r') { flush(); i++; continue }
    if (c === '\n') {
      endSeg(); i++
      for (const h of heredocs) { // skip heredoc bodies up to their delimiter line
        while (i < src.length) {
          const nl = src.indexOf('\n', i), end = nl < 0 ? src.length : nl
          const line = src.slice(i, end)
          i = nl < 0 ? src.length : nl + 1
          if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) break
        }
      }
      heredocs = []
      continue
    }
    if (c === '#' && !inWord) { while (i < src.length && src[i] !== '\n') i++; continue }
    if (c === '\\') { if (src[i + 1] === '\n') { i += 2; continue } word += src[i + 1] ?? ''; inWord = true; i += 2; continue }
    if (c === "'") { const j = src.indexOf("'", i + 1); const e = j < 0 ? src.length : j; word += src.slice(i + 1, e); inWord = true; i = e + 1; continue }
    if (c === '"') {
      inWord = true; i++
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && '"\\$`\n'.includes(src[i + 1])) { word += src[i + 1]; i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '(') { const [b, n] = capture(i + 2, '(', ')'); subs.push(b); word += '$(…)'; i = n; continue }
        if (src[i] === '`') { const [b, n] = capture(i + 1, '`', '`'); subs.push(b); word += '$(…)'; i = n; continue }
        word += src[i++]
      }
      i++; continue
    }
    if (c === '$' && src[i + 1] === '(') {
      const [b, n] = capture(i + 2, '(', ')')
      if (!b.startsWith('(')) subs.push(b) // $(( … )) is arithmetic, not a command
      word += '$(…)'; inWord = true; i = n; continue
    }
    if (c === '`') { const [b, n] = capture(i + 1, '`', '`'); subs.push(b); word += '$(…)'; inWord = true; i = n; continue }
    if (c === '&' && src[i + 1] === '>') { flush(); i++; continue } // &> is a redirection, handled below
    if (c === '<' || c === '>') {
      if (/^\d+$/.test(word)) { word = ''; inWord = false } else flush()
      let op = ''
      while (i < src.length && '<>&|-'.includes(src[i]) && op.length < 3) { op += src[i]; i++ }
      if (op.startsWith('<<') && !op.startsWith('<<<')) {
        while (src[i] === ' ' || src[i] === '\t') i++
        let d = ''
        while (i < src.length && !' \t\n;&|<>()'.includes(src[i])) { if (src[i] !== "'" && src[i] !== '"' && src[i] !== '\\') d += src[i]; i++ }
        heredocs.push({ delim: d, strip: op.includes('-') })
      } else if (!/&$/.test(op) || !/\d|-/.test(src[i] || '')) {
        discard = true // the next word is the redirection target
        output = op.includes('>')
      } else {
        while (i < src.length && /[\d-]/.test(src[i])) i++ // >&2, <&-
      }
      continue
    }
    if (';&|()'.includes(c)) { endSeg(); i++; continue }
    word += c; inWord = true; i++
  }
  endSeg()
  return { segments, subs, writes }
}

// ─────────────────────────────── bash rules ───────────────────────────────
const WRAPPERS = new Set(['sudo', 'doas', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'env', 'xargs', 'timeout', 'stdbuf', 'ionice', 'caffeinate'])
const KEYWORDS = new Set(['{', '}', '!', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until'])
const ARG_FLAGS = { sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U'], env: ['-u', '-C', '-S'], xargs: ['-I', '-L', '-n', '-P', '-s', '-d', '-E', '-a'], nice: ['-n'], timeout: ['-s', '-k'] }

function strip(words) { // drop assignments, keywords and wrapper commands; return the real argv
  let w = [...words]
  for (let guard = 0; guard < 20 && w.length; guard++) {
    const h = w[0]
    if (KEYWORDS.has(h) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(h)) { w.shift(); continue }
    const base = path.basename(h)
    if (base === 'rtk') { w.shift(); if (w[0] === 'proxy') w.shift(); continue }
    if (WRAPPERS.has(base)) {
      w.shift()
      const takes = ARG_FLAGS[base] || []
      while (w.length && (w[0].startsWith('-') || (base === 'env' && /^[A-Za-z_]\w*=/.test(w[0])))) {
        const f = w.shift()
        if (takes.includes(f)) w.shift()
      }
      if (base === 'timeout' && w.length && /^\d/.test(w[0])) w.shift()
      continue
    }
    break
  }
  if (w.length) w[0] = path.basename(w[0])
  return w
}

function branchMatcher(patterns) {
  const res = patterns.map((p) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'))
  return (b) => typeof b === 'string' && res.some((r) => r.test(b))
}

function git(dir, args) {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
}

const GIT_GLOBAL_ARG = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--exec-path'])
const PUSH_ARG = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec'])

function checkGit(argv, cwd, ctx) {
  let i = 1, dir = cwd
  while (i < argv.length && argv[i].startsWith('-')) {
    const f = argv[i++]
    if (f === '-C' && i < argv.length) { dir = path.isAbsolute(argv[i]) ? argv[i] : dir ? path.resolve(dir, argv[i]) : null; i++ } else if (GIT_GLOBAL_ARG.has(f)) i++
  }
  const sub = argv[i], args = argv.slice(i + 1)
  const isProt = ctx.isProtected
  const how = 'run it yourself outside the agent, or edit guard.protectedBranches in grimoire.config.json'
  if (sub === 'push') {
    const pos = []
    let mirror = false, all = false
    for (let k = 0; k < args.length; k++) {
      const a = args[k]
      if (a === '--') { pos.push(...args.slice(k + 1)); break }
      if (a === '--mirror') mirror = true
      else if (a === '--all' || a === '--branches') all = true
      else if (PUSH_ARG.has(a)) k++
      else if (!a.startsWith('-')) pos.push(a)
    }
    if (mirror) deny(`git push --mirror rewrites every remote ref, protected branches included; ${how}.`)
    if (all) deny(`git push --all pushes protected branches too; push the feature branch by name, or ${how}.`)
    const refspecs = pos.slice(1)
    const current = () => (dir ? git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']) : null)
    if (!refspecs.length) {
      const b = current()
      if (isProt(b)) deny(`git push from protected branch '${b}' (no refspec pushes the current branch); ${how}.`)
      return
    }
    for (const spec of refspecs) {
      if (spec.includes('$')) continue
      let dst = spec.replace(/^\+/, '')
      if (dst.includes(':')) dst = dst.slice(dst.lastIndexOf(':') + 1)
      dst = dst.replace(/^refs\/heads\//, '')
      if (dst === 'HEAD' || dst === '@') dst = current()
      if (isProt(dst)) deny(`git push to protected branch '${dst}'; open a PR from a feature branch, or ${how}.`)
    }
    return
  }
  if (sub === 'branch') {
    const del = args.some((a) => a === '--delete' || /^-[a-zA-Z]*[dD]/.test(a))
    if (!del) return
    for (const a of args) if (!a.startsWith('-') && isProt(a.replace(/^refs\/heads\//, ''))) deny(`git branch delete of protected branch '${a}'; ${how}.`)
    return
  }
  if (sub === 'worktree' && args[0] === 'remove') {
    const target = args.slice(1).find((a) => !a.startsWith('-'))
    if (!target || !dir || target.includes('$')) return
    const list = git(dir, ['worktree', 'list', '--porcelain'])
    if (!list) return
    const want = real(path.resolve(dir, target))
    for (const block of list.split(/\n\s*\n/)) {
      const wt = /^worktree (.+)$/m.exec(block), br = /^branch refs\/heads\/(.+)$/m.exec(block)
      if (wt && br && same(real(wt[1]), want) && isProt(br[1])) deny(`git worktree remove of the checkout holding protected branch '${br[1]}'; ${how}.`)
    }
  }
}

const TRIVIAL = new Set(['/', '/*', '~', '~/', '~/*', '$HOME', '${HOME}', '$HOME/', '${HOME}/', '$HOME/*', '${HOME}/*', '.', './', './*', '..', '../', '../*', '*', '.*', '.[!.]*'])

function checkRm(argv, cwd, ctx) {
  let recursive = false
  const targets = []
  let opts = true
  for (const a of argv.slice(1)) {
    if (opts && a === '--') { opts = false; continue }
    if (opts && a.startsWith('--')) { if (a === '--recursive') recursive = true; continue }
    if (opts && /^-[a-zA-Z]+$/.test(a)) { if (/[rR]/.test(a)) recursive = true; continue }
    targets.push(a)
  }
  if (!recursive) return
  const how = 'run it yourself outside the agent if it is really intended'
  const home = process.env.HOME || homedir()
  for (const raw of targets) {
    const t = raw.length > 1 ? raw.replace(/\/+$/, '') || '/' : raw
    if (TRIVIAL.has(raw) || TRIVIAL.has(t)) deny(`recursive rm of '${raw}' is refused; ${how}.`)
    let p = t.replace(/^~(?=\/|$)/, home).replace(/^\$\{?HOME\}?(?=\/|$)/, home)
    if (/[$`]/.test(p) || p.includes('$(…)')) continue // unexpanded variable: cannot judge, allow
    if (!path.isAbsolute(p)) { if (!cwd) continue; p = path.resolve(cwd, p) }
    const probe = path.basename(p) === '*' ? path.dirname(p) : p // dir/* empties dir
    const proj = ctx.projectDir
    if (probe === path.parse(probe).root) deny(`recursive rm of the filesystem root ('${raw}'); ${how}.`)
    if (same(probe, path.join(proj, '.git'))) deny(`recursive rm of the project's .git; ${how}.`)
    if (inside(probe, proj)) continue
    if (same(probe, proj) || inside(proj, probe)) deny(`recursive rm of the project directory or one of its parents ('${raw}'); ${how}.`)
    if (ctx.tmpRoots.some((r) => inside(probe, r))) continue
    deny(`recursive rm outside the project ('${raw}' → ${probe}); ${how}.`)
  }
}

// `pick` runs the pick rule alone (before the config is read): every file a command writes,
// by redirection or by its own arguments, is checked against docs/prototypes/*/pick.json.
function checkBash(command, cwd, ctx, depth = 0, pick = false) {
  if (typeof command !== 'string' || depth > 4) return
  const { segments, subs, writes } = parseShell(command)
  let dir = cwd
  for (let n = 0; n < segments.length; n++) {
    let argv = strip(segments[n])
    if (pick) for (const t of [...writes[n], ...writtenBy(argv)]) checkPickArg(t, dir, ctx)
    if (!argv.length) continue
    // `builtin cd` / `command cd` change directory like `cd` (agents are told to use them: `cd` may be aliased)
    if ((argv[0] === 'builtin' || argv[0] === 'command') && (argv[1] === 'cd' || argv[1] === 'pushd')) argv = argv.slice(1)
    const cmd = argv[0]
    if (cmd === 'cd' || cmd === 'pushd') {
      const d = argv.slice(1).find((a) => !a.startsWith('-'))
      if (!d || d === '~') dir = process.env.HOME || homedir()
      else if (/[$`]/.test(d) || d.includes('$(…)')) dir = null
      else {
        const e = d.replace(/^~(?=\/)/, process.env.HOME || homedir())
        dir = path.isAbsolute(e) ? e : dir ? path.resolve(dir, e) : null
      }
      continue
    }
    if (['bash', 'sh', 'zsh', 'dash', 'ksh'].includes(cmd)) {
      const k = argv.findIndex((a, n) => n > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a))
      if (k > 0 && argv[k + 1]) checkBash(argv[k + 1], dir, ctx, depth + 1, pick)
      continue
    }
    if (cmd === 'eval') { checkBash(argv.slice(1).join(' '), dir, ctx, depth + 1, pick); continue }
    if (pick) continue
    if (cmd === 'git') checkGit(argv, dir, ctx)
    else if (cmd === 'rm') checkRm(argv, dir, ctx)
  }
  for (const s of subs) checkBash(s, dir, ctx, depth + 1, pick)
}

// ─────────────────────────────── write rules ───────────────────────────────
// Where the rules apply. A write is judged as a path inside the project AND as a path inside
// whichever checkout of the project's repository holds it (a loop lane under .worktrees/, a
// session worktree anywhere), both by its literal path and by its real path. A symlinked
// component can therefore never hide a protected path: if ANY reading of the path is protected,
// the write is denied.
const isCheckout = (dir, ctx) => ctx.commonDir && existsSync(path.join(dir, '.git')) && git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']) === ctx.commonDir
function targets(abs, ctx) {
  const out = []
  const add = (root, p) => { if (inside(p, root) && !out.some(([r, q]) => same(r, root) && same(q, p))) out.push([root, p]) }
  add(ctx.projectDir, abs) // literal, as typed
  for (let d = path.dirname(abs); ; d = path.dirname(d)) { // literal ancestors: the checkout by path
    if (isCheckout(d, ctx)) { add(d, abs); break }
    if (path.dirname(d) === d) break
  }
  let d = path.dirname(abs)
  while (!existsSync(d)) { const up = path.dirname(d); if (up === d) return out; d = up }
  const absReal = path.join(real(d), path.relative(d, abs)) // real path: the checkout it lands in
  add(real(ctx.projectDir), absReal)
  const top = ctx.commonDir && git(real(d), ['rev-parse', '--show-toplevel'])
  if (top && isCheckout(top, ctx)) add(real(top), absReal)
  return out
}

function checkWrite(file, cwd, ctx, input) {
  if (typeof file !== 'string' || !file) return
  const abs = path.resolve(cwd || ctx.projectDir, file.replace(/^~(?=\/)/, process.env.HOME || homedir()))
  // norm() folds case on macOS/Windows: /x/Proj and /x/proj are one directory there, and a raw
  // path.relative across them would read as ../proj/… and match no rule.
  for (const [root, p] of targets(abs, ctx)) checkRules(path.relative(norm(root), norm(p)).split(path.sep).join('/'), ctx, input)
}

function checkRules(relPath, ctx, input) {
  const rel = FOLD ? relPath.toLowerCase() : relPath
  const f = (s) => (FOLD ? s.toLowerCase() : s)
  const under = (dir) => { const d = f(dir.replace(/^\.\//, '').replace(/\/+$/, '')); return rel === d || rel.startsWith(d + '/') }
  const allow = process.env.GRIMOIRE_GUARD_ALLOW === '1'
  const how = 'make this change yourself, or set GRIMOIRE_GUARD_ALLOW=1 in the session environment'
  if (!allow) {
    if (PROTECTED_FILES.some((p) => rel === f(p))) deny(`writes to ${rel} are refused (agent permissions live there); ${how}.`)
    if (PROTECTED_DIRS.some(under)) deny(`writes under hooks/ are refused (the guard itself lives there); ${how}.`)
    for (const p of ctx.protectedPaths) if (p.endsWith('/') ? under(p) : rel === f(p.replace(/^\.\//, '')) || under(p)) deny(`writes to ${rel} are refused (guard.protectedPaths); ${how}.`)
  }
  const agentType = agentOf(input)
  if (!allow && agentType && !/crystalliz/i.test(agentType) && ctx.memoryDenied.has(agentType) && under(ctx.memoryDir + '/')) {
    deny(`agent '${agentType}' may not write ${rel}: memory is written only by the crystallize step after a PR; report the fact in your result instead, or set GRIMOIRE_GUARD_ALLOW=1.`)
  }
}

// ─────────────────────────────── the pick rule ───────────────────────────────
// docs/prototypes/<id>/pick.json holds the owner's pick, and only the pick hook writes it
// (pick-record.mjs, from the answer to the factory pick question). The pick gate (pick-gate.mjs)
// reads it before a build on a prototype's spec may launch, so no tool may write it: not
// Write/Edit/MultiEdit/NotebookEdit, not a Bash redirection, tee, cp, mv, ln, install, rsync,
// sed -i, perl -i, dd of=, touch, truncate, curl -o or wget -O. The rule runs before the config is
// read, so neither guard.enabled: false nor GRIMOIRE_GUARD_ALLOW=1 lifts it. Every command is
// parsed, so a name split by quotes is read whole. A path built at run time ($X, $(…), a glob) is
// refused when its name could become pick.json and its folder is, or reads, docs/prototypes/<id>
// in the project. Reads, git add and a copy of pick.json elsewhere pass. An interpreter's own
// writes (node -e, python -c), and a variable that holds the whole folder, are not seen.
const PICK_NAME = /pick\.json/i
const PICK_REL = /^docs\/prototypes\/[^/]+\/pick\.json$/
const PICK_ARG = { tee: [], touch: ['-r', '-t', '-d'], truncate: ['-s', '-r'], sed: ['-e', '-f'], gsed: ['-e', '-f'], perl: ['-e', '-E', '-M', '-I', '-x'] }
const COPIERS = new Set(['cp', 'mv', 'ln', 'install', 'rsync', 'gcp', 'gmv', 'gln', 'ginstall'])
const COPY_ARG = ['-t', '--target-directory', '-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group', '-e', '--rsh', '-f', '--filter']
const OUT_ARG = { curl: ['-o', '--output'], wget: ['-O', '--output-document'] }

function operands(args, takes) { // the arguments that are not options (an option in `takes` eats the next one)
  const out = []
  let opts = true
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (opts && a === '--') { opts = false; continue }
    if (opts && a.startsWith('-') && a !== '-') { if (takes.includes(a)) i++; continue }
    if (a) out.push(a)
  }
  return out
}

function writtenBy(argv) { // the files a command writes through its own arguments
  const cmd = argv[0], args = argv.slice(1)
  if (cmd === 'sed' || cmd === 'gsed') return args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place')) ? operands(args, PICK_ARG[cmd]) : []
  if (cmd === 'perl') return args.some((a) => /^-[a-zA-Z]*i/.test(a)) ? operands(args, PICK_ARG.perl) : []
  if (PICK_ARG[cmd]) return operands(args, PICK_ARG[cmd])
  if (cmd === 'dd') return args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3))
  if (OUT_ARG[cmd]) return args.flatMap((a, i) => (OUT_ARG[cmd].includes(a) ? [args[i + 1]] : a.startsWith('--output=') || a.startsWith('--output-document=') ? [a.slice(a.indexOf('=') + 1)] : /^-[oO]./.test(a) && a[1] === OUT_ARG[cmd][0][1] ? [a.slice(2)] : [])).filter(Boolean)
  if (!COPIERS.has(cmd)) return []
  let into = null
  args.forEach((a, i) => {
    if (a === '-t' || a === '--target-directory') into = args[i + 1] ?? null
    else if (a.startsWith('--target-directory=')) into = a.slice('--target-directory='.length)
    else if (/^-t./.test(a)) into = a.slice(2)
  })
  const ops = operands(args, COPY_ARG)
  if (into) return [into, ...ops.map((s) => path.join(into, path.basename(s)))]
  if (ops.length === 1) return cmd === 'ln' || cmd === 'gln' ? [path.basename(ops[0])] : []
  const dest = ops[ops.length - 1]
  return ops.length ? [dest, ...ops.slice(0, -1).map((s) => path.join(dest, path.basename(s)))] : []
}

// The parser keeps $NAME, ${…}, $(…) (backticks become $(…)) and globs in a word as typed: such a
// part is unexpanded. In a name, each stands for any text (a variable, a substitution, `*`) or one
// character (`?`, `[…]`); `openName` turns the name into the pattern of every name it could become.
const OPEN = /[$`*?[]/
const OPEN_PART = /(\$\(…\)|\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?$!-]|\$|`[^`]*`?|\[[^\]]*\]|[*?])/
const openName = (name) => new RegExp(`^${name.split(OPEN_PART).map((p, i) => (i % 2 === 0 ? p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') : p === '?' || p.startsWith('[') ? '.' : '.*')).join('')}$`, FOLD ? 'is' : 's')
// A folder that reads docs/prototypes/<one segment>, whatever that segment holds.
const PICK_DIR = new RegExp(`(?:^|/)docs/prototypes/[^/]+$`, FOLD ? 'i' : '')

function checkPickArg(raw, dir, ctx) { // one written path, as the shell sees it
  if (typeof raw !== 'string' || !raw) return
  const t = raw.replace(/^~(?=\/|$)/, process.env.HOME || homedir()).replace(/(.)\/+$/, '$1')
  if (!OPEN.test(t)) { // a literal path: judged exactly, by its name and by the name it resolves to
    if (!path.isAbsolute(t) && !dir) return // after `cd $X`: the folder is unknown
    const abs = path.resolve(dir || '/', t)
    if (PICK_NAME.test(path.basename(abs)) || PICK_NAME.test(path.basename(real(abs)))) checkPickPath(abs, ctx)
    return
  }
  // Built at run time. A name that cannot become pick.json passes (docs/prototypes/$ID/a-design.md).
  const cut = t.lastIndexOf('/')
  const folder = cut < 0 ? '' : t.slice(0, cut) || '/', name = t.slice(cut + 1)
  if (!openName(name).test('pick.json')) return
  if (!OPEN.test(folder) && (path.isAbsolute(folder) || dir)) { // a known folder: is it a prototype's?
    checkPickPath(path.join(path.resolve(dir || '/', folder), 'pick.json'), ctx, raw)
    return
  }
  // The folder is built too: judged by its text, when it reads docs/prototypes/<id> and its literal
  // start is in the project, or unknown.
  const full = path.isAbsolute(folder) || !dir ? folder : `${dir.replace(/\/+$/, '')}/${folder}`
  if (!PICK_DIR.test(full)) return
  const segs = full.split('/'), k = segs.findIndex((s) => OPEN.test(s))
  const lead = k < 0 ? '' : segs.slice(0, k).join('/') // no built segment: a relative folder after `cd $X`
  if (path.isAbsolute(lead) && !same(lead, ctx.projectDir) && !inside(ctx.projectDir, lead) && targets(path.join(lead, '_'), ctx).length === 0) return
  deny(`a write to ${raw} is refused: its path is built at run time and could be docs/prototypes/<id>/pick.json, which only the pick hook records, from the answer to the factory pick question (header "Factory pick"); write to a literal file name, or leave the pick to the owner.`)
}

function checkPickPath(abs, ctx, built = null) {
  const all = [abs]
  try { const r = realpathSync(abs); if (r !== abs) all.push(r) } catch { /* not there yet */ }
  const inReal = path.join(real(path.dirname(abs)), path.basename(abs)) // a symlinked folder
  if (!all.includes(inReal)) all.push(inReal)
  for (const p of all) {
    for (const [root, q] of targets(p, ctx)) {
      const rel = path.relative(norm(root), norm(q)).split(path.sep).join('/')
      if (!PICK_REL.test(rel)) continue
      if (built) deny(`a write to ${built} is refused: its name is built at run time and could be ${rel}, which only the pick hook records, from the answer to the factory pick question (header "Factory pick"); write to a literal file name, or leave the pick to the owner.`)
      deny(`writes to ${rel} are refused: only the pick hook records the owner's pick, from the answer to the factory pick question (header "Factory pick"); ask that question again, or leave the file to the owner.`)
    }
  }
}

function checkPick(input, cwd, projectDir) {
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {}
  let common // read once, and only when a written path needs it
  const ctx = { projectDir, get commonDir() { if (common === undefined) common = git(projectDir, ['rev-parse', '--path-format=absolute', '--git-common-dir']); return common } }
  // Every command is parsed: a name split by quotes or built at run time shows only once parsed.
  if (input.tool_name === 'Bash') { checkBash(ti.command, cwd, ctx, 0, true); return }
  if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(input.tool_name)) return
  const file = input.tool_name === 'NotebookEdit' ? ti.notebook_path || ti.file_path : ti.file_path
  if (typeof file !== 'string' || !file) return
  const abs = path.resolve(cwd || projectDir, file.replace(/^~(?=\/)/, process.env.HOME || homedir()))
  if (PICK_NAME.test(path.basename(abs)) || PICK_NAME.test(path.basename(real(abs)))) checkPickPath(abs, ctx)
}

// ─────────────────────────────── mcp rule ───────────────────────────────
// `mcp__<server>__<tool>`. A server id can hold `_`, `-` and digits (`plugin_grimoire_graph`,
// `055f8362-1877-…`), so the tool is what follows the LAST `__`, trailing `_` dropped first.
// The tool's words: split on anything not a letter or digit (`_`, `-`) and on camelCase boundaries
// (`createJiraIssue`, `getHTTPStatus`), lowercased. Whole words only: `saved` is not `save`.
// Only the first 64 characters are read (tool names are shorter): a run of capitals backtracks
// the acronym split quadratically, and 100k of them would outlast the hook's timeout.
const MAX_TOOL = 64
const words = (tool) => tool.slice(0, MAX_TOOL).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toLowerCase())
function writeVerb(tool) { // the first known verb decides: a write verb, or null for a read or no verb
  for (const w of words(tool)) {
    if (READ_VERBS.has(w)) return null
    if (WRITE_VERBS.has(w)) return w
  }
  return null
}

function checkMcp(name, input, readOnly) {
  const agentType = agentOf(input)
  // The config's exemption is for a project's own agent (no namespace); the plugin's `grimoire:reviewer`
  // stays bound even when a configured repo agent shares its bare name.
  const namespaced = typeof input.agent_type === 'string' && input.agent_type.includes(':')
  const bound = namespaced ? READ_ONLY_AGENTS.includes(agentType) : readOnly.has(agentType)
  if (!bound || process.env.GRIMOIRE_GUARD_ALLOW === '1') return
  let end = name.length
  while (end > 'mcp__'.length && name[end - 1] === '_') end-- // `save_issue__` is still `save_issue`
  const rest = name.slice('mcp__'.length, end), cut = rest.lastIndexOf('__')
  if (cut < 0) return
  const verb = writeVerb(rest.slice(cut + 2))
  if (verb) deny(`agent '${agentType}' may not call ${name}: the plugin's scouts and reviewer are read-only and '${verb}' names a write; report the proposed write in your result (the main session applies writes), or set GRIMOIRE_GUARD_ALLOW=1.`)
}

// ─────────────────────────────── main ───────────────────────────────
// The pick rule fails closed: its own error, on a call whose payload mentions prototypes or pick,
// refuses the call. Every other rule fails open.
const MENTIONS_PICK = /prototypes|pick/i
function verdict(check, failClosed = false) {
  try { check() } catch (e) {
    if (e instanceof Deny) { process.stderr.write(e.message.replace(/\s*\n\s*/g, ' ') + '\n'); return 2 }
    if (failClosed) {
      process.stderr.write(`grimoire guard: the pick rule failed (${String(e?.message ?? e).replace(/\s+/g, ' ')}) on a call that mentions prototypes or pick, so the call is refused: docs/prototypes/*/pick.json is written only by the pick hook.\n`)
      return 2
    }
  }
  return 0
}

function main() {
  let raw, input
  try { raw = readFileSync(0, 'utf8'); input = JSON.parse(raw) } catch { return 0 }
  if (!input || typeof input !== 'object') return 0
  const cwd = typeof input.cwd === 'string' && path.isAbsolute(input.cwd) ? input.cwd : process.cwd()
  const envDir = process.env.CLAUDE_PROJECT_DIR
  const projectDir = envDir && path.isAbsolute(envDir) ? envDir : cwd
  // Every MCP call now reaches the guard. One from outside the read-only set (the main session, most
  // subagents) passes before the config is read: the config can only shrink that set.
  const mcpCall = typeof input.tool_name === 'string' && input.tool_name.startsWith('mcp__')
  if (mcpCall && !READ_ONLY_AGENTS.includes(agentOf(input))) return 0
  // The pick rule comes first: before the config is read, so no key turns it off (D9).
  if (!mcpCall) { const code = verdict(() => checkPick(input, cwd, projectDir), MENTIONS_PICK.test(raw)); if (code) return code }
  const cfg = loadConfig(projectDir)
  if (!cfg.enabled) return 0
  // An MCP call is judged by name alone, before any git call.
  if (mcpCall) return verdict(() => checkMcp(input.tool_name, input, cfg.readOnly))
  const tmpRoots = [tmpdir(), '/tmp', '/private/tmp', '/var/tmp', '/private/var/folders', process.env.TMPDIR, input.scratchpad_dir]
    .filter((p) => typeof p === 'string' && path.isAbsolute(p))
  const commonDir = git(projectDir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const ctx = { projectDir, commonDir, isProtected: branchMatcher(cfg.branches), protectedPaths: cfg.protectedPaths, memoryDir: cfg.memoryDir, memoryDenied: cfg.memoryDenied, tmpRoots }
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {}
  return verdict(() => {
    switch (input.tool_name) {
      case 'Bash': checkBash(ti.command, cwd, ctx); break
      case 'Write': case 'Edit': case 'MultiEdit': checkWrite(ti.file_path, cwd, ctx, input); break
      case 'NotebookEdit': checkWrite(ti.notebook_path || ti.file_path, cwd, ctx, input); break
    }
  })
}

let code = 0
try { code = main() } catch { code = 0 }
process.exit(code)
