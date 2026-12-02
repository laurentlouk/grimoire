#!/usr/bin/env node
// grimoire · what happened to merged pull requests afterwards: reverted, or fixed forward.
//
//   node scripts/outcomes.mjs --repo <checkout> [--base origin/main] [--days 14] [--since YYYY-MM-DD]
//                             [--ledgers <runs dir>] [--name <repo name>] [--json]
//
// Everything the loop measures (fix rounds, first-round passes, the hidden suite) is decided before
// a merge. Whether the merged code held is decided after it: a pull request that had to be reverted,
// or that needed a fix touching its files within days, did not. This reads it from git alone, on
// the base branch's first-parent history (no tracker, no network):
//   a merged PR   a merge commit "Merge pull request #N …", or a commit whose subject ends "(#N)"
//                 (squash or rebase merge); its files are its diff against the first parent
//   reverted      a later commit says "This reverts commit <sha>" for the merge or one of the PR's
//                 own commits, or is titled `Revert "<the PR's title>"`, or merges a branch
//                 named revert-<N>-… (GitHub's revert button)
//   fixed forward a later first-parent commit within --days whose subject (a merge: its PR's title)
//                 says fix, hotfix, bug, regression or broke, that is not a revert of it, and that
//                 changes lines `git blame` gives to the PR's own commits (test files and the
//                 files most commits touch, a changelog or a version file, never count)
// With --ledgers (the orchestrating repo's runs/ directory), only the PRs a loop run opened in this
// repo are judged, grouped by run and grimoire version; otherwise every PR merged in the window.
// A fix-forward is a lead, not a verdict: the subject says fix and the files overlap.
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const DAY = 86400
const FIX_RE = /\b(fix(es|ed|ing)?|hot-?fix|bug|regression|broke|broken)\b/i
const RS = '\x1e', US = '\x1f'

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 256 << 20 })
  if (r.status !== 0) throw new Error(`git ${args.slice(0, 3).join(' ')}: ${(r.stderr || '').trim().split('\n')[0]}`)
  return r.stdout
}

// The first-parent commits of `base`, oldest first: { sha, parents, at, subject, body, files }. Two
// git calls: the messages, then each commit's files against its first parent.
export function history(repo, base, since = null) {
  const win = since ? [`--since=${since}`] : []
  const commits = records(git(repo, ['log', '--first-parent', `--format=${FMT}`, ...win, base]))
  const files = new Map()
  for (const chunk of git(repo, ['log', '--first-parent', '--diff-merges=first-parent', '--name-only', '--format=%x1e%H', ...win, base]).split(RS)) {
    const [sha, ...names] = chunk.split('\n')
    if (sha) files.set(sha.trim(), names.map((x) => x.trim()).filter(Boolean))
  }
  for (const c of commits) c.files = files.get(c.sha) || []
  return commits.reverse()
}
const FMT = ['%H', '%P', '%ct', '%B'].join('%x1f') + '%x1e'
function records(out) {
  return out.split(RS).map((x) => x.replace(/^\n+/, '')).filter((x) => x.trim()).map((x) => {
    const [sha, parents, at, message] = x.split(US)
    return { sha, parents: (parents || '').split(' ').filter(Boolean), at: Number(at), subject: (message || '').split('\n')[0], body: message || '', files: [] }
  })
}

// The PR a first-parent commit merged, or null: { number, title, branch, squash }.
export function prOf(c) {
  const m = /^Merge pull request #(\d+) from (\S+)/.exec(c.subject)
  if (m && c.parents.length > 1) {
    const title = (c.body.split('\n').slice(1).find((l) => l.trim()) || '').trim()
    return { number: Number(m[1]), title, branch: m[2].replace(/^[^/]+\//, ''), squash: false }
  }
  const s = /\(#(\d+)\)\s*$/.exec(c.subject)
  if (s) return { number: Number(s[1]), title: c.subject.replace(/\s*\(#\d+\)\s*$/, ''), branch: null, squash: true }
  return null
}

// Test files never make a fix-forward: a later commit that only touches a PR's tests fixed no code.
const TEST_RE = /(^|\/)(tests?|__tests__|specs?|e2e)\/|(^|\/)test_[^/]*$|_test\.[^/]*$|\.(test|spec)\.[^/]*$|_spec\.[^/]*$|(Tests?|Spec)\.[^/]*$/
export const isTest = (f) => TEST_RE.test(f)

// The lines of `file` a fix changed (removed or rewrote, in its parent's numbering) that blame at the
// parent gives to one of `own`: the PR's own commits. A pure addition changes no line it wrote.
export function wroteBy(repo, fix, file, own) {
  const parent = fix.parents[0]
  if (!parent) return 0
  let diff
  try { diff = git(repo, ['diff', '-U0', '--no-color', '--no-ext-diff', parent, fix.sha, '--', file]) } catch { return 0 }
  const ranges = []
  for (const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+/gm)) { const a = Number(m[1]), b = m[2] === undefined ? 1 : Number(m[2]); if (b > 0) ranges.push([a, b]) }
  if (!ranges.length) return 0
  const mine = (sha) => own.some((o) => o.startsWith(sha) || sha.startsWith(o))
  let n = 0
  for (const [a, b] of ranges.slice(0, 40)) {
    let out
    try { out = git(repo, ['blame', '-l', '-s', '-L', `${a},+${b}`, parent, '--', file]) } catch { continue }
    for (const line of out.split('\n')) { const sha = (/^\^?([0-9a-f]{7,40})/.exec(line) || [])[1]; if (sha && mine(sha)) n++ }
  }
  return n
}

// Files most commits touch (a changelog, a version file, a lockfile, a README every release edits):
// sharing one says nothing about a fix, so they never count. A hub is a file changed by more than a
// quarter of the first-parent commits, and by at least 4.
export function hubFiles(firstParent) {
  const n = {}
  for (const c of firstParent) for (const f of new Set(c.files)) n[f] = (n[f] || 0) + 1
  const cut = Math.max(4, firstParent.length / 4)
  return new Set(Object.keys(n).filter((f) => n[f] > cut))
}

// What happened to each merged PR. prs: [{ c, pr, own: [sha] }]; all: every commit after the first
// PR, reachable from base (revert commits sit inside revert PRs, off the first parent).
// wrote(fix, file, own): how many lines of `file` the fix changed that blame gives to the PR's own
// commits (`own`); the default says every shared file counts, for callers with no repository.
export function judge(merged, firstParent, reachable, { days = 14, wrote = () => 1 } = {}) {
  const out = []
  const hubs = hubFiles(firstParent)
  for (const m of merged) {
    const { c, pr, own } = m
    const after = reachable.filter((x) => x.at >= c.at && x.sha !== c.sha && !own.includes(x.sha))
    const shas = [c.sha, ...own]
    const quotes = (x) => { const r = /This reverts commit ([0-9a-f]{7,40})/g; let k; while ((k = r.exec(x.body))) if (shas.some((s) => s.startsWith(k[1]))) return true; return false }
    const titled = (x) => { const t = /^Revert "(.+)"\s*$/.exec(x.subject); return !!(t && pr.title && t[1].trim() === pr.title) }
    const button = (x) => { const p = prOf(x); return !!(p && p.branch && new RegExp(`^revert-${pr.number}-`).test(p.branch)) }
    const rev = after.find((x) => quotes(x) || titled(x) || button(x)) || null
    const window = c.at + days * DAY
    const files = new Set(c.files.filter((f) => !hubs.has(f)))
    const fixes = firstParent.filter((x) => x.at > c.at && x.at <= window && x.sha !== c.sha && (!rev || x.sha !== rev.sha)).filter((x) => {
      const p = prOf(x)
      // a merge's own words are its PR's title; its subject names the branch, which says nothing
      const words = p ? p.title : x.subject
      if (/^Revert\b/i.test(words) || (p && p.branch && /^revert-\d+-/.test(p.branch))) return false
      if (!FIX_RE.test(words)) return false
      // only lines this PR wrote: a later fix to the same file's other lines is not a fix of this PR
      x.wrote = 0
      for (const f of x.files.filter((f) => files.has(f) && !isTest(f)).slice(0, 8)) x.wrote += wrote(x, f, own.length ? own : [c.sha])
      return x.wrote > 0
    })
    out.push({
      pr: pr.number, title: pr.title, sha: c.sha, mergedAt: new Date(c.at * 1000).toISOString(), files: c.files.length,
      reverted: rev ? { sha: rev.sha, at: new Date(rev.at * 1000).toISOString(), subject: rev.subject } : null,
      fixForwards: fixes.map((x) => ({ sha: x.sha, at: new Date(x.at * 1000).toISOString(), subject: (prOf(x) && prOf(x).title) || x.subject, days: Math.round(((x.at - c.at) / DAY) * 10) / 10, lines: x.wrote, shared: x.files.filter((f) => files.has(f) && !isTest(f)).slice(0, 5) })),
    })
  }
  return out
}

// The loop's PRs in this repo, from the run ledgers: Map(number → { runId, version }).
export function ledgerPrs(dir, repoName) {
  const by = new Map()
  if (!dir || !existsSync(dir)) return by
  for (const n of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    let l
    try { l = JSON.parse(readFileSync(join(dir, n), 'utf8')) } catch { continue }
    const version = (l.meta && (l.meta.grimoireVersion || l.meta.version)) || 'unknown'
    for (const p of Array.isArray(l.prs) ? l.prs : []) {
      if (repoName && p.repo && p.repo !== repoName) continue
      const num = /\/pull\/(\d+)/.exec(String(p.pr || p.url || ''))
      if (num) by.set(Number(num[1]), { runId: l.runId || n.replace(/\.json$/, ''), version })
    }
  }
  return by
}

export function outcomes({ repo, base = 'origin/main', days = 14, since = null, ledgers = null, name = null }) {
  const fp = history(repo, base, since)
  const fromRuns = ledgers ? ledgerPrs(ledgers, name) : null
  const merged = []
  for (const c of fp) {
    const pr = prOf(c)
    if (!pr || (fromRuns && !fromRuns.has(pr.number))) continue
    const own = c.parents.length > 1 ? git(repo, ['rev-list', `${c.parents[0]}..${c.parents[1]}`]).split('\n').filter(Boolean) : []
    merged.push({ c, pr, own })
  }
  if (!merged.length) return { repo: name || basename(resolve(repo)), base, days, prs: [], totals: totals([]) }
  const reach = records(git(repo, ['log', `--format=${FMT}`, `${merged[0].c.sha}..${base}`]))
  const prs = judge(merged, fp, reach, { days, wrote: (fix, file, own) => wroteBy(repo, fix, file, own) }).map((p) => (fromRuns ? { ...p, ...fromRuns.get(p.pr) } : p))
  return { repo: name || basename(resolve(repo)), base, days, prs, totals: totals(prs), byRun: fromRuns ? byRun(prs) : undefined }
}

function totals(prs) {
  const n = prs.length, rev = prs.filter((p) => p.reverted).length, ff = prs.filter((p) => p.fixForwards.length).length
  const rate = (a) => (n ? Math.round((a / n) * 1000) / 10 : null)
  return { merged: n, reverted: rev, revertRate: rate(rev), fixedForward: ff, fixForwardRate: rate(ff) }
}
function byRun(prs) {
  const g = {}
  for (const p of prs) { const k = `${p.runId} (${p.version})`; (g[k] ||= []).push(p) }
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, totals(v)]))
}

export function outcomesText(o) {
  const t = o.totals
  const pct = (x) => (x === null ? 'n/a' : `${x}%`)
  const lines = [`outcomes: ${o.repo} · ${o.base} · ${t.merged} PR(s) merged · reverted ${t.reverted} (${pct(t.revertRate)}) · fixed forward within ${o.days} days ${t.fixedForward} (${pct(t.fixForwardRate)})`]
  for (const p of o.prs) {
    if (p.reverted) lines.push(`  reverted: #${p.pr} ${p.title} (merged ${p.mergedAt.slice(0, 10)}) by ${p.reverted.sha.slice(0, 7)} on ${p.reverted.at.slice(0, 10)}: ${p.reverted.subject}`)
    for (const f of p.fixForwards) lines.push(`  fix-forward: #${p.pr} ${p.title} → ${f.sha.slice(0, 7)} after ${f.days} day(s): ${f.subject} (${f.lines} line(s) it wrote, in ${f.shared.join(', ')})`)
  }
  if (o.byRun) for (const [k, v] of Object.entries(o.byRun)) lines.push(`  run ${k}: ${v.merged} merged · ${v.reverted} reverted · ${v.fixedForward} fixed forward`)
  return lines.join('\n')
}

function main() {
  const a = process.argv.slice(2)
  const opt = (k, d = null) => { const i = a.indexOf(`--${k}`); return i >= 0 && a[i + 1] !== undefined ? a[i + 1] : d }
  const repo = opt('repo', '.')
  const days = Number(opt('days', '14'))
  if (!Number.isFinite(days) || days <= 0) { console.error(`outcomes: --days takes a positive number, not ${JSON.stringify(opt('days'))}`); process.exit(2) }
  try {
    const o = outcomes({ repo: resolve(repo), base: opt('base', 'origin/main'), days, since: opt('since'), ledgers: opt('ledgers') && resolve(opt('ledgers')), name: opt('name') })
    console.log(a.includes('--json') ? JSON.stringify(o, null, 2) : outcomesText(o))
  } catch (e) {
    console.error(`outcomes: ${e.message}`)
    process.exit(1)
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
