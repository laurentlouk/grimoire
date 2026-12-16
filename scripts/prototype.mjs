#!/usr/bin/env node
// grimoire · the prototype skill's script: it checks the decision log a self-roast wrote, and picks
// where the two prototypes differ (skills/prototype/SKILL.md, spec D5 and D6).
//
//   node scripts/prototype.mjs check    <dir> [--json]
//   node scripts/prototype.mjs variants <dir> [--json]
//
// <dir> is the prototype's folder, docs/prototypes/<id>/, and its name is the prototype's id. It holds
// (skills/prototype/decisions.schema.json):
//   decisions.json   { schema: 1, prototype: <id>, intent, noScreens?, decisions: [{ id, question, answer,
//                    options: [{ option, rejected }], source: { kind, ref?, checked? }, confidence?,
//                    oneWay, owner? }] }
//   a-design.md      A's spec, marked <!-- grimoire:prototype <id> a -->; always there
//   b-design.md      B's spec, marked <!-- grimoire:prototype <id> b -->; there exactly when the log
//                    holds a recommendation
//   prototype.json   optional while the skill runs: the intent, the caps, and each variant's branch
//                    and how far it got
//   a.delta.json     A's branch measured against prototype.json's base (`graph changes --json`, spec
//                    2026-12-09 D11): a delta whose every change is `measured`; b.delta.json, B's
//   a.design/        A's screens, a design folder (scripts/design.mjs); b.design/, B's. A prototype
//                    that changes nothing a user sees has none, and says why in decisions.json's noScreens
//
// `check` refuses the folder, listing every problem, when an answer names no source, a recommendation
// lacks its confidence, what was checked or its runner-up, a variant spec lacks its marker, or
// prototype.json disagrees with the log. Once a variant has built a slice, its measured delta must be
// there: it validates as a delta, every change is `measured` and none acknowledged, its spec is the
// variant's, and it was measured against prototype.json's base. A design folder passes `design.mjs
// check`, its design.json names the variant's spec, and when both variants exist, both or neither have
// one. With neither, decisions.json says in noScreens why no screen changes: a build with no drawn screen
// has nothing to be compared with. A delta or a design of a B that does not exist is refused. `variants` checks the log, then picks the one to three
// recommendations B answers with their runner-up: the least sure first (low, medium, high), one-way
// doors first among equals, then in the log's order. With no recommendation there is no B.
// Exit 0 ok, 1 refused, 2 a usage error. Plain Node, no dependencies.
import { readFileSync, existsSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateDelta } from '../tools/graph/lib/data/delta.mjs'

export const KINDS = ['doc', 'code', 'decision', 'memory', 'note', 'conversation', 'recommendation']
export const CONFIDENCE = ['low', 'medium', 'high']
export const MAX_DIFFERS = 3
export const STOPPED_BY = ['maxMinutes', 'maxOutputTokens', 'failed']
export const SMOKE = ['passed', 'failed', 'not-run']
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const DATE = /\b\d{4}-\d{2}-\d{2}\b/
const MARKER = /<!--\s*grimoire:prototype\s+(\S+)\s+(\S+)\s*-->/g
const USAGE = 'usage: node scripts/prototype.mjs check|variants <prototype folder> [--json]'

/** The line a variant's spec carries, which the pick gate reads. */
export const marker = (id, variant) => `<!-- grimoire:prototype ${id} ${variant} -->`

const text = (v) => typeof v === 'string' && v.trim() !== ''
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const isRec = (d) => isObj(d) && isObj(d.source) && d.source.kind === 'recommendation'

function readJson(file) {
  if (!existsSync(file)) return { missing: true }
  try { return { value: JSON.parse(readFileSync(file, 'utf8')) } } catch (e) { return { error: e.message } }
}

/** The decision log's problems, as lines; `id` is the folder's name. */
export function checkLog(log, id) {
  if (!isObj(log)) return ['decisions.json: not a JSON object']
  const bad = []
  if (log.schema !== 1) bad.push('schema: must be 1')
  if (log.prototype !== id) bad.push(`prototype: ${JSON.stringify(log.prototype ?? null)} is not the folder's name, ${id}`)
  if (!text(log.intent)) bad.push("intent: the owner's intent, as given")
  if (log.noScreens != null && !text(log.noScreens)) bad.push('noScreens: why nothing a user sees changes, in one line, or null')
  if (!Array.isArray(log.decisions)) return [...bad, 'decisions: a list of the questions the self-roast answered']
  if (!log.decisions.length) bad.push('decisions: none; the self-roast answers at least one question')
  const seen = new Set()
  log.decisions.forEach((d, i) => {
    const at = `decisions[${i}]${isObj(d) && text(d.id) ? ` (${d.id})` : ''}`
    const no = (msg) => bad.push(`${at}: ${msg}`)
    if (!isObj(d)) return no('not an object')
    if (!text(d.id) || !ID.test(d.id)) no('id: a short name, such as d1')
    else if (seen.has(d.id)) no('id is used twice')
    else seen.add(d.id)
    if (!text(d.question)) no('question: the question the self-roast answered')
    if (!text(d.answer)) no('answer: the answer, or the recommendation')
    const rec = isRec(d)
    if (!Array.isArray(d.options)) no('options: a list of the options rejected, each with why')
    else {
      d.options.forEach((o, j) => { if (!isObj(o) || !text(o.option) || !text(o.rejected)) no(`options[${j}]: an option and why it was rejected`) })
      if (rec && !d.options.length) no('options: a recommendation names its runner-up, the option B takes')
    }
    const s = d.source
    if (!isObj(s)) no('no source: name where the answer comes from, or mark it a recommendation')
    else if (!KINDS.includes(s.kind)) no(`source.kind ${s.kind === undefined ? 'is missing' : `${JSON.stringify(s.kind)} is not`} one of ${KINDS.join(', ')}`)
    else if (rec) {
      if (!Array.isArray(s.checked) || !s.checked.length || !s.checked.every(text)) no('source.checked: a recommendation lists what was checked and found silent')
    } else if (!text(s.ref)) no('source.ref: the path:line, session and date, or note that settled it')
    else if (s.kind === 'conversation' && !DATE.test(s.ref)) no('source.ref: a conversation cites its session and its date (YYYY-MM-DD)')
    else if (s.kind === 'note' && !DATE.test(s.ref)) no('source.ref: a note cites its date (YYYY-MM-DD)')
    if (rec && !CONFIDENCE.includes(d.confidence)) no('a recommendation carries a confidence: low, medium or high')
    if (typeof d.oneWay !== 'boolean') no('oneWay: true or false (is it hard to undo?)')
    if (d.owner !== undefined && typeof d.owner !== 'boolean') no('owner: true or false when set')
  })
  return bad
}

/**
 * Where B differs from A: the one to three recommendations least sure first, one-way doors first
 * among equals, then in the log's order. A takes each answer; B takes the first rejected option.
 * → { b: false, differsOn: [] } when the log holds no recommendation.
 */
export function pickVariants(decisions) {
  const recs = (Array.isArray(decisions) ? decisions : []).map((d, i) => ({ d, i })).filter(({ d }) => isRec(d))
  if (!recs.length) return { b: false, differsOn: [] }
  const rank = (d) => { const r = CONFIDENCE.indexOf(d.confidence); return r < 0 ? CONFIDENCE.length : r }
  recs.sort((x, y) => rank(x.d) - rank(y.d) || Number(y.d.oneWay === true) - Number(x.d.oneWay === true) || x.i - y.i)
  return {
    b: true,
    differsOn: recs.slice(0, MAX_DIFFERS).map(({ d }) => ({ id: d.id, question: d.question, confidence: d.confidence, oneWay: d.oneWay === true, a: d.answer, b: d.options?.[0]?.option ?? null })),
  }
}

/** A variant spec's problems: it carries its marker, and no marker of another prototype or variant. */
export function checkSpec(content, id, variant) {
  const file = `${variant}-design.md`
  const marks = [...String(content).matchAll(MARKER)]
  if (!marks.length) return [`${file}: no marker; put ${marker(id, variant)} on its first line`]
  const wrong = marks.find((m) => m[1] !== id || m[2] !== variant)
  return wrong ? [`${file}: its marker names "${wrong[1]} ${wrong[2]}", not "${id} ${variant}"`] : []
}

/** prototype.json's problems, against the folder's id and what pickVariants gives for its log. */
export function checkPrototype(doc, id, picked) {
  if (!isObj(doc)) return ['not a JSON object']
  const bad = []
  if (doc.schema !== 1) bad.push('schema: must be 1')
  if (doc.prototype !== id) bad.push(`prototype: ${JSON.stringify(doc.prototype ?? null)} is not the folder's name, ${id}`)
  if (!text(doc.intent)) bad.push("intent: the owner's intent, as given")
  if (doc.repo != null && !text(doc.repo)) bad.push('repo: the repos[].name the variants are built in, or null')
  if (!text(doc.base)) bad.push('base: the commit both branches start from')
  const caps = doc.caps
  if (!isObj(caps) || !(caps.maxMinutes > 0) || !Number.isInteger(caps.maxOutputTokens) || caps.maxOutputTokens <= 0) bad.push('caps: { maxMinutes, maxOutputTokens }, both positive')
  if (doc.sigma != null && !isObj(doc.sigma)) bad.push("sigma: the factory's Sigma references, or null")
  const variants = doc.variants
  if (!isObj(variants)) return [...bad, 'variants: { a, b }']
  const variant = (v, x) => {
    const at = `variants.${v}`
    if (!isObj(x)) return bad.push(`${at}: an object`)
    if (x.branch !== `proto/${id}-${v}`) bad.push(`${at}.branch must be proto/${id}-${v}`)
    if (x.spec !== `${v}-design.md`) bad.push(`${at}.spec must be ${v}-design.md`)
    if (x.worktree != null && !text(x.worktree)) bad.push(`${at}.worktree: the worktree's path, or null`)
    if (!Number.isInteger(x.slices) || x.slices < 0) bad.push(`${at}.slices: the number of slices in its spec`)
    if (!Number.isInteger(x.built) || x.built < 0 || !(x.built <= x.slices)) bad.push(`${at}.built: an integer from 0 to slices (${x.slices})`)
    if (x.stoppedBy !== null && !STOPPED_BY.includes(x.stoppedBy)) bad.push(`${at}.stoppedBy: null, or one of ${STOPPED_BY.join(', ')}`)
    // the build is over when check reads prototype.json: a variant short of its slices says what
    // stopped it, and one that built every slice was not stopped by its cap (checked before each
    // round). It may have failed: its last slice landed, then its smoke check failed twice.
    else if (Number.isInteger(x.slices) && Number.isInteger(x.built) && x.built >= 0 && x.built <= x.slices) {
      if (x.built === x.slices && x.stoppedBy !== null && x.stoppedBy !== 'failed') bad.push(`${at}.stoppedBy: not ${x.stoppedBy}, since all ${x.slices} slices are built: a cap stops a variant before a slice`)
      if (x.built < x.slices && x.stoppedBy === null) bad.push(`${at}.stoppedBy: what stopped it at ${x.built} of ${x.slices} slices: ${STOPPED_BY.slice(0, -1).join(', ')} or ${STOPPED_BY.at(-1)}`)
    }
    if (x.reason != null && typeof x.reason !== 'string') bad.push(`${at}.reason: one line, or null`)
    if (typeof x.minutes !== 'number' || !(x.minutes >= 0)) bad.push(`${at}.minutes: the wall-clock minutes spent so far`)
    if (!Number.isInteger(x.outputTokens) || x.outputTokens < 0) bad.push(`${at}.outputTokens: the output tokens spent so far`)
    if (!SMOKE.includes(x.smoke)) bad.push(`${at}.smoke: one of ${SMOKE.join(', ')}`)
  }
  variant('a', variants.a)
  if (!picked.b) {
    if (variants.b != null) bad.push('variants.b must be null: there is no B without a recommendation')
  } else if (variants.b == null) bad.push('variants.b: missing; the log has recommendations, so there is a B')
  else {
    variant('b', variants.b)
    const want = picked.differsOn.map((d) => d.id)
    const got = variants.b.differsOn
    if (!Array.isArray(got) || got.join('\n') !== want.join('\n')) bad.push(`variants.b.differsOn must be what variants picks: ${want.join(', ')}`)
  }
  return bad
}

const DESIGN_CLI = join(dirname(fileURLToPath(import.meta.url)), 'design.mjs')
const specPath = (id, v) => `docs/prototypes/${id}/${v}-design.md`
const measureHint = (id, v, base) => `measure ${v.toUpperCase()}'s branch in its worktree: graph.mjs changes --base ${base ?? "<prototype.json's base>"} --json --spec ${specPath(id, v)}`

/** A variant's measured delta's problems: `base` is prototype.json's, or null when there is none yet. */
export function checkDelta(doc, id, v, base) {
  const file = `${v}.delta.json`
  const errors = validateDelta(doc)
  if (errors.length) return errors.map((e) => `${file}: ${e}`)
  const bad = []
  if (doc.measured === undefined) bad.push(`${file}: measured: missing; it is written by graph changes --json, never by hand`)
  else if (base !== null && doc.measured.base !== base) bad.push(`${file}: measured against ${JSON.stringify(doc.measured.base)}, not prototype.json's base ${JSON.stringify(base)}: ${measureHint(id, v, base)}`)
  if (!String(doc.spec).endsWith(specPath(id, v))) bad.push(`${file}: spec ${JSON.stringify(doc.spec)} is not ${specPath(id, v)}`)
  // every change measured and none acknowledged: validateDelta holds a measured delta to that
  return bad
}

/** A variant's design folder's problems: design.mjs check's faults, and design.json naming the variant's spec. */
export function checkDesign(folder, id, v) {
  const name = `${v}.design/`
  const r = spawnSync(process.execPath, [DESIGN_CLI, 'check', folder, '--json'], { encoding: 'utf8' })
  let result = null
  try { result = JSON.parse(r.stdout) } catch {}
  if (!isObj(result) || !Array.isArray(result.faults)) return [`${name}: design.mjs check gave no answer (exit ${r.status ?? 'none'}): ${(r.stderr || '').trim().split('\n')[0] || 'no message'}`]
  const bad = result.faults.map((f) => `${name}: ${f}`)
  const side = readJson(join(folder, 'design.json'))
  if (side.value && isObj(side.value) && side.value.spec !== null && side.value.spec !== undefined && !String(side.value.spec).endsWith(specPath(id, v))) bad.push(`${name}design.json: spec ${JSON.stringify(side.value.spec)} is not ${specPath(id, v)}`)
  if (!result.faults.length && side.value && isObj(side.value.boards) && Object.values(side.value.boards).every((b) => b.role === 'today')) bad.push(`${name}: it draws no new or changed screen: nothing to build to`)
  return bad
}

/** The deltas and designs of the variants: { problems, deltas: { a, b }, designs: { a, b } } (b: null with no B). */
export function checkVariants(dir, id, picked, proto, log) {
  const problems = []
  const base = isObj(proto) && text(proto.base) ? proto.base : null
  const variants = isObj(proto) && isObj(proto.variants) ? proto.variants : null
  const out = { deltas: { a: false, b: picked.b ? false : null }, designs: { a: false, b: picked.b ? false : null } }
  const designed = {}
  for (const v of ['a', 'b']) {
    const exists = v === 'a' || picked.b
    const deltaFile = join(dir, `${v}.delta.json`)
    const designDir = join(dir, `${v}.design`)
    designed[v] = existsSync(designDir) && statSync(designDir).isDirectory()
    if (!exists) {
      if (existsSync(deltaFile)) problems.push(`${v}.delta.json: there is no B without a recommendation; remove it`)
      if (designed[v]) problems.push(`${v}.design/: there is no B without a recommendation; remove it`)
      continue
    }
    const delta = readJson(deltaFile)
    const built = variants && isObj(variants[v]) && Number.isInteger(variants[v].built) ? variants[v].built : 0
    if (delta.missing) { if (built > 0) problems.push(`${v}.delta.json: missing; ${v.toUpperCase()} built ${built} slice${built === 1 ? '' : 's'}, so ${measureHint(id, v, base)}`) }
    else if (delta.error) problems.push(`${v}.delta.json: invalid JSON (${delta.error})`)
    else { const bad = checkDelta(delta.value, id, v, base); problems.push(...bad); out.deltas[v] = !bad.length }
    if (designed[v]) { const bad = checkDesign(designDir, id, v); problems.push(...bad); out.designs[v] = !bad.length }
  }
  if (picked.b && designed.a !== designed.b) {
    const [has, lacks] = designed.a ? ['a', 'b'] : ['b', 'a']
    problems.push(`${lacks}.design/: missing; ${has.toUpperCase()} has a design, so ${lacks.toUpperCase()}'s screens are designed too (each variant's design: skills/prototype/SKILL.md)`)
  }
  const none = isObj(log) && text(log.noScreens)
  const drawn = designed.a || (picked.b && designed.b)
  if (none && drawn) problems.push('decisions.json: noScreens says nothing a user sees changes, and a design is there: remove one of the two')
  if (!none && !drawn) problems.push(`a.design/: missing; draw ${picked.b ? "each variant's" : 'its'} screens (skills/prototype/SKILL.md), or say in decisions.json's noScreens why nothing a user sees changes`)
  return { problems, ...out }
}

/** Every check on a prototype folder. → { id, problems, decisions, recommendations, b, prototype, deltas, designs } */
export function checkDir(dir) {
  const id = basename(resolve(dir))
  const problems = []
  if (!ID.test(id)) problems.push(`${id}: the folder's name is the prototype's id: letters, digits, dots, dashes and underscores`)
  const log = readJson(join(dir, 'decisions.json'))
  if (log.missing || log.error) return { id, problems: [...problems, `decisions.json: ${log.missing ? 'missing' : `invalid JSON (${log.error})`}`] }
  problems.push(...checkLog(log.value, id))
  const decisions = Array.isArray(log.value?.decisions) ? log.value.decisions : []
  const picked = pickVariants(decisions)
  const spec = (v) => { const p = join(dir, `${v}-design.md`); return existsSync(p) ? readFileSync(p, 'utf8') : null }
  const a = spec('a'), b = spec('b')
  if (a === null) problems.push('a-design.md: missing; A is always built')
  else problems.push(...checkSpec(a, id, 'a'))
  if (picked.b && b === null) problems.push('b-design.md: missing; the log has recommendations, so there is a B')
  else if (!picked.b && b !== null) problems.push('b-design.md: there is no B without a recommendation; remove it')
  else if (b !== null) problems.push(...checkSpec(b, id, 'b'))
  const proto = readJson(join(dir, 'prototype.json'))
  if (proto.error) problems.push(`prototype.json: invalid JSON (${proto.error})`)
  else if (!proto.missing) problems.push(...checkPrototype(proto.value, id, picked).map((p) => `prototype.json: ${p}`))
  const variants = checkVariants(dir, id, picked, proto.value ?? null, log.value)
  problems.push(...variants.problems)
  return { id, problems, decisions: decisions.length, recommendations: decisions.filter(isRec).length, b: picked.b, prototype: !proto.missing, deltas: variants.deltas, designs: variants.designs }
}

function refuse(problems) {
  for (const p of problems) console.log(`- ${p}`)
  console.log(`${problems.length} problem(s): fix them before building`)
  return 1
}

export function main(argv) {
  const json = argv.includes('--json')
  const [cmd, dir, ...extra] = argv.filter((a) => a !== '--json')
  if (!['check', 'variants'].includes(cmd) || !dir || dir.startsWith('-') || extra.length) { console.error(USAGE); return 2 }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) { console.error(`prototype ${cmd}: no such folder: ${dir}`); return 2 }
  if (cmd === 'check') {
    const r = checkDir(dir)
    if (json) { const { id, ...rest } = r; console.log(JSON.stringify({ prototype: id, ok: !r.problems.length, ...rest }, null, 2)); return r.problems.length ? 1 : 0 }
    if (r.problems.length) return refuse(r.problems)
    const specs = r.b ? 'a-design.md and b-design.md carry their markers' : 'a-design.md carries its marker; no B without a recommendation'
    const both = (o, word) => { const have = ['a', 'b'].filter((v) => o[v] === true); return have.length ? `; ${have.map((v) => `${v}${word}`).join(' and ')} ${have.length === 1 ? 'passes' : 'pass'}` : '' }
    console.log(`ok: ${r.id}: ${plural(r.decisions, 'decision')} (${r.decisions - r.recommendations} sourced, ${plural(r.recommendations, 'recommendation')}); ${specs}${r.prototype ? '; prototype.json matches the log' : ''}${both(r.deltas, '.delta.json')}${both(r.designs, '.design/')}`)
    return 0
  }
  const id = basename(resolve(dir))
  const log = readJson(join(dir, 'decisions.json'))
  const problems = log.missing ? ['decisions.json: missing'] : log.error ? [`decisions.json: invalid JSON (${log.error})`] : checkLog(log.value, id)
  if (problems.length) return refuse(problems)
  const v = pickVariants(log.value.decisions)
  if (json) { console.log(JSON.stringify({ prototype: id, ...v }, null, 2)); return 0 }
  if (!v.b) { console.log(`${id}: no recommendation, so no B: A alone, and the pick is A or neither`); return 0 }
  console.log(`${id}: B differs from A on ${plural(v.differsOn.length, 'decision')}, least sure first`)
  for (const d of v.differsOn) console.log(`  ${d.id} · ${d.confidence} · ${d.oneWay ? 'one-way' : 'two-way'}: ${d.question}\n    A: ${d.a}\n    B: ${d.b}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
