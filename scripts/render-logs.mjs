#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  render-logs — read the build loop's decision log, locally, no dependencies
// ════════════════════════════════════════════════════════════════════════════
//
//  node scripts/render-logs.mjs [--dir .grimoire/runs] [--ledgers runs] [--out .grimoire/logs.html]
//                               [--run <runId>] [--version <v>]
//      → one self-contained HTML file (inline CSS + JS, no network), prints its path
//  node scripts/render-logs.mjs prune [--dir .grimoire/runs] [--days 183] [--dry-run]
//      → deletes run dirs older than N days (default: telemetry.retentionDays in
//        grimoire.config.json, else 183 ≈ 6 months). Never touches anything outside --dir.
//
//  Defaults come from grimoire.config.json at the cwd (in a linked worktree, layered over the main
//  checkout's: project-config.mjs) when a flag is absent:
//  --dir ← telemetry.dir (.grimoire/runs) · --days ← telemetry.retentionDays (183) ·
//  --ledgers ← runsDir (runs).
//  node scripts/render-logs.mjs summary [--dir .grimoire/runs] [--version <v>] [--json]
//      → cross-run aggregate per grimoire version / briefsHash, for crystallize
//  Both read each run's real cost from Claude Code's transcripts (scripts/economy/runs.mjs): the
//  workflow files whose args.runId is the run, under the project dirs of the main checkout and
//  its worktrees. --claude-dir <dir> overrides $CLAUDE_CONFIG_DIR, else ~/.claude. A run whose
//  transcripts are not on this machine has no cost, and the cost coverage says so.
//
//  Input contract: <dir>/<runId>/run.json + events/<8-digit firstSeq>.jsonl chunks (from the
//  second attempt under one runId: <firstSeq>.a<N>.jsonl), and/or a legacy single events.jsonl,
//  one JSON object per line; merged, deduped by (attempt, seq) (first seen wins; events without
//  `attempt` are attempt 1), sorted by attempt then seq. `at` is the chunk's flush time.
//  Unknown event types and fields are tolerated and shown raw; lines that fail to
//  parse are counted and skipped, never fatal. From 0.9.0, <dir>/<runId>/landed.jsonl holds
//  each landed task's detail (summary, commits, files), one line per landing, appended once:
//  run.json's checkpoint keeps only what a resume needs, and the checkpoint card joins the two.
//
//  Closed runs (0.19.0): a run whose work finished outside the loop (its PRs merged by hand, its
//  issues redone or canceled) is closed by a `run.close` event ({reason, note, by}), written in a
//  chunk of its own, <next seq>.close[.a<N>].jsonl, by closeRun (below; the CLI is `manager.mjs
//  close-run`). The run's status is then `closed`, whatever run.json or its run.end says, until a
//  later session's run.start reopens it. Only a person closes a run: the loop never writes one.
import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync, mkdirSync, rmSync, renameSync } from 'node:fs'
import { resolve, join, dirname, relative, isAbsolute, sep } from 'node:path'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readConfig } from './project-config.mjs'
import { runBill, indexWorkflows, rootsOf, labelContext, attributeIn } from './economy/runs.mjs'
import { toolEvidence } from './economy/tools.mjs'
import { findingClasses, checkCandidatesText } from './check-candidates.mjs'
import { durableFacts } from './economy/facts/cli.mjs'

const DAY = 86400000

// ── args ──
function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split('=', 2)
      if (inline !== undefined) out[k] = inline
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[k] = argv[++i]
      else out[k] = true
    } else out._.push(a)
  }
  return out
}

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// The cwd's config, layered over the main checkout's in a linked worktree (project-config.mjs).
function config() {
  return readConfig(process.cwd())
}

// ── load ──
function subdirs(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((n) => {
    try { return lstatSync(join(dir, n)).isDirectory() } catch { return false }
  })
}

// A run dir holds run.json, an events/ chunk dir, or a legacy events.jsonl.
function isRunDir(p) {
  return existsSync(join(p, 'run.json')) || existsSync(join(p, 'events.jsonl'))
    || (() => { try { return lstatSync(join(p, 'events')).isDirectory() } catch { return false } })()
}

// Chunks sorted by name (zero-padded firstSeq), then the legacy single file.
function eventFiles(p) {
  const files = []
  const cd = join(p, 'events')
  try {
    if (lstatSync(cd).isDirectory()) {
      for (const n of readdirSync(cd).filter((n) => n.endsWith('.jsonl')).sort()) {
        try { if (lstatSync(join(cd, n)).isFile()) files.push(join(cd, n)) } catch {}
      }
    }
  } catch {}
  if (existsSync(join(p, 'events.jsonl'))) files.push(join(p, 'events.jsonl'))
  return files
}

// The session an event came from under its runId (1 for journals written before attempts).
const attemptOf = (ev) => num(ev.attempt) ?? 1

// The writer's temp files left behind (`<file>.<pid>`, `.b64`, `.s`, `.d`; from the writer file on,
// `.chunk.<pid>`, `.runjson.<pid>` and `.landed.<pid>`): a chunk, landed.jsonl or run.json whose write
// never finished. A leftover chunk is events the journal lost.
function leftovers(p) {
  const out = []
  for (const d of [p, join(p, 'events')]) {
    let names = []
    try { names = readdirSync(d) } catch { continue }
    for (const n of names) if (/(\.jsonl?|^\.(chunk|runjson|landed))\.\d+(\.b64|\.s|\.d)?$/.test(n)) out.push(relative(p, join(d, n)))
  }
  return out.sort()
}

// run.json's status, unless the newest session's run.end says the run is over: the final run.json
// write is the one a dying writer loses (seen in the field: drained runs left at "running"), and
// run.end travels in an events chunk of its own. It also wins over a run.json an EARLIER session
// wrote (its `attempt` below the newest session's): a session whose generation is behind the one on
// disk keeps every run.json write, so session 1's "halted" can outlive session 2's drain. A later
// session without a run.end is still running.
// A run.close wins over all of that: the run finished outside the loop and a person said so. A
// session that starts after it (a run.start later in the sorted events) reopens the run.
function statusOf(run, events) {
  if (closeOf(events)) return { status: 'closed', statusNote: null }
  const declared = typeof run.status === 'string' ? run.status : null
  const last = events.length ? Math.max(...events.map(attemptOf)) : null
  const end = [...events].reverse().find((e) => e.type === 'run.end' && attemptOf(e) === last && typeof e.status === 'string')
  const older = num(run.attempt) !== null && last !== null && num(run.attempt) < last
  if (end && (!declared || declared === 'running' || (older && declared !== end.status)))
    return { status: end.status, statusNote: declared ? `run.json still says ${declared} (${older ? `written by session ${run.attempt}` : 'its last write lost'}); run.end #${s(end.seq)} of session ${last} says ${end.status}` : null }
  return { status: declared ?? 'running', statusNote: null }
}
// The run's close, from its events sorted by attempt then seq: the last run.close with no run.start
// after it, or null.
function closeOf(events) {
  let close = null
  for (const e of events) {
    if (e.type === 'run.close') close = e
    else if (e.type === 'run.start') close = null
  }
  return close ? { reason: typeof close.reason === 'string' ? close.reason : null, note: typeof close.note === 'string' ? close.note : null, at: close.at ?? null } : null
}
const s = (v) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v))
const later = (a, b) => (Date.parse(b ?? '') > Date.parse(a ?? '') ? b : a ?? b)

// landed.jsonl: one detail record per landing (a retried flush may append a task twice; the
// card picks the line whose head matches the checkpoint, else the last one). Bad lines skipped.
function landedDetail(p) {
  let text = ''
  try { text = readFileSync(join(p, 'landed.jsonl'), 'utf8') } catch { return [] }
  const out = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let d
    try { d = JSON.parse(line) } catch { continue }
    if (!isObj(d) || typeof d.id !== 'string') continue
    out.push({ id: d.id, repo: d.repo ?? null, status: d.status ?? null, title: d.title ?? null, headSha: d.headSha ?? null, summary: d.summary ?? null,
      commits: Array.isArray(d.commits) ? d.commits.length : null, files: Array.isArray(d.files) ? d.files.length : null, attempt: num(d.attempt), at: d.at ?? null })
  }
  return out
}

// `only(name, path)`, when given, picks the run dirs to read (scripts/live.mjs reads the recent ones only).
export function loadRuns(dir, { only = null } = {}) {
  const runs = []
  for (const name of subdirs(dir)) {
    const p = join(dir, name)
    if (!isRunDir(p)) continue
    if (only && !only(name, p)) continue
    const hasRun = existsSync(join(p, 'run.json'))
    const rj = hasRun ? readJson(join(p, 'run.json')) : null
    const run = isObj(rj) ? rj : {}
    const events = []
    const seen = new Set()
    let badLines = 0, duplicates = 0
    for (const file of eventFiles(p)) {
      let text = ''
      try { text = readFileSync(file, 'utf8') } catch { text = '' }
      for (const line of text.split('\n')) {
        if (!line.trim()) continue
        let ev
        try { ev = JSON.parse(line) } catch { badLines++; continue }
        if (!isObj(ev)) { badLines++; continue }
        const seq = num(ev.seq)
        if (seq !== null) {
          // a retried flush: first seen wins. Keyed per attempt — a relaunch under the same runId
          // without a checkpoint starts its sequence again at 1, and a resumed one continues from
          // its checkpoint's, which an earlier attempt may have passed: those are not duplicates.
          const key = `${attemptOf(ev)}:${seq}`
          if (seen.has(key)) { duplicates++; continue }
          seen.add(key)
        }
        events.push(ev)
      }
    }
    events.sort((a, b) => attemptOf(a) - attemptOf(b) || (num(a.seq) ?? Infinity) - (num(b.seq) ?? Infinity))
    const start = events.find((e) => e.type === 'run.start') || {}
    const meta = { ...(isObj(start.meta) ? start.meta : {}), ...(isObj(run.meta) ? run.meta : {}) }
    let mtime = null
    try { mtime = lstatSync(p).mtime.toISOString() } catch {}
    // a run.close is no work: a closed run's last write stays its loop's, so closing an older run
    // never makes it its project's latest
    const lastAt = events.reduce((a, e) => (e.type === 'run.close' ? a : later(a, e.at)), null)
    runs.push({
      runId: String(run.runId ?? name),
      dirName: name,
      project: run.project ?? start.project ?? null,
      meta,
      startedAt: run.startedAt ?? events[0]?.at ?? mtime,
      updatedAt: later(run.updatedAt, lastAt) ?? mtime, // a chunk can land after run.json's last write
      ...statusOf(run, events),
      closed: closeOf(events),
      summary: isObj(run.summary) ? run.summary : null,
      checkpoint: isObj(run.checkpoint) ? run.checkpoint : null,
      landed: landedDetail(p),
      badLines,
      duplicates,
      leftovers: leftovers(p),
      events,
    })
  }
  runs.sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')))
  return runs
}

// ── close ──
export const CLOSE_REASONS = ['shipped', 'superseded', 'abandoned']
const MAX_NOTE = 300
const agoText = (ms) => (ms < 3600000 ? `${Math.floor(ms / 60000)} min` : ms < 48 * 3600000 ? `${Math.floor(ms / 3600000)} h` : `${Math.floor(ms / DAY)} days`)

// Closes the run <runId> under <dir> (its runId or its directory's name): one run.close event, the
// next in its newest session's sequence, in a chunk of its own, written whole (a temp file renamed).
// → {file, event} · {already: true, closed} when it is closed already (nothing written) · {error}
// for a reason not in CLOSE_REASONS, a note that is not one line of at most MAX_NOTE characters, no
// such run, or a run still writing its journal (running, written to within STALE_HOURS).
export function closeRun(dir, runId, { reason, note = null, now = Date.now(), by = 'manager close-run' } = {}) {
  if (!CLOSE_REASONS.includes(reason)) return { error: `reason: expected one of ${CLOSE_REASONS.join(', ')}` }
  if (note !== null && (typeof note !== 'string' || !note.trim() || note.length > MAX_NOTE || /[\u0000-\u001f\u007f]/.test(note))) {
    return { error: `note: expected one line of at most ${MAX_NOTE} characters` }
  }
  const run = loadRuns(dir).find((r) => r.runId === runId || r.dirName === runId)
  if (!run) return { error: `no run ${runId} under ${dir}` }
  if (run.closed) return { already: true, closed: run.closed }
  const silent = now - Date.parse(run.updatedAt ?? '')
  if (run.status === 'running' && !(silent > STALE_HOURS * 3600000)) {
    return { error: `${runId} is still writing its journal (last write ${Number.isFinite(silent) ? `${agoText(silent)} ago` : 'unknown'}): let it finish, or stop its session, before closing it` }
  }
  const attempt = run.events.length ? Math.max(...run.events.map(attemptOf)) : 1
  const seq = Math.max(0, ...run.events.filter((e) => attemptOf(e) === attempt).map((e) => num(e.seq) ?? 0)) + 1
  const event = { seq, type: 'run.close', at: new Date(now).toISOString(), attempt, reason, note: note === null ? null : note.trim(), by }
  const file = join(dir, run.dirName, 'events', `${String(seq).padStart(8, '0')}.close${attempt > 1 ? `.a${attempt}` : ''}.jsonl`)
  if (existsSync(file)) return { error: `${file} exists already` }
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}`
  writeFileSync(tmp, `${JSON.stringify(event)}\n`)
  renameSync(tmp, file)
  return { file, event }
}

export function loadLedgers(dir) {
  if (!dir || !existsSync(dir)) return []
  const out = []
  let names = []
  try { names = readdirSync(dir).filter((n) => n.endsWith('.json')) } catch {}
  for (const n of names.sort().reverse()) {
    const l = readJson(join(dir, n))
    if (isObj(l)) out.push({ file: n, ...l })
  }
  return out
}

// ── aggregate ──

export function finalTokens(run) {
  const end = [...run.events].reverse().find((e) => e.type === 'run.end')
  const toks = run.events.map((e) => num(e.tok)).filter((t) => t !== null)
  return num(end?.tokens) ?? num(run.summary?.totalOutputTokens) ?? (toks.length ? Math.max(...toks) : null)
}

function runFacts(run) {
  const ev = run.events
  const taskRepo = {}
  const tasks = new Set()
  for (const e of ev) {
    if (e.task != null && e.repo != null && ['route', 'dispatch', 'settle'].includes(e.type)) taskRepo[e.task] = e.repo
    if (e.task != null && ['dispatch', 'settle'].includes(e.type)) tasks.add(String(e.task))
  }
  // first-round pass: per (task, per-task stage), the reviews at the lowest round all PASS.
  // A discarded round (reviewParallel: a quality verdict made stale by a spec fix that moved the
  // head, or rounds started next to a precheck that failed) never counted, so it is skipped.
  const firstRound = {}
  for (const e of ev) {
    if (e.type !== 'review' || e.task == null || e.stage === 'terminal' || e.discarded === true) continue
    const k = `${e.task}|${e.stage}`
    const r = num(e.round) ?? 0
    const f = firstRound[k]
    if (!f || r < f.round) firstRound[k] = { round: r, pass: e.verdict === 'PASS' }
    else if (r === f.round) f.pass = f.pass && e.verdict === 'PASS'
  }
  const fr = Object.values(firstRound)
  // A task's repo. A terminal slot (`<repo>:final`) emits no route, dispatch or settle, so its
  // reviews and guards are placed by their id; without it they belonged to no repo at all.
  const repoOf = (e) => e.repo ?? taskRepo[e.task] ?? (/^(.+):final$/.exec(String(e.task ?? '')) || [])[1]
  // Where each repo's terminal sweep RE-FLAGGED it, latest position (events are in order): a
  // blocking terminal review, even one a fix then cleared, or a FAIL verdict. A sweep that died
  // or whose reviewers were unavailable flagged nothing: a harness failure, not a re-flag.
  const reflaggedAt = {}
  ev.forEach((e, i) => {
    const flagged = (e.type === 'terminal' && e.verdict === 'FAIL') || (e.type === 'review' && e.stage === 'terminal' && e.verdict === 'FAIL' && e.discarded !== true)
    const repo = flagged ? repoOf(e) : null
    if (repo != null) reflaggedAt[repo] = i
  })
  // verify overturns, attributed to the persona(s) whose gating findings were checked
  const overturned = {}
  for (const e of ev) {
    if (e.type !== 'verify') continue
    let who = e.persona
    if (who == null) {
      const ps = [...new Set(ev.filter((r) => r.type === 'review' && r.discarded !== true && r.task === e.task && r.stage === e.stage
        && (num(r.round) ?? 0) === (num(e.round) ?? 0) && (num(r.gating) ?? 0) > 0).map((r) => r.persona))]
      who = ps.length === 1 ? ps[0] : ps.length ? `${e.stage} panel (${ps.join('+')})` : `${e.stage} (persona unknown)`
    }
    const o = (overturned[who] ||= { overturned: 0, checked: 0 })
    o.overturned += num(e.overturned) ?? 0
    o.checked += (num(e.overturned) ?? 0) + (num(e.confirmed) ?? 0)
  }
  const fixes = {}
  for (const e of ev) if (e.type === 'fix') fixes[e.model ?? 'unknown'] = (fixes[e.model ?? 'unknown'] || 0) + 1
  const escal = {}
  for (const e of ev) if (e.type === 'escalate') { const k = `${e.from ?? '?'}→${e.to ?? '?'}`; escal[k] = (escal[k] || 0) + 1 }
  // Per-task guard PASSes (the terminal sweep's own guard judges the sweep's fixes: the sweep
  // cannot re-flag itself), and those whose repo the sweep re-flagged AFTER the pass. Per repo,
  // not per finding: review events carry counts, not locations, so a pass in a repo re-flagged
  // for something else still counts. Read the second number as an upper bound.
  const guards = []
  ev.forEach((e, i) => { if (e.type === 'guard' && e.decision === 'PASS' && e.stage !== 'terminal') guards.push([e, i]) })
  // Execution policies (0.16.0): per policy a task RAN under, its tasks, first-round passes and fix
  // dispatches; and the mix `auto` would have picked (the shadow record). A run older than 0.16.0
  // carries no policy on its route events: every task of it ran balanced, and no auto pick exists.
  const policyOf = policyMap(ev)
  const byPolicy = {}
  for (const t of tasks) (byPolicy[policyOf[t] || 'balanced'] ||= { tasks: 0, firstRoundPassed: 0, firstRoundTotal: 0, fixes: 0 }).tasks++
  for (const [k, f] of Object.entries(firstRound)) {
    const b = (byPolicy[policyOf[k.split('|')[0]] || 'balanced'] ||= { tasks: 0, firstRoundPassed: 0, firstRoundTotal: 0, fixes: 0 })
    b.firstRoundTotal++
    if (f.pass) b.firstRoundPassed++
  }
  for (const e of ev) if (e.type === 'fix' && e.task != null && byPolicy[policyOf[e.task] || 'balanced']) byPolicy[policyOf[e.task] || 'balanced'].fixes++
  const autoPolicy = {}
  for (const e of ev) if (e.type === 'route' && typeof e.autoPolicy === 'string') autoPolicy[e.autoPolicy] = (autoPolicy[e.autoPolicy] || 0) + 1
  return {
    tasks: tasks.size,
    firstRound: { passed: fr.filter((f) => f.pass).length, total: fr.length },
    fixes,
    escal,
    guardPass: guards.length,
    guardReflagged: guards.filter(([g, i]) => reflaggedAt[repoOf(g)] > i).length,
    overturned,
    replans: ev.filter((e) => e.type === 'replan').length,
    halted: run.status === 'halted' || ev.some((e) => e.type === 'halt'),
    tokens: finalTokens(run),
    cost: run.cost || null,
    byPolicy,
    autoPolicy,
  }
}
// task → the policy it ran under, from its (last) route event; absent before 0.16.0
function policyMap(ev) {
  const o = {}
  for (const e of ev) if (e.type === 'route' && e.task != null && typeof e.policy === 'string') o[String(e.task)] = e.policy
  return o
}

const addInto = (dst, src) => { for (const [k, v] of Object.entries(src)) dst[k] = (dst[k] || 0) + v }
const round2 = (n) => Math.round(n * 100) / 100

// ── cost: the run's bill, from its transcripts, joined to its journal ──
// Each dispatch is attributed by its label (scripts/economy/runs.mjs `attribute`) to a kind, a task,
// a repo and a review lens; a task's repo comes from the journal. Coverage counts the tasks the
// journal says were dispatched whose implementer has a transcript: what the join could see.
export function costOf(run, bill) {
  const ev = run.events
  const ctx = labelContext(ev)
  const { taskRepo } = ctx
  const policyOf = policyMap(ev)
  const list = (bill ? bill.dispatches : []).map((d) => {
    const a = attributeIn(d.label, ctx)
    const repo = a.repo
    // a task's dispatches by the policy it ran under (balanced before 0.16.0); run-level work has none
    const policy = a.task != null && taskRepo[a.task] != null && !/:final$/.test(a.task) ? policyOf[a.task] || 'balanced' : null
    // every review persona is one kind, review: the lens split names each (#56 c)
    return { label: d.label, kind: a.lens ? 'review' : a.kind, task: a.task, repo, lens: a.lens, policy, tier: d.tier, agentType: d.agentType, usage: d.usage, effective: d.effective, pricedBy: d.pricedBy }
  })
  const dispatched = new Set(ev.filter((e) => e.type === 'dispatch' && e.task != null).map((e) => s(e.task)))
  const costCoverage = { dispatched: dispatched.size, matched: [...dispatched].filter((t) => list.some((d) => d.kind === 'impl' && d.task === t)).length }
  if (!list.length) return { cost: null, costCoverage }
  const by = (key) => {
    const o = {}
    for (const d of list) if (d[key] != null) o[d[key]] = round2((o[d[key]] || 0) + d.effective)
    return o
  }
  const effective = round2(list.reduce((a, d) => a + d.effective, 0))
  const output = list.reduce((a, d) => a + (d.usage.output || 0), 0) * 5
  return {
    cost: { effective, output, dispatches: list.length, fallbackPriced: list.filter((d) => d.pricedBy === 'fallback').length,
      byKind: by('kind'), byTier: by('tier'), byLens: by('lens'), byRepo: by('repo'), byTask: by('task'), byPolicy: by('policy'), list },
    costCoverage,
  }
}

export function aggregate(runs) {
  const groups = new Map()
  for (const run of runs) {
    const version = run.meta.grimoireVersion ?? 'unknown'
    const briefsHash = run.meta.briefsHash ?? 'unknown'
    const key = `${version}\u0000${briefsHash}`
    if (!groups.has(key)) groups.set(key, {
      version, briefsHash, runs: 0, runIds: [], tasks: 0,
      firstRound: { passed: 0, total: 0 }, firstRoundPassRate: null,
      fixRoundsByModel: {}, guardPass: 0, guardPassReflagged: 0, overturnedByPersona: {},
      escalations: 0, escalationsByPath: {}, replans: 0, halts: 0,
      tokensPerRun: { avg: null, max: null, values: [] }, skippedLines: 0,
      costRuns: 0, costPerRun: { avg: null, max: null, values: [] }, costByTier: {}, costByLens: {}, costByKind: {},
      byPolicy: {}, autoPolicyMix: {}, costByPolicy: {},
    })
    const g = groups.get(key)
    const f = runFacts(run)
    g.runs++
    g.runIds.push(run.runId)
    g.tasks += f.tasks
    g.firstRound.passed += f.firstRound.passed
    g.firstRound.total += f.firstRound.total
    addInto(g.fixRoundsByModel, f.fixes)
    addInto(g.escalationsByPath, f.escal)
    g.escalations += Object.values(f.escal).reduce((a, b) => a + b, 0)
    g.guardPass += f.guardPass
    g.guardPassReflagged += f.guardReflagged
    for (const [p, o] of Object.entries(f.overturned)) {
      const d = (g.overturnedByPersona[p] ||= { overturned: 0, checked: 0 })
      d.overturned += o.overturned
      d.checked += o.checked
    }
    for (const [p, b] of Object.entries(f.byPolicy)) addInto((g.byPolicy[p] ||= { tasks: 0, firstRoundPassed: 0, firstRoundTotal: 0, fixes: 0 }), b)
    addInto(g.autoPolicyMix, f.autoPolicy)
    g.replans += f.replans
    g.halts += f.halted ? 1 : 0
    if (f.tokens !== null) g.tokensPerRun.values.push(f.tokens)
    if (f.cost) {
      g.costRuns++
      g.costPerRun.values.push(f.cost.effective)
      for (const [dst, src] of [[g.costByTier, f.cost.byTier], [g.costByLens, f.cost.byLens], [g.costByKind, f.cost.byKind], [g.costByPolicy, f.cost.byPolicy || {}]])
        for (const [k, v] of Object.entries(src)) dst[k] = round2((dst[k] || 0) + v)
    }
    g.skippedLines += run.badLines
  }
  const out = [...groups.values()]
  for (const g of out) {
    g.firstRoundPassRate = g.firstRound.total ? g.firstRound.passed / g.firstRound.total : null
    const v = g.tokensPerRun.values
    if (v.length) { g.tokensPerRun.avg = Math.round(v.reduce((a, b) => a + b, 0) / v.length); g.tokensPerRun.max = Math.max(...v) }
    const c = g.costPerRun.values
    if (c.length) { g.costPerRun.avg = Math.round(c.reduce((a, b) => a + b, 0) / c.length); g.costPerRun.max = Math.max(...c) }
  }
  const unk = (v) => (v === 'unknown' ? 1 : 0) // runs without meta sort last
  out.sort((a, b) => unk(a.version) - unk(b.version) || b.version.localeCompare(a.version, undefined, { numeric: true }) || a.briefsHash.localeCompare(b.briefsHash))
  return out
}

// ── outcomes: did the runs deliver? ──
// One row per run: how it ended, what it landed, what it cost, why it stopped, and whether its own
// journal is complete. scorecard() sums the rows; the page runs the same function over the rows its
// filters keep, so the CLI and the page never disagree.
export const LANDED = ['DONE', 'DONE_WITH_CONCERNS', 'DONE_PENDING_GATE'] // the engine's landed statuses
export const STALE_HOURS = 12 // a "running" run with no journal write for this long: its session most likely died

// A run's task counts, and where they come from: the newest session's run.end, else run.json's
// summary (both the engine's own count: a BLOCKED settle is failed there, blocked is what never
// ran), else each task's last settle (`settles`, for a run still writing or whose end was lost).
export function outcomeTasks(run) {
  const ev = run.events
  const sm = run.summary || {}
  const lastAttempt = ev.length ? Math.max(...ev.map(attemptOf)) : 1
  const end = [...ev].reverse().find((e) => e.type === 'run.end' && attemptOf(e) === lastAttempt)
  const lastSettle = new Map()
  const seen = new Set()
  for (const e of ev) {
    if (e.type === 'settle' && e.task != null) lastSettle.set(String(e.task), String(e.status))
    if (e.task != null && (e.type === 'dispatch' || e.type === 'settle')) seen.add(String(e.task))
  }
  const settled = [...lastSettle.values()]
  const n = (v) => num(v) ?? (Array.isArray(v) ? v.length : null)
  const src = end || (run.summary ? { done: sm.done, failed: sm.failed ?? sm.needsAttention, blocked: sm.blocked, stillRunning: sm.stillRunning } : null)
  const tasks = src
    ? { landed: n(src.done) ?? 0, failed: n(src.failed) ?? 0, blocked: n(src.blocked) ?? 0, inFlight: n(src.stillRunning) ?? 0 }
    : { landed: settled.filter((x) => LANDED.includes(x)).length, failed: settled.filter((x) => !LANDED.includes(x) && x !== 'BLOCKED').length,
      blocked: settled.filter((x) => x === 'BLOCKED').length, inFlight: Math.max(0, seen.size - lastSettle.size) }
  return { tasks, source: end ? 'run.end' : src ? 'summary' : 'settles' }
}

export function runOutcome(run, now = Date.now()) {
  const ev = run.events
  const f = runFacts(run)
  const sm = run.summary || {}
  const lastAttempt = ev.length ? Math.max(...ev.map(attemptOf)) : 1
  const end = [...ev].reverse().find((e) => e.type === 'run.end' && attemptOf(e) === lastAttempt)
  const count = (t) => ev.filter((e) => e.type === t).length
  // tasks: the newest session's run.end, else run.json's summary, else each task's last settle
  const lastSettle = new Map()
  for (const e of ev) if (e.type === 'settle' && e.task != null) lastSettle.set(String(e.task), String(e.status))
  const { tasks } = outcomeTasks(run)
  const gatePrs = new Set(ev.filter((e) => e.type === 'gate' && e.prUrl).map((e) => String(e.prUrl)))
  const prs = num(end?.prs) ?? num(sm.prs) ?? (Array.isArray(sm.prUrls) ? sm.prUrls.length : gatePrs.size)
  // every halt, in any session; a pre-0.9.0 run.json holds a bare reason and its halt event no kind
  const halts = ev.filter((e) => e.type === 'halt').map((e) => ({ kind: e.kind || null, reason: s(e.reason), attempt: attemptOf(e) }))
  if (!halts.length && sm.halt) halts.push({ kind: (isObj(sm.halt) && sm.halt.kind) || null, reason: s(isObj(sm.halt) ? sm.halt.reason : sm.halt), attempt: lastAttempt })
  // active time: each session's first to last journal write, summed (the gaps between sessions are not work)
  const spans = {}
  for (const e of ev) {
    const t = Date.parse(e.at ?? '')
    if (!Number.isFinite(t) || e.type === 'run.close') continue // a close, written days later, is no work
    const a = (spans[attemptOf(e)] ||= { from: t, to: t })
    a.from = Math.min(a.from, t)
    a.to = Math.max(a.to, t)
  }
  const activeMin = Object.keys(spans).length ? Math.round(Object.values(spans).reduce((m, a) => m + a.to - a.from, 0) / 60000) : null
  // events the journal lost: gaps in seq within a session, and before the first session's first event
  // when that event is not its run.start (a session opens with run.start; one resumed under a new
  // runId, from a PR's state marker, starts it past 1 and has lost nothing)
  const seqs = {}
  for (const e of ev) if (num(e.seq) !== null) (seqs[attemptOf(e)] ||= []).push(e.seq)
  const firstAttempt = Math.min(...Object.keys(seqs).map(Number))
  const opensWithStart = ev.some((e) => e.type === 'run.start' && attemptOf(e) === firstAttempt && e.seq === Math.min(...(seqs[firstAttempt] || [])))
  let missingEvents = 0
  for (const [a, list] of Object.entries(seqs)) {
    list.sort((x, y) => x - y)
    if (Number(a) === firstAttempt && !opensWithStart) missingEvents += list[0] - 1
    for (let i = 1; i < list.length; i++) missingEvents += Math.max(0, list[i] - list[i - 1] - 1)
  }
  // credentials the loop masked in its records (0.77.0): an agent read a live one, so it is rotated.
  // The redacted events say where; a journal that lost them falls back on run.json's summary total.
  const masks = ev.filter((e) => e.type === 'redacted' && num(e.count) !== null && e.count > 0)
  const redacted = { count: masks.length ? masks.reduce((n, e) => n + e.count, 0) : num(sm.redacted) ?? 0, where: [...new Set(masks.map(maskedWhere))] }
  const personas = {}
  for (const e of ev) {
    if (e.type !== 'review' || e.discarded === true || e.persona == null) continue
    const p = (personas[s(e.persona)] ||= { reviews: 0, fails: 0, overturned: 0, checked: 0 })
    p.reviews++
    if (e.verdict === 'FAIL') p.fails++
  }
  for (const [p, o] of Object.entries(f.overturned)) Object.assign((personas[p] ||= { reviews: 0, fails: 0, overturned: 0, checked: 0 }), { overturned: o.overturned, checked: o.checked })
  const repos = {}
  const repoOf = (r) => (repos[s(r)] ||= { landed: 0, notLanded: 0, gatesPassed: 0, gatesFailed: 0, gatesNA: 0, lateWriters: 0, wedged: 0, terminal: null })
  const taskRepo = {}
  for (const e of ev) if (e.task != null && e.repo != null) taskRepo[s(e.task)] = e.repo
  for (const [t, st] of lastSettle) if (taskRepo[t] != null) repoOf(taskRepo[t])[LANDED.includes(st) ? 'landed' : 'notLanded']++
  for (const e of ev) {
    if (e.type === 'gate' && e.repo != null) repoOf(e.repo)[e.applies === false ? 'gatesNA' : LANDED.includes(e.status) ? 'gatesPassed' : 'gatesFailed']++
    if (e.type === 'terminal' && e.repo != null) repoOf(e.repo).terminal = s(e.verdict)
    // writers past their soft limit, and past their hard one: a repo whose tasks keep running late
    // needs a longer limit (timeoutMin) or a long check moved out of its tasks into its gate
    const wRepo = e.repo ?? taskRepo[s(e.task)]
    if (e.type === 'late' && e.kind === 'writer' && wRepo != null) repoOf(wRepo).lateWriters++
    if (e.type === 'wedged' && wRepo != null) repoOf(wRepo).wedged++
  }
  const updated = Date.parse(run.updatedAt ?? '')
  return {
    runId: run.runId, project: run.project ?? null, engine: run.meta.engine ?? null, version: run.meta.grimoireVersion ?? 'unknown', briefs: run.meta.briefsHash ?? 'unknown',
    startedAt: run.startedAt ?? null, updatedAt: run.updatedAt ?? null,
    status: run.status, stale: run.status === 'running' && Number.isFinite(updated) && now - updated > STALE_HOURS * 3600000, closed: run.closed ?? null,
    attempts: Object.keys(seqs).length || 1, activeMin,
    tasks, prs, firstRound: f.firstRound, fixes: count('fix'), escalations: count('escalate'), replans: f.replans,
    // late: every agent past its soft limit (readers, fixes and ships too); lateImpl: implementer dispatches only
    dispatches: count('dispatch'), late: count('late'), lateImpl: ev.filter((e) => e.type === 'late' && /^impl:/.test(s(e.label))).length, wedged: count('wedged'),
    tokens: f.tokens, tokensPerLanded: f.tokens !== null && tasks.landed ? Math.round(f.tokens / tasks.landed) : null,
    // the real bill (cache included), from the transcripts; null when they are not on this machine
    cost: f.cost ? { effective: f.cost.effective, output: f.cost.output, dispatches: f.cost.dispatches, fallbackPriced: f.cost.fallbackPriced,
      perLanded: tasks.landed ? Math.round(f.cost.effective / tasks.landed) : null,
      byKind: f.cost.byKind, byTier: f.cost.byTier, byLens: f.cost.byLens, byRepo: f.cost.byRepo, byTask: f.cost.byTask } : null,
    costCoverage: run.costCoverage || { dispatched: 0, matched: 0 },
    halts, personas, repos, redacted,
    journal: { missingEvents, leftovers: run.leftovers?.length ?? 0, badLines: run.badLines ?? 0, statusNote: run.statusNote ?? null },
  }
}

// A redacted event's place, in words: "settle reason of #12", "pr body of api", "ledger learnings text".
const maskedWhere = (e) => `${s(e.where).split('.').join(' ')}${e.task != null ? ` of ${s(e.task)}` : e.repo != null ? ` of ${s(e.repo)}` : ''}`
// The line the logs page and the manager print for a run that masked credentials, null for none:
// "2 credentials masked: settle reason of #12, pr body of api". Its places are capped at three.
export function maskedLine(o) {
  const n = num(o && o.redacted && o.redacted.count) || 0
  if (!n) return null
  const where = Array.isArray(o.redacted.where) ? o.redacted.where : []
  const shown = where.slice(0, 3).join(', ') + (where.length > 3 ? ` and ${where.length - 3} more` : '')
  return `${n} credential${n === 1 ? '' : 's'} masked${shown ? `: ${shown}` : ''}`
}

// Sums outcome rows. Self-contained on purpose: the page embeds its source and runs it over the rows
// its filters keep. Rates are null when nothing counts toward them, never 0.
export function scorecard(rows) {
  const sum = (f) => rows.reduce((a, r) => a + (f(r) || 0), 0)
  const rate = (a, b) => (b ? a / b : null)
  const median = (xs) => {
    const v = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b)
    return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2)) : null
  }
  const by = (st) => rows.filter((r) => r.status === st).length
  const drained = by('drained'), halted = by('halted'), closed = by('closed')
  const closeReasons = {}
  for (const r of rows) if (r.status === 'closed') { const k = r.closed?.reason || 'unknown'; closeReasons[k] = (closeReasons[k] || 0) + 1 }
  const tasks = { landed: sum((r) => r.tasks.landed), failed: sum((r) => r.tasks.failed), blocked: sum((r) => r.tasks.blocked), inFlight: sum((r) => r.tasks.inFlight) }
  const redacted = { count: sum((r) => (r.redacted ? r.redacted.count : 0)), runs: rows.filter((r) => r.redacted && r.redacted.count > 0).length }
  const firstRound = { passed: sum((r) => r.firstRound.passed), total: sum((r) => r.firstRound.total) }
  const haltKinds = {}
  for (const r of rows) for (const h of [...r.halts].reverse()) {
    const k = (haltKinds[h.kind || 'unclassified'] ||= { count: 0, resumedToDrain: 0, runs: [], lastReason: null })
    k.count++
    if (r.status === 'drained') k.resumedToDrain++
    if (!k.runs.includes(r.runId)) k.runs.push(r.runId)
    k.lastReason ||= h.reason // rows come newest first, each run's halts newest first
  }
  const merge = (key) => {
    const out = {}
    for (const r of rows) for (const [name, o] of Object.entries(r[key])) {
      const d = (out[name] ||= {})
      for (const [k, v] of Object.entries(o)) if (typeof v === 'number') d[k] = (d[k] || 0) + v
    }
    return out
  }
  const dispatches = sum((r) => r.dispatches)
  // the real bill over the rows that have one; maps summed key by key
  const costed = rows.filter((r) => r.cost)
  const sumMap = (key) => {
    const out = {}
    for (const r of costed) for (const [k, v] of Object.entries(r.cost[key] || {})) out[k] = Math.round(((out[k] || 0) + v) * 100) / 100
    return out
  }
  const cov = { dispatched: sum((r) => r.costCoverage && r.costCoverage.dispatched), matched: sum((r) => r.costCoverage && r.costCoverage.matched) }
  return {
    runs: rows.length, drained, halted, closed, closeReasons: Object.fromEntries(Object.entries(closeReasons).sort(([a], [b]) => a.localeCompare(b))), running: rows.filter((r) => r.status === 'running' && !r.stale).length, stale: rows.filter((r) => r.stale).length,
    runSuccess: rate(drained, drained + halted),
    cleanDrains: rows.filter((r) => r.status === 'drained' && !r.tasks.failed && !r.tasks.blocked).length,
    tasks, landingRate: rate(tasks.landed, tasks.landed + tasks.failed + tasks.blocked),
    firstRound, firstRoundRate: rate(firstRound.passed, firstRound.total),
    prs: sum((r) => r.prs), fixes: sum((r) => r.fixes), escalations: sum((r) => r.escalations), replans: sum((r) => r.replans),
    dispatches, late: sum((r) => r.late), lateImpl: sum((r) => r.lateImpl), lateShare: rate(sum((r) => r.lateImpl), dispatches), wedged: sum((r) => r.wedged),
    halts: sum((r) => r.halts.length), haltKinds, redacted,
    medianActiveMin: median(rows.map((r) => r.activeMin)), medianTokensPerLanded: median(rows.map((r) => r.tokensPerLanded)),
    tokens: sum((r) => r.tokens),
    cost: { runs: costed.length, effective: Math.round(costed.reduce((a, r) => a + r.cost.effective, 0) * 100) / 100, output: costed.reduce((a, r) => a + r.cost.output, 0),
      dispatches: costed.reduce((a, r) => a + r.cost.dispatches, 0), fallbackPriced: costed.reduce((a, r) => a + (r.cost.fallbackPriced || 0), 0),
      byKind: sumMap('byKind'), byTier: sumMap('byTier'), byLens: sumMap('byLens'), byRepo: sumMap('byRepo') },
    costCoverage: rate(cov.matched, cov.dispatched), costCoverageCounts: cov,
    medianCostPerLanded: median(costed.map((r) => r.cost.perLanded)),
    personas: merge('personas'), repos: merge('repos'),
    journal: { runsIncomplete: rows.filter((r) => r.journal.missingEvents || r.journal.leftovers || r.journal.badLines).length,
      missingEvents: sum((r) => r.journal.missingEvents), leftovers: sum((r) => r.journal.leftovers), statusRepaired: rows.filter((r) => r.journal.statusNote).length },
  }
}

function scorecardText(sc) {
  const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`)
  const kinds = Object.entries(sc.haltKinds).map(([k, v]) => `${k} ${v.count}${v.resumedToDrain ? ` (${v.resumedToDrain} resumed to a drain)` : ''}`).join(', ') || 'none'
  return [
    `outcomes: ${sc.runs} run${sc.runs === 1 ? '' : 's'} · drained ${sc.drained} · halted ${sc.halted}${sc.closed ? ` · closed ${sc.closed}` : ''} · running ${sc.running} · stale ${sc.stale} (no write for ${STALE_HOURS} h)`,
    ...(sc.closed ? [`  closed ${sc.closed}: ${Object.entries(sc.closeReasons).map(([k, v]) => `${k} ${v}`).join(', ')}`] : []),
    `  run success ${pct(sc.runSuccess)} of finished runs · clean drains ${sc.cleanDrains} · PRs ${sc.prs}`,
    `  tasks landed ${sc.tasks.landed} · failed ${sc.tasks.failed} · blocked ${sc.tasks.blocked} → landing rate ${pct(sc.landingRate)}`,
    `  halts ${sc.halts}: ${kinds}`,
    ...(sc.redacted && sc.redacted.count ? [`  credentials masked ${sc.redacted.count} in ${sc.redacted.runs} run${sc.redacted.runs === 1 ? '' : 's'}: an agent read a live one, rotate it (each run's redacted events say where)`] : []),
    `  median active time/run ${sc.medianActiveMin ?? 'n/a'} min · median output tokens/landed task ${sc.medianTokensPerLanded ?? 'n/a'} · implementers past the soft limit ${sc.lateImpl}/${sc.dispatches} (${sc.late} agents in all)`,
    ...lateRepoLines(sc.repos),
    ...costLines(sc),
    `  journal: ${sc.journal.runsIncomplete} run(s) incomplete (${sc.journal.missingEvents} event(s) missing, ${sc.journal.leftovers} unfinished write(s)) · ${sc.journal.statusRepaired} status(es) taken from run.end`,
  ].join('\n')
}

// Learned environment facts active for at least this many of their repo's folds count as durable.
const DURABLE_FOLDS = 10
const learnedFactsText = (learned) => learned.map((f) => `  learned fact (${f.repo}, active ${f.activeFolds} folds, fired ${f.fired}/${f.exercised}): ${f.claim}`)

// The servers each role could deny, one line per role that has any: crystallize's evidence for disallowedTools.
function toolEvidenceText(tools) {
  const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
  const roles = Object.entries(tools.roles).filter(([, r]) => r.candidates.length)
  if (!roles.length) return `  tool evidence over ${n(tools.runs, 'run')}: no server to deny yet`
  const SHOWN = 6 // per role; summary --json lists them all
  // the costliest first: their deferred names, then the server's own name
  const order = (cs) => [...cs].sort((a, b) => b.deferredNameTokens - a.deferredNameTokens || a.server.localeCompare(b.server))
  const list = (cs) => `${order(cs).slice(0, SHOWN).map((c) => `${c.deny} (${c.why})`).join(', ')}${cs.length > SHOWN ? `, and ${cs.length - SHOWN} more (summary --json)` : ''}`
  return roles.map(([role, r]) => `  tool evidence over ${n(tools.runs, 'run')}: ${role} (${n(r.dispatches, 'dispatch', 'dispatches')}, ${n(r.runs, 'run')}) could deny ${list(r.candidates)}`).join('\n')
}

// The real bill (cache included) from the transcripts, largest first: crystallize cites these lines
// for routing and lens patches instead of output tokens, which are a small part of it.
const tokN = (x) => Math.round(x).toLocaleString('en-US')
const topOf = (o, k = 8) => Object.entries(o || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k).map(([name, v]) => `${name} ${tokN(v)}`).join(', ') || 'none'
function costLines(sc) {
  const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`)
  const c = sc.cost, cov = sc.costCoverageCounts
  const coverage = `cost coverage ${pct(sc.costCoverage)} (${cov.matched}/${cov.dispatched} implementer dispatches with a transcript)`
  if (!c.runs) return [`  cost: no transcripts on this machine · ${coverage}`]
  return [
    `  cost: ${tokN(c.effective)} effective tokens · output ${tokN(c.output)} (${pct(c.effective ? c.output / c.effective : null)}) · ${coverage} · median ${sc.medianCostPerLanded === null ? 'n/a' : tokN(sc.medianCostPerLanded)}/landed task${c.fallbackPriced ? ` · ${c.fallbackPriced} dispatch(es) on a model priced by fallback` : ''}`,
    `  cost by tier: ${topOf(c.byTier)}`,
    `  cost by kind: ${topOf(c.byKind)}`,
    ...(Object.keys(c.byLens).length ? [`  cost by lens: ${topOf(c.byLens)}`] : []),
    ...(Object.keys(c.byRepo).length ? [`  cost by repo: ${topOf(c.byRepo)}`] : []),
  ]
}

// The repos whose writers ran past their soft limit, worst first: crystallize reads this line to
// propose a repo's `timeoutMin` or a `gate` that takes a long check out of every task.
function lateRepoLines(repos) {
  const late = Object.entries(repos).filter(([, r]) => r.lateWriters || r.wedged).sort((a, b) => b[1].lateWriters - a[1].lateWriters || a[0].localeCompare(b[0]))
  if (!late.length) return []
  return [`  repos with writers past the soft limit: ${late.map(([name, r]) => `${name} ${r.lateWriters} late · ${r.wedged} wedged (${r.landed} landed, ${r.gatesPassed ? `${r.gatesPassed} gate(s) passed` : 'no gate passed'})`).join('; ')}`]
}

function summaryText(groups, runs, dir) {
  const skipped = runs.reduce((a, r) => a + r.badLines, 0)
  const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`)
  const kv = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'
  const lines = [`grimoire runs: ${runs.length} in ${dir}${skipped ? ` (${skipped} malformed line${skipped > 1 ? 's' : ''} skipped)` : ''}`]
  if (!runs.length) lines.push('no runs found')
  for (const g of groups) {
    lines.push('', `version ${g.version} · briefs ${g.briefsHash}`)
    lines.push(`  runs ${g.runs} · tasks ${g.tasks} · first-round pass ${pct(g.firstRoundPassRate)} (${g.firstRound.passed}/${g.firstRound.total})`)
    lines.push(`  fix rounds by model: ${kv(g.fixRoundsByModel)}`)
    lines.push(`  guard PASS ${g.guardPass} · later re-flagged by terminal ${g.guardPassReflagged}`)
    lines.push(`  overturned by verify: ${Object.entries(g.overturnedByPersona).map(([p, o]) => `${p} ${o.overturned}/${o.checked}`).join(', ') || 'none'}`)
    lines.push(`  escalations ${g.escalations}${g.escalations ? ` (${kv(g.escalationsByPath)})` : ''} · replans ${g.replans} · halts ${g.halts}`)
    lines.push(`  tokens/run: avg ${g.tokensPerRun.avg ?? 'n/a'} · max ${g.tokensPerRun.max ?? 'n/a'}`)
    lines.push(g.costRuns
      ? `  cost/run (effective): avg ${tokN(g.costPerRun.avg)} · max ${tokN(g.costPerRun.max)} over ${g.costRuns} run(s) · by tier: ${topOf(g.costByTier)}${Object.keys(g.costByLens).length ? ` · by lens: ${topOf(g.costByLens)}` : ''}`
      : '  cost/run: no transcripts on this machine')
  }
  return lines.join('\n')
}

// ── prune ──
function safeDir(dir) {
  const abs = resolve(dir)
  const inside = (root) => { const rel = relative(resolve(root), abs); return !!rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) }
  if (abs === resolve('/') || abs === resolve(homedir())) return `refusing to prune ${abs}: it is / or $HOME`
  // Inside the cwd, or inside the main checkout when the cwd is one of its linked worktrees.
  if (!inside(process.cwd()) && !inside(stateRoot())) return `refusing to prune ${abs}: it must be inside the current directory (${resolve(process.cwd())}) or its main checkout, and not the directory itself`
  return null
}

function prune(dir, days, dryRun) {
  const refusal = safeDir(dir)
  if (refusal) { console.error(refusal); process.exit(2) }
  const abs = resolve(dir)
  const cutoff = Date.now() - days * DAY
  const removed = []
  for (const name of subdirs(abs)) {
    const p = join(abs, name)
    if (!isRunDir(p)) continue // not a run dir
    const rj = readJson(join(p, 'run.json'))
    let t = Date.parse(isObj(rj) ? rj.startedAt : '')
    if (!Number.isFinite(t)) { try { t = lstatSync(p).mtimeMs } catch { continue } }
    if (t >= cutoff) continue
    if (!dryRun) rmSync(p, { recursive: true, force: true })
    removed.push({ name, startedAt: new Date(t).toISOString() })
  }
  const verb = dryRun ? 'would remove' : 'removed'
  for (const r of removed) console.log(`${verb} ${join(dir, r.name)} (started ${r.startedAt})`)
  console.log(`${verb} ${removed.length} run${removed.length === 1 ? '' : 's'} older than ${days} days from ${dir}`)
}

// ── render ──
const CSS = `
:root{--bg:#fbfbfa;--fg:#1d1d1b;--mut:#6b6a66;--card:#fff;--line:#e3e2de;--acc:#5b4bd6;--ok:#1f7a3f;--bad:#b3261e;--warn:#9a6700;--chip:#f0efeb;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#e8e6e1;--mut:#9b9a95;--card:#1f1f1d;--line:#34332f;--acc:#a79bff;--ok:#5cc47f;--bad:#ff8a80;--warn:#e0b44c;--chip:#2a2a27}}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
header h1{font-size:16px;margin:0 8px 0 0}header label{display:flex;gap:6px;align-items:center;color:var(--mut);font-size:12px}
select,input{font:inherit;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:4px 8px;max-width:100%}
main{padding:16px;max-width:1200px;margin:0 auto}section{margin:0 0 22px}h2{font-size:15px;margin:0 0 8px}h3{font-size:13px;margin:0 0 6px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}.stat b{display:block;font-size:20px}.stat span{color:var(--mut);font-size:12px}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.tag{background:var(--chip);border-radius:999px;padding:2px 9px;font-size:12px;font-family:var(--mono);overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chip{cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:999px;padding:2px 10px;font-size:12px}
.chip.on{background:var(--acc);border-color:var(--acc);color:#fff}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}table{border-collapse:collapse;width:100%;font-size:13px}
th,td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--mut);font-weight:600;font-size:12px}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}td.txt{overflow-wrap:anywhere;min-width:220px}td.mono{font-family:var(--mono);font-size:12px;white-space:nowrap}
.PASS,.DONE,.DONE_WITH_CONCERNS,.DONE_PENDING_GATE,.drained,.answered{color:var(--ok)}.FAIL,.halted,.HALT,.BLOCKED,.FAILED,.GATE_FAILED,.SHIP_FAILED,.REVIEWERS_UNAVAILABLE{color:var(--bad)}.RE_REVIEW,.REVISE,.running,.NEEDS_ATTENTION,.ADVISORY,.STILL_RUNNING,.FENCED{color:var(--warn)}.closed{color:var(--mut)}
.lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}.lane .task{border-top:1px solid var(--line);padding:6px 0;cursor:pointer}.lane .task:hover{color:var(--acc)}
details{border:1px solid var(--line);border-radius:8px;margin:6px 0;background:var(--card)}summary{cursor:pointer;padding:8px 10px;font-weight:600;overflow-wrap:anywhere}
details ol{margin:0;padding:0 10px 10px 30px}details li{margin:3px 0;overflow-wrap:anywhere}.k{font-family:var(--mono);font-size:12px;color:var(--mut)}
.stat small{display:block;color:var(--mut);font-size:11px;margin-top:2px;overflow-wrap:anywhere}.warnc{color:var(--warn)}
.bar{display:flex;align-items:center;gap:6px;white-space:nowrap}.track{display:flex;gap:2px;width:90px;height:8px}.track i{display:block;height:8px;border-radius:2px}
.track .ok{background:var(--ok)}.track .bad{background:var(--bad)}.track .warn{background:var(--warn)}.track .mut{background:var(--line)}
button.link{font:inherit;font-family:var(--mono);font-size:12px;color:var(--acc);background:none;border:0;padding:0;cursor:pointer;text-align:left;white-space:nowrap}.nowrap{white-space:nowrap}
header label{min-width:0;max-width:100%}
.muted{color:var(--mut)}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-family:var(--mono);font-size:12px;margin:0}.empty{color:var(--mut);padding:8px 0}
`

// Runs in the browser. Builds every node with textContent/append: data never reaches innerHTML.
// `score` is scorecard() itself, embedded, so the page sums its filtered rows as `summary` does.
function client(score) {
  const D = JSON.parse(document.getElementById('grimoire-data').textContent)
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, String(v))
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c))
    return el
  }
  const STATUS = ['PASS', 'FAIL', 'DONE', 'DONE_WITH_CONCERNS', 'DONE_PENDING_GATE', 'drained', 'halted', 'running', 'HALT', 'REVISE', 'RE_REVIEW', 'ADVISORY', 'BLOCKED', 'FAILED', 'GATE_FAILED', 'SHIP_FAILED', 'REVIEWERS_UNAVAILABLE', 'NEEDS_ATTENTION', 'STILL_RUNNING', 'FENCED', 'answered', 'closed']
  const LANDED = ['DONE', 'DONE_WITH_CONCERNS', 'DONE_PENDING_GATE'] // the engine's landed statuses
  const cls = (v) => (STATUS.includes(String(v)) ? String(v) : null)
  const s = (v) => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v))
  const list = (v) => (Array.isArray(v) ? v.map(s).join('; ') : s(v))
  const BASE = ['seq', 'type', 'tok', 'at']
  // the journal's causes: why a settle did not land (0.65.0), why a gate or a terminal sweep failed
  // (0.75.0); a landed or green one has no reason
  const why = (e) => (e.reason != null && e.reason !== '' ? `: ${s(e.reason)}` : '')
  const rest = (e) => { const o = {}; for (const k of Object.keys(e)) if (!BASE.includes(k)) o[k] = e[k]; return JSON.stringify(o) }
  const SUM = {
    'run.start': (e) => `${s(e.mode)} · repos: ${list(e.repos)}`,
    route: (e) => `${s(e.agent)} × ${s(e.model)}${e.fallback ? ' (fallback)' : ''} — ${s(e.reason)}`,
    dispatch: (e) => `${s(e.agent)} × ${s(e.model)} · ${s(e.lane)} · cycle ${s(e.cycle)}`,
    precheck: (e) => `${s(e.verdict)}${Array.isArray(e.problems) && e.problems.length ? ': ' + list(e.problems) : ''}`,
    review: (e) => `${s(e.stage)} · ${s(e.persona)} → ${s(e.verdict)} (gating ${s(e.gating)}, minor/nit ${s(e.polish ?? e.advisory)}, round ${s(e.round)})${e.discarded ? ` · discarded${e.reason ? `: ${s(e.reason)}` : ''}, not counted` : ''}`,
    verify: (e) => `${s(e.stage)} r${s(e.round)}: ${s(e.confirmed)} confirmed, ${s(e.overturned)} overturned${Array.isArray(e.reasons) && e.reasons.length ? ' — ' + list(e.reasons) : ''}`,
    fix: (e) => `${s(e.stage)} r${s(e.round)} · ${s(e.model)} · ${s(e.findings)} finding(s)${Array.isArray(e.issues) && e.issues.length ? ' — ' + list(e.issues) : ''}`,
    escalate: (e) => `${s(e.from)} → ${s(e.to)}: ${s(e.reason)}`,
    guard: (e) => `${s(e.stage)} r${s(e.round)} → ${s(e.decision)}: ${s(e.reason)}`,
    resolve: (e) => `${s(e.scout)} ${e.answered ? 'answered' : 'unanswered'}: ${s(e.question)}`,
    integrate: (e) => `${e.base ? `${s(e.base)} merged into the project branch: ` : ''}${s(e.status)}${e.pr ? ' · ' + s(e.pr) : ''}`,
    settle: (e) => `${s(e.repo)} → ${s(e.status)}${why(e)}`,
    replan: (e) => `#${s(e.n)} ${s(e.decision)}: ${s(e.reason)} (requeued ${s(e.requeued)})${Array.isArray(e.learnings) && e.learnings.length ? ' · learnings: ' + list(e.learnings) : ''}`,
    terminal: (e) => `${s(e.repo)} → ${s(e.verdict)}${why(e)}`,
    gate: (e) => `${s(e.repo)} → ${s(e.status)}${e.applies === false ? ' (not applicable)' : ''}${why(e)}${e.prUrl ? ' · ' + s(e.prUrl) : ''}`,
    claim: (e) => `${s(e.action)} by ${s(e.by)}`,
    // (0.77.0) a credential an agent wrote, masked where the run stored it: where and how many, never what
    redacted: (e) => `${s(e.count)} credential${e.count === 1 ? '' : 's'} masked in ${s(e.where)}`,
    budget: (e) => (e.kind === 'cost' ? `cost ${e.spent == null ? 'unread' : s(e.spent)} / ${s(e.cap)} → ${s(e.action)}` : `${s(e.spent)} / ${s(e.cap)} → ${s(e.action)}`),
    halt: (e) => `${e.kind ? `[${s(e.kind)}] ` : ''}${s(e.reason)}`,
    // 0.9.0 · run durability: late and wedged dispatches, incremental delivery, environment checks, resume
    late: (e) => `${s(e.label)} past its ${s(e.softMin)}-min soft limit${e.kind ? ` (${s(e.kind)})` : ''}: still awaited, not stopped`,
    hedge: (e) => `${s(e.label)}: a duplicate dispatch started; the first non-empty reply wins`,
    wedged: (e) => `${s(e.label)} past its ${s(e.hardMin)}-min hard limit and still running${e.repo != null ? `: ${s(e.repo)} fenced` : ''}`,
    'late-result': (e) => `${s(e.label)} returned late${e.status ? ` (${s(e.status)})` : ''} → ${e.accepted ? 'accepted' : 'discarded'}`,
    fence: (e) => `${s(e.repo)} → ${e.action === 'release' ? 'released' : e.action === 'hold' ? 'held: no dispatch into it until the late writer returns' : s(e.action)}`,
    // pushed: true · false (the push failed) · null (nothing to push: the head was already there).
    // skipped: 'ready' (the PR is out of draft, so it is the gate's: nothing pushed or rewritten) · 'lock'
    // (another ship or the gate held the repo's ship lock, or its file was missing: nothing moved) · 'unknown' (the PR could not
    // be read, so it may be ready: nothing moved). None is a failed push,
    // whatever `pushed` says.
    ship: (e) => `${s(e.repo)}${e.mode ? ` · ${s(e.mode)}` : ''} → ${e.skipped === 'ready'
      ? `skipped: its PR is out of draft and only the gate pushes to it — nothing pushed, its description left alone${e.mode === 'halt' ? ` · ${e.failedStep === 'comment' ? 'the status comment failed' : 'status comment only'}` : ' · the new work waits for the next terminal slot'}`
      : e.skipped === 'lock' ? `skipped: the ship lock was held by another ship or the gate, or its file was missing — nothing pushed or rewritten, not a failed push${e.detail ? `: ${s(e.detail)}` : ''}`
        : e.skipped === 'unknown' ? `skipped: its PR could not be read (gh failed), so it may be out of draft — nothing pushed or rewritten, not a failed push${e.detail ? `: ${s(e.detail)}` : ''}`
        : e.skipped ? `skipped (${s(e.skipped)})`
          : e.pushed === false ? `failed at ${s(e.failedStep || 'push')}${e.detail ? `: ${s(e.detail)}` : ''}` : `${e.pushed === null ? `${s(e.head ?? '?')} already on the remote` : `pushed ${s(e.head ?? e.remoteHead ?? e.pushedHead ?? '?')}`}${e.failedStep ? ` · ${s(e.failedStep)} step failed${e.detail ? `: ${s(e.detail)}` : ''}` : ''}`}${e.prUrl ? ` · ${s(e.prUrl)}${e.draft ? ' (draft)' : e.draft === false ? ' (ready)' : ''}` : ''}${e.disabled ? ` · incremental ${s(e.disabled)} disabled` : ''}`,
    // recheck: the one re-check of the checks a stall check found failing · cleared: the checks a later
    // green check found answering, which lifted the environment halt their failed re-check had latched
    env: (e) => `${s(e.when)}${e.recheck ? ' re-check' : ''}${e.why ? ` (${s(e.why)})` : ''} → ${Array.isArray(e.cleared) && e.cleared.length
      ? `ok: ${list(e.cleared)} answered again, the environment halt is lifted`
      : e.ok == null ? 'no usable report (not counted as a failure)'
        : e.ok ? (e.recheck ? 'ok: the failure was transient, the run goes on' : 'ok')
          : `FAILED${e.recheck ? ' again on the re-check' : ''}: ${list(e.failed)}`}`,
    // after a green gate: the state marker is the ready PR body's last line, exactly, or it is put back
    seal: (e) => `${s(e.repo)} → ${e.ok ? (e.already ? 'the state marker the gate kept is exact: nothing edited' : "the state marker was put back as the last line of the PR body (the gate's copy differed)") : `the state marker could not be checked${e.step ? ` (step ${s(e.step)})` : ''}${e.round != null ? `, try ${s(e.round)}` : ''}`}`,
    // at the run's end, for a repo with autoMerge 'all' (from 0.96.0): the merge queued (GitHub merges once
    // the required checks pass), merged at once, refused or failed with the step, or held with why
    automerge: (e) => `${s(e.repo)} → ${e.status === 'queued' ? `queued: GitHub merges ${s(e.url)} once its required checks pass (${s(e.method)})`
      : e.status === 'merged' ? `merged: ${s(e.url)}'s required checks had already passed (${s(e.method)})`
        : e.status === 'held' ? `held: ${s(e.reason)}; its PR waits for a person`
          : `not queued (${s(e.status)}, step ${s(e.step)}): ${s(e.reason)}`}`,
    // before the gate (from 0.42.0), in the repo that holds the design's delta: the remote's delta commits
    // brought into the checkout's run branch, or why not; `then` says what followed (the gate as before,
    // the SYNC once more, or the gate without its push)
    sync: (e) => `${s(e.repo)} → ${e.status === 'ok' ? `the remote's delta commits brought in (${e.mode === 'ff' ? 'a fast-forward' : 'a merge that changes only the delta'})${e.head ? ` @ ${s(e.head)}` : ''}` : e.status === 'none' ? 'nothing to bring: the run branch holds what the remote holds' : `${e.status === 'bad' ? `SYNC bad at ${s(e.step)}${e.reason ? `: ${s(e.reason)}` : ''}` : 'no SYNC receipt'}${e.detail ? ` · ${s(e.detail)}` : ''}${e.then === 'retry' ? ' — tried once more' : e.then === 'push-skipped' ? " — the gate's push is skipped (it would be refused)" : ''}`}`,
    // checkpoint · pr: absorbed at start, verified on the run branch; reviewed-earlier · verify-only:
    // an implementer found the work already on the branch, reviewed for this task or not yet
    absorb: (e) => `${e.source === 'reviewed-earlier' ? 'already on the branch and reviewed for this task: landed with no new review'
      : e.source === 'verify-only' ? 'already on the branch, not reviewed for this task: sent to the panel as it stands'
        : e.source === 'checkpoint' || e.source === 'pr' ? `landed in an earlier attempt, verified on the run branch (from the ${e.source === 'pr' ? 'PR state marker' : 'checkpoint'})`
          : `landed earlier, from ${s(e.source)}`}${e.head ? ` @ ${s(e.head)}` : ''}`,
    'harness-routed': (e) => `${s(e.stage)} · ${s(e.persona)} · ${s(e.severity)} at ${s(e.where)}: a harness file, routed to crystallize, not fixed on the product branch`,
    // (from 0.109.0) minor/nit findings no fix round cleared, left for a person, each named; and the
    // repo's check run alone on a FAST minor/nit fix whose guard died
    left: (e) => `${s(e.stage)} · ${s(e.count)} minor/nit finding(s) left for a person — ${s(e.why)}${Array.isArray(e.found) && e.found.length ? `: ${e.found.map((f) => `${s(f && f.at)} ${s(f && f.issue)}`).join('; ')}` : ''}`,
    check: (e) => `${s(e.stage)} r${s(e.round)} → the repo's check ${e.exit === 0 ? 'passed' : e.exit == null ? 'printed no exit status' : `exited ${s(e.exit)}`}`,
    // the data model (spec D4): a change to stored data a landed task's implementer reported (kept with
    // its reason or reverted; delta: null, 'pending' for the next ship, 'added', 'refused: …', or why it
    // is not recorded), and what a ship or seal wrote to the design's delta. Nothing here blocked the run.
    model: (e) => `${e.kept ? 'kept' : 'reverted'} ${s(e.target)}${e.op ? ` (${s(e.op)})` : ''} — ${e.reason ? s(e.reason) : 'no reason given'}${e.delta === 'pending' ? ' · for the design\'s delta' : e.delta ? ` · ${s(e.delta)}` : ''}`,
    // (from 0.33.0: `where` run-branch, with the `commit` that recorded them there, or in-place)
    delta: (e) => `${s(e.repo)} → ${e.status === 'ok' ? `${s(e.added ?? '?')} unplanned change(s) added to the design's delta${e.commit ? `, committed on the run branch (${s(e.commit)})` : e.where === 'in-place' ? ', in place (outside the shipped repositories: not committed)' : ''}${e.already ? `, ${s(e.already)} there already` : ''}${e.refused ? `, ${s(e.refused)} refused${e.detail ? `: ${s(e.detail)}` : ''}` : ''}` : e.status === 'none' ? "the design's delta is gone: nothing written" : `not written (${e.status ? s(e.status) : 'no DELTA line'})${e.detail ? `: ${s(e.detail)}` : ''} — the next ship carries them again`}`,
    // after run.end: the details of tasks that landed since the last confirmed flush, LANDED_DELTA_MAX per chunk
    'landed.flush': (e) => `${s(e.left)} landed task detail(s) still to write to landed.jsonl: one more chunk`,
    'run.end': (e) => `${s(e.status)} · done ${s(e.done)} · failed ${s(e.failed)} · blocked ${s(e.blocked)} · PRs ${s(e.prs)} · tokens ${s(e.tokens)}`,
    stuck: (e) => `${s(e.action)} · ${s(e.agentType)}@${s(e.repo)} · confidence ${s(e.confidence)} · ${s(e.reason)}`,
    'run.close': (e) => `closed (${s(e.reason)})${e.note ? `: ${s(e.note)}` : ''} · by ${s(e.by)}`,
  }
  const summarize = (e) => { try { return SUM[e.type] ? SUM[e.type](e) : rest(e) } catch { return rest(e) } }
  const verdictOf = (e) => e.verdict ?? e.decision ?? e.status ?? null

  const st = { run: D.initialRun, version: D.initialVersion || '', briefs: '', project: '', types: new Set(), q: '', task: null }
  const fmt = (n) => (typeof n === 'number' ? n.toLocaleString() : '—')
  const outOf = Object.fromEntries((D.outcomes || []).map((o) => [o.runId, o]))
  const keep = (o) => (!st.version || o.version === st.version) && (!st.briefs || o.briefs === st.briefs) && (!st.project || s(o.project) === st.project)
  const byVersion = (r) => keep({ version: r.meta.grimoireVersion ?? 'unknown', briefs: r.meta.briefsHash ?? 'unknown', project: r.project })
  const runs = () => D.runs.filter(byVersion)
  const current = () => runs().find((r) => r.runId === st.run) || runs()[0] || null

  const uniq = (a) => [...new Set(a)]
  const opt = (value, label, sel) => h('option', { value, selected: sel ? 'selected' : null }, label)
  function header() {
    const vs = uniq(D.runs.map((r) => r.meta.grimoireVersion ?? 'unknown'))
    const bs = uniq(D.runs.map((r) => r.meta.briefsHash ?? 'unknown'))
    const ps = uniq(D.runs.map((r) => s(r.project)).filter(Boolean))
    const cur = current()
    return h('header', null,
      h('h1', null, 'grimoire run log'),
      h('label', null, 'run', h('select', { onchange: (ev) => { st.run = ev.target.value; st.task = null; render() } },
        runs().map((r) => opt(r.runId, `${r.runId}${r.project ? ' · ' + r.project : ''} · ${r.status}`, cur && r.runId === cur.runId)))),
      h('label', null, 'version', h('select', { onchange: (ev) => { st.version = ev.target.value; render() } },
        opt('', 'all', !st.version), vs.map((v) => opt(v, v, v === st.version)))),
      h('label', null, 'briefs', h('select', { onchange: (ev) => { st.briefs = ev.target.value; render() } },
        opt('', 'all', !st.briefs), bs.map((v) => opt(v, v, v === st.briefs)))),
      ps.length > 1 ? h('label', null, 'project', h('select', { onchange: (ev) => { st.project = ev.target.value; render() } },
        opt('', 'all', !st.project), ps.map((v) => opt(v, v, v === st.project)))) : null,
      h('span', { class: 'muted' }, `generated ${D.generatedAt}`))
  }

  const stat = (label, value, c) => h('div', { class: 'card stat' }, h('b', { class: cls(c) }, value), h('span', null, label))

  // ── scorecard: did the runs deliver? The rows the filters keep, summed by the same function as `summary`. ──
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)
  const mins = (m) => (m == null ? '—' : m >= 90 ? `${(m / 60).toFixed(1)} h` : `${m} min`)
  const ago = (iso) => { const ms = Date.parse(D.generatedAt) - Date.parse(iso || ''); return Number.isFinite(ms) ? mins(Math.round(ms / 60000)) : '?' }
  const clipT = (v, n) => { const t = s(v); return t.length > n ? t.slice(0, n - 1) + '…' : t }
  const tile = (label, value, sub, c) => h('div', { class: 'card stat' }, h('b', { class: c || null }, value), h('span', null, label), sub ? h('small', null, sub) : null)
  // landed · failed · blocked (· in flight) as one bar, each segment titled and the counts written beside it: never color alone
  function outcomeBar(t) {
    const total = t.landed + t.failed + t.blocked + t.inFlight
    if (!total) return h('span', { class: 'muted' }, '—')
    const seg = (n, c, label) => (n ? h('i', { class: c, style: `flex:${n}`, title: `${n} ${label}` }) : null)
    return h('span', { class: 'bar', role: 'img', 'aria-label': `${t.landed} landed, ${t.failed} failed, ${t.blocked} blocked${t.inFlight ? `, ${t.inFlight} in flight` : ''}` },
      h('span', { class: 'track' }, seg(t.landed, 'ok', 'landed'), seg(t.failed, 'bad', 'failed'), seg(t.blocked, 'warn', 'blocked'), seg(t.inFlight, 'mut', 'in flight')),
      h('span', { class: 'k' }, `${t.landed} / ${t.failed} / ${t.blocked}${t.inFlight ? ` / ${t.inFlight}` : ''}`))
  }
  // cols: [heading, cell, class] — class 'num' (right-aligned) or 'txt' (wraps, never narrower than 220px)
  const table = (cols, rows, empty) => h('div', { class: 'scroll card', style: 'padding:0;margin-top:8px' }, h('table', null,
    h('thead', null, h('tr', null, cols.map(([c, , k]) => h('th', { class: k || null }, c)))),
    h('tbody', null, rows.length ? rows.map((x) => h('tr', null, cols.map(([, f, k]) => h('td', { class: k || null }, f(x)))))
      : h('tr', null, h('td', { colspan: cols.length, class: 'empty' }, empty)))))
  function scorecardPanel() {
    const rows = (D.outcomes || []).filter(keep)
    const sc = score(rows)
    const kinds = Object.entries(sc.haltKinds).sort((a, b) => b[1].count - a[1].count)
    const journalNotes = (o) => [o.journal.missingEvents ? `${o.journal.missingEvents} event(s) missing` : null, o.journal.leftovers ? `${o.journal.leftovers} unfinished write(s)` : null,
      o.journal.badLines ? `${o.journal.badLines} malformed line(s)` : null, o.journal.statusNote ? 'status from run.end' : null,
      o.redacted && o.redacted.count ? `${o.redacted.count} credential${o.redacted.count === 1 ? '' : 's'} masked: rotate` : null].filter(Boolean)
    const open = (id) => { st.run = id; st.task = null; render(); const d = document.getElementById('overview'); if (d) d.scrollIntoView() }
    const haltCell = (o) => {
      const last = o.halts[o.halts.length - 1]
      if (o.status === 'halted' && last) return h('span', { class: 'FAIL', title: last.reason }, `${last.kind ? `[${last.kind}] ` : ''}${clipT(last.reason, 110)}`)
      if (o.status === 'closed') return h('span', { class: 'closed', title: o.closed?.note || '' }, `closed: ${o.closed?.reason || 'no reason'}`)
      return o.halts.length ? h('span', { class: 'muted' }, `resumed after ${o.halts.length} halt(s)`) : '—'
    }
    return h('section', null,
      h('h2', null, `Scorecard (${sc.runs} run${sc.runs === 1 ? '' : 's'}${st.version || st.briefs || st.project ? ', filtered' : ''})`),
      h('div', { class: 'grid' },
        tile('runs', String(sc.runs), `${sc.drained} drained · ${sc.halted} halted${sc.closed ? ` · ${sc.closed} closed` : ''} · ${sc.running} running${sc.stale ? ` · ${sc.stale} stale` : ''}`),
        tile('run success', pct(sc.runSuccess), `drained, of ${sc.drained + sc.halted} finished · ${sc.cleanDrains} with nothing left open`),
        tile('task landing', pct(sc.landingRate), `${sc.tasks.landed} landed · ${sc.tasks.failed} failed · ${sc.tasks.blocked} blocked`),
        tile('1st-round review pass', pct(sc.firstRoundRate), `${sc.firstRound.passed}/${sc.firstRound.total} task stages`),
        tile('PRs opened', String(sc.prs), `${sc.fixes} fix rounds · ${sc.escalations} escalations · ${sc.replans} replans`),
        tile('halts', String(sc.halts), kinds.map(([k, v]) => `${k} ${v.count}`).join(' · ') || 'none'),
        tile('active time / run', mins(sc.medianActiveMin), 'median, first to last write of each session'),
        tile('output tokens / landed task', fmt(sc.medianTokensPerLanded), `median · ${fmt(sc.tokens)} in all`),
        tile('cost (effective tokens)', sc.cost.runs ? fmt(Math.round(sc.cost.effective)) : '—', sc.cost.runs
          ? `the dispatched agents only, not the launching session · ${pct(sc.cost.effective ? sc.cost.output / sc.cost.effective : null)} of it output · median ${fmt(sc.medianCostPerLanded)} / landed task · coverage ${pct(sc.costCoverage)}`
          : `no transcripts on this machine · coverage ${pct(sc.costCoverage)}`),
        tile('implementers past the soft limit', `${sc.lateImpl}/${sc.dispatches}`, `${pct(sc.lateShare)} of dispatches · ${sc.late} agents late in all · ${sc.wedged} wedged`),
        tile('runs with an incomplete journal', sc.journal.runsIncomplete ? `⚠ ${sc.journal.runsIncomplete} of ${sc.runs}` : '0',
          `${sc.journal.missingEvents} event(s) missing · ${sc.journal.leftovers} unfinished write(s) · ${sc.journal.statusRepaired} status(es) from run.end`, sc.journal.runsIncomplete ? 'warnc' : null),
        sc.redacted && sc.redacted.count ? tile('credentials masked', `⚠ ${sc.redacted.count}`, `in ${sc.redacted.runs} run${sc.redacted.runs === 1 ? '' : 's'}: an agent read a live one, so rotate it · each run's journal column says where`, 'warnc') : null),
      h('h3', { style: 'margin-top:14px' }, 'Runs'),
      table([
        ['started', (o) => h('span', { class: 'k nowrap' }, s(o.startedAt).slice(0, 16).replace('T', ' '))],
        ['run', (o) => h('button', { class: 'link', type: 'button', onclick: () => open(o.runId) }, o.runId)],
        ['project', (o) => h('span', { title: s(o.project) }, clipT(o.project, 40))], ['version', (o) => o.version],
        ['outcome', (o) => h('span', { class: o.stale ? 'warnc' : cls(o.status) }, o.stale ? `running · stale (${ago(o.updatedAt)})` : s(o.status))],
        ['sessions', (o) => String(o.attempts), 'num'], ['active', (o) => mins(o.activeMin), 'num'],
        ['landed / failed / blocked', (o) => outcomeBar(o.tasks)], ['PRs', (o) => String(o.prs ?? '—'), 'num'],
        ['1st-round', (o) => (o.firstRound.total ? `${o.firstRound.passed}/${o.firstRound.total}` : '—'), 'num'],
        ['fix · esc · replan', (o) => `${o.fixes} · ${o.escalations} · ${o.replans}`, 'num'], ['late impl.', (o) => h('span', { title: `${o.late} agent(s) past their soft limit in all` }, `${o.lateImpl}/${o.dispatches}`), 'num'],
        ['halt', haltCell, 'txt'], ['tokens · per landed', (o) => `${fmt(o.tokens)} · ${fmt(o.tokensPerLanded)}`, 'num'],
        ['cost · per landed', (o) => (o.cost ? `${fmt(Math.round(o.cost.effective))} · ${fmt(o.cost.perLanded)}` : '—'), 'num'],
        ['journal', (o) => { const n = journalNotes(o); return n.length ? h('span', { class: 'warnc', title: [o.journal.statusNote, o.redacted && o.redacted.where.length ? `masked in ${o.redacted.where.join(', ')}` : null].filter(Boolean).join(' · ') || null }, '⚠ ' + n.join(', ')) : h('span', { class: 'muted' }, 'complete') }, 'txt'],
      ], rows, 'no runs match the filters'),
      h('h3', { style: 'margin-top:14px' }, 'Why runs stopped'),
      table([
        ['kind', (x) => h('span', { class: 'mono' }, x[0] === 'unclassified' ? 'unclassified (before 0.9.0)' : x[0])], ['halts', (x) => String(x[1].count), 'num'],
        ['runs', (x) => String(x[1].runs.length), 'num'], ['resumed to a drain', (x) => String(x[1].resumedToDrain), 'num'],
        ['latest reason', (x) => h('span', { title: x[1].lastReason }, clipT(x[1].lastReason, 220)), 'txt'],
      ], kinds, 'no halts'),
      h('h3', { style: 'margin-top:14px' }, 'Reviewer lenses'),
      table([
        ['persona', (x) => x[0]], ['reviews', (x) => String(x[1].reviews || 0), 'num'], ['FAIL', (x) => String(x[1].fails || 0), 'num'],
        ['FAIL rate', (x) => pct(x[1].reviews ? (x[1].fails || 0) / x[1].reviews : null), 'num'],
        ['verify overturned', (x) => (x[1].checked ? `${x[1].overturned || 0}/${x[1].checked}` : '—'), 'num'],
      ], Object.entries(sc.personas).sort((a, b) => (b[1].reviews || 0) - (a[1].reviews || 0)), 'no reviews'),
      h('h3', { style: 'margin-top:14px' }, 'Repositories'),
      table([
        ['repo', (x) => x[0]], ['tasks landed', (x) => String(x[1].landed || 0), 'num'], ['not landed', (x) => String(x[1].notLanded || 0), 'num'],
        ['gates passed', (x) => String(x[1].gatesPassed || 0), 'num'], ['gates failed', (x) => String(x[1].gatesFailed || 0), 'num'], ['no gate', (x) => String(x[1].gatesNA || 0), 'num'],
        ['late writers', (x) => String(x[1].lateWriters || 0), 'num'], ['wedged', (x) => String(x[1].wedged || 0), 'num'],
      ], Object.entries(sc.repos).sort((a, b) => a[0].localeCompare(b[0])), 'no repositories'),
      h('h3', { style: 'margin-top:14px' }, 'Where the cost went'),
      h('p', { class: 'muted' }, 'Effective tokens: input, cache reads at 0.1, cache writes at 1.25 (5 min) or 2 (1 h), output at 5, read from the transcripts on this machine.'),
      h('div', { class: 'tags' }, Object.entries(sc.cost.byTier).sort((a, b) => b[1] - a[1]).map(([k, v]) => h('span', { class: 'tag' }, `${k} ${fmt(Math.round(v))}`))),
      table([
        ['dispatch kind', (x) => h('span', { class: 'mono' }, x[0])], ['effective tokens', (x) => fmt(Math.round(x[1])), 'num'],
        ['share', (x) => pct(sc.cost.effective ? x[1] / sc.cost.effective : null), 'num'],
      ], Object.entries(sc.cost.byKind).sort((a, b) => b[1] - a[1]), 'no transcripts on this machine'))
  }
  // The run's bill, one row per dispatched agent, largest first.
  function costSection(r) {
    if (!r.cost) return h('section', null, h('h2', null, 'Cost by dispatch'),
      h('p', { class: 'empty' }, `no transcripts for this run on this machine (implementer dispatches with a transcript: ${r.costCoverage ? `${r.costCoverage.matched}/${r.costCoverage.dispatched}` : '—'})`))
    const c = r.cost
    const rows = [...c.list].sort((a, b) => b.effective - a.effective)
    return h('section', null,
      h('h2', null, `Cost by dispatch (${fmt(Math.round(c.effective))} effective tokens, ${c.dispatches} agents)`),
      table([
        ['dispatch', (d) => h('span', { class: 'mono' }, s(d.label) || '(no label)')], ['kind', (d) => s(d.kind)], ['task', (d) => s(d.task) || '—'], ['repo', (d) => s(d.repo) || '—'],
        ['tier', (d) => `${s(d.tier)}${d.pricedBy === 'fallback' ? ' (fallback price)' : ''}`],
        ['cache read', (d) => fmt(d.usage.cacheRead), 'num'], ['cache write', (d) => fmt(d.usage.cacheWrite5m + d.usage.cacheWrite1h), 'num'],
        ['output', (d) => fmt(d.usage.output), 'num'], ['effective', (d) => fmt(Math.round(d.effective)), 'num'],
        ['share', (d) => pct(c.effective ? d.effective / c.effective : null), 'num'],
      ], rows, 'no dispatches'))
  }
  function overview(r) {
    const ev = r.events
    const end = [...ev].reverse().find((e) => e.type === 'run.end') || {}
    const sm = r.summary || {}
    const count = (t) => ev.filter((e) => e.type === t).length
    const settles = ev.filter((e) => e.type === 'settle')
    const done = end.done ?? sm.done ?? settles.filter((e) => LANDED.includes(e.status)).length
    const failed = end.failed ?? (Array.isArray(sm.needsAttention) ? sm.needsAttention.length : sm.needsAttention)
    const blocked = end.blocked ?? (Array.isArray(sm.blocked) ? sm.blocked.length : sm.blocked)
    const prUrls = uniq([...(Array.isArray(sm.prs) ? sm.prs.map((p) => (typeof p === 'string' ? p : p && (p.url || p.prUrl))) : []),
      ...ev.filter((e) => e.type === 'gate' && e.prUrl).map((e) => e.prUrl)].filter(Boolean).map(String))
    const drafts = uniq([...(isObj(sm.draftPrs) ? Object.values(sm.draftPrs) : []),
      ...ev.filter((e) => e.type === 'ship' && e.prUrl && e.draft !== false).map((e) => e.prUrl)].filter(Boolean).map(String)).filter((u) => !prUrls.includes(u))
    const lastHalt = [...ev].reverse().find((e) => e.type === 'halt')
    const o = outOf[r.runId]
    return h('section', { id: 'overview' },
      h('h2', null, 'Overview'),
      h('div', { class: 'tags' }, h('span', { class: 'tag' }, `run ${r.runId}`), r.project ? h('span', { class: 'tag' }, `project ${s(r.project)}`) : null,
        Object.entries(r.meta).map(([k, v]) => h('span', { class: 'tag' }, `${k} ${s(v)}`)),
        h('span', { class: 'tag' }, `started ${s(r.startedAt)}`), h('span', { class: 'tag' }, `updated ${s(r.updatedAt)}`)),
      h('div', { class: 'grid' },
        stat('status', o && o.stale ? `${s(r.status)} · stale` : s(r.status), r.status), stat('output tokens', fmt(D.tokens[r.runId])),
        stat('done', s(done ?? '—')), stat('failed / attention', s(failed ?? '—')), stat('blocked', s(blocked ?? '—')),
        stat('PRs', s(end.prs ?? prUrls.length)), stat('replans', s(count('replan'))), stat('events', s(ev.length))),
      prUrls.length || drafts.length ? h('div', { class: 'tags' }, prUrls.map((u) => h('span', { class: 'tag' }, u)), drafts.map((u) => h('span', { class: 'tag' }, `${u} (draft)`))) : null,
      r.statusNote ? h('p', { class: 'muted' }, `status: ${r.statusNote}`) : null,
      o && o.stale ? h('p', { class: 'warnc' }, `⚠ still "running" but nothing written for ${ago(r.updatedAt)} (over ${D.staleHours} h): its session most likely died — resume it with /orchestrate`) : null,
      r.closed ? h('p', { class: 'closed' }, `closed (${s(r.closed.reason)}) ${s(r.closed.at)}${r.closed.note ? `: ${r.closed.note}` : ''}: its work finished outside the loop`) : null,
      r.status === 'halted' && (lastHalt || sm.halt) ? h('p', { class: 'FAIL' }, `halt: ${haltText(lastHalt || sm.halt)}`)
        : lastHalt ? h('p', { class: 'muted' }, `halted in session ${s(lastHalt.attempt ?? 1)}, then ${r.closed ? 'closed' : 'resumed'}: ${haltText(lastHalt)}`) : null,
      r.checkpoint ? checkpoint(r.checkpoint, r.landed) : null,
      isObj(sm.telemetry) ? kvBlock('Telemetry (run summary)', sm.telemetry) : null,
      r.badLines ? h('p', { class: 'muted' }, `${r.badLines} malformed event line(s) skipped`) : null,
      r.duplicates ? h('p', { class: 'muted' }, `${r.duplicates} duplicate seq line(s) from retried flushes ignored`) : null)
  }

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  // a halt event or run.json's summary.halt: {reason, kind} (kind null when the halt has none), or a bare reason (before 0.9.0)
  const haltText = (x) => (isObj(x) ? `${x.kind ? `[${s(x.kind)}] ` : ''}${s(x.reason)}` : s(x))
  function kvBlock(title, o) {
    return h('div', { class: 'card', style: 'margin-top:8px' }, h('h3', null, title),
      h('div', { class: 'scroll' }, h('table', null, h('tbody', null, Object.entries(o).map(([k, v]) =>
        h('tr', null, h('th', null, k), h('td', { class: 'txt' }, s(v))))))))
  }
  function checkpoint(c, detail) {
    const n = (v) => (Array.isArray(v) ? v.length : isObj(v) ? Object.keys(v).length : s(v ?? '—'))
    const fixes = isObj(c.fixRounds) ? Object.entries(c.fixRounds).map(([t, k]) => `${t} ${s(k)}`).join(', ') : ''
    const short = (sha) => s(sha).slice(0, 7)
    // checkpoint v2 (0.9.0): landedTasks carry the SHAs a resumed session verifies and absorbs
    const landedTasks = Array.isArray(c.landedTasks) ? c.landedTasks.filter(isObj) : null
    // their detail: landed.jsonl (the line whose head matches, else the task's last line), or the
    // checkpoint itself (a 0.9.0 checkpoint written before landed.jsonl carried it inline)
    const sameSha = (a, b) => !!a && !!b && (String(a).startsWith(String(b)) || String(b).startsWith(String(a)))
    const detailOf = (t) => {
      const lines = (detail || []).filter((d) => d.id === t.id)
      const d = lines.filter((x) => sameSha(x.headSha, t.headSha)).pop() || lines.pop()
      return d || (t.summary != null || Array.isArray(t.files) ? { title: t.title, summary: t.summary, files: Array.isArray(t.files) ? t.files.length : null, commits: Array.isArray(t.commits) ? t.commits.length : null } : null)
    }
    const details = (landedTasks || []).map((t) => [t, detailOf(t)]).filter(([, d]) => d)
    const shipped = isObj(c.shipped) ? Object.entries(c.shipped).filter(([, v]) => isObj(v)) : []
    return h('div', { class: 'card', style: 'margin-top:8px' }, h('h3', null, 'Checkpoint', c.version != null ? h('span', { class: 'muted' }, ` · v${s(c.version)}`) : null),
      h('div', { class: 'grid' }, stat('replans used', s(c.replansUsed ?? '—')), stat('output tokens spent', fmt(c.outputTokensSpent)),
        stat('last seq', s(c.lastSeq ?? '—')), stat('landed', n(landedTasks ?? c.landed)), stat('pending', n(c.pending)), stat('learnings', n(c.learnings))),
      landedTasks && landedTasks.length ? h('p', null, h('span', { class: 'muted' }, 'landed: '),
        landedTasks.map((t) => `${s(t.id)} @ ${short(t.headSha) || '?'}${t.repo != null ? ` (${s(t.repo)}${t.runBranch ? ` · ${s(t.runBranch)}` : ''})` : ''}`).join(', ')) : null,
      details.length ? h('ul', null, details.map(([t, d]) => h('li', null, `${s(t.id)}${d.title || t.title ? ` — ${s(d.title || t.title)}` : ''}: ${s(d.summary) || '(no summary)'}`,
        d.files != null || d.commits != null ? h('span', { class: 'muted' }, ` · ${d.commits ?? '?'} commit(s), ${d.files ?? '?'} file(s)`) : null))) : null,
      shipped.length ? h('p', null, h('span', { class: 'muted' }, 'pushed: '),
        shipped.map(([repo, v]) => `${repo} @ ${short(v.pushedHead) || '—'}${v.prUrl ? ` · ${s(v.prUrl)}${v.draft ? ' (draft)' : ''}` : ''}`).join('; ')) : null,
      fixes ? h('p', null, h('span', { class: 'muted' }, 'fix rounds: '), fixes) : null,
      Array.isArray(c.pending) && c.pending.length ? h('p', null, h('span', { class: 'muted' }, 'pending: '), c.pending.map(s).join(', ')) : null,
      Array.isArray(c.learnings) && c.learnings.length ? h('ul', null, c.learnings.map((l) => h('li', null, s(isObj(l) && l.text != null ? l.text : l)))) : null)
  }

  function timeline(r) {
    const types = uniq(r.events.map((e) => s(e.type)))
    const q = st.q.toLowerCase()
    const rows = r.events.filter((e) => (!st.types.size || st.types.has(s(e.type)))
      && (!q || JSON.stringify(e).toLowerCase().includes(q)))
    return h('section', null,
      h('h2', null, `Timeline (${rows.length} / ${r.events.length})`),
      h('div', { class: 'chips' }, types.map((t) => h('button', { class: 'chip' + (st.types.has(t) ? ' on' : ''), type: 'button',
        onclick: () => { st.types.has(t) ? st.types.delete(t) : st.types.add(t); render() } }, t)),
      st.types.size ? h('button', { class: 'chip', type: 'button', onclick: () => { st.types.clear(); render() } }, 'clear') : null),
      h('input', { type: 'search', placeholder: 'search events…', value: st.q, id: 'q', 'aria-label': 'search events',
        oninput: (ev) => { st.q = ev.target.value; render(); const i = document.getElementById('q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length) } }),
      h('div', { class: 'scroll card', style: 'margin-top:8px;padding:0' }, h('table', null,
        h('thead', null, h('tr', null, h('th', { class: 'num' }, 'seq'), h('th', null, 'type'), h('th', null, 'task'), h('th', null, 'summary'), h('th', { class: 'num' }, 'tokens'))),
        h('tbody', null, rows.length ? rows.map((e) => h('tr', { title: s(e.at) },
          h('td', { class: 'num' }, s(e.seq)), h('td', { class: 'mono ' + (cls(verdictOf(e)) || '') }, s(e.type)),
          h('td', { class: 'mono' }, e.task != null ? h('a', { href: '#task', onclick: (ev) => { ev.preventDefault(); st.task = s(e.task); render(); const d = document.getElementById('drill'); if (d) d.scrollIntoView() } }, s(e.task)) : ''),
          h('td', { class: 'txt' }, summarize(e)), h('td', { class: 'num' }, fmt(e.tok))))
          : h('tr', null, h('td', { colspan: 5, class: 'empty' }, 'no events match'))))))
  }

  function taskIndex(r) {
    const tasks = new Map()
    for (const e of r.events) {
      if (e.task == null) continue
      const id = s(e.task)
      if (!tasks.has(id)) tasks.set(id, { id, repo: null, events: [] })
      const t = tasks.get(id)
      t.events.push(e)
      if (e.repo != null) t.repo = s(e.repo)
    }
    return [...tasks.values()]
  }
  const lastOf = (t, type) => [...t.events].reverse().find((e) => e.type === type)

  function drill(r, tasks) {
    return h('section', { id: 'drill' },
      h('h2', null, 'Per-task drill-down'),
      tasks.length ? tasks.map((t) => {
        const route = lastOf(t, 'route'), settle = lastOf(t, 'settle')
        return h('details', { open: st.task === t.id ? 'open' : null },
          h('summary', null, `${t.id}`, h('span', { class: 'muted' }, ` · ${t.repo ?? '?'}${route ? ` · ${s(route.agent)} × ${s(route.model)}` : ''} · `),
            h('span', { class: cls(settle && settle.status) }, settle ? s(settle.status) : 'unsettled')),
          h('ol', null, t.events.map((e) => h('li', null, h('span', { class: 'k' }, `#${s(e.seq)} ${s(e.type)} `),
            h('span', { class: cls(verdictOf(e)) }, summarize(e))))))
      }) : h('p', { class: 'empty' }, 'no task events in this run'))
  }

  function lanes(r, tasks) {
    const start = r.events.find((e) => e.type === 'run.start') || {}
    const repos = uniq([...(Array.isArray(start.repos) ? start.repos.map((x) => s(x && x.name ? x.name : x)) : []), ...tasks.map((t) => t.repo ?? '?')])
    return h('section', null,
      h('h2', null, 'By repository'),
      h('div', { class: 'lanes' }, repos.map((repo) => {
        const term = [...r.events].reverse().find((e) => e.type === 'terminal' && s(e.repo) === repo)
        const gate = [...r.events].reverse().find((e) => e.type === 'gate' && s(e.repo) === repo)
        const mine = tasks.filter((t) => (t.repo ?? '?') === repo)
        return h('div', { class: 'card lane' },
          h('h3', null, repo),
          h('div', { class: 'muted' }, 'terminal ', h('span', { class: cls(term && term.verdict) }, term ? s(term.verdict) : '—'),
            ' · gate ', h('span', { class: cls(gate && gate.status) }, gate ? s(gate.status) : '—')),
          mine.length ? mine.map((t) => {
            const settle = lastOf(t, 'settle'), route = lastOf(t, 'route')
            const n = (type) => t.events.filter((e) => e.type === type).length
            // a discarded review round never counted as a verdict (reviewParallel): shown apart
            const discarded = t.events.filter((e) => e.type === 'review' && e.discarded === true).length
            return h('div', { class: 'task', role: 'button', tabindex: 0, onclick: () => { st.task = t.id; render(); const d = document.getElementById('drill'); if (d) d.scrollIntoView() } },
              h('b', null, t.id), ' ', h('span', { class: cls(settle && settle.status) }, settle ? s(settle.status) : 'unsettled'),
              h('div', { class: 'muted' }, `${route ? `${s(route.agent)} × ${s(route.model)} · ` : ''}${n('review') - discarded} reviews${discarded ? ` (+${discarded} discarded)` : ''} · ${n('fix')} fixes · ${n('escalate')} escalations`))
          }) : h('p', { class: 'empty' }, 'no tasks'))
      })))
  }

  function aggregatePanel() {
    const groups = D.aggregate.filter((g) => (!st.version || g.version === st.version) && (!st.briefs || g.briefsHash === st.briefs))
    const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)
    const kv = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || '—'
    const cols = [
      ['version', (g) => g.version], ['briefs', (g) => g.briefsHash], ['runs', (g) => g.runs], ['tasks', (g) => g.tasks],
      ['1st-round pass', (g) => `${pct(g.firstRoundPassRate)} (${g.firstRound.passed}/${g.firstRound.total})`],
      ['fix rounds by model', (g) => kv(g.fixRoundsByModel)],
      ['guard PASS → re-flagged by terminal', (g) => `${g.guardPassReflagged} / ${g.guardPass}`],
      ['overturned by verify', (g) => Object.entries(g.overturnedByPersona).map(([p, o]) => `${p} ${o.overturned}/${o.checked}`).join(', ') || '—'],
      ['escalations', (g) => `${g.escalations}${g.escalations ? ` (${kv(g.escalationsByPath)})` : ''}`],
      ['replans', (g) => g.replans], ['halts', (g) => g.halts],
      ['tokens/run avg · max', (g) => `${fmt(g.tokensPerRun.avg)} · ${fmt(g.tokensPerRun.max)}`],
    ]
    return h('section', null,
      h('h2', null, `Across runs, by version${st.project ? ' (all projects)' : ''}`),
      h('div', { class: 'scroll card', style: 'padding:0' }, h('table', null,
        h('thead', null, h('tr', null, cols.map(([c]) => h('th', null, c)))),
        h('tbody', null, groups.length ? groups.map((g) => h('tr', null, cols.map(([, f]) => h('td', { class: 'txt', style: 'min-width:0' }, s(f(g))))))
          : h('tr', null, h('td', { colspan: cols.length, class: 'empty' }, 'no runs'))))))
  }

  function ledgers() {
    if (!D.ledgers.length) return null
    const n = (v) => (Array.isArray(v) ? v.length : v == null ? '—' : s(v))
    return h('section', null,
      h('h2', null, `Committed run ledgers (${D.ledgers.length})`),
      h('div', { class: 'scroll card', style: 'padding:0' }, h('table', null,
        h('thead', null, h('tr', null, ['file', 'project', 'version', 'done', 'attention', 'PRs', 'replans', 'halt', 'learnings'].map((c) => h('th', null, c)))),
        h('tbody', null, D.ledgers.map((l) => h('tr', null,
          h('td', { class: 'mono' }, s(l.file)), h('td', null, s(l.project)), h('td', null, s(l.meta && l.meta.grimoireVersion)),
          h('td', null, n(l.done)), h('td', null, n(l.needsAttention)), h('td', null, n(l.prs)), h('td', null, n(l.replans)),
          h('td', { class: l.halt ? 'FAIL' : null }, l.halt ? s(l.halt.reason ?? l.halt) : '—'),
          h('td', { class: 'txt' }, Array.isArray(l.learnings) ? l.learnings.map(s).join(' · ') : s(l.learnings))))))))
  }

  function render() {
    const r = current()
    const main = h('main', null, scorecardPanel())
    if (r) {
      st.run = r.runId
      const tasks = taskIndex(r)
      main.append(overview(r), costSection(r), timeline(r), drill(r, tasks), lanes(r, tasks))
    } else main.append(h('section', null, h('h2', null, 'No runs'), h('p', { class: 'empty' }, 'no telemetry runs match the filters')))
    main.append(aggregatePanel())
    const lg = ledgers()
    if (lg) main.append(lg)
    document.body.replaceChildren(header(), main)
  }
  render()
}

function renderHtml({ runs, ledgers, groups, outcomes = runs.map((r) => runOutcome(r)), initialRun, initialVersion }) {
  const tokens = {}
  for (const r of runs) tokens[r.runId] = finalTokens(r)
  const data = { generatedAt: new Date().toISOString(), initialRun, initialVersion, runs, ledgers, aggregate: groups, tokens, outcomes, staleHours: STALE_HOURS }
  // Every "<" becomes <, so no data string can close the <script> element.
  const blob = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const js = `(${client.toString()})(${scorecard.toString()})`.replace(/<\//g, '<\\/')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'">
<title>grimoire run log</title><style>${CSS}</style></head>
<body><noscript>This page needs JavaScript to render the run log.</noscript>
<script type="application/json" id="grimoire-data">${blob}</script>
<script>${js}</script>
</body></html>
`
}

// The decision journal lives in the MAIN checkout: a relative --dir (or telemetry.dir) resolves
// there from any linked git worktree, as the loop's journal writer does, so every worktree and
// crystallize's own worktree see the same runs. Outside git, it resolves against the cwd.
function stateRoot() {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' })
  const common = r.status === 0 ? r.stdout.trim() : ''
  return common.endsWith(`${sep}.git`) ? dirname(common) : process.cwd()
}

// Where the loop's sessions ran: the main checkout, the cwd, and every worktree of the checkout.
function costRoots() {
  return [...new Set([...rootsOf(stateRoot()), process.cwd()])]
}

// ── main ──
function main() {
  const args = parseArgs(process.argv.slice(2))
  const cmd = args._[0] || 'render'
  const cfg = config()
  const tcfg = isObj(cfg.telemetry) ? cfg.telemetry : {}
  const absDir = resolve(stateRoot(), typeof args.dir === 'string' ? args.dir : typeof tcfg.dir === 'string' && tcfg.dir ? tcfg.dir : '.grimoire/runs')
  const shown = relative(process.cwd(), absDir)
  const dir = shown && !shown.startsWith('..') && !isAbsolute(shown) ? shown : absDir // as typed when under the cwd
  const version = typeof args.version === 'string' ? args.version : null

  if (cmd === 'prune') {
    const days = Number(args.days ?? tcfg.retentionDays ?? 183)
    if (!Number.isFinite(days) || days < 0) { console.error(`invalid --days: ${args.days}`); process.exit(2) }
    return prune(dir, days, !!args['dry-run'])
  }

  let runs = loadRuns(resolve(dir))
  if (version) runs = runs.filter((r) => (r.meta.grimoireVersion ?? 'unknown') === version)
  const claudeDir = typeof args['claude-dir'] === 'string' ? args['claude-dir'] : undefined
  const index = indexWorkflows({ claudeDir, roots: costRoots() })
  for (const r of runs) Object.assign(r, costOf(r, runBill(r.runId, { claudeDir, index })))
  const groups = aggregate(runs)
  const outcomes = runs.map((r) => runOutcome(r))

  if (cmd === 'summary') {
    const sc = scorecard(outcomes)
    // which MCP servers each role loads and never uses: crystallize's disallowedTools evidence (summary only: it reads every transcript's calls)
    const tools = toolEvidence(runs, { claudeDir, index })
    // the learned environment facts that have held: crystallize may propose them as memory entries
    const learned = durableFacts(stateRoot(), { minFolds: DURABLE_FOLDS })
    // the finding classes reviewers keep raising, each with the check that would have caught it: crystallize's check candidates
    const classes = findingClasses(runs)
    if (args.json) console.log(JSON.stringify({ dir, runs: runs.length, skippedLines: runs.reduce((a, r) => a + r.badLines, 0), scorecard: sc, outcomes, groups, toolEvidence: tools, learnedFacts: learned, findingClasses: classes, checkCandidates: classes.filter((c) => c.candidate) }, null, 2))
    else {
      const [head, ...rest] = summaryText(groups, runs, dir).split('\n') // outcomes first, then the per-version detail
      console.log([head, ...(runs.length ? [scorecardText(sc), toolEvidenceText(tools)] : []), ...learnedFactsText(learned), ...checkCandidatesText(classes), ...rest].join('\n'))
    }
    return
  }
  if (cmd !== 'render') { console.error(`unknown command: ${cmd} (expected render, summary or prune)`); process.exit(2) }

  const ledgers = loadLedgers(resolve(typeof args.ledgers === 'string' ? args.ledgers : typeof cfg.runsDir === 'string' && cfg.runsDir ? cfg.runsDir : 'runs'))
  const out = resolve(typeof args.out === 'string' ? args.out : join(stateRoot(), '.grimoire/logs.html'))
  const initialRun = typeof args.run === 'string' ? args.run : runs[0]?.runId ?? null
  if (typeof args.run === 'string' && !runs.some((r) => r.runId === args.run)) console.error(`warning: run ${args.run} not found in ${dir}; opening the newest`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, renderHtml({ runs, ledgers, groups, outcomes, initialRun, initialVersion: version }))
  console.log(out)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
