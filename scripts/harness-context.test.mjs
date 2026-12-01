// grimoire · tests for scripts/harness-context.mjs: the loop's start-up read of memory, ledgers and facts.
//   Run:  node scripts/harness-context.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { harnessContext, entriesOf, MAX_LEDGERS, MAX_LEARNINGS } from './harness-context.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }
const TMP = mkdtempSync(join(tmpdir(), 'grimoire-hctx-'))
const CLI = new URL('./harness-context.mjs', import.meta.url).pathname
let n = 0
const root = () => { const d = join(TMP, `r${++n}`); mkdirSync(join(d, 'memory', 'agents'), { recursive: true }); mkdirSync(join(d, 'runs'), { recursive: true }); return d }
const HEADER = '<!-- HARNESS MEMORY: declarative facts. Cap 2200 chars. Entries separated by § . -->\n'

try {
  eq([entriesOf(`${HEADER}(no entries yet)\n`), entriesOf(''), entriesOf(null), entriesOf(`${HEADER}A fact.\n§\nAnother.\n`), entriesOf('<!-- never closed')],
    ['', '', '', 'A fact.\n§\nAnother.', ''], 'entries: the header and the placeholder dropped, the entries as they are; a header never closed is nothing')

  {
    const R = root()
    eq(harnessContext({ root: R, project: 'o/r#1', repos: ['api'], agents: ['api-engineer', 'reviewer'], facts: false }),
      { harnessMemory: '', agentMemory: { 'api-engineer': '', reviewer: '' }, priorLearnings: [], priorLedgers: [], policyHistory: [], factBlocks: {}, factIds: {} },
      'a fresh harness: every field empty, no error')
    eq(harnessContext({ root: join(TMP, 'nowhere'), repos: ['api'], agents: ['a'], facts: false }).agentMemory, { a: '' }, 'no root at all: empty values too')
  }
  {
    const R = root()
    writeFileSync(join(R, 'memory', 'harness.md'), `${HEADER}Implementers never run the end-to-end gate (2026-06-12).\n`)
    writeFileSync(join(R, 'memory', 'agents', 'api-engineer.md'), `${HEADER}The api tests need Docker.\n`)
    writeFileSync(join(R, 'memory', 'agents', 'reviewer.md'), `${HEADER}(no entries yet)\n`)
    const ctx = harnessContext({ root: R, memoryDir: 'memory', agents: ['api-engineer', 'reviewer', '../etc'], facts: false })
    eq([ctx.harnessMemory, ctx.agentMemory], ['Implementers never run the end-to-end gate (2026-06-12).', { 'api-engineer': 'The api tests need Docker.', reviewer: '' }],
      'memory read from the root, never from the folder the command runs in; an agent name that is a path is not read')
  }
  {
    const R = root()
    const L = (name, j) => writeFileSync(join(R, 'runs', name), JSON.stringify(j))
    L('2026-11-01-p.json', { project: 'o/r#1', repos: ['api'], learnings: ['Old string learning', { text: 'dup', repos: ['api'] }], policies: { tasks: { a: { repo: 'api', policy: 'fast', escalated: true }, b: { repo: 'api', policy: 'balanced' } } } })
    L('2026-11-02-p.json', { project: 'o/r#1', repos: ['api'], learnings: [{ text: 'DUP ', repos: ['api'] }, { text: 'newer', repos: [] }], policies: { tasks: { c: { repo: 'api', policy: 'fast' } } } })
    L('2026-11-02-p-2.json', { project: 'o/r#1', repos: ['api'], learnings: [{ text: 'newest', repos: ['api'] }] })
    L('2026-11-03-other.json', { project: 'x/y#9', repos: ['web'], learnings: ['not ours'] })
    L('2026-11-04-shared.json', { project: 'x/y#9', repos: ['web', 'api'], learnings: ['shares a repo'] })
    writeFileSync(join(R, 'runs', '2026-11-05-broken.json'), '{ not json')
    writeFileSync(join(R, 'runs', 'notes.txt'), 'ignored')
    const ctx = harnessContext({ root: R, project: 'o/r#1', repos: ['api'], agents: [], facts: false })
    eq(ctx.priorLedgers, ['runs/2026-11-04-shared.json', 'runs/2026-11-02-p-2.json', 'runs/2026-11-02-p.json', 'runs/2026-11-01-p.json'],
      'the ledgers of this project or these repos, newest first (a later one the same day first); another project, a broken file and a non-ledger skipped')
    eq(ctx.priorLearnings, [
      { text: 'shares a repo', repos: ['web', 'api'] },
      { text: 'newest', repos: ['api'] },
      { text: 'DUP', repos: ['api'] },
      { text: 'newer', repos: [] },
      { text: 'Old string learning', repos: ['api'] },
    ], 'learnings newest first, deduplicated on case-folded trimmed text (the newest copy kept), a bare string takes its ledger\'s repos')
    eq(ctx.policyHistory, [{ repo: 'api', fast: 2, escalated: 1 }], 'FAST tasks and their escalations summed per repo over the ledgers read')
  }
  {
    const R = root()
    for (let i = 1; i <= MAX_LEDGERS + 3; i++) writeFileSync(join(R, 'runs', `2026-10-${String(i).padStart(2, '0')}-p.json`), JSON.stringify({ project: 'p', repos: [], learnings: Array.from({ length: 5 }, (_, k) => `l${i}-${k}`) }))
    const ctx = harnessContext({ root: R, project: 'p', facts: false })
    eq([ctx.priorLedgers.length, ctx.priorLedgers[0], ctx.priorLearnings.length, ctx.priorLearnings[0].text], [MAX_LEDGERS, 'runs/2026-10-11-p.json', MAX_LEARNINGS, 'l11-0'],
      `at most ${MAX_LEDGERS} ledgers and ${MAX_LEARNINGS} learnings, the newest`)
  }
  {
    const R = root()
    writeFileSync(join(R, 'memory', 'harness.md'), `${HEADER}One fact.\n`)
    const run = (args, cwd = TMP) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd })
    const r = run(['--root', R, '--memory-dir', 'memory', '--runs-dir', 'runs', '--project', 'p', '--repos', 'api', '--agents', 'api-engineer,reviewer', '--no-facts'])
    const lines = r.stdout.trim().split('\n')
    let j = null
    try { j = JSON.parse(lines[0]) } catch {}
    eq([r.status, lines.length, j && j.harnessMemory, j && Object.keys(j.agentMemory)], [0, 1, 'One fact.', ['api-engineer', 'reviewer']], 'the CLI prints one JSON line, read from --root whatever folder it runs in')
    const f = run(['--root', R, '--repos', 'api'])
    eq([f.status, Object.keys(JSON.parse(f.stdout))], [0, ['harnessMemory', 'agentMemory', 'priorLearnings', 'priorLedgers', 'policyHistory', 'factBlocks', 'factIds']], 'with the facts on and no store: every field, empty facts')
  }
} finally {
  rmSync(TMP, { recursive: true, force: true })
}
console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
