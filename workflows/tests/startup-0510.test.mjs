// ════════════════════════════════════════════════════════════════════════════
//  The loop's start-up, shortened (0.51.0): what the first implementer waits for
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/startup-0510.test.mjs
//
//  Run #11 started its first implementer 99 s after launch: the index 62 s (30 s of it retyping two
//  scripts), the agent preflight 3 s, the first hydration 27 s. Beside the index, the harness-context
//  loader spent 31 s following four steps by hand, and read `memory/` from the session's folder
//  instead of the run's root.
//
//  What this locks down:
//    • the harness context is one command, run from the root, with the run's memory and runs dirs,
//      project, repos and agents; its JSON is what the loader returns; the four steps stay as the
//      fallback, anchored at the root
//    • a memory string the loader returned as a pair of quotes is empty, never pasted into a brief
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, T, impl, V } from './support/script-harness.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const PLUGIN = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const TMP = mkdtempSync(join(tmpdir(), 'grimoire-startup-'))
const happy = (label) => (label.startsWith('impl:') ? impl('aaaaaaa') : label.startsWith('gate:') ? { status: 'DONE', summary: 'green' } : V('PASS'))

try {
  {
    const R = join(TMP, 'root')
    mkdirSync(join(R, 'mem', 'agents'), { recursive: true })
    writeFileSync(join(R, 'mem', 'harness.md'), '<!-- HARNESS MEMORY -->\nThe sandbox gate is npm test (2026-12-01).\n')
    writeFileSync(join(R, 'mem', 'agents', 'backend-engineer.md'), '<!-- AGENT MEMORY -->\n(no entries yet)\n')
    const r = await run('HC-1 · the harness context is one command from the root; its JSON is the reply', [T('PROJ-1')], happy,
      { args: { pluginRoot: PLUGIN, root: R, memoryDir: 'mem', runsDir: 'ledgers' } })
    const p = r.prompt('harness-context')
    const cmd = (/Run this ONE command, in one Bash call: `([^`]+)`/.exec(p) || [])[1] || ''
    ok(cmd.startsWith(`node '${PLUGIN}/scripts/harness-context.mjs' --root '${R}' --memory-dir 'mem' --runs-dir 'ledgers' --project 'PROJ-700' --repos 'api' --agents 'backend-engineer,reviewer'`), `the command names the root, the run's dirs, project, repos and agents (${cmd.slice(0, 120)}…)`)
    const out = spawnSync('sh', ['-c', cmd], { cwd: TMP, encoding: 'utf8' })
    let j = null
    try { j = JSON.parse(out.stdout) } catch {}
    ok(out.status === 0 && j && j.harnessMemory === 'The sandbox gate is npm test (2026-12-01).' && j.agentMemory['backend-engineer'] === '', `run from another folder, it reads the root's memory (${out.stdout.slice(0, 90)})`)
    ok(p.includes(`\`${R}/mem/harness.md\``) && p.includes(`\`${R}/ledgers/*.json\``), 'the by-hand fallback names the memory and the ledgers under the root, never relative to wherever the agent starts')
    ok(/Return it as that object: every value exactly as printed/.test(p), 'the reply is the printed object, copied')
    const off = await run('HC-1b · facts off: the command says so', [T('PROJ-1')], happy, { args: { pluginRoot: PLUGIN, root: R, economy: { facts: 'off' } } })
    ok(/--no-facts`/.test(off.prompt('harness-context')) && !/facts\/cli\.mjs/.test(off.prompt('harness-context')), 'economy.facts "off": --no-facts, and no facts step in the fallback')
  }
  {
    const r = await run('HC-2 · a memory returned as a pair of quotes is empty', [T('PROJ-1')], happy,
      { context: { harnessMemory: '""', agentMemory: { 'backend-engineer': "''", reviewer: 'Reviewers cite path:line (2026-11-01).' } } })
    ok(!r.prompt('hydrate:w1').includes('## Harness memory'), 'no harness-memory block in the hydration')
    ok(/## Your memory [^\n]*\n\(no entries yet\)\n/.test(r.prompt('impl:PROJ-1')) && !r.prompt('impl:PROJ-1').includes("\n''\n"), "the implementer's memory reads as empty, not as a pair of quotes")
    ok(r.calls.filter((c) => /^(spec-hawk|break-it|precheck)/.test(c.label)).some((c) => c.prompt.includes('Reviewers cite path:line (2026-11-01).')), 'a real entry still reaches its agent')
  }
} finally {
  rmSync(TMP, { recursive: true, force: true })
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
