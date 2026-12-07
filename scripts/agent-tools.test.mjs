// grimoire · tests for scripts/agent-tools.mjs: an agent holding the code graph holds the LSP tool
// beside it and says when to use it; the reviewer holds neither.
//   Run:  node scripts/agent-tools.test.mjs
import { readFileSync } from 'node:fs'
import { toolsOf, lspProblems, agentToolFiles, agentToolsProblems, GRAPH_TOOLS, LSP_TOOL } from './agent-tools.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`}`) }
const section = (t) => console.log(`\n── ${t}`)
const def = (name, tools, body = 'You answer one question.') =>
  ({ path: `agents/${name}.md`, name, text: `---\nname: ${name}\ndescription: x\n${tools === null ? '' : `tools: ${tools}\n`}---\n\n${body}\n` })
const USES = 'When the `LSP` tool is available, `goToDefinition` settles a name guess.'

section('the tools line')
eq(toolsOf(def('a', 'Read, Grep, LSP, mcp__plugin_grimoire_graph__*').text), ['Read', 'Grep', 'LSP', GRAPH_TOOLS], 'the inline form, split on commas')
eq(toolsOf('---\nname: a\ntools:\n  - Read\n  - "LSP"\nmodel: haiku\n---\nbody'), ['Read', 'LSP'], 'the YAML list form, quotes dropped, ending at the next key')
eq(toolsOf(def('a', null).text), null, 'no tools line: null (the agent inherits every tool)')
eq(toolsOf('no frontmatter at all'), null, 'no frontmatter: null')
eq(toolsOf(def('a', 'Read, LSPish').text).includes(LSP_TOOL), false, 'a tool whose name only starts with LSP is not LSP')

section('the rule')
eq(lspProblems([def('scout', `Read, ${GRAPH_TOOLS}`)]), [`agents/scout.md: holds the code graph (${GRAPH_TOOLS}) but not LSP; add it beside the graph`], 'the graph without LSP fails')
eq(lspProblems([def('scout', `Read, LSP, ${GRAPH_TOOLS}`)]), ['agents/scout.md: holds LSP but its body never says when to use it (name `LSP` where it uses the graph)'], 'LSP with no word on when to use it fails')
eq(lspProblems([def('scout', `Read, LSP, ${GRAPH_TOOLS}`, 'Use the LSP tool.')]).length, 1, 'the body names the tool in code, as `LSP`, not in passing prose')
eq(lspProblems([def('scout', `Read, LSP, ${GRAPH_TOOLS}`, USES)]), [], 'the graph, LSP and a rule of use pass')
eq(lspProblems([def('scout', 'Read, LSP', USES)]), [], 'LSP without the graph is allowed')
eq(lspProblems([def('scout', 'Read, Bash'), def('tracker', null)]), [], 'an agent with neither, or with no tools line, is left alone')
eq(lspProblems([def('reviewer', 'Read, Grep, Glob, Bash')]), [], 'the reviewer with neither passes')
eq(lspProblems([def('reviewer', `Read, LSP, ${GRAPH_TOOLS}`, USES)]), [
  `agents/reviewer.md: the reviewer holds ${GRAPH_TOOLS}; its verdict rests on the diff and the code alone`,
  'agents/reviewer.md: the reviewer holds LSP; its verdict rests on the diff and the code alone',
], 'the reviewer holding either fails, once per tool')
eq(lspProblems([def('reviewer', null)]), ['agents/reviewer.md: the reviewer has no tools line, so it inherits the code graph and LSP; its verdict rests on the diff and the code alone'], 'a reviewer with no tools line inherits both: it fails')

section('the repository')
const files = agentToolFiles()
const holders = ['codebase-scout', 'contract-checker', 'security-scout', 'perf-scout', 'planner', 'migration-engineer', 'test-engineer'].map((n) => `agents/${n}.md`).concat('templates/team-agent.md')
eq(holders.every((f) => files.includes(f)) && files.includes('agents/reviewer.md'), true, 'the rule covers every agent and the team-agent template')
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
eq(holders.filter((f) => !toolsOf(read(f)).includes(LSP_TOOL)), [], 'the scouts holding the graph, the planner, the specialists and the template hold LSP')
eq(toolsOf(read('agents/reviewer.md')).filter((t) => t === LSP_TOOL || t === GRAPH_TOOLS), [], 'the reviewer holds neither')
eq(agentToolsProblems(), [], 'the repository passes today')

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
