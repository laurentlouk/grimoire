// grimoire · tests for scripts/prototype.mjs: the prototype skill's decision log, its variant specs'
// markers, and where B differs from A.
//   Run:  node scripts/prototype.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkLog, checkDir, pickVariants, marker } from './prototype.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }
const CLI = new URL('./prototype.mjs', import.meta.url).pathname
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr } }

const ID = '2026-12-05-csv-export'
const sourced = (id, kind, ref, extra = {}) => ({ id, question: `Q ${id}?`, answer: `A ${id}`, options: [{ option: `alt ${id}`, rejected: `why not ${id}` }], source: { kind, ref }, oneWay: false, ...extra })
const rec = (id, confidence, oneWay, extra = {}) => ({
  id, question: `Q ${id}?`, answer: `A ${id}`,
  options: [{ option: `runner-up ${id}`, rejected: `less likely ${id}` }, { option: `third ${id}`, rejected: 'worse' }],
  source: { kind: 'recommendation', checked: ['docs/: silent on it', 'src/export/: no precedent'] },
  confidence, oneWay, ...extra,
})
const LOG = {
  schema: 1, prototype: ID, intent: 'Export a month of rows as CSV',
  decisions: [
    sourced('d1', 'doc', 'docs/export.md:12'),
    sourced('d2', 'code', 'src/export/csv.ts:40', { oneWay: true }),
    sourced('d3', 'conversation', 'session 7f2c, 2026-11-30'),
    rec('d4', 'medium', false),
    rec('d5', 'low', true, { owner: true }),
  ],
}
const SOURCED_ONLY = { ...LOG, decisions: LOG.decisions.slice(0, 3) }
const SPECS = { 'a-design.md': `${marker(ID, 'a')}\n# A\n`, 'b-design.md': `${marker(ID, 'b')}\n# B\n` }
const ROOT = mkdtempSync(join(tmpdir(), 'grimoire-prototype-'))
let n = 0
// a prototype folder named ID, in a fresh parent: decisions.json (unless null) and the given files
function folder(log = LOG, files = SPECS) {
  const dir = join(ROOT, String(n++), ID)
  mkdirSync(dir, { recursive: true })
  if (log !== null) writeFileSync(join(dir, 'decisions.json'), JSON.stringify(log, null, 2))
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), typeof text === 'string' ? text : JSON.stringify(text, null, 2))
  return dir
}
const withDecisions = (...decisions) => ({ ...LOG, decisions })

// 1. a full folder passes: the log, both specs with their markers
{
  eq(checkDir(folder()).problems, [], 'a sourced log with two recommendations and both marked specs: no problem')
  const r = cli('check', folder())
  eq([r.code, r.out], [0, `ok: ${ID}: 5 decisions (3 sourced, 2 recommendations); a-design.md and b-design.md carry their markers\n`], 'check prints one ok line and exits 0')
}

// 2. every entry names its source
{
  const { source, ...bare } = sourced('d1', 'doc', 'x')
  eq(checkLog(withDecisions(bare, sourced('d2', 'doc', ''), sourced('d3', 'hunch', 'docs/a.md:1')), ID), [
    'decisions[0] (d1): no source: name where the answer comes from, or mark it a recommendation',
    'decisions[1] (d2): source.ref: the path:line, session and date, or note that settled it',
    'decisions[2] (d3): source.kind "hunch" is not one of doc, code, decision, memory, note, conversation, recommendation',
  ], 'no source, an empty ref and an unknown kind are each refused')
  const r = cli('check', folder(withDecisions(bare), { 'a-design.md': SPECS['a-design.md'] }))
  eq([r.code, r.out], [1, '- decisions[0] (d1): no source: name where the answer comes from, or mark it a recommendation\n1 problem(s): fix them before building\n'], 'check lists the refusal and exits 1')
}

// 3. a conversation or a note cites its date
eq(checkLog(withDecisions(sourced('d1', 'conversation', 'session 7f2c'), sourced('d2', 'note', 'the owner, in the pick')), ID), [
  'decisions[0] (d1): source.ref: a conversation cites its session and its date (YYYY-MM-DD)',
  'decisions[1] (d2): source.ref: a note cites its date (YYYY-MM-DD)',
], 'a conversation or a note with no date is refused')

// 4. a recommendation carries a confidence, what was checked, and its runner-up
{
  const { confidence, ...noConfidence } = rec('d1', 'low', false)
  eq(checkLog(withDecisions(
    noConfidence,
    rec('d2', 'unsure', false),
    rec('d3', 'low', false, { source: { kind: 'recommendation' } }),
    rec('d4', 'low', false, { source: { kind: 'recommendation', checked: [] } }),
    rec('d5', 'high', true, { options: [] }),
  ), ID), [
    'decisions[0] (d1): a recommendation carries a confidence: low, medium or high',
    'decisions[1] (d2): a recommendation carries a confidence: low, medium or high',
    'decisions[2] (d3): source.checked: a recommendation lists what was checked and found silent',
    'decisions[3] (d4): source.checked: a recommendation lists what was checked and found silent',
    'decisions[4] (d5): options: a recommendation names its runner-up, the option B takes',
  ], 'no confidence, a confidence off the scale, no checked list, an empty one, and no runner-up are each refused')
}

// 5. the log's own shape
eq(checkLog({ schema: 2, prototype: 'other', decisions: [
  { id: 'd1', question: '', answer: 'x', options: [{ option: 'y' }], source: { kind: 'doc', ref: 'a.md:1' }, oneWay: 'no' },
  sourced('d1', 'doc', 'a.md:2', { options: 'none', owner: 'yes' }),
] }, ID), [
  'schema: must be 1',
  `prototype: "other" is not the folder's name, ${ID}`,
  "intent: the owner's intent, as given",
  'decisions[0] (d1): question: the question the self-roast answered',
  'decisions[0] (d1): options[0]: an option and why it was rejected',
  'decisions[0] (d1): oneWay: true or false (is it hard to undo?)',
  'decisions[1] (d1): id is used twice',
  'decisions[1] (d1): options: a list of the options rejected, each with why',
  'decisions[1] (d1): owner: true or false when set',
], 'the schema, the folder name, the intent, each field and a reused id are checked')
eq(checkLog({ schema: 1, prototype: ID, intent: 'x', decisions: [] }, ID), ['decisions: none; the self-roast answers at least one question'], 'an empty log is refused')

// 6. each variant spec carries its marker
{
  const dir = folder(LOG, { 'a-design.md': '# A, unmarked\n', 'b-design.md': `${marker(ID, 'a')}\n# B\n` })
  eq(checkDir(dir).problems, [
    `a-design.md: no marker; put ${marker(ID, 'a')} on its first line`,
    `b-design.md: its marker names "${ID} a", not "${ID} b"`,
  ], 'an unmarked spec and a spec marked as the other variant are refused')
  eq(checkDir(folder(LOG, { 'b-design.md': SPECS['b-design.md'] })).problems, ['a-design.md: missing; A is always built'], 'a missing A spec is refused')
  eq(checkDir(folder(null)).problems, ['decisions.json: missing'], 'a folder with no log is refused')
}

// 7. a B spec exactly when the log has a recommendation
{
  eq(checkDir(folder(LOG, { 'a-design.md': SPECS['a-design.md'] })).problems, ['b-design.md: missing; the log has recommendations, so there is a B'], 'recommendations and no B spec: refused')
  eq(checkDir(folder(SOURCED_ONLY)).problems, ['b-design.md: there is no B without a recommendation; remove it'], 'a B spec with no recommendation: refused')
  const r = cli('check', folder(SOURCED_ONLY, { 'a-design.md': SPECS['a-design.md'] }))
  eq([r.code, r.out], [0, `ok: ${ID}: 3 decisions (3 sourced, 0 recommendations); a-design.md carries its marker; no B without a recommendation\n`], 'no recommendation and A alone: ok')
}

// 8. B differs on the one to three least sure recommendations, one-way doors first among equals
{
  const log = withDecisions(
    rec('d1', 'high', false),
    rec('d2', 'low', false),
    sourced('d3', 'decision', 'docs/specs/x-design.md:40', { oneWay: true }),
    rec('d4', 'medium', true),
    rec('d5', 'low', true),
    rec('d6', 'medium', false),
  )
  const v = pickVariants(log.decisions)
  eq([v.b, v.differsOn.map((d) => d.id)], [true, ['d5', 'd2', 'd4']], 'low before medium before high; one-way first within a confidence; three at most; never a sourced answer')
  eq(v.differsOn[0], { id: 'd5', question: 'Q d5?', confidence: 'low', oneWay: true, a: 'A d5', b: 'runner-up d5' }, 'each pick gives A\'s answer and B\'s runner-up')
  eq(pickVariants([rec('d1', 'high', false)]).differsOn.map((d) => d.id), ['d1'], 'one recommendation: B differs on it alone')
  const r = cli('variants', folder(LOG))
  eq([r.code, r.out], [0, [
    `${ID}: B differs from A on 2 decisions, least sure first`,
    '  d5 · low · one-way: Q d5?',
    '    A: A d5',
    '    B: runner-up d5',
    '  d4 · medium · two-way: Q d4?',
    '    A: A d4',
    '    B: runner-up d4',
    '',
  ].join('\n')], 'variants prints each pick with A\'s and B\'s answers')
  const j = cli('variants', folder(LOG), '--json')
  eq([j.code, JSON.parse(j.out).differsOn.map((d) => d.id)], [0, ['d5', 'd4']], '--json gives the same picks')
}

// 9. no recommendation, no B
{
  eq(pickVariants(SOURCED_ONLY.decisions), { b: false, differsOn: [] }, 'a log with no recommendation gives no B')
  const r = cli('variants', folder(SOURCED_ONLY, {}))
  eq([r.code, r.out], [0, `${ID}: no recommendation, so no B: A alone, and the pick is A or neither\n`], 'variants says there is no B')
}

// 10. variants never picks from a log check refuses
{
  const r = cli('variants', folder(withDecisions(rec('d1', 'low', true, { confidence: undefined }))))
  eq([r.code, r.out], [1, '- decisions[0] (d1): a recommendation carries a confidence: low, medium or high\n1 problem(s): fix them before building\n'], 'an invalid log: the problems, exit 1')
}

// 11. prototype.json, when present, matches the log
{
  const variant = (v, extra = {}) => ({ branch: `proto/${ID}-${v}`, spec: `${v}-design.md`, slices: 3, built: 2, stoppedBy: 'maxMinutes', minutes: 61, outputTokens: 240000, smoke: 'passed', ...extra })
  const proto = (b) => ({ schema: 1, prototype: ID, intent: LOG.intent, repo: 'api', base: 'abc1234', caps: { maxMinutes: 60, maxOutputTokens: 500000 }, variants: { a: variant('a', { stoppedBy: null, built: 3 }), b }, sigma: null })
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'] })) })).problems, [], 'a prototype.json that matches the log passes')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('b', { differsOn: ['d4', 'd2'], built: 4, branch: 'proto/x-b' })) })).problems, [
    `prototype.json: variants.b.branch must be proto/${ID}-b`,
    'prototype.json: variants.b.built: an integer from 0 to slices (3)',
    'prototype.json: variants.b.differsOn must be what variants picks: d5, d4',
  ], 'a wrong branch, more slices built than planned, and a hand-picked B are refused')
  // (0.76.0) stoppedBy agrees with how far the variant got: a variant that built every slice was not
  // stopped, and one short of its slices says what stopped it
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 3, stoppedBy: 'maxOutputTokens' })) })).problems,
    ['prototype.json: variants.b.stoppedBy: not maxOutputTokens, since all 3 slices are built: a cap stops a variant before a slice'], 'a cap stop on a variant that built every slice is refused')
  // a last slice that landed, then a smoke check that failed twice: every slice built, and stopped as failed
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 3, stoppedBy: 'failed', reason: 'the smoke check failed twice', smoke: 'failed' })) })).problems,
    [], 'a variant that built every slice and then failed its smoke check is accepted')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 1, stoppedBy: null })) })).problems,
    ['prototype.json: variants.b.stoppedBy: what stopped it at 1 of 3 slices: maxMinutes, maxOutputTokens or failed'], 'a variant short of its slices with no stoppedBy is refused')
  eq(checkDir(folder(SOURCED_ONLY, { 'a-design.md': SPECS['a-design.md'], 'prototype.json': proto(variant('b', { differsOn: [] })) })).problems, ['prototype.json: variants.b must be null: there is no B without a recommendation'], 'a B entry with no recommendation is refused')
}

// 12. usage
eq([cli().code, cli('check').code, cli('pick', ROOT).code], [2, 2, 2], 'no command, no folder, or an unknown command: exit 2')

rmSync(ROOT, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
