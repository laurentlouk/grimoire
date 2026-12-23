#!/usr/bin/env node
// grimoire · revert check: may this pull request into the base skip the repository's full local gate?
// A project-branch repository (workflows/project-branches.md) may let a pure revert through without the
// full gate, while its exemption lasts. A tree that goes back to code that passed before needs no new
// proof; anything else does.
//
//   node scripts/revert-check.mjs --repo <checkout> --base <rev> --head <rev>
//                                 [--until <YYYY-MM-DD> | --config <grimoire.config.json> --name <repo>]
//
// All of these must hold, checked in this order:
//   1. the exemption is set and not expired: --until, else repos[<name>].gate.revertExempt.until in the
//      config, and today (the machine's local date) is on or before it;
//   2. the branch's own commits name exactly one reverted commit ("This reverts commit <sha>", as
//      `git revert` writes it);
//   3. that commit is a merge the base holds, and not one that merged the base into a branch: none of
//      its other parents is on the base's first-parent history (reverting such a merge would undo the
//      base's own commits);
//   4. the head's tree is exactly the merge undone: the tree `git revert -m 1 <merge>` gives on the
//      commit where the branch left the base, recomputed with `git merge-tree` (git 2.40 or later).
//      A whitespace change, a line put back elsewhere, or anything else of its own fails it. A branch
//      the base was merged into since is judged from that merge on.
// The first line printed is the verdict:
//   REVERT ok merge=<sha> until=<date>     exit 0: the full gate may be skipped; CI still runs
//   REVERT no <check>: <why>               exit 1: run the full gate, as for any other change
// A bad command line exits 2. GRIMOIRE_REVERT_CHECK_TODAY=<YYYY-MM-DD> stands for today: for tests only.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REVISION = /^[0-9A-Za-z][0-9A-Za-z._/~^@{}-]*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const usage = (why) => {
  console.error(`revert-check: ${why}\nusage: revert-check.mjs --repo <checkout> --base <rev> --head <rev> [--until <YYYY-MM-DD> | --config <grimoire.config.json> --name <repo>]`)
  process.exit(2)
}
function parse(argv) {
  const known = new Set(['repo', 'base', 'head', 'until', 'config', 'name'])
  const opts = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '')
    if (!argv[i].startsWith('--') || !known.has(name)) usage(`unknown argument ${argv[i]}`)
    if (argv[i + 1] === undefined) usage(`${argv[i]} needs a value`)
    opts[name] = argv[i + 1]
  }
  for (const name of ['repo', 'base', 'head']) if (!String(opts[name] || '').trim()) usage(`--${name} is required`)
  for (const name of ['base', 'head']) if (!REVISION.test(opts[name])) usage(`--${name} ${JSON.stringify(opts[name])} is not a revision`)
  if (opts.until !== undefined && (opts.config !== undefined || opts.name !== undefined)) usage('--until and --config/--name exclude each other')
  if ((opts.config === undefined) !== (opts.name === undefined)) usage('--config and --name go together')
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
    return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }
  }
  const no = (step, why) => ({ ok: false, line: `REVERT no ${step}: ${why}` })
  const short = (sha) => sha.slice(0, 12)

  // 1 · the exemption
  const ex = untilOf(opts)
  if (!ex.until) return no('exemption', ex.why)
  if (!validDate(ex.until)) return no('exemption', `until ${JSON.stringify(ex.until)} is not a date (YYYY-MM-DD)`)
  if (today > ex.until) return no('exemption', `it expired on ${ex.until}`)

  // 2 · the one reverted commit the branch names
  const base = git('rev-parse', '--verify', '-q', `${opts.base}^{commit}`)
  const head = git('rev-parse', '--verify', '-q', `${opts.head}^{commit}`)
  if (!base.ok || !base.out) return no('commits', `${opts.base} does not resolve in ${opts.repo}`)
  if (!head.ok || !head.out) return no('commits', `${opts.head} does not resolve in ${opts.repo}`)
  const mb = git('merge-base', base.out, head.out)
  if (!mb.ok || !mb.out) return no('commits', `${opts.head} shares no history with ${opts.base}`)
  const own = git('rev-list', '--no-merges', `${mb.out}..${head.out}`).out.split('\n').filter(Boolean)
  if (!own.length) return no('commits', `the branch holds no commit of its own on top of ${opts.base}`)
  const named = new Set()
  for (const c of own) for (const m of git('log', '-1', '--format=%B', c).out.matchAll(/This reverts commit ([0-9a-f]{7,64})\b/g)) named.add(m[1])
  if (!named.size) return no('message', `no commit on the branch names a reverted commit ("This reverts commit <sha>")`)
  const resolved = new Set([...named].map((n) => git('rev-parse', '--verify', '-q', `${n}^{commit}`).out || n))
  if (resolved.size > 1) return no('message', `the branch reverts ${resolved.size} commits (${[...resolved].map(short).join(', ')}); a revert PR undoes one merge`)

  // 3 · a merge the base holds, that did not merge the base into a branch
  const m = git('rev-parse', '--verify', '-q', `${[...named][0]}^{commit}`)
  if (!m.ok || !m.out) return no('merge', `${[...named][0]} does not resolve in ${opts.repo}`)
  const parents = git('rev-list', '--parents', '-n', '1', m.out).out.split(' ').slice(1)
  if (parents.length < 2) return no('merge', `${short(m.out)} is not a merge commit`)
  if (!git('merge-base', '--is-ancestor', m.out, mb.out).ok) return no('merge', `${short(m.out)} is not on ${opts.base}`)
  const line = new Set(git('rev-list', '--first-parent', base.out).out.split('\n').filter(Boolean))
  const fromBase = parents.slice(1).find((p) => line.has(p))
  if (fromBase) return no('merge', `${short(m.out)} merged ${opts.base} (${short(fromBase)}) into a branch: reverting it would undo ${opts.base}'s own commits`)

  // 4 · the head's tree is exactly the merge undone, from where the branch left the base
  const want = git('merge-tree', '--write-tree', `--merge-base=${m.out}`, mb.out, parents[0])
  if (!want.ok) {
    // exit 1 with a tree on stdout: a conflict. Anything else: merge-tree could not run (an old git, a missing object)
    if (want.out && /^[0-9a-f]{40,64}$/.test(want.out.split('\n')[0])) return no('inverse', `${short(m.out)} does not revert cleanly onto ${short(mb.out)}: a revert that resolved conflicts is new code`)
    const why = want.err.split('\n')[0].slice(0, 160) || 'no output'
    return no('inverse', /usage|unknown option/i.test(want.err) ? `this git cannot recompute the revert (git merge-tree --write-tree --merge-base needs git 2.40 or later): ${why}` : `git merge-tree failed: ${why}`)
  }
  const wantTree = want.out.split('\n')[0]
  const headTree = git('rev-parse', `${head.out}^{tree}`).out
  const mbTree = git('rev-parse', `${mb.out}^{tree}`).out
  if (headTree === mbTree) return no('inverse', `the branch changes nothing`)
  if (headTree !== wantTree) return no('inverse', `the branch is not exactly ${short(m.out)} undone: it changes other lines, or leaves some of the merge in place`)
  return { ok: true, line: `REVERT ok merge=${m.out} until=${ex.until}`, merge: m.out }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parse(process.argv.slice(2))
  const forced = process.env.GRIMOIRE_REVERT_CHECK_TODAY
  if (forced !== undefined && !validDate(forced)) usage(`GRIMOIRE_REVERT_CHECK_TODAY ${JSON.stringify(forced)} is not a date (YYYY-MM-DD)`)
  const v = check(opts, forced || localToday())
  console.log(v.line)
  if (v.ok) console.log('CI still runs: the required checks pass on this PR, as on any other.')
  process.exit(v.ok ? 0 : 1)
}
