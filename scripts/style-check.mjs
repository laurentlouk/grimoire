#!/usr/bin/env node
// grimoire · style check. The house style (skills/writing/SKILL.md) keeps one idea per sentence.
// This check holds the line it can measure: no prose sentence longer than MAX_WORDS words in the
// files agents run on. It reads Markdown prose only: frontmatter, fenced blocks, headings, table
// rows and HTML comments are skipped, an inline code span counts as one word, and each list item
// is its own unit (its indented continuation lines join it).
//
//   Run:  node scripts/style-check.mjs [file…]     (no files: every file in STYLE_FILES)
//   Used by scripts/check-drift.mjs (group 13).
// Plain Node, no dependencies.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'

export const MAX_WORDS = 60

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

/** The files the rule covers, relative to the repo root: skills, agents, briefs, personas, templates. */
export function styleFiles(root = ROOT) {
  const ls = (...p) => { try { return readdirSync(path.join(root, ...p)) } catch { return [] } }
  const out = []
  for (const d of ls('skills')) if (existsSync(path.join(root, 'skills', d, 'SKILL.md'))) out.push(`skills/${d}/SKILL.md`)
  for (const dir of ['agents', 'workflows/briefs', 'workflows/personas', 'templates'])
    for (const f of ls(dir)) if (f.endsWith('.md')) out.push(`${dir}/${f}`)
  return out.sort()
}

const words = (s) => s.replace(/`[^`\n]*`/g, 'C').split(/\s+/).filter(Boolean).length

/** Every prose sentence of a Markdown text, as { line, words, text }. */
export function sentences(markdown) {
  const lines = String(markdown).split('\n')
  let i = 0
  if (lines[0] === '---') { i = lines.indexOf('---', 1) + 1; if (i <= 0) i = 0 }
  const units = [] // { line, text } or null as a break
  let fence = null
  for (; i < lines.length; i++) {
    const l = lines[i]
    const f = /^\s*(```+|~~~+)/.exec(l)
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; units.push(null); continue }
    if (f) { fence = f[1]; units.push(null); continue }
    if (!l.trim() || /^\s*\|/.test(l) || /^#{1,6}\s/.test(l) || /^\s*<!--/.test(l)) { units.push(null); continue }
    const item = /^\s*([-*+]|\d+\.)\s+/.exec(l)
    if (item || units.at(-1) == null) units.push({ line: i + 1, text: item ? l.slice(item[0].length) : l.trim() })
    else units.at(-1).text += ' ' + l.trim()
  }
  const out = []
  for (const u of units) {
    if (!u) continue
    for (const s of u.text.split(/(?<=[.!?])\s+(?=[A-Z*`("])/)) if (s.trim()) out.push({ line: u.line, words: words(s), text: s.trim() })
  }
  return out
}

/** The sentences over the limit, as problems: `<file>:<line>: a sentence of N words (max M): "…"`. */
export function longSentences(markdown, file = '<text>', max = MAX_WORDS) {
  return sentences(markdown)
    .filter((s) => s.words > max)
    .map((s) => `${file}:${s.line}: a sentence of ${s.words} words (max ${max}); split it: "${s.text.slice(0, 80)}…"`)
}

export function styleProblems(root = ROOT, files = styleFiles(root)) {
  const out = []
  for (const f of files) {
    let text
    try { text = readFileSync(path.join(root, f), 'utf8') } catch { continue }
    out.push(...longSentences(text, f))
  }
  return out
}

if (path.resolve(process.argv[1] || '') === path.resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2)
  const problems = styleProblems(ROOT, args.length ? args.map((a) => path.relative(ROOT, path.resolve(a))) : undefined)
  for (const p of problems) console.log(p)
  console.log(problems.length ? `${problems.length} sentence(s) over ${MAX_WORDS} words` : `style: no sentence over ${MAX_WORDS} words`)
  process.exit(problems.length ? 1 : 0)
}
