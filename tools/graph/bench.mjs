#!/usr/bin/env node
// grimoire graph · bench CLI: measure what the code graph is worth to an agent's research.
//   node tools/graph/bench.mjs check <questions.json>
//       each expected location against the code as it is now; exit 1 on one that moved, is
//       missing, or is documentation (the code is the truth)
//   node tools/graph/bench.mjs brief <questions.json> --id <id> --arm graph|grep [--graph-cli <cmd>] [--graph-root <dir>]
//       the brief to dispatch a scout with (same text for both arms but the rule on the graph);
//       --graph-root: run the graph on another project holding the same paths (an index built apart)
//   node tools/graph/bench.mjs score <questions.json> <transcript.jsonl | dir>… [--json]
//       the transcripts whose brief carries a bench tag (a dir: every *.jsonl in it, its
//       subagents/ included), scored: recall, tokens, tool calls by kind, rule kept; per arm
// The scouts are dispatched by the session that runs the bench (a subagent per question and arm),
// never by this script: it makes no model call. See tools/graph/README.md, "Measuring the graph".
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readQuestions, checkQuestions, briefFor, scoreTranscript, summarize } from './lib/bench.mjs'

const argv = process.argv.slice(2)
const cmd = argv.shift()
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv.splice(i, 2)[1] : null }
const flag = (k) => { const i = argv.indexOf(`--${k}`); if (i >= 0) argv.splice(i, 1); return i >= 0 }
const usage = () => { console.error('usage: bench.mjs check <questions.json> | brief <questions.json> --id <id> --arm graph|grep [--graph-cli <cmd>] [--graph-root <dir>] | score <questions.json> <transcript|dir>… [--json]'); process.exit(2) }

function transcripts(p) {
  const st = statSync(p)
  if (st.isFile()) return [p]
  const out = []
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const f = path.join(p, e.name)
    if (e.isDirectory()) out.push(...transcripts(f))
    else if (e.name.endsWith('.jsonl')) out.push(f)
  }
  return out
}

try {
  if (cmd === 'check') {
    const file = argv[0] || usage()
    const rows = checkQuestions(readQuestions(file))
    const bad = rows.filter((r) => r.state !== 'ok')
    for (const r of bad) console.log(`${r.state.padEnd(7)} ${r.id}  ${r.path}:${r.line}  "${r.has}"  ${r.why}`)
    console.log(`${rows.length - bad.length} of ${rows.length} expected locations hold in the code`)
    process.exit(bad.length ? 1 : 0)
  } else if (cmd === 'brief') {
    const id = opt('id'), arm = opt('arm')
    const cli = opt('graph-cli') || `node ${path.join(path.dirname(fileURLToPath(import.meta.url)), 'graph.mjs')}`
    const graphRoot = opt('graph-root')
    const file = argv[0] || usage()
    if (!id || !arm) usage()
    console.log(briefFor(readQuestions(file), id, arm, { graphCli: cli, graphRoot: graphRoot ? path.resolve(graphRoot) : null }))
  } else if (cmd === 'score') {
    const json = flag('json')
    const [file, ...inputs] = argv
    if (!file || !inputs.length) usage()
    const q = readQuestions(file)
    const scores = inputs.flatMap(transcripts).map((f) => scoreTranscript(q, readFileSync(f, 'utf8'))).filter(Boolean)
    const sum = summarize(scores)
    if (json) { console.log(JSON.stringify({ scores, summary: sum }, null, 2)); process.exit(0) }
    const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)))
    console.log('id'.padEnd(28) + 'arm    recall  tokens   calls (graph/search/read/other)  rule')
    for (const s of scores.sort((a, b) => a.id.localeCompare(b.id) || a.arm.localeCompare(b.arm))) {
      console.log(`${s.id.padEnd(28)}${s.arm.padEnd(7)}${`${s.found}/${s.expected}`.padEnd(8)}${k(s.tokens.weighted).padEnd(9)}${`${s.calls.total} (${s.calls.graph}/${s.calls.search}/${s.calls.read}/${s.calls.other})`.padEnd(33)}${s.kept ? 'kept' : 'BROKEN'}${s.docCites ? `  ${s.docCites} doc cite(s), not counted` : ''}`)
    }
    for (const [arm, v] of Object.entries(sum)) {
      console.log(`\n${arm}: ${v.runs} run(s) · recall ${(100 * v.recall).toFixed(0)}% · weighted tokens median ${k(v.tokensMedian)}, mean ${k(v.tokensMean)} · calls ${v.calls.total.toFixed(1)} (graph ${v.calls.graph.toFixed(1)}, search ${v.calls.search.toFixed(1)}, read ${v.calls.read.toFixed(1)})${v.broke.length ? ` · rule broken in ${v.broke.join(', ')}` : ''}`)
    }
  } else usage()
} catch (e) {
  console.error(`bench: ${e.message}`)
  process.exit(1)
}
