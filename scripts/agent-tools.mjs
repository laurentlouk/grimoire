#!/usr/bin/env node
// grimoire · agent tool check. The code graph matches names; a language server type-checks. So an
// agent definition whose `tools:` allowlist holds the graph holds the `LSP` tool beside it, and its
// body says when to use it. The reviewer holds neither: its verdict rests on the diff and the code
// alone (AGENTS.md, "A language server settles what the graph guesses").
//
//   Run:  node scripts/agent-tools.mjs     (every agents/*.md and templates/team-agent.md)
//   Used by scripts/check-drift.mjs (group 15).
// Plain Node, no dependencies.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const GRAPH_TOOLS = 'mcp__plugin_grimoire_graph__*'
export const LSP_TOOL = 'LSP'

const SELF = fileURLToPath(import.meta.url) // decoded: a checkout path with spaces still works
const ROOT = path.resolve(path.dirname(SELF), '..')

/** The frontmatter and body of a Markdown definition, or null without frontmatter. */
function split(markdown) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(markdown))
  return m ? { fm: m[1], body: m[2] } : null
}

/**
 * The `tools:` allowlist of a definition: an array of tool names, or null when it has no `tools:`
 * line (the agent then inherits every tool of the session). Reads the inline form
 * (`tools: Read, Bash`) and the YAML list form (`tools:` then `  - Read` lines).
 */
export function toolsOf(markdown) {
  const parts = split(markdown)
  if (!parts) return null
  const lines = parts.fm.split(/\r?\n/)
  const i = lines.findIndex((l) => /^tools:/.test(l))
  if (i < 0) return null
  const inline = lines[i].replace(/^tools:\s*/, '').trim()
  if (inline) return inline.replace(/^\[|\]$/g, '').split(',').map((t) => t.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
  const out = []
  for (const l of lines.slice(i + 1)) {
    const item = /^\s*-\s*(.+)$/.exec(l)
    if (!item) break
    out.push(item[1].trim().replace(/^(['"])(.*)\1$/, '$2'))
  }
  return out
}

/** The problems of a set of definitions, each { path, name, text }. */
export function lspProblems(defs) {
  const out = []
  for (const d of defs) {
    const tools = toolsOf(d.text)
    const body = split(d.text)?.body || ''
    if (d.name === 'reviewer') {
      if (tools === null) out.push(`${d.path}: the reviewer has no tools line, so it inherits the code graph and ${LSP_TOOL}; its verdict rests on the diff and the code alone`)
      else for (const t of [GRAPH_TOOLS, LSP_TOOL]) if (tools.includes(t)) out.push(`${d.path}: the reviewer holds ${t}; its verdict rests on the diff and the code alone`)
      continue
    }
    if (tools === null) continue // inherits everything, LSP included
    if (tools.includes(GRAPH_TOOLS) && !tools.includes(LSP_TOOL)) out.push(`${d.path}: holds the code graph (${GRAPH_TOOLS}) but not ${LSP_TOOL}; add it beside the graph`)
    if (tools.includes(LSP_TOOL) && !body.includes(`\`${LSP_TOOL}\``)) out.push(`${d.path}: holds ${LSP_TOOL} but its body never says when to use it (name \`${LSP_TOOL}\` where it uses the graph)`)
  }
  return out
}

/** The definitions the rule covers, relative to the repo root: every agent and the team-agent template. */
export function agentToolFiles(root = ROOT) {
  let agents = []
  try { agents = readdirSync(path.join(root, 'agents')).filter((f) => f.endsWith('.md')).sort() } catch { /* none */ }
  return [...agents.map((f) => `agents/${f}`), 'templates/team-agent.md']
}

/** Every problem in the repository at root. */
export function agentToolsProblems(root = ROOT) {
  const defs = []
  for (const p of agentToolFiles(root)) {
    let text
    try { text = readFileSync(path.join(root, p), 'utf8') } catch { continue }
    defs.push({ path: p, name: path.basename(p, '.md'), text })
  }
  return lspProblems(defs)
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const problems = agentToolsProblems()
  for (const p of problems) console.log(`✗ ${p}`)
  console.log(problems.length ? `\n${problems.length} problem(s)` : 'every agent holding the graph holds LSP')
  process.exit(problems.length ? 1 : 0)
}
