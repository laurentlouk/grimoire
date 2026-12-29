// grimoire · tests for scripts/prototype.mjs: the prototype skill's decision log, its variant specs'
// markers, where B differs from A, and each variant's measured delta and design.
//   Run:  node scripts/prototype.test.mjs
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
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
  schema: 1, prototype: ID, intent: 'Export a month of rows as CSV', noScreens: 'the export is a command',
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

// a variant's measured delta, as graph changes --base <base> --json --spec <its spec> writes it
const MEASURED = (v, { base = 'abc1234', data = [], ...extra } = {}) => ({ schema: 1, spec: `docs/prototypes/${ID}/${v}-design.md`, measured: { base, repos: [{ name: 'api', at: 'abc1234', head: 'def5678' }], skipped: [], left: [] }, data, architecture: [], flows: [], ...extra })
const DELTAS = { 'a.delta.json': MEASURED('a'), 'b.delta.json': MEASURED('b') }

// 11. prototype.json, when present, matches the log
{
  const BUILT = { ...SPECS, ...DELTAS } // each variant built a slice: its measured delta is there (12)
  const variant = (v, extra = {}) => ({ branch: `proto/${ID}-${v}`, spec: `${v}-design.md`, slices: 3, built: 2, stoppedBy: 'maxMinutes', minutes: 61, outputTokens: 240000, smoke: 'passed', ...extra })
  const proto = (b) => ({ schema: 1, prototype: ID, intent: LOG.intent, repo: 'api', base: 'abc1234', caps: { maxMinutes: 60, maxOutputTokens: 500000 }, variants: { a: variant('a', { stoppedBy: null, built: 3 }), b }, sigma: null })
  eq(checkDir(folder(LOG, { ...BUILT, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'] })) })).problems, [], 'a prototype.json that matches the log passes')
  eq(checkDir(folder(LOG, { ...BUILT, 'prototype.json': proto(variant('b', { differsOn: ['d4', 'd2'], built: 4, branch: 'proto/x-b' })) })).problems, [
    `prototype.json: variants.b.branch must be proto/${ID}-b`,
    'prototype.json: variants.b.built: an integer from 0 to slices (3)',
    'prototype.json: variants.b.differsOn must be what variants picks: d5, d4',
  ], 'a wrong branch, more slices built than planned, and a hand-picked B are refused')
  // (0.76.0) stoppedBy agrees with how far the variant got: a variant that built every slice was not
  // stopped, and one short of its slices says what stopped it
  eq(checkDir(folder(LOG, { ...BUILT, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 3, stoppedBy: 'maxOutputTokens' })) })).problems,
    ['prototype.json: variants.b.stoppedBy: not maxOutputTokens, since all 3 slices are built: a cap stops a variant before a slice'], 'a cap stop on a variant that built every slice is refused')
  // a last slice that landed, then a smoke check that failed twice: every slice built, and stopped as failed
  eq(checkDir(folder(LOG, { ...BUILT, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 3, stoppedBy: 'failed', reason: 'the smoke check failed twice', smoke: 'failed' })) })).problems,
    [], 'a variant that built every slice and then failed its smoke check is accepted')
  eq(checkDir(folder(LOG, { ...BUILT, 'prototype.json': proto(variant('b', { differsOn: ['d5', 'd4'], built: 1, stoppedBy: null })) })).problems,
    ['prototype.json: variants.b.stoppedBy: what stopped it at 1 of 3 slices: maxMinutes, maxOutputTokens or failed'], 'a variant short of its slices with no stoppedBy is refused')
  eq(checkDir(folder(SOURCED_ONLY, { 'a-design.md': SPECS['a-design.md'], 'a.delta.json': MEASURED('a'), 'prototype.json': proto(variant('b', { differsOn: [] })) })).problems, ['prototype.json: variants.b must be null: there is no B without a recommendation'], 'a B entry with no recommendation is refused')
}

// 12. each variant's measured delta, once it built a slice (spec 2026-12-09 D11)
{
  const variant = (v, extra = {}) => ({ branch: `proto/${ID}-${v}`, spec: `${v}-design.md`, slices: 2, built: 2, stoppedBy: null, minutes: 30, outputTokens: 90000, smoke: 'passed', ...extra })
  const proto = (a, b) => ({ schema: 1, prototype: ID, intent: LOG.intent, repo: null, base: 'abc1234', caps: { maxMinutes: 60, maxOutputTokens: 500000 }, variants: { a, b }, sigma: null })
  const PROTO = proto(variant('a'), variant('b', { differsOn: ['d5', 'd4'] }))
  const TABLE = { id: 'D1', op: 'add', target: 'api:db/migrations/exports', after: { fields: [{ name: 'id', type: 'INTEGER', nullable: false }] }, why: 'added: measured on the branch', origin: 'measured' }
  const ok = cli('check', folder(LOG, { ...SPECS, 'prototype.json': PROTO, 'a.delta.json': MEASURED('a', { data: [TABLE] }), 'b.delta.json': MEASURED('b') }))
  eq([ok.code, ok.out], [0, `ok: ${ID}: 5 decisions (3 sourced, 2 recommendations); a-design.md and b-design.md carry their markers; prototype.json matches the log; a.delta.json and b.delta.json pass\n`], 'both deltas measured against the base: ok, and said')
  const j = cli('check', folder(LOG, { ...SPECS, 'prototype.json': PROTO, ...DELTAS }), '--json')
  eq([j.code, JSON.parse(j.out).deltas, JSON.parse(j.out).designs], [0, { a: true, b: true }, { a: false, b: false }], '--json says which deltas and designs passed')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': PROTO, 'a.delta.json': MEASURED('a') })).problems, [
    `b.delta.json: missing; B built 2 slices, so measure B's branch in its worktree: graph.mjs changes --base abc1234 --json --spec docs/prototypes/${ID}/b-design.md`,
  ], 'a variant that built and has no delta: the missing one is named, with how to measure it')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': proto(variant('a', { built: 0, stoppedBy: 'failed' }), variant('b', { differsOn: ['d5', 'd4'], built: 0, stoppedBy: 'maxMinutes' })) })).problems, [], 'a variant that built nothing has nothing to measure')
  eq(checkDir(folder(LOG, SPECS)).problems, [], 'before the build (no prototype.json): no delta is asked for')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': PROTO, 'a.delta.json': '{ not json', 'b.delta.json': { schema: 1, data: [] } })).problems, [
    'a.delta.json: invalid JSON (Expected property name or \'}\' in JSON at position 2 (line 1 column 3))',
    'b.delta.json: spec: the design this delta belongs to (docs/specs/<date>-<topic>-design.md)',
    'b.delta.json: architecture: an array of changes to the architecture ([] when none)',
  ], 'a delta that does not parse, or does not validate, is refused with why')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': PROTO, 'a.delta.json': MEASURED('a', { base: 'main', spec: 'docs/specs/x-design.md' }), 'b.delta.json': (({ measured, ...d }) => d)(MEASURED('b')) })).problems, [
    `a.delta.json: measured against "main", not prototype.json's base "abc1234": measure A's branch in its worktree: graph.mjs changes --base abc1234 --json --spec docs/prototypes/${ID}/a-design.md`,
    `a.delta.json: spec "docs/specs/x-design.md" is not docs/prototypes/${ID}/a-design.md`,
    'b.delta.json: measured: missing; it is written by graph changes --json, never by hand',
  ], 'a delta measured against another base, for another spec, or written by hand: each refused')
  eq(checkDir(folder(LOG, { ...SPECS, 'prototype.json': PROTO, 'a.delta.json': MEASURED('a', { data: [{ ...TABLE, origin: 'planned' }] }), 'b.delta.json': (({ measured, ...d }) => d)(MEASURED('b', { data: [{ ...TABLE, ack: { by: 'x', at: 'y', hash: 'z' } }] })) })).problems, [
    'a.delta.json: data[0] (D1): origin "planned": a measured delta holds only measured changes',
    'b.delta.json: data[0] (D1): ack: a measured change is never acknowledged: it states what a branch holds, not a plan',
    'b.delta.json: data[0] (D1): origin "measured" belongs in a measured delta, which graph changes --json writes with its measured block',
  ], 'a planned change in a measured delta, and a measured change acknowledged outside one: refused as the delta format refuses them')
  eq(checkDir(folder(SOURCED_ONLY, { 'a-design.md': SPECS['a-design.md'], 'a.delta.json': MEASURED('a'), 'b.delta.json': MEASURED('b') })).problems, ['b.delta.json: there is no B without a recommendation; remove it'], 'a delta of a B that does not exist is refused')
}

// 13. each variant's design passes design.mjs check, names its spec, and both variants have one or neither
{
  const DESIGN = new URL('./fixtures/design/reminders', import.meta.url).pathname
  const design = (dir, v, edit = (d) => d) => {
    const to = join(dir, `${v}.design`)
    cpSync(DESIGN, to, { recursive: true })
    const file = join(to, 'design.json')
    writeFileSync(file, JSON.stringify(edit({ ...JSON.parse(readFileSync(file, 'utf8')), spec: `docs/prototypes/${ID}/${v}-design.md` }), null, 2))
    return dir
  }
  const DRAWN = { ...LOG, noScreens: null }
  const both = design(design(folder(DRAWN), 'a'), 'b')
  const r = cli('check', both)
  eq([r.code, r.out], [0, `ok: ${ID}: 5 decisions (3 sourced, 2 recommendations); a-design.md and b-design.md carry their markers; a.design/ and b.design/ pass\n`], 'two designs that pass design check and name their specs: ok')
  eq(checkDir(design(folder(DRAWN), 'a')).problems, ["b.design/: missing; A has a design, so B's screens are designed too (each variant's design: skills/prototype/SKILL.md)"], 'A designed and B not: the missing design is named')
  const broken = design(design(folder(DRAWN), 'a', (d) => ({ ...d, spec: 'docs/specs/x-design.md' })), 'b')
  rmSync(join(broken, 'b.design', 'Main.dc.html'))
  eq(checkDir(broken).problems, [
    `a.design/design.json: spec "docs/specs/x-design.md" is not docs/prototypes/${ID}/a-design.md`,
    'b.design/: Main.dc.html: listed in canvas.json and missing',
  ], "a design naming another spec, and one design check refuses: each said")
  eq(checkDir(design(folder({ ...SOURCED_ONLY, noScreens: null }, { 'a-design.md': SPECS['a-design.md'] }), 'b')).problems.slice(0, 1), ['b.design/: there is no B without a recommendation; remove it'], 'a design of a B that does not exist is refused')
  eq(checkDir(design(folder({ ...SOURCED_ONLY, noScreens: null }, { 'a-design.md': SPECS['a-design.md'] }), 'a')).problems, [], 'A alone, designed: ok')

  // a build with no drawn screen has nothing to be compared with: none only when the log says why
  eq(checkDir(folder(DRAWN)).problems, ["a.design/: missing; draw each variant's screens (skills/prototype/SKILL.md), or say in decisions.json's noScreens why nothing a user sees changes"], 'no design, and no reason: refused')
  eq(checkDir(folder({ ...SOURCED_ONLY, noScreens: ' ' }, { 'a-design.md': SPECS['a-design.md'] })).problems, ['noScreens: why nothing a user sees changes, in one line, or null', "a.design/: missing; draw its screens (skills/prototype/SKILL.md), or say in decisions.json's noScreens why nothing a user sees changes"], 'a blank reason is none')
  eq(checkDir(design(design(folder(), 'a'), 'b')).problems, ['decisions.json: noScreens says nothing a user sees changes, and a design is there: remove one of the two'], 'a reason beside a design: refused')
  const still = design(folder({ ...SOURCED_ONLY, noScreens: null }, { 'a-design.md': SPECS['a-design.md'] }), 'a', (d) => ({ ...d, boards: Object.fromEntries(Object.entries(d.boards).map(([f, b]) => [f, { ...Object.values(d.boards).find((x) => x.role === 'today') }])) }))
  eq(checkDir(still).problems, ['a.design/: it draws no new or changed screen: nothing to build to'], 'a design of today alone: refused')
}

// 14. usage
eq([cli().code, cli('check').code, cli('pick', ROOT).code], [2, 2, 2], 'no command, no folder, or an unknown command: exit 2')

rmSync(ROOT, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
