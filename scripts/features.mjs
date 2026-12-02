#!/usr/bin/env node
// grimoire · the feature map: what a user can do with an app, how they reach it, and which code
// serves it, so an agent that verifies a change at runtime knows what to run, and agents and
// people share one vocabulary ("the monthly summary", not "the thing the CLI prints").
//
//   node scripts/features.mjs check   --repo <checkout> [--ref <ref>] [--map docs/features.json]
//   node scripts/features.mjs touched --repo <checkout> --base <ref> [--ref <ref>] [--map …] [--json]
//
// The map is a file of the product repository, `docs/features.json` by default:
//   { "schema": 1, "app": "<name>",
//     "run": { "setup": "<command, once>", "start": "<command that starts it, or null for a CLI>", "url": "<where it listens, or null>" },
//     "features": [ { "id": "summary", "name": "Monthly summary", "how": "tallyx summary <file> --month YYYY-MM [--json]",
//                     "paths": ["src/summary.js", "bin/**"], "try": ["a month with no rows", "an amount past 2^53"] } ] }
// `how` is what the user does (a command, a URL, a screen and the taps to reach it); `paths` are globs
// of the code that serves it; `try` names the cases worth running beside the obvious one.
// `check` validates the map and that every glob matches a tracked file at the ref; exit 1 on an error.
// `touched` lists the features the diff base...ref changed (by their paths), what the runtime
// verifier runs; with no map, it says so and exits 0.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAP = 'docs/features.json'
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/

const git = (repo, args) => { const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 }); return r.status === 0 ? r.stdout : null }

// `src/x` is that file or folder and everything under it; `*` stays in a segment, `**` crosses them.
export function globRe(pat) {
  const p = String(pat).replace(/^\.\//, '').replace(/\/+$/, '')
  const lit = (x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  if (!p.includes('*')) return new RegExp(`^${lit(p)}(/|$)`)
  return new RegExp(`^${lit(p).replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`)
}

// Problems with the map itself: { errors, warnings }.
export function validate(doc) {
  const errors = [], warnings = []
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { errors: ['the map is not a JSON object'], warnings }
  if (doc.schema !== 1) errors.push('schema: must be 1')
  if (typeof doc.app !== 'string' || !doc.app.trim()) errors.push('app: required')
  if (doc.run !== undefined && (typeof doc.run !== 'object' || doc.run === null || Array.isArray(doc.run))) errors.push('run: must be an object { setup?, start?, url? }')
  else for (const k of ['setup', 'start', 'url']) if (doc.run && doc.run[k] != null && typeof doc.run[k] !== 'string') errors.push(`run.${k}: must be a string or null`)
  if (!Array.isArray(doc.features) || !doc.features.length) errors.push('features: at least one')
  const ids = new Set()
  for (const [k, f] of (Array.isArray(doc.features) ? doc.features : []).entries()) {
    const at = `features[${k}]${f && f.id ? ` (${f.id})` : ''}`
    if (!f || typeof f !== 'object') { errors.push(`${at}: not an object`); continue }
    if (typeof f.id !== 'string' || !ID.test(f.id)) errors.push(`${at}: id must match ${ID}`)
    else if (ids.has(f.id)) errors.push(`${at}: duplicate id`)
    else ids.add(f.id)
    if (typeof f.name !== 'string' || !f.name.trim()) errors.push(`${at}: name required, in the user's words`)
    if (typeof f.how !== 'string' || !f.how.trim()) errors.push(`${at}: how required: the command, URL or screen a user reaches it by`)
    if (!Array.isArray(f.paths) || !f.paths.length || f.paths.some((p) => typeof p !== 'string' || !p)) errors.push(`${at}: paths must list the globs of the code that serves it`)
    if (f.try !== undefined && (!Array.isArray(f.try) || f.try.some((t) => typeof t !== 'string' || !t))) errors.push(`${at}: try must be a list of cases`)
    if (f.try === undefined) warnings.push(`${at}: no try cases: name the edges worth running (empty input, the largest value, a hostile one)`)
  }
  return { errors, warnings }
}

// The map at a ref of the repository (the working tree when ref is null): { doc } | { missing } | { error }.
export function readMap(repo, ref = null, file = MAP) {
  let text
  if (ref) { text = git(repo, ['show', `${ref}:${file}`]); if (text === null) return { missing: `${file} is not in ${ref}` } }
  else { const r = spawnSync('cat', [resolve(repo, file)], { encoding: 'utf8' }); if (r.status !== 0) return { missing: `${file} does not exist` }; text = r.stdout }
  try { return { doc: JSON.parse(text) } } catch (e) { return { error: `${file} does not parse: ${e.message}` } }
}

// Every glob must match a tracked file at the ref. → [error strings]
export function checkPaths(doc, files) {
  const out = []
  for (const f of doc.features || []) for (const p of f.paths || []) { const re = globRe(p); if (!files.some((x) => re.test(x))) out.push(`${f.id}: paths ${JSON.stringify(p)} matches no tracked file`) }
  return out
}

// The features a list of changed files touches, in map order: [{ id, name, how, try, files }].
export function touched(doc, changed) {
  const out = []
  for (const f of doc.features || []) {
    const res = (f.paths || []).map(globRe)
    const files = changed.filter((c) => res.some((re) => re.test(c)))
    if (files.length) out.push({ id: f.id, name: f.name, how: f.how, try: f.try || [], files })
  }
  return out
}

function main() {
  const a = process.argv.slice(2)
  const cmd = a[0]
  const opt = (k, d = null) => { const i = a.indexOf(`--${k}`); return i >= 0 && a[i + 1] !== undefined ? a[i + 1] : d }
  const repo = resolve(opt('repo', '.'))
  const ref = opt('ref'), file = opt('map', MAP)
  if (ref && ref.startsWith('-')) { console.error(`features ${cmd}: a ref never starts with -`); process.exit(2) }
  const m = readMap(repo, ref, file)
  if (cmd === 'check') {
    if (m.missing) { console.log(`${file}: none yet (${m.missing}); a runtime verifier then finds how to run the app from the README`); process.exit(0) }
    if (m.error) { console.log(`error: ${m.error}`); process.exit(1) }
    const v = validate(m.doc)
    const tracked = (git(repo, ['ls-files', ...(ref ? ['--with-tree', ref] : [])]) || '').split('\n').filter(Boolean)
    const errors = v.errors.length ? v.errors : checkPaths(m.doc, tracked)
    console.log(`${file}: ${errors.length ? `${errors.length} error(s)` : 'passes'}, ${v.warnings.length} warning(s), ${(m.doc.features || []).length} feature(s)`)
    for (const e of errors) console.log(`  error: ${e}`)
    for (const w of v.warnings) console.log(`  warning: ${w}`)
    process.exit(errors.length ? 1 : 0)
  }
  if (cmd === 'touched') {
    const base = opt('base')
    if (!base) { console.error('features touched: --base <ref> is required'); process.exit(2) }
    if (base.startsWith('-') || (ref && ref.startsWith('-'))) { console.error('features touched: a ref never starts with -'); process.exit(2) }
    const changed = (git(repo, ['diff', '--name-only', `${base}...${ref || 'HEAD'}`]) || '').split('\n').filter(Boolean)
    if (m.missing || m.error) {
      const why = m.missing || m.error
      console.log(a.includes('--json') ? JSON.stringify({ map: null, why, changed }) : `no feature map (${why}). Changed files: ${changed.length}. Find how a user runs the app from the README, package manifest or Makefile, and say in your summary that the repo has no ${file}.`)
      process.exit(0)
    }
    const doc = m.doc
    const t = touched(doc, changed)
    if (a.includes('--json')) { console.log(JSON.stringify({ map: file, run: doc.run || null, touched: t, changed: changed.length }, null, 2)); process.exit(0) }
    const run = doc.run || {}
    console.log(`app ${doc.app}: ${changed.length} file(s) changed, ${t.length} of ${(doc.features || []).length} feature(s) touched`)
    if (run.setup) console.log(`  setup: ${run.setup}`)
    if (run.start) console.log(`  start: ${run.start}${run.url ? ` (then ${run.url})` : ''}`)
    for (const f of t) console.log(`- ${f.id} · ${f.name}: ${f.how}${f.try.length ? `\n    try: ${f.try.join(' · ')}` : ''}\n    via ${f.files.slice(0, 6).join(', ')}${f.files.length > 6 ? ', …' : ''}`)
    if (!t.length) console.log('  (no feature names a changed file: run the main path once, and say the map may be missing a feature)')
    process.exit(0)
  }
  console.error('usage: features.mjs check|touched --repo <checkout> [--base <ref>] [--ref <ref>] [--map docs/features.json] [--json]')
  process.exit(2)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
