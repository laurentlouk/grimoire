// grimoire graph · bench: does the code graph make an agent's research better or cheaper?
//
// A question file holds research questions about one project, each with its answer as code
// locations (path, line, and a text that must be there). The same scout answers each question
// twice: once with the graph (the `graph` arm), once without it (the `grep` arm). This module:
//   • checks the answers against the code as it is now (`checkQuestions`): the code is the truth,
//     so a location in Markdown or under docs/ is refused, and one whose text moved is reported;
//   • writes each arm's brief (`briefFor`), identical but for the one rule on the graph, tagged so
//     its transcript can be found again;
//   • scores the transcripts (`scoreTranscript`, `summarize`): recall of the expected locations in
//     the final answer, tokens (each API response once), tool calls by kind, and whether the arm
//     kept its rule. A location cited in documentation never counts.
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

export const ARMS = ['graph', 'grep']
const DOC = /\.(md|mdx|markdown|txt|rst|adoc)$/i
const isDoc = (p) => DOC.test(p) || /(^|\/)docs?\//.test(p)
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')

/** Parse and shape-check a question file. Throws with the first problem. */
export function readQuestions(file) {
  const q = JSON.parse(readFileSync(file, 'utf8'))
  if (!q || typeof q !== 'object' || !Array.isArray(q.questions)) throw new Error(`${file}: expected { root, questions: [...] }`)
  const root = q.root ? path.resolve(path.dirname(file), q.root.replace(/^~(?=\/)/, process.env.HOME || '~')) : path.dirname(file)
  const ids = new Set()
  for (const x of q.questions) {
    if (!x || typeof x.id !== 'string' || typeof x.ask !== 'string' || !Array.isArray(x.expect) || !x.expect.length) throw new Error(`${file}: each question needs an id, an ask and a non-empty expect`)
    if (ids.has(x.id)) throw new Error(`${file}: duplicate id ${x.id}`)
    ids.add(x.id)
    for (const e of x.expect) if (!e || typeof e.path !== 'string' || !Number.isInteger(e.line) || typeof e.has !== 'string' || !e.has) throw new Error(`${file}: ${x.id}: each expected location needs path, line and has`)
  }
  return { ...q, root, tolerance: Number.isInteger(q.tolerance) ? q.tolerance : 5 }
}

/**
 * Each expected location against the code: ok, moved (its text is elsewhere in the file: the line it
 * is at now), missing, or refused (documentation is never an answer). Pure but for reading files.
 */
export function checkQuestions(q) {
  const out = []
  for (const x of q.questions) {
    for (const e of x.expect) {
      const rel = norm(e.path)
      const r = { id: x.id, path: rel, line: e.line, has: e.has }
      if (isDoc(rel)) { out.push({ ...r, state: 'refused', why: 'documentation is not code: an answer must be a code location' }); continue }
      const abs = path.join(q.root, rel)
      if (!existsSync(abs) || !statSync(abs).isFile()) { out.push({ ...r, state: 'missing', why: 'no such file' }); continue }
      const lines = readFileSync(abs, 'utf8').split('\n')
      const near = (i) => i >= 0 && i < lines.length && lines[i].includes(e.has)
      let hit = -1
      for (let d = 0; d <= q.tolerance && hit < 0; d++) { if (near(e.line - 1 - d)) hit = e.line - 1 - d; else if (near(e.line - 1 + d)) hit = e.line - 1 + d }
      if (hit >= 0) { out.push({ ...r, state: 'ok', at: hit + 1 }); continue }
      const all = lines.map((l, i) => (l.includes(e.has) ? i + 1 : 0)).filter(Boolean)
      out.push(all.length ? { ...r, state: 'moved', at: all[0], why: `the text is at line ${all.join(', ')} now` } : { ...r, state: 'missing', why: 'the text is not in the file' })
    }
  }
  return out
}

/**
 * The brief for one question and arm. `graphCli`: the command the graph arm runs; `graphRoot`: the
 * project it indexes, when not the question file's root (an index built apart, with the same paths).
 */
export function briefFor(q, id, arm, { graphCli, graphRoot } = {}) {
  const x = q.questions.find((y) => y.id === id)
  if (!x) throw new Error(`no question ${id}`)
  if (!ARMS.includes(arm)) throw new Error(`arm is one of ${ARMS.join(', ')}`)
  const rule = arm === 'graph'
    ? [
        `Start with the code graph, then read the code at the locations it gives before you state anything. Run it as \`${graphCli || 'node <plugin>/tools/graph/graph.mjs'} <command> <args> --root ${graphRoot || q.root}\`.`,
        ...(graphRoot && graphRoot !== q.root ? [`Its paths are relative to the project root, ${q.root}: read the files there.`] : []),
        'Its commands: `search <name>`, `symbol <name>`, `callers <name> [--depth n]`, `callees <name>`, `impact <name>`, `hierarchy <name>`, `file <path>`, `path <from> <to>`.',
        'Grep, Glob and Read stay available: use them where the graph has no answer.',
      ]
    : ['Do not use the code graph: no graph_* tool and no graph.mjs command. Use Grep, Glob, Read and the shell.']
  return [
    `[bench ${x.id} ${arm}]`,
    `Project root: ${q.root}. Answer from the code only: never cite a Markdown file or anything under docs/ as evidence.`,
    ...rule,
    '',
    `Question: ${x.ask}`,
    '',
    'End with a list of the code locations that answer it, one per line, as `path:line` (path relative to the project root), each with a few words on what is there.',
  ].join('\n')
}

// ── scoring ──
const CITE = /([A-Za-z0-9_@~.\/-]*[A-Za-z0-9_-]\.[A-Za-z0-9]{1,6})(?::(\d+)(?:[-–](\d+))?|#L(\d+)(?:-L?(\d+))?)/g

/** The code locations a text cites: { path, from, to }. */
export function citations(text) {
  const out = []
  for (const m of String(text || '').matchAll(CITE)) {
    const from = Number(m[2] || m[4]), to = Number(m[3] || m[5] || from)
    if (from > 0) out.push({ path: norm(m[1]), from, to: Math.max(from, to) })
  }
  return out
}

// a cited path names an expected one when either ends with the other, on a path boundary
const samePath = (cited, want) => {
  const a = norm(cited), b = norm(want)
  if (a === b) return true
  const long = a.length > b.length ? a : b, short = a.length > b.length ? b : a
  return short.includes('/') && long.endsWith('/' + short)
}

/** What a transcript (JSONL lines) shows: its tag, final answer, tokens and tool calls. */
export function readTranscript(text) {
  let tag = null, answer = '', first = true, handedBack = false
  const seen = new Set()
  const tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
  const calls = { graph: 0, search: 0, read: 0, other: 0, total: 0 }
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue
    let o
    try { o = JSON.parse(line) } catch { continue }
    const m = o && o.message
    if (!m) continue
    if (o.type === 'user' && first) {
      first = false
      const c = typeof m.content === 'string' ? m.content : (m.content || []).map((b) => b.text || '').join('\n')
      const t = c.match(/\[bench (\S+) (graph|grep)\]/)
      if (t) tag = { id: t[1], arm: t[2] }
    }
    if (o.type !== 'assistant') continue
    if (m.usage && !seen.has(m.id || o.uuid)) {
      seen.add(m.id || o.uuid)
      tokens.input += m.usage.input_tokens || 0
      tokens.cacheWrite += m.usage.cache_creation_input_tokens || 0
      tokens.cacheRead += m.usage.cache_read_input_tokens || 0
      tokens.output += m.usage.output_tokens || 0
    }
    for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b.type === 'text' && b.text.trim() && !handedBack) answer = b.text
      if (b.type !== 'tool_use') continue
      // a dispatched agent's final report may come as its hand-back call: the answer, no tool use.
      // A note it writes after (woken by its own background work) is not the report.
      if (/handback/i.test(b.name || '') && typeof b.input?.message === 'string') { answer = b.input.message; handedBack = true; continue }
      calls.total++
      calls[kindOf(b.name, b.input || {})]++
    }
  }
  // what a session pays, in input-token units: a cache write costs 1.25, a read 0.1, an output token 5
  tokens.weighted = Math.round(tokens.input + 1.25 * tokens.cacheWrite + 0.1 * tokens.cacheRead + 5 * tokens.output)
  return { tag, answer, tokens, calls }
}

function kindOf(name, input) {
  if (/graph_/.test(name) && name.startsWith('mcp__')) return 'graph'
  if (name === 'Grep' || name === 'Glob') return 'search'
  if (name === 'Read') return 'read'
  if (name === 'Bash') {
    const c = String(input.command || '')
    if (/graph\.mjs\b/.test(c)) return 'graph'
    if (/(^|[|;&\s(])(rg|grep|ag|find|fd)\s/.test(c)) return 'search'
    if (/(^|[|;&\s(])(cat|head|tail|sed\s+-n|awk|less)\s/.test(c)) return 'read'
  }
  return 'other'
}

/** One transcript scored against its question. */
export function scoreTranscript(q, text) {
  const t = readTranscript(text)
  if (!t.tag) return null
  const x = q.questions.find((y) => y.id === t.tag.id)
  if (!x) return null
  const cites = citations(t.answer)
  const code = cites.filter((c) => !isDoc(c.path))
  const hit = x.expect.filter((e) => code.some((c) => samePath(c.path, e.path) && e.line >= c.from - q.tolerance && e.line <= c.to + q.tolerance))
  const kept = t.tag.arm === 'graph' ? t.calls.graph > 0 : t.calls.graph === 0
  return {
    id: x.id, arm: t.tag.arm,
    recall: hit.length / x.expect.length, found: hit.length, expected: x.expect.length,
    missed: x.expect.filter((e) => !hit.includes(e)).map((e) => `${e.path}:${e.line}`),
    cited: code.length, docCites: cites.length - code.length,
    tokens: t.tokens, calls: t.calls, kept,
  }
}

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0)
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0 }

/** Per arm: runs, mean recall, median and mean weighted tokens, mean calls by kind, rule breaks. */
export function summarize(scores) {
  const out = {}
  for (const arm of ARMS) {
    const s = scores.filter((r) => r && r.arm === arm)
    if (!s.length) continue
    out[arm] = {
      runs: s.length,
      recall: mean(s.map((r) => r.recall)),
      tokensMedian: median(s.map((r) => r.tokens.weighted)),
      tokensMean: mean(s.map((r) => r.tokens.weighted)),
      calls: Object.fromEntries(['total', 'graph', 'search', 'read', 'other'].map((k) => [k, mean(s.map((r) => r.calls[k]))])),
      docCites: s.reduce((n, r) => n + r.docCites, 0),
      broke: s.filter((r) => !r.kept).map((r) => r.id),
    }
  }
  return out
}
