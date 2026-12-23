#!/usr/bin/env node
// grimoire · revert check: may this pull request into the base skip the repository's full local gate?
// A project-branch repository (workflows/project-branches.md) may let a pure revert through without the
// full gate, while its exemption lasts. A tree that goes back to code that passed before needs no new
// proof; anything else does.
//
//   node scripts/revert-check.mjs --repo <checkout> --base <rev> --head <rev>
//                                 [--until <YYYY-MM-DD> | --config <grimoire.config.json> --name <repo>]
//                                 [--today <YYYY-MM-DD>]
//
// All of these must hold, checked in this order:
//   1. the exemption is set and not expired: --until, else repos[<name>].gate.revertExempt.until in the
//      config, and today is on or before it;
//   2. the branch holds one commit on top of the base, and it is not a merge;
//   3. its message names the commit it reverts ("This reverts commit <sha>", as `git revert` writes);
//   4. that commit is a merge, and the base holds it;
//   5. the change is exactly that merge undone: its diff and the merge's diff against its first parent,
//      reversed, have the same patch id. No context lines are compared, so a later change next to the
//      reverted lines does not count, but any line of its own does.
// The first line printed is the verdict:
//   REVERT ok merge=<sha> until=<date>     exit 0: the full gate may be skipped; CI still runs
//   REVERT no <check>: <why>               exit 1: run the full gate, as for any other change
// A bad command line exits 2.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REVISION = /^[0-9A-Za-z][0-9A-Za-z._/~^@{}-]*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const usage = (why) => {
  console.error(`revert-check: ${why}\nusage: revert-check.mjs --repo <checkout> --base <rev> --head <rev> [--until <YYYY-MM-DD> | --config <grimoire.config.json> --name <repo>] [--today <YYYY-MM-DD>]`)
  process.exit(2)
}
function parse(argv) {
  const known = new Set(['repo', 'base', 'head', 'until', 'config', 'name', 'today'])
  const opts = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '')
    if (!argv[i].startsWith('--') || !known.has(name)) usage(`unknown argument ${argv[i]}`)
    if (argv[i + 1] === undefined) usage(`${argv[i]} needs a value`)
    opts[name] = argv[i + 1]
  }
  for (const name of ['repo', 'base', 'head']) if (!String(opts[name] || '').trim()) usage(`--${name} is required`)
  for (const name of ['base', 'head']) if (!REVISION.test(opts[name])) usage(`--${name} ${JSON.stringify(opts[name])} is not a revision`)
  if (opts.until === undefined && (opts.config === undefined) !== (opts.name === undefined)) usage('--config and --name go together')
  if (opts.today !== undefined && !validDate(opts.today)) usage(`--today ${JSON.stringify(opts.today)} is not a date (YYYY-MM-DD)`)
  return opts
}
function validDate(s) {
  if (!DATE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The exemption's last day: given, or read from the repository's entry in grimoire.config.json.
function untilOf(opts) {
  if (opts.until !== undefined) return { until: opts.until }
  if (opts.config === undefined) return { why: 'none configured (pass --until, or --config with --name)' }
  if (!existsSync(opts.config)) return { why: `${opts.config} does not exist` }
  let cfg
  try {
    cfg = JSON.parse(readFileSync(opts.config, 'utf8'))
  } catch (e) {
    return { why: `${opts.config} does not parse: ${String(e.message).slice(0, 120)}` }
  }
  const repo = (Array.isArray(cfg.repos) ? cfg.repos : []).find((r) => r && r.name === opts.name)
  if (!repo) return { why: `${opts.config} has no repos[] entry named ${JSON.stringify(opts.name)}` }
  const ex = repo.gate && typeof repo.gate === 'object' ? repo.gate.revertExempt : undefined
  if (!ex || typeof ex !== 'object' || typeof ex.until !== 'string') return { why: `repos[${opts.name}].gate.revertExempt.until is not set` }
  return { until: ex.until }
}

export function check(opts, today = localToday()) {
  const git = (...a) => {
    const r = spawnSync('git', ['-C', opts.repo, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 })
    return { ok: r.status === 0, out: (r.stdout || '').trim() }
  }
  const no = (step, why) => ({ ok: false, line: `REVERT no ${step}: ${why}` })

  // 1 · the exemption
  const ex = untilOf(opts)
  if (!ex.until) return no('exemption', ex.why)
  if (!validDate(ex.until)) return no('exemption', `until ${JSON.stringify(ex.until)} is not a date (YYYY-MM-DD)`)
  if (today > ex.until) return no('exemption', `it expired on ${ex.until}`)

  // 2 · one commit, not a merge
  const base = git('rev-parse', '--verify', '-q', `${opts.base}^{commit}`)
  const head = git('rev-parse', '--verify', '-q', `${opts.head}^{commit}`)
  if (!base.ok || !base.out) return no('commits', `${opts.base} does not resolve in ${opts.repo}`)
  if (!head.ok || !head.out) return no('commits', `${opts.head} does not resolve in ${opts.repo}`)
  const mb = git('merge-base', base.out, head.out)
  if (!mb.ok || !mb.out) return no('commits', `${opts.head} shares no history with ${opts.base}`)
  const commits = git('rev-list', `${mb.out}..${head.out}`).out.split('\n').filter(Boolean)
  if (commits.length !== 1) return no('commits', `the branch holds ${commits.length} commits on top of ${opts.base}; a revert holds one`)
  const r = commits[0]
  const parents = git('rev-list', '--parents', '-n', '1', r).out.split(' ').slice(1)
  if (parents.length !== 1) return no('commits', `${r.slice(0, 12)} is a merge, not a revert`)

  // 3 · the reverted commit, as git revert names it
  const msg = git('log', '-1', '--format=%B', r).out
  const named = /This reverts commit ([0-9a-f]{7,64})\b/.exec(msg)
  if (!named) return no('message', `${r.slice(0, 12)} names no reverted commit ("This reverts commit <sha>")`)

  // 4 · a merge the base holds
  const m = git('rev-parse', '--verify', '-q', `${named[1]}^{commit}`)
  if (!m.ok || !m.out) return no('merge', `${named[1]} does not resolve in ${opts.repo}`)
  const mParents = git('rev-list', '--parents', '-n', '1', m.out).out.split(' ').slice(1)
  if (mParents.length < 2) return no('merge', `${m.out.slice(0, 12)} is not a merge commit`)
  if (!git('merge-base', '--is-ancestor', m.out, base.out).ok) return no('merge', `${m.out.slice(0, 12)} is not on ${opts.base}`)

  // 5 · exactly that merge undone
  const pid = (from, to) => {
    const diff = spawnSync('git', ['-C', opts.repo, 'diff', '-U0', '--no-renames', '--binary', '--full-index', from, to], { encoding: 'utf8', maxBuffer: 64 << 20 })
    if (diff.status !== 0 || !diff.stdout) return ''
    const id = spawnSync('git', ['-C', opts.repo, 'patch-id', '--stable'], { input: diff.stdout, encoding: 'utf8' })
    return (id.stdout || '').trim().split(/\s+/)[0] || ''
  }
  const mine = pid(parents[0], r)
  if (!mine) return no('inverse', `${r.slice(0, 12)} changes nothing`)
  const undone = pid(m.out, mParents[0])
  if (mine !== undone) return no('inverse', `${r.slice(0, 12)} is not exactly ${m.out.slice(0, 12)} undone: it changes other lines, or leaves some of the merge in place`)
  return { ok: true, line: `REVERT ok merge=${m.out} until=${ex.until}`, merge: m.out }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parse(process.argv.slice(2))
  const v = check(opts, opts.today || localToday())
  console.log(v.line)
  if (v.ok) console.log('CI still runs: the required checks pass on this PR, as on any other.')
  process.exit(v.ok ? 0 : 1)
}
