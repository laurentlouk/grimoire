// ════════════════════════════════════════════════════════════════════════════
//  Tests — scripts/economy: the transcript reader, pricing, and a run's bill
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node scripts/economy/economy.test.mjs
//
//  What this locks down:
//    • usage is counted once per message id (the transcript repeats it per content block, the
//      last line wins), request blobs are never read, unparseable lines are skipped
//    • cache writes are split by TTL (5 min at 1.25, 1 h at 2.0); with no split they are 5 min
//    • calls pair tool_use with tool_result (a list result joined, is_error → not ok, the cwd kept)
//    • the loaded tools come from prefix.json and the deferred-tool deltas, in order
//    • an unknown or missing model is priced on the Claude weights and labelled fallback
//    • a run's bill gathers every workflow file whose args.runId is the run (a resumed run has
//      several sessions), from the checkout's project dir and its nested worktrees, and ignores
//      other runs and malformed files
//    • a dispatch label is attributed to its kind, task, repo and review lens
//    • a transcript's first and last time (the agent's own messages when read for a bill), and each
//      dispatch of a bill with both: video out's task times
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readTranscript, readAgent } from './transcript.mjs'
import { price, tierOf, WEIGHTS } from './pricing.mjs'
import { projectSlug, claudeDir, findRunWorkflows, runBill, attribute } from './runs.mjs'
import { IMPL_LINES, IMPL_EFFECTIVE, JOURNAL_EFFECTIVE, REVIEW_EFFECTIVE, writeAgent, writeClaudeRun, writeWorkflow, slugOf } from './fixtures.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` — got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`}`)
const section = (t) => console.log(`\n── ${t}`)
const line = (o) => JSON.stringify(o)

const ROOT = mkdtempSync(join(tmpdir(), 'grimoire-economy-'))
try {
  section('transcript: usage, calls, tools')
  const dir = join(ROOT, 'agents')
  writeAgent(dir, 'a1', IMPL_LINES, { agentType: 'backend-engineer', description: 'impl:T1', model: 'sonnet', workflowPhase: 'Implement' }, ['Bash', 'Read'])
  const t = readTranscript(join(dir, 'agent-a1.jsonl'))
  eq(t.usage, { input: 16, cacheRead: 3000, cacheWrite5m: 300, cacheWrite1h: 300, output: 84, requests: 3 }, 'usage: once per message id, last line wins, blobs ignored, TTL split, no split → 5 min')
  eq(t.model, 'claude-sonnet-5-5', 'model: the most frequent across messages')
  eq(t.calls, [
    { name: 'Bash', input: { command: 'rtk npm test' }, result: 'FAIL a 2 failing', ok: false, cwd: '/w/api' },
    { name: 'Read', input: { file_path: 'a.ts' }, result: 'file body', ok: true, cwd: '/w/api' },
  ], 'calls: paired with results, a list result joined, is_error → not ok, the blob\'s call ignored')
  eq(t.badLines, 1, 'an unparseable line is counted, not fatal')
  const a = readAgent(join(dir, 'agent-a1.jsonl'))
  eq(a.meta, { agentType: 'backend-engineer', label: 'impl:T1', model: 'sonnet', workflowPhase: 'Implement' }, 'agent meta: the label is the dispatch description')
  eq(a.tools, { loaded: ['Bash', 'Read'], deferred: ['mcp__x__a', 'WebFetch'] }, 'tools: prefix.json and the deferred deltas applied in order')
  writeAgent(dir, 'bare', ['{"type":"assistant","message":{"id":"x","content":[]}}'], null)
  const bare = readAgent(join(dir, 'agent-bare.jsonl'))
  eq([bare.meta, bare.tools, bare.usage.requests, bare.model], [null, { loaded: [], deferred: [] }, 0, null], 'no meta, no prefix, no usage, no model: empty, never an error (a message without usage is no billed request)')
  eq(readTranscript(join(dir, 'missing.jsonl')).usage.requests, 0, 'a missing file reads as empty')
  // the bill's fast path (#56 d): only assistant lines are parsed, and it bills exactly what the full read does
  const fast = readAgent(join(dir, 'agent-a1.jsonl'), { usageOnly: true })
  eq([fast.usage, fast.model, fast.meta, fast.calls, fast.tools], [t.usage, t.model, a.meta, [], { loaded: [], deferred: [] }], 'usageOnly: the same usage, model and meta, no calls and no tools')
  writeAgent(dir, 'quoted', [
    '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"q","content":"{\\"type\\":\\"assistant\\",\\"message\\":{\\"id\\":\\"fake\\",\\"usage\\":{\\"output_tokens\\":999}}}"}]}}',
    '{"type":"assistant","message":{"id":"r","model":"claude-haiku-5-5","content":[],"usage":{"input_tokens":3,"output_tokens":1}}}',
  ], null)
  eq(readAgent(join(dir, 'agent-quoted.jsonl'), { usageOnly: true }).usage, readTranscript(join(dir, 'agent-quoted.jsonl')).usage, 'usageOnly: a tool result quoting an assistant line is not billed')
  const calls = readAgent(join(dir, 'agent-a1.jsonl'), { skipResults: true })
  eq([calls.usage, calls.model, calls.calls, calls.tools], [t.usage, t.model, t.calls.map((c) => ({ ...c, result: '', ok: true })), a.tools],
    'skipResults: the same usage, calls and tools, without their results')
  writeAgent(dir, 'spaced', ['{"type": "assistant", "message": {"id": "s", "model": "claude-haiku-5-5", "content": [], "usage": {"input_tokens": 4, "output_tokens": 2}}}'], null)
  eq(readTranscript(join(dir, 'agent-spaced.jsonl'), { usageOnly: true }).usage, readTranscript(join(dir, 'agent-spaced.jsonl')).usage, 'usageOnly: a transcript written with spaces is read in full rather than billed as nothing')

  section('pricing')
  eq(WEIGHTS, { input: 1, cacheRead: 0.1, cacheWrite5m: 1.25, cacheWrite1h: 2, output: 5 }, 'weights relative to fresh input')
  eq(price(t.usage, t.model), { effective: IMPL_EFFECTIVE, pricedBy: 'claude' }, 'effective tokens of the fixture transcript')
  eq(price(t.usage, 'gpt-5.6-sol'), { effective: IMPL_EFFECTIVE, pricedBy: 'fallback' }, 'an unknown model: Claude weights, labelled fallback')
  eq(price(t.usage, null).pricedBy, 'fallback', 'a missing model is labelled fallback')
  eq(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'opus', 'gpt-5.6-sol', null].map(tierOf), ['opus', 'sonnet', 'haiku', 'opus', 'other', 'unknown'], 'tiers')

  section('a run\'s bill')
  // #56 nit: a symlinked project dir (or session dir) is read like any other
  {
    const real = join(ROOT, 'claude-real'), link = join(ROOT, 'claude-link')
    writeClaudeRun(real, '/ws/linked', 'RL')
    mkdirSync(join(link, 'projects'), { recursive: true })
    symlinkSync(join(real, 'projects', slugOf('/ws/linked')), join(link, 'projects', slugOf('/ws/linked')))
    eq(runBill('RL', { claudeDir: link, roots: ['/ws/linked'] }).total.effective, runBill('RL', { claudeDir: real, roots: ['/ws/linked'] }).total.effective, 'a symlinked project dir is followed')
    // a renamed checkout whose old project dir links to the new one: both names match the roots, billed once
    symlinkSync(join(real, 'projects', slugOf('/ws/linked')), join(real, 'projects', slugOf('/ws/linked-old')))
    symlinkSync(join(ROOT, 'nowhere'), join(real, 'projects', slugOf('/ws/linked-gone'))) // a broken link is skipped
    const once = runBill('RL', { claudeDir: real, roots: ['/ws/linked', '/ws/linked-old', '/ws/linked-gone'] })
    eq([once.workflows, once.total.effective], [['wf_1', 'wf_3'], runBill('RL', { claudeDir: real, roots: ['/ws/linked'] }).total.effective], 'a workflow reached through two names is billed once; a broken link is skipped')
  }
  eq(projectSlug('/Users/a/b.c/.claude/worktrees/x_y'), '-Users-a-b-c--claude-worktrees-x-y', 'project slug: every non-alphanumeric is -')
  eq(claudeDir('/x'), '/x', 'an explicit claude dir wins')
  const CLAUDE = join(ROOT, 'claude')
  const WS = '/ws/proj'
  writeClaudeRun(CLAUDE, WS, 'R1')
  // a nested worktree of the checkout holds a third session of the same run
  const wt = writeWorkflow(join(CLAUDE, 'projects', slugOf(`${WS}/.claude/worktrees/feat`)), 's9', 'wf_9', 'R1')
  writeAgent(wt, 'w1', ['{"type":"assistant","message":{"id":"w","model":"claude-haiku-5-5","content":[],"usage":{"input_tokens":7,"output_tokens":0}}}'], { agentType: 'workflow-subagent', description: 'env:stall#1', model: 'haiku' })
  // an unrelated checkout whose name starts like it must not be read
  const near = writeWorkflow(join(CLAUDE, 'projects', slugOf('/ws/project2')), 's8', 'wf_8', 'R1')
  writeAgent(near, 'n1', IMPL_LINES, { agentType: 'x', description: 'impl:T1', model: 'sonnet' })
  const wfs = findRunWorkflows('R1', { claudeDir: CLAUDE, roots: [WS] })
  eq(wfs.map((w) => w.wfId).sort(), ['wf_1', 'wf_3', 'wf_9'], 'every session of the run, its worktrees included; other runs, look-alike checkouts and malformed files ignored')
  const bill = runBill('R1', { claudeDir: CLAUDE, roots: [WS] })
  const byLabel = Object.fromEntries(bill.dispatches.map((d) => [d.label ?? '(none)', d]))
  eq(Object.keys(byLabel).sort(), ['(none)', 'env:stall#1', 'fix:T1:spec#1', 'impl:T1', 'journal#1', 'spec-hawk:T1#1'], 'one dispatch per agent transcript')
  eq([byLabel['impl:T1'].effective, byLabel['impl:T1'].tier, byLabel['impl:T1'].agentType], [IMPL_EFFECTIVE, 'sonnet', 'backend-engineer'], 'a dispatch: effective tokens, tier from its messages, agent type')
  eq([byLabel['journal#1'].effective, byLabel['spec-hawk:T1#1'].effective, byLabel['fix:T1:spec#1'].tier], [JOURNAL_EFFECTIVE, REVIEW_EFFECTIVE, 'opus'], 'each dispatch priced on its own transcript')
  eq(bill.total.effective, IMPL_EFFECTIVE + JOURNAL_EFFECTIVE * 2 + REVIEW_EFFECTIVE * 2 + 7, 'the run total sums every dispatch of every session')
  eq(bill.total.usage.output, 84 + 10 * 2 + 100 * 2, 'and its usage')
  eq(runBill('nope', { claudeDir: CLAUDE, roots: [WS] }), { runId: 'nope', workflows: [], dispatches: [], total: { usage: { input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, requests: 0 }, effective: 0 } }, 'a run with no transcripts: an empty bill')
  eq(runBill('R1', { claudeDir: join(ROOT, 'no-such-dir'), roots: [WS] }).dispatches, [], 'a missing claude dir: an empty bill')

  section('times: a transcript\'s first and last, and each dispatch\'s (video out\'s task times)')
  {
    const at = (s) => `2026-12-01T08:${s}Z`
    const timed = [
      line({ type: 'user', timestamp: at('31:00.000'), message: { content: 'the brief' } }),
      line({ type: 'assistant', timestamp: at('31:04.000'), message: { id: 't1', model: 'claude-sonnet-5-5', content: [], usage: { input_tokens: 1, output_tokens: 1 } } }),
      line({ type: 'user', timestamp: at('35:10.000'), message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } }),
      line({ type: 'assistant', timestamp: at('39:30.500'), message: { id: 't2', model: 'claude-sonnet-5-5', content: [], usage: { input_tokens: 1, output_tokens: 1 } } }),
      line({ type: 'attachment', timestamp: at('39:31.000'), attachment: { type: 'note' } }),
    ]
    writeAgent(dir, 'timed', timed, { agentType: 'x', description: 'impl:#7', model: 'sonnet' })
    const full = readTranscript(join(dir, 'agent-timed.jsonl'))
    eq([full.firstAt, full.lastAt], [at('31:00.000'), at('39:31.000')], 'a transcript read in full: its first and last line\'s times')
    const own = readTranscript(join(dir, 'agent-timed.jsonl'), { usageOnly: true })
    eq([own.firstAt, own.lastAt], [at('31:04.000'), at('39:30.500')], 'usageOnly: the agent\'s own first and last message')
    eq([readTranscript(join(dir, 'agent-bare.jsonl')).lastAt, readTranscript(join(dir, 'missing.jsonl')).lastAt], [null, null], 'no time on any line, or no file: null')

    const CT = join(ROOT, 'claude-times')
    const agents = writeWorkflow(join(CT, 'projects', slugOf('/ws/times')), 's1', 'wf_t', 'RT')
    writeAgent(agents, 'i1', timed, { agentType: 'x', description: 'impl:#7', model: 'sonnet' })
    writeAgent(agents, 'f1', [line({ type: 'assistant', timestamp: at('41:00.000'), message: { id: 'f', model: 'claude-opus-5-5', content: [], usage: { input_tokens: 1, output_tokens: 1 } } }), line({ type: 'assistant', timestamp: at('44:15.000'), message: { id: 'g', model: 'claude-opus-5-5', content: [], usage: { input_tokens: 1, output_tokens: 1 } } })], { agentType: 'x', description: 'fix:#7:quality#2', model: 'opus' })
    writeAgent(agents, 'n1', ['{"type":"assistant","message":{"id":"n","content":[],"usage":{"input_tokens":1,"output_tokens":1}}}'], { agentType: 'x', description: 'journal#1', model: 'haiku' })
    const times = Object.fromEntries(runBill('RT', { claudeDir: CT, roots: ['/ws/times'] }).dispatches.map((d) => [d.label, [d.firstAt, d.lastAt]]))
    eq(times, { 'fix:#7:quality#2': [at('41:00.000'), at('44:15.000')], 'impl:#7': [at('31:04.000'), at('39:30.500')], 'journal#1': [null, null] },
      'runBill: each dispatch carries its implementer\'s first and last message (null when its lines hold no time)')
  }

  section('attribution')
  const ctx = { tasks: new Set(['T1', 'api:final']), repos: new Set(['api']) }
  const at = (l) => attribute(l, ctx)
  eq(at('impl:T1'), { kind: 'impl', task: 'T1', repo: null, lens: null }, 'impl')
  eq(at('impl:T1+ctx1'), { kind: 'impl', task: 'T1', repo: null, lens: null }, 'a context resume of impl')
  eq(at('fix:T1:spec#2'), { kind: 'fix', task: 'T1', repo: null, lens: null }, 'fix: the stage is dropped to find the task')
  eq(at('precheck:T1#2~r1'), { kind: 'precheck', task: 'T1', repo: null, lens: null }, 'suffixes # and ~ are dropped')
  eq(at('spec-hawk:T1#1'), { kind: 'spec-hawk', task: 'T1', repo: null, lens: 'spec-hawk' }, 'a review persona is its lens')
  eq(at('reliability-sre:api:final'), { kind: 'reliability-sre', task: 'api:final', repo: 'api', lens: 'reliability-sre' }, 'a terminal persona: the <repo>:final slot and its repo')
  eq(at('ship:api#3'), { kind: 'ship', task: null, repo: 'api', lens: null }, 'ship: the repo')
  eq(at('gate:api'), { kind: 'gate', task: null, repo: 'api', lens: null }, 'gate: the repo')
  eq([at('sync:api'), at('sync:api~r1'), at('seal:api~r1')], [{ kind: 'sync', task: null, repo: 'api', lens: null }, { kind: 'sync', task: null, repo: 'api', lens: null }, { kind: 'seal', task: null, repo: 'api', lens: null }], 'the SYNC before the gate (#99) is an engine kind, its retry too, booked to the repo like the seal: never a review lens')
  eq(at('journal#4'), { kind: 'journal', task: null, repo: null, lens: null }, 'journal')
  // #56 (a): the #, ~ and + suffixes go before a : segment, so a task id holding ':' keeps its task
  const colon = { tasks: new Set(['org/r:12', 'api:final']), repos: new Set(['api', 'org/r', 'grimoire']) }
  eq(attribute('privacy:org/r:12#2', colon), { kind: 'privacy', task: 'org/r:12', repo: null, lens: 'privacy' }, 'a task id with ":" and an attempt suffix keeps its task')
  eq(attribute('privacy:api:final#1', colon), { kind: 'privacy', task: 'api:final', repo: 'api', lens: 'privacy' }, 'a terminal slot with an attempt suffix keeps its task')
  eq(attribute('issue-pr:org/r:12', colon), { kind: 'issue-pr', task: 'org/r:12', repo: null, lens: null }, "a project-branch lane's issue PR step is an engine step, never a lens")
  eq(attribute('base-merge:api', colon), { kind: 'base-merge', task: null, repo: 'api', lens: null }, "the base merge before a project branch's final gate is an engine step")
  eq(attribute('fix:org/r:12:spec#3', colon), { kind: 'fix', task: 'org/r:12', repo: null, lens: null }, 'a fix of such a task: the attempt, then the stage, are dropped')
  // #56 (b): run-level kinds never carry a repo or task, whatever their label holds
  eq(['preflight:grimoire:perf-scout', 'journal#3', 'status#1', 'claim:api', 'replan#2', 'hydrate:api'].map((l) => attribute(l, colon)),
    ['preflight', 'journal', 'status', 'claim', 'replan', 'hydrate'].map((kind) => ({ kind, task: null, repo: null, lens: null })), 'run-level kinds are attributed to no repo, even one named like their rest')
  eq(at('preflight:grimoire:reviewer'), { kind: 'preflight', task: null, repo: null, lens: null }, 'preflight is an engine kind, not a lens')
  eq(at(null), { kind: 'unknown', task: null, repo: null, lens: null }, 'no label')

  section('cost: the command the journal script runs (maxCost, slice 2)')
  {
    const cli = (...a) => spawnSync(process.execPath, [new URL('./runs.mjs', import.meta.url).pathname, ...a], { encoding: 'utf8' })
    const all = cli('cost', '--run', 'R1', '--root', WS, '--claude-dir', CLAUDE)
    const want = Math.round(runBill('R1', { claudeDir: CLAUDE, roots: [WS] }).total.effective)
    ok(all.status === 0 && all.stdout === `COST ${want}\n`, `cost prints the run's effective tokens over every session and nested worktree of its root (${all.stdout.trim()}, want ${want})`)
    eq(cli('cost', '--run', 'R-none', '--root', WS, '--claude-dir', CLAUDE).stdout, 'COST none\n', 'no workflow of that runId: COST none')
    eq([cli('cost', '--run', 'R1', '--kind', 'journal', '--root', WS, '--claude-dir', CLAUDE).stdout, cli('cost', '--run', 'R1', '--kind', 'stuck-judge', '--root', WS, '--claude-dir', CLAUDE).stdout],
      [`COST ${JOURNAL_EFFECTIVE}\n`, 'COST 0\n'], '--kind: the dispatches of one kind only (the run\'s one labelled journal; no stuck judge)')
    eq(attribute('stuck-judge#3', { tasks: new Set(['3']), repos: new Set() }), { kind: 'stuck-judge', task: null, repo: null, lens: null }, 'a stuck judge is an engine kind, run-level, never a lens')
    const bad = cli('cost', '--root', WS)
    ok(bad.status === 2 && /^usage: node scripts\/economy\/runs\.mjs cost --run <runId>/.test(bad.stderr) && bad.stdout === '', 'no --run: a usage error, exit 2, nothing on stdout')
  }
} finally {
  rmSync(ROOT, { recursive: true, force: true })
}

console.log(`\n${'═'.repeat(60)}\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
