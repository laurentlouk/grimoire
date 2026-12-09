#!/usr/bin/env node
// grimoire · the unslop skill's scan: an inventory of what a cleanup looks at, counted the same way every
// time (skills/unslop/SKILL.md). It ranks where to look. It never judges a comment: the skill does.
//
//   node scripts/unslop-scan.mjs [<path>…] [--root <repo>] [--base <ref>] [--top <n>] [--json]
//
// Files: the files git tracks or would track under each <path>, relative to the repository's root
// (default: all of it). With --base, only the files changed since the merge base with <ref>, uncommitted
// and untracked ones included. --root is any folder inside the repository (default: the current one).
// A value that starts with "-" is refused, so it never reaches git as an option. Paths are read
// NUL-separated, so a name with accents or spaces is scanned like any other.
// Skipped: languages it has no comment syntax for, generated files (an "@generated" or "DO NOT EDIT"
// header), vendored or built folders (node_modules/, vendor/, dist/, build/, target/, …), and symlinks:
// it reads only regular files, so it never leaves the repository.
//
// It counts by line, not by parsing. A comment that starts after code on its line is a trailing comment,
// not a comment line, but a block comment it opens and leaves open makes the next lines comment lines.
// Such an opener is ignored after a "/" on its line (a regex, a division), and when its block reaches the
// end of the file unclosed: a real block comment closes. The numbers rank files; they prove nothing about
// one comment.
//
// Per file: code lines, comment lines (doc comments included) and doc-comment lines, and five signals:
//   commentedOut  comment lines that read as code
//   narration     line comments that number what the code does: "Step 2:", "3. …"
//   markers       TODO, FIXME, HACK, XXX
//   suppressions  lint and type-check suppressions: eslint-disable, @ts-ignore, # type: ignore, # noqa,
//                 #[allow(…)], //nolint, @SuppressWarnings, …
//   escapes       TypeScript and JavaScript casts that only silence the type checker: as any, as unknown as
// Per directory: the same totals, its changes (file changes in the last 180 days) and its rank,
// (changes + 1) × (comment lines + 5 × signals), so a project sweep starts where cleaning pays most.
// Exit 0 ok, 2 a usage error. Plain Node, no dependencies.
import { readFileSync, existsSync, lstatSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Lang = 'slash' | 'php' | 'hash' | 'python' | 'ruby' | 'lua'
export type Signal = 'commentedOut' | 'narration' | 'markers' | 'suppressions' | 'escapes'
export interface Counts { code: number; comment: number; doc: number; commentedOut: number; narration: number; markers: number; suppressions: number; escapes: number }
export interface FileScan extends Counts { path: string; lang: Lang; signals: number }
export interface DirScan extends Counts { dir: string; files: number; changes: number; signals: number; rank: number }
export interface ScanResult { root: string; base: string | null; files: FileScan[]; skipped: number; totals: Counts & { files: number; signals: number }; dirs: DirScan[] }
interface Syntax { line: string[]; block: [string, string] | null; doc: RegExp | null; docstrings?: boolean; blockAtLineStart?: boolean }
interface Options { paths: string[]; root: string; base: string | null; top: number; json: boolean }
interface OpenBlock { close: string; doc: boolean; atLineStart: boolean; openedAfterCodeAt: number | null }

const USAGE = 'usage: node scripts/unslop-scan.mjs [<path>…] [--root <repo>] [--base <ref>] [--top <n>] [--json]'
export const SIGNALS: readonly Signal[] = ['commentedOut', 'narration', 'markers', 'suppressions', 'escapes']
export const SIGNAL_WEIGHT = 5
export const CHURN_DAYS = 180
const MAX_BYTES = 2_000_000
const MAX_FALSE_OPENS = 20
const COUNT_KEYS: readonly (keyof Counts)[] = ['code', 'comment', 'doc', 'commentedOut', 'narration', 'markers', 'suppressions', 'escapes']

const SLASH: Syntax = { line: ['//'], block: ['/*', '*/'], doc: /^(\/\/\/(?!\/)|\/\/!|\/\*\*(?!\/))/ }
const HASH: Syntax = { line: ['#'], block: null, doc: null }
const SYNTAX: Record<Lang, Syntax> = {
  slash: SLASH,
  php: { line: ['//', '#'], block: SLASH.block, doc: SLASH.doc },
  hash: HASH,
  python: { ...HASH, docstrings: true },
  ruby: { line: ['#'], block: ['=begin', '=end'], doc: null, blockAtLineStart: true },
  lua: { line: ['--'], block: ['--[[', ']]'], doc: /^---/ },
}
const EXTENSIONS: Record<Lang, string[]> = {
  slash: ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'java', 'kt', 'kts', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'swift', 'scala', 'dart', 'groovy'],
  php: ['php'],
  hash: ['sh', 'bash', 'zsh', 'pl', 'r', 'ex', 'exs'],
  python: ['py', 'pyi'],
  ruby: ['rb', 'rake'],
  lua: ['lua'],
}
const LANG_BY_EXT = new Map<string, Lang>((Object.entries(EXTENSIONS) as [Lang, string[]][]).flatMap(([lang, exts]) => exts.map((e): [string, Lang] => [e, lang])))
const TYPESCRIPT_FAMILY = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts'])
const SKIPPED_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', '.next', 'coverage', '__generated__', 'generated', 'Pods'])
const GENERATED = /@generated|DO NOT EDIT|auto-?generated/i

const SUPPRESSIONS = [
  /eslint-disable/, /@ts-(ignore|expect-error|nocheck)\b/, /biome-ignore/, /oxlint-disable/,
  /#\s*type:\s*ignore/, /#\s*noqa\b/, /#\s*(pylint|pyright|mypy):\s*(disable|ignore)/,
  /#!?\[allow\(/, /\/\/\s*nolint\b/, /NOLINT/, /@Suppress(Warnings)?\(/, /#pragma\s+warning\s+disable/,
  /swiftlint:disable/, /rubocop:disable/,
]
const ESCAPES = [/\bas\s+any\b/, /\bas\s+unknown\s+as\b/, /<any>/, /:\s*any\b(?![\w$])/]
const MARKER = /^(TODO|FIXME|HACK|XXX)\b/
const NARRATION = /^(step\s*\d+\b|\d+[.)]\s+\S)/i
const CODE_START = /^(import|export|from|return|const|let|var|fn|def|class|if|elif|else|for|while|switch|case|try|catch|except|throw|raise|await|pub|use|impl|struct|enum|func|package|console\.\w+|print)\b/
const CALL_OR_ASSIGN = /^[\w$.[\]'"]+\s*(=|\+=|-=|\()/
const CODE_END = /[;{}]\s*$|\)\s*[;,]?\s*$/

const extOf = (path: string): string => extname(path).slice(1).toLowerCase()

export const langOf = (path: string): Lang | null => LANG_BY_EXT.get(extOf(path)) ?? null

export const isSkippedPath = (path: string): boolean => path.split('/').some((part) => SKIPPED_DIRS.has(part)) || /\.min\.[a-z]+$/i.test(path)

export const isGenerated = (text: string): boolean => GENERATED.test(text.split('\n', 5).join('\n'))

export function looksLikeCode(body: string): boolean {
  const b = body.trim()
  if (!b) return false
  if (/^[}\])];?$/.test(b)) return true
  return CODE_END.test(b) && (CODE_START.test(b) || CALL_OR_ASSIGN.test(b) || /^[}\])]/.test(b))
}

const stripToken = (s: string, tokens: string[]): string => {
  const token = tokens.find((t) => s.startsWith(t))
  return token ? s.slice(token.length).replace(/^[/!*-]*/, '').trim() : s
}

/**
 * A block comment opened after code and left open, as far as one line can tell: not after a line comment,
 * not inside a string, and not after a "/" (a regex such as /\/*$/, or a division). Missing a comment costs
 * less than counting the rest of a file as one.
 */
function opensBlockAfterCode(line: string, syntax: Syntax): boolean {
  if (!syntax.block || syntax.blockAtLineStart) return false
  const [open, close] = syntax.block
  const at = line.lastIndexOf(open)
  if (at <= 0 || line.includes(close, at + open.length)) return false
  const before = line.slice(0, at)
  if (before.includes('/') || syntax.line.some((token) => before.includes(token))) return false
  return ['"', "'", '`'].every((quote) => before.split(quote).length % 2 === 1)
}

const emptyCounts = (): Counts => ({ code: 0, comment: 0, doc: 0, commentedOut: 0, narration: 0, markers: 0, suppressions: 0, escapes: 0 })

/**
 * Counts one file's lines. `escapes` turns on the TypeScript cast checks. A block opened after code that
 * reaches the end of the file unclosed was no comment (a multi-line string holding "/*"): the file is
 * counted again with that opener ignored.
 */
export function scanText(text: string, lang: Lang, { escapes = false }: { escapes?: boolean } = {}): Counts {
  const ignored = new Set<number>()
  for (;;) {
    const { counts, unclosedAt } = countLines(text, lang, escapes, ignored)
    if (unclosedAt === null || ignored.size >= MAX_FALSE_OPENS) return counts
    ignored.add(unclosedAt)
  }
}

function countLines(text: string, lang: Lang, escapes: boolean, ignored: ReadonlySet<number>): { counts: Counts; unclosedAt: number | null } {
  const syntax = SYNTAX[lang]
  const counts = emptyCounts()
  if (!syntax) return { counts, unclosedAt: null }
  const [blockOpen, blockClose] = syntax.block ?? ['', '']
  let inBlock: OpenBlock | null = null
  let codeSeen = false
  let previousCode = ''
  const commentLine = (body: string, isDoc: boolean): void => {
    counts.comment++
    if (isDoc) counts.doc++
    if (MARKER.test(body)) counts.markers++
    if (!isDoc && looksLikeCode(body)) counts.commentedOut++
    if (!isDoc && NARRATION.test(body)) counts.narration++
  }
  for (const [index, raw] of text.split('\n').entries()) {
    const s = raw.trim()
    if (SUPPRESSIONS.some((re) => re.test(raw))) counts.suppressions++
    if (inBlock) {
      const end = inBlock.atLineStart ? (raw.startsWith(inBlock.close) ? 0 : -1) : s.indexOf(inBlock.close)
      const body = (end >= 0 ? s.slice(0, end) : s).replace(/^\*+\s?/, '').trim()
      commentLine(body, inBlock.doc)
      if (end >= 0) inBlock = null
      continue
    }
    if (!s) continue
    if (index === 0 && s.startsWith('#!')) continue
    const quote = syntax.docstrings ? /^[rRuUbBfF]?("""|''')/.exec(s)?.[1] : undefined
    if (quote && (!codeSeen || /:\s*(#.*)?$/.test(previousCode))) {
      const rest = s.slice(s.indexOf(quote) + 3)
      commentLine(rest.replace(quote, '').trim(), true)
      if (!rest.includes(quote)) inBlock = { close: quote, doc: true, atLineStart: false, openedAfterCodeAt: null }
      continue
    }
    const atLineStart = syntax.blockAtLineStart ?? false
    if (blockOpen && (atLineStart ? raw.startsWith(blockOpen) : s.startsWith(blockOpen))) {
      const isDoc = syntax.doc?.test(s) ?? false
      const rest = s.slice(blockOpen.length)
      const end = atLineStart ? -1 : rest.indexOf(blockClose)
      commentLine((end >= 0 ? rest.slice(0, end) : rest).replace(/^\*+/, '').trim(), isDoc)
      if (end < 0) inBlock = { close: blockClose, doc: isDoc, atLineStart, openedAfterCodeAt: null }
      continue
    }
    if (syntax.line.some((token) => s.startsWith(token))) {
      commentLine(stripToken(s, syntax.line), syntax.doc?.test(s) ?? false)
      continue
    }
    counts.code++
    codeSeen = true
    previousCode = s
    const trailing = syntax.line.map((token) => raw.indexOf(` ${token} `)).filter((i) => i >= 0)
    if (trailing.length && MARKER.test(raw.slice(Math.min(...trailing)).replace(/^\s*\S+\s*/, ''))) counts.markers++
    if (escapes && ESCAPES.some((re) => re.test(raw))) counts.escapes++
    if (!ignored.has(index) && opensBlockAfterCode(raw, syntax)) inBlock = { close: blockClose, doc: false, atLineStart: false, openedAfterCodeAt: index }
  }
  return { counts, unclosedAt: inBlock?.openedAfterCodeAt ?? null }
}

const signalsOf = (c: Counts): number => SIGNALS.reduce((sum, key) => sum + c[key], 0)
const share = (c: Counts): number => (c.code + c.comment ? Math.round((c.comment * 100) / (c.code + c.comment)) : 0)
const addCounts = (into: Counts, from: Counts): void => { for (const key of COUNT_KEYS) into[key] += from[key] }

/** Groups file counts by directory, ranked: (changes + 1) × (comment lines + 5 × signals). */
export function rankDirs(files: readonly (Counts & { path: string })[], changesByFile: ReadonlyMap<string, number> = new Map()): DirScan[] {
  const dirs = new Map<string, Counts & { dir: string; files: number; changes: number }>()
  for (const f of files) {
    const dir = dirname(f.path)
    const d = dirs.get(dir) ?? { dir, files: 0, ...emptyCounts(), changes: 0 }
    d.files++
    addCounts(d, f)
    d.changes += changesByFile.get(f.path) ?? 0
    dirs.set(dir, d)
  }
  return [...dirs.values()]
    .map((d) => ({ ...d, signals: signalsOf(d), rank: (d.changes + 1) * (d.comment + SIGNAL_WEIGHT * signalsOf(d)) }))
    .sort((a, b) => b.rank - a.rank || a.dir.localeCompare(b.dir))
}

function git(root: string, args: string[]): string {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error((r.stderr || `git ${args[0]} failed`).trim())
  return r.stdout
}
const entries = (out: string): string[] => out.split('\0').filter(Boolean)

export function listFiles(root: string, paths: readonly string[] = [], base: string | null = null): string[] {
  const scope = paths.length ? ['--', ...paths] : []
  if (!base) return entries(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', ...scope])).sort()
  if (base.startsWith('-')) throw new Error(`--base names a commit, not an option: ${base}`)
  const mergeBase = git(root, ['merge-base', '--end-of-options', base, 'HEAD']).trim()
  const changed = entries(git(root, ['diff', '--name-only', '-z', mergeBase, ...scope]))
  const untracked = entries(git(root, ['ls-files', '-z', '--others', '--exclude-standard', ...scope]))
  return [...new Set([...changed, ...untracked])].sort()
}

export function changesByFile(root: string, days: number = CHURN_DAYS): Map<string, number> {
  const counts = new Map<string, number>()
  const log = spawnSync('git', ['-C', root, 'log', `--since=${days}.days`, '--name-only', '-z', '--format='], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (log.status !== 0) return counts
  for (const path of entries(log.stdout)) counts.set(path, (counts.get(path) ?? 0) + 1)
  return counts
}

export function scan({ root, paths = [], base = null }: { root: string; paths?: readonly string[]; base?: string | null }): ScanResult {
  const top = git(root, ['rev-parse', '--show-toplevel']).trim()
  const files: FileScan[] = []
  let skipped = 0
  for (const path of listFiles(top, paths, base)) {
    const lang = langOf(path)
    const abs = resolve(top, path)
    const stat = existsSync(abs) ? lstatSync(abs) : null
    if (!lang || isSkippedPath(path) || !stat?.isFile() || stat.size > MAX_BYTES) { skipped++; continue }
    const text = readFileSync(abs, 'utf8')
    if (isGenerated(text)) { skipped++; continue }
    const counts = scanText(text, lang, { escapes: TYPESCRIPT_FAMILY.has(extOf(path)) })
    files.push({ path, lang, ...counts, signals: signalsOf(counts) })
  }
  const totals = emptyCounts()
  for (const f of files) addCounts(totals, f)
  return { root: top, base, files, skipped, totals: { files: files.length, ...totals, signals: signalsOf(totals) }, dirs: rankDirs(files, changesByFile(top)) }
}

function render(result: ScanResult, topN: number): string {
  const t = result.totals
  const pct = (n: number): number => (t.code + t.comment ? Math.round((n * 100) / (t.code + t.comment)) : 0)
  const out = [
    `unslop scan · ${t.files} files${result.base ? ` changed since ${result.base}` : ''} · ${t.code + t.comment} code and comment lines · ${result.skipped} skipped`,
    `comments ${pct(t.comment)}% (doc ${pct(t.doc)}%, other ${pct(t.comment - t.doc)}%) · ${SIGNALS.map((s) => `${s} ${t[s]}`).join(' · ')}`,
  ]
  if (!t.files) return out.join('\n')
  out.push('', `Modules, by rank = (changes + 1) × (comment lines + ${SIGNAL_WEIGHT} × signals):`)
  for (const d of result.dirs.slice(0, topN)) out.push(`  ${d.dir}  rank ${d.rank} · ${d.files} files · comments ${share(d)}% · signals ${d.signals} · changes ${d.changes}`)
  out.push('', 'Files, by signals then comment share:')
  const files = [...result.files].sort((a, b) => b.signals - a.signals || share(b) - share(a) || a.path.localeCompare(b.path))
  for (const f of files.slice(0, topN)) out.push(`  ${f.path}  comments ${share(f)}% (${f.comment}/${f.code + f.comment}) · ${SIGNALS.filter((s) => f[s]).map((s) => `${s} ${f[s]}`).join(' · ') || 'no signals'}`)
  return out.join('\n')
}

function parseArgs(argv: readonly string[]): Options | null {
  const opts: Options = { paths: [], root: process.cwd(), base: null, top: 10, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? ''
    if (a === '--json') opts.json = true
    else if (a === '--root' || a === '--base' || a === '--top') {
      const v = argv[++i]
      if (!v || v.startsWith('-')) return null
      if (a === '--top') { opts.top = Number(v); if (!Number.isInteger(opts.top) || opts.top < 1) return null }
      else if (a === '--root') opts.root = v
      else opts.base = v
    } else if (a.startsWith('-')) return null
    else opts.paths.push(a)
  }
  return opts
}

export function main(argv: readonly string[]): number {
  const opts = parseArgs(argv)
  if (!opts) { console.error(USAGE); return 2 }
  let result: ScanResult
  try { result = scan(opts) } catch (e) { console.error(`unslop scan: ${e instanceof Error ? e.message : String(e)}`); return 2 }
  console.log(opts.json ? JSON.stringify(result, null, 2) : render(result, opts.top))
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
