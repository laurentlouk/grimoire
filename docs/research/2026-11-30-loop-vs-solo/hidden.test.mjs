// Hidden acceptance suite for tallyx v0.1. Derived ONLY from docs/specs/2026-11-30-tallyx-design.md.
// Never shown to either run. Usage: TALLYX_DIR=<checkout> node --test --test-reporter=tap hidden.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const DIR = process.env.TALLYX_DIR
if (!DIR) throw new Error('TALLYX_DIR not set')
const load = async (rel) => import(pathToFileURL(join(DIR, rel)).href)
const L = () => load('src/ledger.js')
const S = () => load('src/summary.js')
const H = 'date,amount,category,note'
const parse = async (text) => (await L()).parseLedger(text)
const one = async (line) => parse(`${H}\n${line}\n`)
const cents = async (amount) => {
  const r = await one(`2026-10-01,${amount},food,x`)
  return r.errors.length ? { error: true } : r.rows[0].amountCents
}

// ---------- parseLedger ----------
test('L01 non-string input throws TypeError', async () => {
  const { parseLedger } = await L()
  assert.throws(() => parseLedger(null), TypeError)
  assert.throws(() => parseLedger(Buffer.from(H)), TypeError)
  assert.throws(() => parseLedger(42), TypeError)
})
test('L02 basic rows with physical line numbers and exact row shape', async () => {
  const r = await parse(`${H}\n2026-10-01,12.50,Food,lunch\n2026-10-02,3,rent,\n`)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.rows, [
    { line: 2, date: '2026-10-01', amountCents: 1250, category: 'food', note: 'lunch' },
    { line: 3, date: '2026-10-02', amountCents: 300, category: 'rent', note: '' },
  ])
})
test('L03 header fields are trimmed before comparison', async () => {
  const r = await parse(` date , amount ,category,  note \n2026-10-01,1,a,b`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows.length, 1)
})
test('L04 bad header: no rows, one error on the header line, nothing else read', async () => {
  const r = await parse(`date,amount,category\n2026-10-01,1,a,b\nbad,line\n`)
  assert.deepEqual(r.rows, [])
  assert.equal(r.errors.length, 1)
  assert.equal(r.errors[0].line, 1)
})
test('L05 header is the first non-blank line; bad header after blanks reports its line', async () => {
  const r = await parse(`\n   \nDate,Amount,Category,Note\n2026-10-01,1,a,b\n`)
  assert.deepEqual(r.rows, [])
  assert.equal(r.errors.length, 1)
  assert.equal(r.errors[0].line, 3)
})
test('L06 leading blank lines before a good header keep physical numbering', async () => {
  const r = await parse(`\n\n${H}\n2026-10-01,1,a,b\n`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows[0].line, 4)
})
test('L07 blank and whitespace-only lines are skipped and are not errors', async () => {
  const r = await parse(`${H}\n2026-10-01,1,a,b\n\n   \t \n2026-10-02,2,a,b\n`)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.rows.map((x) => x.line), [2, 5])
})
test('L08 CRLF input', async () => {
  const r = await parse(`${H}\r\n2026-10-01,1.00,food,lunch\r\n\r\n2026-10-03,2,gym,\r\n`)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.rows.map((x) => [x.line, x.note, x.amountCents]), [[2, 'lunch', 100], [4, '', 200]])
})
test('L09 quoted field with a literal comma', async () => {
  const r = await one(`2026-10-01,1.00,food,"a, b"`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows[0].note, 'a, b')
})
test('L10 doubled quotes inside a quoted field', async () => {
  const r = await one(`2026-10-01,1.00,food,"say ""hi"""`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows[0].note, 'say "hi"')
})
test('L11 whitespace around a quoted field is ignored', async () => {
  const r = await one(`2026-10-01,1.00,  "Food"  ,x`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows[0].category, 'food')
})
test('L12 any field may be quoted (quoted amount and date)', async () => {
  const r = await one(`"2026-10-01","1.25",food,x`)
  assert.deepEqual(r.errors, [])
  assert.equal(r.rows[0].amountCents, 125)
})
test('L13 unterminated quote is an error for that line only', async () => {
  const r = await parse(`${H}\n2026-10-01,1,food,"oops\n2026-10-02,2,food,ok\n`)
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].line, 3)
  assert.deepEqual(r.errors.map((e) => e.line), [2])
})
test('L14 wrong field counts (3 and 5) are errors', async () => {
  const r = await parse(`${H}\n2026-10-01,1,food\n2026-10-01,1,food,a,b\n`)
  assert.deepEqual(r.rows, [])
  assert.deepEqual(r.errors.map((e) => e.line), [2, 3])
})
test('L15 calendar-aware dates', async () => {
  const ok = async (d) => (await one(`${d},1,food,x`)).errors.length === 0
  assert.equal(await ok('2024-02-29'), true)
  assert.equal(await ok('2000-02-29'), true)
  assert.equal(await ok('2023-02-29'), false)
  assert.equal(await ok('1900-02-29'), false)
  assert.equal(await ok('2026-04-31'), false)
  assert.equal(await ok('2026-12-31'), true)
})
test('L16 malformed dates', async () => {
  for (const d of ['2026-13-01', '2026-00-10', '2026-10-00', '2026-1-05', '26-10-01', '2026/10/01', '2026-10-01T00:00', '']) {
    const r = await one(`${d},1,food,x`)
    assert.equal(r.errors.length, 1, `date ${JSON.stringify(d)} should be rejected`)
  }
})
test('L17 amount grammar: valid forms convert exactly', async () => {
  assert.equal(await cents('12.5'), 1250)
  assert.equal(await cents('-0.07'), -7)
  assert.equal(await cents('003'), 300)
  assert.equal(await cents('7'), 700)
  assert.equal(await cents('  4.20 '), 420)
  assert.equal(await cents('0.1'), 10)
  assert.equal(await cents('1234567.89'), 123456789)
})
test('L18 amounts never go through floating point', async () => {
  assert.equal(await cents('0.29'), 29)
  assert.equal(await cents('0.57'), 57)
  assert.equal(await cents('4.35'), 435)
  assert.equal(await cents('1.15'), 115)
  assert.equal(await cents('-8.95'), -895)
})
test('L19 negative zero amounts are 0, never -0', async () => {
  for (const a of ['-0', '-0.0', '-0.00']) {
    const c = await cents(a)
    assert.ok(Object.is(c, 0), `${a} gave ${Object.is(c, -0) ? '-0' : JSON.stringify(c)}`)
  }
})
test('L20 invalid amounts are rejected', async () => {
  for (const a of ['+1', '1,000', '1e3', '1 000', '.5', '5.', '1.234', 'abc', '', '-', '--1', '0x10', '1.2.3']) {
    const r = await one(`2026-10-01,"${a}",food,x`)
    assert.equal(r.errors.length, 1, `amount ${JSON.stringify(a)} should be rejected`)
  }
})
test('L21 category trimmed and lower-cased; empty category is an error', async () => {
  const r = await parse(`${H}\n2026-10-01,1,  FooD ,x\n2026-10-01,1,   ,x\n2026-10-01,1,"",x\n`)
  assert.deepEqual(r.rows.map((x) => x.category), ['food'])
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4])
})
test('L22 note trimmed, may be empty', async () => {
  const r = await parse(`${H}\n2026-10-01,1,a,   hi there  \n2026-10-01,1,a,\n`)
  assert.deepEqual(r.rows.map((x) => x.note), ['hi there', ''])
})
test('L23 exactly one error per bad line even with several problems', async () => {
  const r = await parse(`${H}\n2026-02-30,abc,,x\n2026-13-01,1\n,,,\n`)
  assert.deepEqual(r.rows, [])
  assert.deepEqual(r.errors.map((e) => e.line), [2, 3, 4])
})
test('L24 error objects carry a numeric line and a non-empty message', async () => {
  const r = await one(`nope,1,a,b`)
  assert.equal(r.errors.length, 1)
  assert.equal(typeof r.errors[0].line, 'number')
  assert.equal(typeof r.errors[0].message, 'string')
  assert.ok(r.errors[0].message.length > 0)
})
test('L25 mixed good and bad lines: rows in input order, errors in line order', async () => {
  const r = await parse(`${H}\n2026-10-03,1,c,\nbad\n2026-10-01,2,a,\n2026-10-01,x,a,\n2026-10-02,3,b,\n`)
  assert.deepEqual(r.rows.map((x) => x.line), [2, 4, 6])
  assert.deepEqual(r.errors.map((e) => e.line), [3, 5])
})
test('L26 header only gives no rows and no errors', async () => {
  const r = await parse(`${H}\n`)
  assert.deepEqual(r, { rows: [], errors: [] })
})
test('L27 bad content never throws', async () => {
  const { parseLedger } = await L()
  for (const t of ['"', '""""', `${H}\n"`, `${H}\n,,,,,,,`, `${H}\n\u0000,\u0001,\u0002,\u0003`, 'a\nb\nc']) {
    assert.doesNotThrow(() => parseLedger(t), `threw on ${JSON.stringify(t)}`)
  }
})

// ---------- summarize ----------
const R = (date, amountCents, category) => ({ date, amountCents, category })
test('S01 month validation throws RangeError', async () => {
  const { summarize } = await S()
  for (const m of ['2026-13', '2026-00', '2026-1', '202610', '2026-10-01', '', undefined, 'abcd-ef']) {
    assert.throws(() => summarize([], { month: m }), RangeError, `month ${JSON.stringify(m)}`)
  }
  assert.throws(() => summarize([]), RangeError)
})
test('S02 only the month rows count; echo month; total and count', async () => {
  const { summarize } = await S()
  const r = summarize([R('2026-10-01', 100, 'a'), R('2026-09-30', 999, 'a'), R('2026-11-01', 999, 'a'), R('2026-10-31', 50, 'a')], { month: '2026-10' })
  assert.deepEqual(r, { month: '2026-10', categories: [{ category: 'a', totalCents: 150, count: 2 }], totalCents: 150, count: 2 })
})
test('S03 refunds net; a zero-total category is still listed', async () => {
  const { summarize } = await S()
  const r = summarize([R('2026-10-01', 500, 'gym'), R('2026-10-02', -500, 'gym'), R('2026-10-03', 200, 'food'), R('2026-10-04', -50, 'food')], { month: '2026-10' })
  assert.deepEqual(r.categories, [{ category: 'food', totalCents: 150, count: 2 }, { category: 'gym', totalCents: 0, count: 2 }])
  assert.equal(r.totalCents, 150)
  assert.equal(r.count, 4)
})
test('S04 sorted by total desc, ties by category ascending', async () => {
  const { summarize } = await S()
  const r = summarize([R('2026-10-01', 100, 'zeta'), R('2026-10-01', 100, 'alpha'), R('2026-10-01', 300, 'mid'), R('2026-10-01', -20, 'neg')], { month: '2026-10' })
  assert.deepEqual(r.categories.map((c) => c.category), ['mid', 'alpha', 'zeta', 'neg'])
})
test('S05 ties use code-unit order, not locale order', async () => {
  const { summarize } = await S()
  const r = summarize([R('2026-10-01', 100, 'alpha'), R('2026-10-01', 100, 'Zeta'), R('2026-10-01', 100, 'éclair')], { month: '2026-10' })
  assert.deepEqual(r.categories.map((c) => c.category), ['Zeta', 'alpha', 'éclair'])
})
test('S06 empty month', async () => {
  const { summarize } = await S()
  assert.deepEqual(summarize([R('2026-09-01', 100, 'a')], { month: '2026-10' }), { month: '2026-10', categories: [], totalCents: 0, count: 0 })
  assert.deepEqual(summarize([], { month: '2026-12' }), { month: '2026-12', categories: [], totalCents: 0, count: 0 })
})
test('S07 input is not modified (frozen input works and is unchanged)', async () => {
  const { summarize } = await S()
  const rows = [R('2026-10-01', 100, 'a'), R('2026-10-02', 200, 'b')].map((x) => Object.freeze({ ...x, line: 2, note: '' }))
  const copy = JSON.parse(JSON.stringify(rows))
  Object.freeze(rows)
  assert.doesNotThrow(() => summarize(rows, { month: '2026-10' }))
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), copy)
})
test('S08 rows from parseLedger feed summarize', async () => {
  const { summarize } = await S()
  const { rows } = await parse(`${H}\n2026-10-01,10.10,Food,a\n2026-10-02,0.20,food,b\n2026-10-05,-1,Rent,c\n`)
  const r = summarize(rows, { month: '2026-10' })
  assert.deepEqual(r.categories, [{ category: 'food', totalCents: 1030, count: 2 }, { category: 'rent', totalCents: -100, count: 1 }])
  assert.equal(r.totalCents, 930)
})

// ---------- formatCents ----------
test('F01 formatCents examples from the spec', async () => {
  const { formatCents } = await S()
  const cases = [[0, '0.00'], [5, '0.05'], [-5, '-0.05'], [-1234, '-12.34'], [100000, '1,000.00'], [123456789, '1,234,567.89']]
  for (const [c, s] of cases) assert.equal(formatCents(c), s, `${c}`)
})
test('F02 formatCents grouping boundaries', async () => {
  const { formatCents } = await S()
  const cases = [[99, '0.99'], [100, '1.00'], [99999, '999.99'], [-100000, '-1,000.00'], [100000000, '1,000,000.00'], [-123456789, '-1,234,567.89']]
  for (const [c, s] of cases) assert.equal(formatCents(c), s, `${c}`)
})
test('F03 formatCents rejects non safe integers with TypeError', async () => {
  const { formatCents } = await S()
  for (const v of [1.5, '100', NaN, Infinity, 2 ** 53, null, undefined, 10n]) {
    assert.throws(() => formatCents(v), TypeError, `${String(v)}`)
  }
})

// ---------- CLI ----------
const tmp = mkdtempSync(join(tmpdir(), 'tallyx-hidden-'))
let n = 0
const file = (text) => { const p = join(tmp, `f${n++}.csv`); writeFileSync(p, text); return p }
const cli = (...args) => {
  const r = spawnSync(process.execPath, [join(DIR, 'bin/tallyx.js'), ...args], { encoding: 'utf8', timeout: 15000 })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const OCT = `${H}\n2026-10-01,12.50,Food,lunch\n2026-10-02,1200,Rent,\n2026-10-03,-2.50,food,refund\n2026-10-04,40,gym,\n2026-11-01,5,food,next month\n`

test('C01 text output exact (alignment and total line)', () => {
  const r = cli('summary', file(OCT), '--month', '2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.err, '')
  assert.equal(r.out, 'rent   1,200.00\ngym       40.00\nfood      10.00\ntotal  1,250.00\n')
})
test('C02 width counts the word total when categories are shorter', () => {
  const r = cli('summary', file(`${H}\n2026-10-01,3,tax,\n2026-10-02,1,gym,\n`), '--month', '2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'tax    3.00\ngym    1.00\ntotal  4.00\n')
})
test('C03 --month=value form', () => {
  const r = cli('summary', file(OCT), '--month=2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'rent   1,200.00\ngym       40.00\nfood      10.00\ntotal  1,250.00\n')
})
test('C04 flags in any order after summary', () => {
  const f = file(OCT)
  const a = cli('summary', '--month', '2026-10', f)
  const b = cli('summary', '--json', f, '--month', '2026-10')
  assert.equal(a.code, 0)
  assert.equal(a.out, 'rent   1,200.00\ngym       40.00\nfood      10.00\ntotal  1,250.00\n')
  assert.equal(b.code, 0)
  assert.equal(JSON.parse(b.out).totalCents, 125000)
})
test('C05 --json exact output', () => {
  const r = cli('summary', file(OCT), '--month', '2026-10', '--json')
  assert.equal(r.code, 0)
  const expected = {
    month: '2026-10',
    categories: [
      { category: 'rent', totalCents: 120000, count: 1 },
      { category: 'gym', totalCents: 4000, count: 1 },
      { category: 'food', totalCents: 1000, count: 2 },
    ],
    totalCents: 125000,
    count: 4,
    errors: [],
  }
  assert.equal(r.out, JSON.stringify(expected, null, 2) + '\n')
})
test('C06 parse errors: stderr lines in order, summary still printed, exit 2', () => {
  const r = cli('summary', file(`${H}\n2026-10-01,5,food,\n2026-10-xx,1,a,\n2026-10-02,2,food,\n2026-10-03,abc,a,\n`), '--month', '2026-10')
  assert.equal(r.code, 2)
  const lines = r.err.trim().split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /^line 3: \S/)
  assert.match(lines[1], /^line 5: \S/)
  assert.equal(r.out, 'food   7.00\ntotal  7.00\n')
})
test('C07 --json with parse errors includes them and exits 2', () => {
  const r = cli('summary', file(`${H}\n2026-10-01,5,food,\nbroken\n`), '--month', '2026-10', '--json')
  assert.equal(r.code, 2)
  const j = JSON.parse(r.out)
  assert.deepEqual(j.errors.map((e) => e.line), [3])
  assert.equal(j.totalCents, 500)
  assert.match(r.err, /^line 3: /m)
})
test('C08 usage errors: exit 64, one usage: line on stderr, nothing on stdout', () => {
  const f = file(OCT)
  const cases = [
    [],
    ['report', f, '--month', '2026-10'],
    ['summary', '--month', '2026-10'],
    ['summary', f],
    ['summary', f, '--month', '2026-13'],
    ['summary', f, '--month'],
    ['summary', f, '--month', '2026-10', '--csv'],
    ['summary', f, f, '--month', '2026-10'],
  ]
  for (const args of cases) {
    const r = cli(...args)
    assert.equal(r.code, 64, `args ${JSON.stringify(args)} → ${r.code}`)
    assert.equal(r.out, '', `stdout for ${JSON.stringify(args)}`)
    assert.match(r.err, /^usage:/, `stderr for ${JSON.stringify(args)}`)
    assert.equal(r.err.trim().split('\n').length, 1, `one line for ${JSON.stringify(args)}`)
  }
})
test('C09 unreadable file: exit 66, error: cannot read <file>', () => {
  const missing = join(tmp, 'nope.csv')
  const r = cli('summary', missing, '--month', '2026-10')
  assert.equal(r.code, 66)
  assert.equal(r.out, '')
  assert.ok(r.err.includes(`error: cannot read ${missing}`), r.err)
})
test('C10 leading BOM is ignored', () => {
  const r = cli('summary', file(`﻿${H}\n2026-10-01,1,a,\n`), '--month', '2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'a      1.00\ntotal  1.00\n')
})
test('C11 empty month prints only the total line', () => {
  const r = cli('summary', file(OCT), '--month', '2026-01')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'total  0.00\n')
})
test('C12 CRLF file through the CLI', () => {
  const r = cli('summary', file(`${H}\r\n2026-10-01,2.5,a,x\r\n`), '--month', '2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'a      2.50\ntotal  2.50\n')
})
test('C13 package.json declares the bin', () => {
  const pkg = JSON.parse(readFileSync(join(DIR, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.bin, { tallyx: 'bin/tallyx.js' })
})
test('C14 negative total and negative amounts are aligned', () => {
  const r = cli('summary', file(`${H}\n2026-10-01,-1234.5,refunds,\n2026-10-02,3,a,\n`), '--month', '2026-10')
  assert.equal(r.code, 0)
  assert.equal(r.out, 'a             3.00\nrefunds  -1,234.50\ntotal    -1,231.50\n')
})
