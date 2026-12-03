// Tests — the graph bench (tools/graph/lib/bench.mjs, tools/graph/bench.mjs).
// Run: node tools/graph/tests/bench.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { readQuestions, checkQuestions, briefFor, citations, readTranscript, scoreTranscript, summarize } from '../lib/bench.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const HERE = path.dirname(new URL(import.meta.url).pathname)
const CLI = path.join(HERE, '..', 'bench.mjs')

const DIR = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-bench-')))
mkdirSync(path.join(DIR, 'repo', 'src'), { recursive: true })
mkdirSync(path.join(DIR, 'docs'))
writeFileSync(path.join(DIR, 'repo', 'src', 'wallet.rs'), ['use x;', '', 'pub fn grant() {', '    credit();', '}', '', 'fn credit() {}', ''].join('\n'))
writeFileSync(path.join(DIR, 'docs', 'wallet.md'), '# grant\n')
const Q = path.join(DIR, 'questions.json')
const questions = (expect) => writeFileSync(Q, JSON.stringify({ root: '.', tolerance: 2, questions: [{ id: 'grant', ask: 'Who credits a wallet?', expect }] }))

console.log('\n1. The answers, checked against the code')
{
  questions([{ path: 'repo/src/wallet.rs', line: 4, has: 'credit()' }, { path: 'repo/src/wallet.rs', line: 7, has: 'fn credit' }])
  let rows = checkQuestions(readQuestions(Q))
  ok(rows.every((r) => r.state === 'ok'), 'locations whose text is there hold')
  questions([{ path: 'repo/src/wallet.rs', line: 1, has: 'fn credit' }])
  rows = checkQuestions(readQuestions(Q))
  ok(rows[0].state === 'moved' && rows[0].at === 7, 'a text further than the tolerance is reported moved, with the line it is at now')
  questions([{ path: 'docs/wallet.md', line: 1, has: 'grant' }])
  ok(checkQuestions(readQuestions(Q))[0].state === 'refused', 'a location in the docs is refused: the code is the truth')
  questions([{ path: 'repo/src/gone.rs', line: 1, has: 'x' }])
  ok(checkQuestions(readQuestions(Q))[0].state === 'missing', 'a file that is gone is missing')
  const r = spawnSync(process.execPath, [CLI, 'check', Q], { encoding: 'utf8' })
  ok(r.status === 1 && /0 of 1/.test(r.stdout), 'the CLI exits 1 when a location does not hold')
  let threw = false
  try { writeFileSync(Q, JSON.stringify({ questions: [{ id: 'a', ask: 'b', expect: [] }] })); readQuestions(Q) } catch { threw = true }
  ok(threw, 'a question with no expected location is refused')
}

console.log('\n2. The briefs')
questions([{ path: 'repo/src/wallet.rs', line: 4, has: 'credit()' }])
{
  const q = readQuestions(Q)
  const g = briefFor(q, 'grant', 'graph', { graphCli: 'node /x/graph.mjs' }), n = briefFor(q, 'grant', 'grep')
  ok(g.startsWith('[bench grant graph]') && n.startsWith('[bench grant grep]'), 'each brief carries its tag')
  ok(g.includes('node /x/graph.mjs') && g.includes(`--root ${DIR}`), 'the graph arm is told how to run the graph on this root')
  ok(/Do not use the code graph/.test(n) && !n.includes('graph.mjs <command>'), 'the grep arm is told not to use it')
  ok(g.includes('Who credits a wallet?') && n.includes('Who credits a wallet?') && g.includes('never cite a Markdown file'), 'both ask the same question, from the code only')
  const apart = briefFor(q, 'grant', 'graph', { graphCli: 'node /x/graph.mjs', graphRoot: '/idx' })
  ok(apart.includes('--root /idx') && apart.includes(`read the files there`), 'an index built apart: the graph runs on it, the files are read at the root')
}

console.log('\n3. Scoring a transcript')
{
  ok(JSON.stringify(citations('see `repo/src/wallet.rs:4` and src/wallet.rs:6-8, a.ts#L3')) === JSON.stringify([{ path: 'repo/src/wallet.rs', from: 4, to: 4 }, { path: 'src/wallet.rs', from: 6, to: 8 }, { path: 'a.ts', from: 3, to: 3 }]), 'citations: path:line, path:a-b, path#Ln')
  const line = (o) => JSON.stringify(o)
  const usage = { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 20 }
  const transcript = (arm, answer, tools) => [
    line({ type: 'user', message: { role: 'user', content: `[bench grant ${arm}]\nProject root: ${DIR}.` } }),
    line({ type: 'assistant', message: { id: 'm1', usage, content: tools.map((t, i) => ({ type: 'tool_use', id: `t${i}`, name: t[0], input: t[1] })) } }),
    line({ type: 'assistant', message: { id: 'm1', usage, content: [{ type: 'text', text: 'thinking aloud' }] } }),
    line({ type: 'assistant', message: { id: 'm2', usage, content: [{ type: 'text', text: answer }] } }),
  ].join('\n')
  const q = readQuestions(Q)
  const t = readTranscript(transcript('graph', 'x', [['Bash', { command: 'node /x/graph.mjs callers credit --root /p' }]]))
  ok(t.tokens.input === 20 && t.tokens.cacheRead === 2000 && t.tokens.weighted === 20 + 250 + 200 + 200, 'tokens count each API response once')
  const a = scoreTranscript(q, transcript('graph', 'It is called at `src/wallet.rs:4`.', [['Bash', { command: 'node /x/graph.mjs callers credit --root /p' }], ['Read', { file_path: '/p/repo/src/wallet.rs' }]]))
  ok(a.recall === 1 && a.kept && a.calls.graph === 1 && a.calls.read === 1, 'a repo-relative citation of the expected line counts; the graph arm used the graph')
  const b = scoreTranscript(q, transcript('grep', 'See docs/wallet.md:1 and repo/src/wallet.rs:30', [['Grep', { pattern: 'credit' }], ['mcp__plugin_grimoire_graph__graph_callers', { name: 'credit' }]]))
  ok(b.recall === 0 && b.docCites === 1 && !b.kept, 'a doc citation never counts, a far line misses, and a graph call breaks the grep arm')
  ok(scoreTranscript(q, line({ type: 'user', message: { content: 'no tag' } })) === null, 'a transcript with no bench tag is skipped')
  const handback = [transcript('graph', 'working on it', [['Bash', { command: 'node /x/graph.mjs callers credit' }]]), line({ type: 'assistant', message: { id: 'm3', usage, content: [{ type: 'tool_use', id: 'h', name: 'SubagentHandback', input: { message: 'Answer: repo/src/wallet.rs:4' } }] } })].join('\n')
  const h = scoreTranscript(q, handback)
  ok(h.recall === 1 && h.calls.total === 1, 'a report handed back by a tool call is the answer, and no tool use')
  const after = [handback, line({ type: 'assistant', message: { id: 'm4', usage, content: [{ type: 'text', text: 'The background search finished; nothing to add.' }] } })].join('\n')
  ok(scoreTranscript(q, after).recall === 1, 'a note written after the hand-back is not the answer')
  const s = summarize([a, b])
  ok(s.graph.recall === 1 && s.grep.recall === 0 && s.grep.broke[0] === 'grant', 'the summary per arm: recall and broken rules')
  mkdirSync(path.join(DIR, 'runs', 'subagents'), { recursive: true })
  writeFileSync(path.join(DIR, 'runs', 'subagents', 'agent-1.jsonl'), transcript('graph', 'repo/src/wallet.rs:4', [['Bash', { command: 'node g/graph.mjs search credit' }]]))
  const r = spawnSync(process.execPath, [CLI, 'score', Q, path.join(DIR, 'runs'), '--json'], { encoding: 'utf8' })
  ok(r.status === 0 && JSON.parse(r.stdout).summary.graph.runs === 1, 'the CLI scores every transcript under a directory')
}

rmSync(DIR, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
