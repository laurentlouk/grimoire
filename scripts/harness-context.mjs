#!/usr/bin/env node
// grimoire · the build loop's harness context, read in one command.
//
//   node scripts/harness-context.mjs --root <dir> --memory-dir <dir> --runs-dir <dir> --project <p>
//        --repos <a,b> --agents <x,y> [--no-facts]
//     → one JSON object, the fields of the loop's HARNESS_CONTEXT_SCHEMA: harnessMemory, agentMemory,
//       priorLearnings, priorLedgers, policyHistory, factBlocks, factIds. Read-only.
//
// The loop's start-up read used to be four steps an agent followed by hand: on run #11 its haiku spent
// 31 s and 81k effective tokens on them, and read `memory/` relative to the session's folder instead of
// the run's root (a sandbox's memory was never read). This does the same, deterministically, from the
// root: the agent runs it and returns what it printed.
//   1. memory: `<memory-dir>/harness.md` and `<memory-dir>/agents/<agent>.md`, each file's entries as
//      they are (its leading HTML comment header and a `(no entries yet)` placeholder dropped; "" when
//      missing or empty)
//   2. ledgers: `<runs-dir>/*.json`, newest first, those whose `project` is this one or whose `repos`
//      meet these, at most MAX_LEDGERS; their `learnings` (an object {text, repos}, or a bare string
//      that takes the ledger's repos), deduplicated on the trimmed, case-folded text, newest first, at
//      most MAX_LEARNINGS
//   3. per repo, summed over the same ledgers: the FAST tasks in `policies.tasks` and how many escalated
//   4. the learned environment facts of each repo (the facts CLI's render), unless --no-facts
// Missing files and directories are normal on a fresh harness: empty values, never an error.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderRepos } from './economy/facts/cli.mjs'

export const MAX_LEDGERS = 8
export const MAX_LEARNINGS = 30
const MAX_MEMORY_BYTES = 20000 // a memory file is capped at 2 200 characters by its rules: anything past this is not memory
const MAX_LEDGER_BYTES = 4_000_000
const NAME = /^[A-Za-z0-9._@:-]{1,128}$/

const readText = (file, max) => {
  try {
    if (!statSync(file).isFile()) return null
    return readFileSync(file, 'utf8').slice(0, max)
  } catch {
    return null
  }
}

/** A memory file's entries as they are: the leading comment header and the empty placeholder dropped. */
export function entriesOf(text) {
  if (typeof text !== 'string') return ''
  let s = text.replace(/^﻿/, '').trimStart()
  while (s.startsWith('<!--')) {
    const end = s.indexOf('-->')
    if (end < 0) return ''
    s = s.slice(end + 3).trimStart()
  }
  s = s.trim()
  return s === '(no entries yet)' ? '' : s
}

// Newest first: the ledger file is `<date>-<project slug>.json`, then `-2`, `-3`… the same day; its
// runId, when it has one, starts with the UTC time it was launched at.
const ledgerKey = (name, j) => {
  const date = (/^(\d{4}-\d{2}-\d{2})/.exec(name) || [])[1] || ''
  const nth = Number((/-(\d+)\.json$/.exec(name) || [])[1] || 1)
  const run = j && typeof j.runId === 'string' ? j.runId : ''
  return { date, run, nth, name }
}
const newer = (a, b) => b.date.localeCompare(a.date) || b.run.localeCompare(a.run) || b.nth - a.nth || b.name.localeCompare(a.name)

const learningOf = (l, repos) => {
  if (typeof l === 'string') return l.trim() ? { text: l.trim(), repos } : null
  if (!l || typeof l !== 'object' || typeof l.text !== 'string' || !l.text.trim()) return null
  return { text: l.text.trim(), repos: Array.isArray(l.repos) ? l.repos.filter((r) => typeof r === 'string') : [] }
}

export function harnessContext({ root = '.', memoryDir = 'memory', runsDir = 'runs', project = '', repos = [], agents = [], facts = true } = {}) {
  const at = (p) => (isAbsolute(p) ? p : resolve(root, p))
  const mem = at(memoryDir)
  const harnessMemory = entriesOf(readText(join(mem, 'harness.md'), MAX_MEMORY_BYTES))
  const agentMemory = {}
  for (const a of agents) if (NAME.test(a)) agentMemory[a] = entriesOf(readText(join(mem, 'agents', `${a}.md`), MAX_MEMORY_BYTES))

  const runs = at(runsDir)
  let names = []
  try { names = readdirSync(runs).filter((f) => f.endsWith('.json')) } catch {}
  const wanted = new Set(repos)
  const ledgers = []
  for (const name of names) {
    const text = readText(join(runs, name), MAX_LEDGER_BYTES)
    if (text == null) continue
    let j
    try { j = JSON.parse(text) } catch { continue }
    if (!j || typeof j !== 'object' || Array.isArray(j)) continue
    const lr = Array.isArray(j.repos) ? j.repos.filter((r) => typeof r === 'string') : []
    if (!((project && j.project === project) || lr.some((r) => wanted.has(r)))) continue
    ledgers.push({ ...ledgerKey(name, j), j, repos: lr })
  }
  ledgers.sort(newer)
  const read = ledgers.slice(0, MAX_LEDGERS)

  const priorLearnings = []
  const seen = new Set()
  const policy = new Map()
  for (const l of read) {
    for (const x of Array.isArray(l.j.learnings) ? l.j.learnings : []) {
      const learning = learningOf(x, l.repos)
      if (!learning) continue
      const key = learning.text.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      if (priorLearnings.length < MAX_LEARNINGS) priorLearnings.push(learning)
    }
    const tasks = l.j.policies && typeof l.j.policies === 'object' ? l.j.policies.tasks : null
    if (!tasks || typeof tasks !== 'object' || Array.isArray(tasks)) continue
    for (const t of Object.values(tasks)) {
      if (!t || typeof t !== 'object' || typeof t.repo !== 'string' || t.policy !== 'fast') continue
      const p = policy.get(t.repo) || { repo: t.repo, fast: 0, escalated: 0 }
      p.fast++
      if (t.escalated === true) p.escalated++
      policy.set(t.repo, p)
    }
  }

  const factBlocks = {}
  const factIds = {}
  if (facts && repos.length) {
    try {
      for (const [repo, v] of Object.entries(renderRepos(root, repos).repos || {})) {
        factBlocks[repo] = v.block
        factIds[repo] = v.ids
      }
    } catch {}
  }
  return {
    harnessMemory,
    agentMemory,
    priorLearnings,
    priorLedgers: read.map((l) => join(runsDir, l.name)),
    policyHistory: [...policy.values()],
    factBlocks,
    factIds,
  }
}

const isMain = () => { try { return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) } catch { return false } }
if (isMain()) {
  const argv = process.argv.slice(2)
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null }
  const list = (name) => (arg(name) || '').split(',').map((s) => s.trim()).filter(Boolean)
  const out = harnessContext({
    root: arg('--root') || '.',
    memoryDir: arg('--memory-dir') || 'memory',
    runsDir: arg('--runs-dir') || 'runs',
    project: arg('--project') || '',
    repos: list('--repos'),
    agents: list('--agents'),
    facts: !argv.includes('--no-facts'),
  })
  process.stdout.write(`${JSON.stringify(out)}\n`)
}
