#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  build-ts — the TypeScript sources in src/, built into the files the runtimes run
// ════════════════════════════════════════════════════════════════════════════
//
//  node scripts/build-ts.mjs              → (re)writes every target of src/targets.json   (npm run build)
//  node scripts/build-ts.mjs --check      → exit 1 when a target's file is missing, stale, edited, over
//                                           its cap, does not compile for its runtime, has the wrong
//                                           mode, or a stamped file has no target any more. No
//                                           dependency: the drift check runs it         (npm run build:check)
//  node scripts/build-ts.mjs --typecheck  → tsc on every project in src/ (src/*/tsconfig.json);
//                                           needs `npm ci`                              (npm run typecheck)
//
//  Each target names an ENTRY (a .ts file under src/), the FILE it builds (where the runtime reads it,
//  the path it always had) and its RUNTIME:
//    workflow  a Workflow tool script (`.js`): one file, an async function body that begins with
//              `export const meta = {…}` (a pure literal), holds no import, and stays under the tool's
//              524,288 bytes. The entry exports `meta` and `main`; the build ends the file with
//              `return main(args)`. The runtime's globals (agent, parallel, pipeline, log, phase, args,
//              budget, workflow) are typed in src/workflows/runtime.d.ts and never declared again;
//              Date.now(), Math.random() and an argless new Date() are refused (the runtime throws on
//              them: they would break resume).
//    node      a Node ES module (`.mjs`, ESM whatever package.json says), self-contained: only `node:`
//              built-ins are imported (no runtime dependency). The entry's exports stay; its shebang,
//              if any, stays the first line; the file's mode is 755 when the target says
//              `"executable": true`, else 644.
//
//  How a file is built, readable and unminified:
//    1. TYPES ARE ERASED by Node's own stripper (module.stripTypeScriptTypes, strip mode: Node 22.13+),
//       which refuses syntax that is not erasable (enums, namespaces, parameter properties: tsc's
//       erasableSyntaxOnly says the same). It blanks each type with spaces; the build then removes
//       those holes (`a: string,` reads `a,`, a line that only held a type is gone, with the comment
//       right above it), and PROVES the result is the stripper's, token for token (tree-sitter, the
//       code graph's parser: `npm ci --prefix tools/graph`).
//    2. COMMENTS stay (`"comments": "keep"`, the default), or go (`"strip"`, for a file the cap binds)
//       through the engine build's stripper, which proves the same token stream too.
//    3. MODULES ARE MERGED, dependencies first, into one scope: relative imports are named imports of
//       .ts files (no alias, no default, no namespace, no re-export, no cycle), and every top-level name
//       is unique across the file's modules, so the merged file is the modules one after the other, each
//       under a `// ── src/<path>` line, with nothing renamed or wrapped.
//    4. The file says where it comes from (a line near the top) and ends with a STAMP: the sha256 of the
//       format, the target and every source it was built from, listed, then the sha256 of the file's own
//       text above the stamp, so a hand edit that keeps the stamp is caught too. --check needs nothing else.
//  Edit src/, then run `npm run build`; never edit a built file.
import { readFileSync, writeFileSync, existsSync, statSync, chmodSync, readdirSync, mkdirSync, mkdtempSync, rmSync, realpathSync, openSync, readSync, fstatSync, closeSync } from 'node:fs'
import { join, dirname, relative, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import * as nodeModule from 'node:module'
import { loadParser, strip as stripComments } from './build-engine.mjs'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const WORKFLOW_CAP = 524288 // the Workflow tool's script limit, in bytes, per file
export const WORKFLOW_GLOBALS = ['agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow']
const FORMAT = 2 // the built files' layout: raise it when the build writes them differently, so every stamp goes stale
const RUNTIMES = { workflow: { ext: '.js' }, node: { ext: '.mjs' } }
const KEYS = new Set(['entry', 'out', 'runtime', 'comments', 'executable', 'maxBytes'])
const STAMP = /\n\/\/ grimoire build · sha256 ([0-9a-f]{64}) · body ([0-9a-f]{64}) · from (\S+(?: \S+)*) · do not edit: npm run build\n$/
const slash = (p) => p.split(sep).join('/')

// ─────────────────────────── targets ───────────────────────────

/** src/targets.json, checked: { targets, problems }. A target: { entry, out, runtime, comments, executable, maxBytes }. */
export function loadTargets({ root = ROOT } = {}) {
  const file = join(root, 'src', 'targets.json')
  if (!existsSync(file)) return { targets: [], problems: [] }
  let json
  try { json = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return { targets: [], problems: [`src/targets.json does not parse: ${e.message}`] } }
  if (!json || typeof json !== 'object' || !Array.isArray(json.targets)) return { targets: [], problems: ['src/targets.json: `targets` must be an array'] }
  const targets = [], problems = [], outs = new Set()
  json.targets.forEach((t, i) => {
    const at = `src/targets.json targets[${i}]`
    if (!t || typeof t !== 'object' || Array.isArray(t)) { problems.push(`${at}: not an object`); return }
    const { entry, out, runtime, comments = 'keep', executable = false, maxBytes = null } = t
    const bad = []
    const unknown = Object.keys(t).filter((k) => !KEYS.has(k))
    if (unknown.length) bad.push(`unknown key(s) ${unknown.join(', ')}`)
    if (!Object.hasOwn(RUNTIMES, runtime)) bad.push(`runtime must be ${Object.keys(RUNTIMES).join(' or ')}`)
    if (typeof entry !== 'string' || !/^[\w./-]+\.ts$/.test(entry) || entry.endsWith('.d.ts') || entry.split('/').includes('..')) bad.push('entry must be a .ts path under src/, written from src/ (no "..")')
    else if (!existsSync(join(root, 'src', entry))) bad.push(`src/${entry} does not exist`)
    if (typeof out !== 'string' || !/^[\w./-]+$/.test(out) || out.split('/').includes('..') || out.startsWith('src/')) bad.push('out must be a path from the repository root, outside src/')
    else if (Object.hasOwn(RUNTIMES, runtime) && !out.endsWith(RUNTIMES[runtime].ext)) bad.push(`a ${runtime} target builds a ${RUNTIMES[runtime].ext} file (${runtime === 'node' ? 'ESM whatever package.json says' : 'what the Workflow tool runs'})`)
    else if (outs.has(out)) bad.push(`${out} is built by another target too`)
    if (comments !== 'keep' && comments !== 'strip') bad.push('comments must be "keep" or "strip"')
    if (typeof executable !== 'boolean') bad.push('executable must be true or false')
    if (maxBytes !== null && !(Number.isInteger(maxBytes) && maxBytes > 0)) bad.push('maxBytes must be a positive integer')
    if (bad.length) { problems.push(`${at}: ${bad.join('; ')}`); return }
    outs.add(out)
    targets.push({ entry, out, runtime, comments, executable, maxBytes })
  })
  return { targets, problems }
}

/** The most bytes a target's file may hold: the Workflow tool's limit for a workflow (or less), else maxBytes or none. */
export const capOf = (t) => (t.runtime === 'workflow' ? Math.min(t.maxBytes ?? WORKFLOW_CAP, WORKFLOW_CAP) : t.maxBytes ?? Infinity)
const keyOf = (t) => JSON.stringify([t.entry, t.out, t.runtime, t.comments, t.executable, t.maxBytes])

/** The stamp's hash: the build's format, the target, then each source (repo-relative path and bytes), in the file's order. */
export function sourcesHash(target, files, read = (f) => readFileSync(join(ROOT, f))) {
  const h = createHash('sha256').update(`grimoire build ${FORMAT}\n${keyOf(target)}\n`)
  for (const f of files) h.update(`${f}\0`).update(read(f)).update('\0')
  return h.digest('hex')
}
/** The hash of a built file's own text: everything above its stamp line. */
export const bodyHash = (body) => createHash('sha256').update(body).digest('hex')
const stampOf = (hash, body, files) => `\n// grimoire build · sha256 ${hash} · body ${bodyHash(body)} · from ${files.join(' ')} · do not edit: npm run build\n`
const noticeOf = (t, files) => `// Built from src/${t.entry}${files.length > 1 ? ` and ${files.length - 1} more module(s)` : ''} by scripts/build-ts.mjs. Do not edit this file: edit src/, then run \`npm run build\`.`

// ─────────────────────────── the runtimes' contracts (no dependency) ───────────────────────────

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
/** null when `text` compiles as the Workflow tool runs it (an async function body with the runtime's globals), else why not. */
export function workflowCompiles(text) {
  try { new AsyncFunction(...WORKFLOW_GLOBALS, text.replace(/^export const meta/, 'const meta')); return null } catch (e) { return e.message }
}
/** null when the file at `path` parses as a Node ES module (`node --check`), else why not. */
export function nodeChecks(path) {
  const r = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' })
  return r.status === 0 ? null : (r.stderr || r.stdout || `exit ${r.status}`).trim().split('\n').slice(0, 6).join(' · ')
}
/** The paths .gitattributes marks linguist-generated (exact paths only, which is how the build's files are listed). */
function generatedPaths(root) {
  const file = join(root, '.gitattributes')
  if (!existsSync(file)) return new Set()
  return new Set(readFileSync(file, 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).filter((w) => w[0] && !w[0].startsWith('#') && w.slice(1).includes('linguist-generated')).map((w) => w[0].replace(/^\//, '')))
}

/** Problems with one target's file on disk, without a parser: [] when it is the current sources' build and keeps its runtime's contract. */
export function checkTarget(t, { root = ROOT, generated = generatedPaths(root) } = {}) {
  const file = join(root, t.out)
  if (!existsSync(file)) return [`${t.out} is missing: npm run build`]
  if (!statSync(file).isFile()) return [`${t.out} is not a file: remove what is there, then npm run build`]
  const text = readFileSync(file, 'utf8')
  const problems = []
  const m = STAMP.exec(text)
  if (!m) problems.push(`${t.out} has no build stamp (edited by hand, or never built): npm run build`)
  else {
    if (m[2] !== bodyHash(text.slice(0, m.index))) problems.push(`${t.out} was edited after it was built (its text no longer matches its stamp): edit src/, then npm run build`)
    const files = m[3].split(' ')
    const gone = files.filter((f) => !existsSync(join(root, f)))
    if (gone.length) problems.push(`${t.out} was built from ${gone.join(', ')}, which no longer exist(s): npm run build`)
    else if (files.at(-1) !== `src/${t.entry}` || m[1] !== sourcesHash(t, files, (f) => readFileSync(join(root, f)))) problems.push(`${t.out} is stale (its sources or its target changed since it was built): npm run build`)
  }
  const bytes = Buffer.byteLength(text)
  if (bytes >= capOf(t)) problems.push(`${t.out} is ${bytes} bytes, over its cap of ${capOf(t)}${t.runtime === 'workflow' ? ' (the Workflow tool refuses it)' : ''}`)
  if (t.runtime === 'workflow') {
    if (!text.startsWith('export const meta')) problems.push(`${t.out} does not begin with \`export const meta\`, as the Workflow tool requires`)
    const err = workflowCompiles(text)
    if (err) problems.push(`${t.out} does not compile as a Workflow script: ${err}`)
  } else {
    const err = nodeChecks(file)
    if (err) problems.push(`${t.out} does not parse as a Node ES module: ${err}`)
  }
  if (process.platform !== 'win32') {
    const exec = (statSync(file).mode & 0o111) !== 0
    if (exec !== t.executable) problems.push(`${t.out} is ${exec ? '' : 'not '}executable; its target says ${t.executable}: npm run build sets the mode (then commit it)`)
  }
  if (!generated.has(t.out)) problems.push(`.gitattributes must mark ${t.out} linguist-generated (a built file: reviews read its sources)`)
  return problems
}

/** The last `n` bytes of a file, as text ('' when it cannot be read): where a stamp would be. */
function tail(file, n = 65536) {
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size, len = Math.min(size, n), buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    return buf.toString('utf8')
  } catch { return '' } finally { if (fd !== undefined) closeSync(fd) }
}
/** Every .js and .mjs file under `root` that ends with the build's stamp (node_modules and dot-directories skipped). */
function stampedFiles(root) {
  const found = []
  const walk = (dir) => {
    let entries
    try { entries = readdirSync(join(root, dir), { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p) }
      else if (e.isFile() && /\.m?js$/.test(e.name) && STAMP.test(tail(join(root, p)))) found.push(p)
    }
  }
  walk('')
  return found
}

/** Every target checked, and every stamped file in the repository accounted for. */
export function checkAll({ root = ROOT } = {}) {
  const { targets, problems } = loadTargets({ root })
  const generated = generatedPaths(root)
  for (const t of targets) problems.push(...checkTarget(t, { root, generated }))
  // Looked for everywhere, not only beside the targets: a built file whose target was removed, or whose
  // src/targets.json was, is reported, never left unchecked.
  const outs = new Set(targets.map((t) => t.out))
  for (const p of stampedFiles(root)) if (!outs.has(p)) problems.push(`${p} carries the build's stamp but no target in src/targets.json builds it: remove it, or restore its target`)
  return problems
}

// ─────────────────────────── 1 · erasing the types ───────────────────────────

/** Node's own TypeScript stripper, or a clear refusal on a Node without it. */
function nodeStripper() {
  const fn = nodeModule.stripTypeScriptTypes
  if (typeof fn !== 'function') throw new Error(`Node ${process.version} has no module.stripTypeScriptTypes: the build needs Node 22.13 or later (.nvmrc says ${readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim()})`)
  return (code) => {
    const emit = process.emitWarning
    process.emitWarning = (w, ...rest) => (String(w && w.message || w).includes('stripTypeScriptTypes') ? undefined : emit.call(process, w, ...rest))
    try { return fn(code, { mode: 'strip' }) } finally { process.emitWarning = emit }
  }
}

const isWs = (c) => c === ' ' || c === '\t' || c === '\r'
const isWord = (c) => c !== undefined && (/[A-Za-z0-9_$]/.test(c) || c > '\u007f')
const CLOSERS = new Set([')', ']', '}', ',', ';', '.'])

/** The leaves of a parse, comments left out: what two texts must share to be one program. */
function leaves(tree) {
  const out = []
  const walk = (n) => {
    if (n.type === 'comment') return
    if (n.childCount === 0) out.push(`${n.type}\u0000${n.text}`)
    else for (const c of n.children) walk(c)
  }
  walk(tree.rootNode)
  return out
}
function sameProgram(parser, a, b, what) {
  const ta = parser.parse(a), tb = parser.parse(b)
  if (ta.rootNode.hasError) throw new Error(`${what}: the JavaScript the stripper left does not parse${PARSE_HINT}`)
  if (tb.rootNode.hasError) throw new Error(`${what}: the tidied JavaScript does not parse`)
  const x = leaves(ta), y = leaves(tb)
  const i = x.findIndex((t, k) => t !== y[k])
  if (x.length !== y.length || i >= 0) throw new Error(`${what}: tidying the erased types changed token ${i >= 0 ? i : Math.min(x.length, y.length)}`)
  return tb
}

/**
 * The stripper's output made readable: `src` is the TypeScript, `raw` what the stripper made of it
 * (the same length, each type blanked with spaces). A run of blanks inside a line collapses to what
 * the code around it needs (nothing, or one space); a line that held only types goes, with the
 * comment right above it and one of the blank lines around it.
 */
export function tidy(src, raw, parser, what = 'module') {
  if (src.length !== raw.length) throw new Error(`${what}: the stripper did not keep the source's positions (${src.length} → ${raw.length} characters)`)
  const n = raw.length
  const blank = (i) => isWs(raw[i]) && raw[i] !== src[i]
  let out = ''
  for (let i = 0; i < n;) {
    if (!isWs(raw[i])) { out += raw[i++]; continue }
    let e = i
    while (e < n && isWs(raw[e])) e++
    let first = -1, last = -1
    for (let k = i; k < e; k++) if (blank(k)) { if (first < 0) first = k; last = k }
    if (first < 0) { out += raw.slice(i, e); i = e; continue } // whitespace the source had: untouched
    const lineStart = i === 0 || raw[i - 1] === '\n'
    const lineEnd = e === n || raw[e] === '\n'
    const L = raw[i - 1], R = raw[e]
    if (lineStart) out += lineEnd ? '' : raw.slice(i, first) // the indentation, never the blanks after it
    else if (lineEnd) out += ''
    else if (isWord(L) && isWord(R)) out += ' '
    else if ((L === '(' || L === '[') && first === i) out += '' // `(this: T, a)` → `(a)`
    else if (last < e - 1) out += ' ' // the source had a space after the type: `x: T = 1` → `x = 1`
    else if (first > i && !CLOSERS.has(R)) out += ' ' // `= <T>(x)` → `= (x)`, but `x as T)` → `x)`
    i = e
  }
  // Lines that held only types (blank now, not in the source) go, with the comment lines right above them.
  const srcLines = src.split('\n'), lines = out.split('\n')
  if (srcLines.length !== lines.length) throw new Error(`${what}: tidying moved a line break`)
  const erased = lines.map((l, k) => !l.trim() && !!srcLines[k].trim())
  if (!erased.some(Boolean)) { sameProgram(parser, raw, out, what); return out }
  const tree = parser.parse(out)
  const commentRows = new Set()
  const walk = (node) => {
    if (node.type === 'comment') {
      const { row: r0, column: c0 } = node.startPosition, { row: r1, column: c1 } = node.endPosition
      if (!lines[r0].slice(0, c0).trim() && !lines[r1].slice(c1).trim()) for (let r = r0; r <= r1; r++) commentRows.add(r)
    } else for (const c of node.children) walk(c)
  }
  walk(tree.rootNode)
  const drop = new Array(lines.length).fill(false)
  for (let k = 0; k < lines.length; k++) {
    if (!erased[k] || (k > 0 && erased[k - 1])) continue
    let top = k
    while (top > 0 && commentRows.has(top - 1) && lines[top - 1].trim()) top--
    let end = k
    while (end + 1 < lines.length && erased[end + 1]) end++
    for (let r = top; r <= end; r++) drop[r] = true
    const above = top === 0 || !lines[top - 1].trim(), below = end + 1 >= lines.length || !lines[end + 1].trim()
    if (above && below && end + 1 < lines.length - 1) drop[end + 1] = true // one blank line where two would meet
  }
  // a dropped line's break goes with it; the file keeps its last line break
  const kept = lines.filter((_, k) => !drop[k])
  const text = kept.join('\n')
  sameProgram(parser, raw, text, what)
  return text
}

/** A TypeScript module as JavaScript: types erased by Node's stripper, tidied, the result proven to be the stripper's. */
export function erase(src, parser, what = 'module') {
  let raw
  try { raw = nodeStripper()(src) } catch (e) { throw new Error(`${what}: ${e.message}`) }
  return tidy(src, raw, parser, what)
}

// ─────────────────────────── 2 · a module's imports, exports and names ───────────────────────────

const DECLS = new Set(['lexical_declaration', 'variable_declaration', 'function_declaration', 'generator_function_declaration', 'class_declaration'])
const specifierOf = (stringNode) => stringNode.text.slice(1, -1)
function boundNames(node, out = []) {
  switch (node.type) {
    case 'identifier': case 'shorthand_property_identifier_pattern': out.push(node.text); break
    case 'lexical_declaration': case 'variable_declaration': for (const d of node.namedChildren) if (d.type === 'variable_declarator') boundNames(d.childForFieldName('name'), out); break
    case 'function_declaration': case 'generator_function_declaration': case 'class_declaration': out.push(node.childForFieldName('name').text); break
    case 'object_pattern': case 'array_pattern': for (const c of node.namedChildren) boundNames(c, out); break
    case 'pair_pattern': boundNames(node.childForFieldName('value'), out); break
    case 'rest_pattern': for (const c of node.namedChildren) boundNames(c, out); break
    case 'assignment_pattern': boundNames(node.childForFieldName('left'), out); break
    case 'object_assignment_pattern': boundNames(node.childForFieldName('left'), out); break
    default: break
  }
  return out
}
/** A pure literal, as the Workflow tool wants `meta`: strings, numbers, booleans, null, arrays and objects of them. */
function isPureLiteral(node) {
  switch (node.type) {
    case 'string': case 'number': case 'true': case 'false': case 'null': case 'comment': return true
    case 'template_string': return !node.namedChildren.some((c) => c.type === 'template_substitution')
    case 'unary_expression': return ['-', '+'].includes(node.childForFieldName('operator')?.text) && node.childForFieldName('argument')?.type === 'number'
    case 'array': return node.namedChildren.every(isPureLiteral)
    case 'object': return node.namedChildren.every((p) => p.type === 'comment' || (p.type === 'pair' && ['property_identifier', 'string', 'number'].includes(p.childForFieldName('key').type) && isPureLiteral(p.childForFieldName('value'))))
    default: return false
  }
}

// A function's scope, and a block's: what declares names, and where. A class's static block holds its
// own `var`s, as a function does.
const FUNCTIONS = new Set(['function_declaration', 'generator_function_declaration', 'function_expression', 'function', 'generator_function', 'arrow_function', 'method_definition', 'class_static_block'])
const BLOCKS = new Set(['statement_block', 'for_statement', 'for_in_statement', 'catch_clause', 'switch_body', 'class_body'])
const declareInto = (names, node) => { if (node) for (const nm of boundNames(node)) names.add(nm) }
/**
 * The names a module uses that none of its scopes declares: its globals, and its imports. Resolved by
 * scope, as JavaScript does: let, const, class and function declarations belong to their block; var to
 * its function (or the module); a parameter, a catch binding or a function expression's name to its own.
 */
function freeNames(root) {
  const free = new Set()
  // what `node`'s scope declares, before any use in it is resolved (declarations are hoisted)
  const collect = (node, names, isFunction) => {
    const visit = (n, nested) => {
      if (n !== node && FUNCTIONS.has(n.type)) { if (!nested && n.type.endsWith('_declaration')) declareInto(names, n.childForFieldName('name')); return }
      if (!nested && n.type === 'class_declaration') declareInto(names, n.childForFieldName('name'))
      if (!nested && n.type === 'lexical_declaration') for (const d of n.namedChildren) if (d.type === 'variable_declarator') declareInto(names, d.childForFieldName('name'))
      if (isFunction && n.type === 'variable_declaration') for (const d of n.namedChildren) if (d.type === 'variable_declarator') declareInto(names, d.childForFieldName('name'))
      if (n.type === 'for_in_statement') {
        const kind = n.childForFieldName('kind')?.text
        if ((kind === 'var' && isFunction) || ((kind === 'let' || kind === 'const') && n === node)) declareInto(names, n.childForFieldName('left'))
      }
      if (n.type === 'class') return // a class expression's name is its own; its body is a scope of its own
      for (const c of n.namedChildren) visit(c, nested || BLOCKS.has(c.type))
    }
    visit(node, false)
  }
  const resolve = (n, scope) => {
    if (FUNCTIONS.has(n.type) || BLOCKS.has(n.type) || n.type === 'class') {
      const names = new Set()
      if (FUNCTIONS.has(n.type)) {
        if (!n.type.endsWith('_declaration') && n.type !== 'method_definition') declareInto(names, n.childForFieldName('name'))
        for (const p of n.childForFieldName('parameters')?.namedChildren ?? []) declareInto(names, p)
        declareInto(names, n.childForFieldName('parameter'))
      }
      if (n.type === 'catch_clause') declareInto(names, n.childForFieldName('parameter'))
      if (n.type === 'class') declareInto(names, n.childForFieldName('name'))
      collect(n, names, FUNCTIONS.has(n.type))
      scope = { names, parent: scope }
    }
    if (n.type === 'identifier' || n.type === 'shorthand_property_identifier') {
      let s = scope
      while (s && !s.names.has(n.text)) s = s.parent
      if (!s) free.add(n.text)
    }
    for (const c of n.namedChildren) resolve(c, scope)
  }
  const top = new Set()
  collect(root, top, true)
  for (const c of root.namedChildren) resolve(c, { names: top, parent: null })
  return free
}

/**
 * What the merge needs from one module's JavaScript: its imports (relative ones resolved), its
 * exports, its top-level names, and the ranges to cut. Throws on what one file cannot hold.
 */
export function analyze(js, parser, file) {
  const tree = parser.parse(js)
  if (tree.rootNode.hasError) throw new Error(`${file}: the JavaScript does not parse`)
  const mod = { file, js, shebang: null, imports: [], exported: new Set(), names: [], cuts: [], clauses: [], meta: null, mainExported: false, dynamic: [], free: freeNames(tree.rootNode) }
  const refuse = (node, why) => { throw new Error(`${file}:${node.startPosition.row + 1}: ${why}`) }
  for (const st of tree.rootNode.namedChildren) {
    if (st.type === 'hash_bang_line') { mod.shebang = st.text; mod.cuts.push({ s: st.startIndex, e: st.endIndex, line: true }); continue }
    if (st.type === 'import_statement') {
      const source = specifierOf(st.childForFieldName('source'))
      const imp = { source, relative: source.startsWith('.'), node: st, default: null, namespace: null, named: [] }
      const clause = st.namedChildren.find((c) => c.type === 'import_clause')
      for (const c of clause ? clause.namedChildren : []) {
        if (c.type === 'identifier') imp.default = c.text
        else if (c.type === 'namespace_import') imp.namespace = c.namedChildren.find((x) => x.type === 'identifier').text
        else if (c.type === 'named_imports') for (const s of c.namedChildren.filter((x) => x.type === 'import_specifier')) imp.named.push({ name: s.childForFieldName('name').text, local: (s.childForFieldName('alias') || s.childForFieldName('name')).text })
      }
      if (imp.relative) {
        if (!source.endsWith('.ts')) refuse(st, `import '${source}': a relative import names a .ts file of src/, extension included`)
        if (imp.default || imp.namespace) refuse(st, `import '${source}': only named imports merge (no default, no namespace import)`)
        const alias = imp.named.find((x) => x.name !== x.local)
        if (alias) refuse(st, `import '${source}': \`${alias.name} as ${alias.local}\` — merged modules share one scope, so a name is imported as it is`)
      }
      mod.imports.push(imp)
      mod.cuts.push({ s: st.startIndex, e: st.endIndex, line: true })
      continue
    }
    if (st.type === 'export_statement') {
      if (st.children.some((c) => c.type === 'default')) refuse(st, 'export default: export named declarations instead')
      if (st.childForFieldName('source')) refuse(st, 're-export (`export … from`): import the name, then export it')
      const decl = st.childForFieldName('declaration')
      if (decl) {
        const names = boundNames(decl)
        for (const nm of names) mod.exported.add(nm)
        mod.names.push(...names.map((nm) => ({ name: nm, node: decl })))
        if (decl.type === 'lexical_declaration' && names.length === 1 && names[0] === 'meta') {
          const v = decl.namedChildren.find((d) => d.type === 'variable_declarator').childForFieldName('value')
          mod.meta = { s: st.startIndex, e: st.endIndex, text: st.text, kind: decl.childForFieldName('kind').text, pure: !!v && v.type === 'object' && isPureLiteral(v), node: st }
        }
        if ((decl.type === 'function_declaration') && names[0] === 'main') mod.mainExported = true
        mod.cuts.push({ s: st.startIndex, e: decl.startIndex, line: false, unexport: true })
        continue
      }
      const clause = st.namedChildren.find((c) => c.type === 'export_clause')
      for (const s of clause ? clause.namedChildren.filter((x) => x.type === 'export_specifier') : []) {
        if (s.childForFieldName('alias')) refuse(st, `export { ${s.text} }: exported names are not renamed`)
        mod.exported.add(s.childForFieldName('name').text)
      }
      mod.clauses.push({ s: st.startIndex, e: st.endIndex, line: true })
      continue
    }
    if (DECLS.has(st.type)) mod.names.push(...boundNames(st).map((nm) => ({ name: nm, node: st })))
  }
  const walk = (n) => {
    if (n.type === 'call_expression' && n.childForFieldName('function')?.type === 'import') mod.dynamic.push(n)
    for (const c of n.namedChildren) walk(c)
  }
  walk(tree.rootNode)
  return mod
}

// ─────────────────────────── 3 · the merge ───────────────────────────

const PARSE_HINT = ' (a line after an import or an export that begins with `(`, `[` or a template needs a `;` before it, as the no-semicolon style writes it)'
// A statement that begins with one of these continues the one before it when no `;` stands between
// them (ASI does not separate them): `a\n(b)` is a call. The no-semicolon style writes `;(` and `;[`.
const HAZARD = new Set(['(', '[', '`', '+', '-', '/'])
/** The index of the first character of `text` from `i` that is neither whitespace nor in a comment. */
export function nextCode(text, i = 0) {
  while (i < text.length) {
    if (/\s/.test(text[i])) i++
    else if (text.startsWith('//', i)) { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n }
    else if (text.startsWith('/*', i)) { const n = text.indexOf('*/', i + 2); i = n < 0 ? text.length : n + 2 }
    else return i
  }
  return i
}
/** `text` with a `;` before its first statement when that statement begins with a hazard (at a seam). */
export function guardStart(text) {
  const g = nextCode(text)
  return g < text.length && HAZARD.has(text[g]) ? `${text.slice(0, g)};${text.slice(g)}` : text
}

/**
 * `text` without the given ranges; a range alone on its line(s) takes the whole line(s) with it. A removed
 * statement can take a `;` that guarded the next one (the parser counts `import …\n;(` as the import's), and
 * the next one now follows whatever came before: so a statement after a seam that begins with a hazard
 * gets a `;` in front of it, which is an empty statement wherever a statement begins.
 */
export function cut(text, ranges) {
  const sorted = [...ranges].sort((a, b) => a.s - b.s)
  const kept = [] // [from, to, put] in order
  let at = 0
  for (const { s, e, line, text: put = '' } of sorted) {
    if (s < at) throw new Error('overlapping cuts')
    let ls = s, le = e
    if (line) {
      while (ls > 0 && isWs(text[ls - 1])) ls--
      while (le < text.length && (isWs(text[le]) || text[le] === ';')) le++
      if ((ls === 0 || text[ls - 1] === '\n') && (le >= text.length || text[le] === '\n')) { if (le < text.length) le++ } else { ls = s; le = e }
    }
    kept.push([at, ls, put])
    at = le
  }
  kept.push([at, text.length, ''])
  return kept.map(([from, to, put], i) => (i === 0 ? text.slice(from, to) : guardStart(text.slice(from, to))) + put).join('')
}

/** The target's modules, dependencies first, each erased, its comments kept or stripped, and analyzed. */
export function collect(target, parser, { root = ROOT, read = (p) => readFileSync(p, 'utf8') } = {}) {
  const srcDir = join(root, 'src')
  const order = [], state = new Map()
  const visit = (abs, chain) => {
    const file = slash(relative(root, abs))
    if (state.get(abs) === 'done') return
    if (state.get(abs) === 'open') throw new Error(`an import cycle: ${[...chain, file].join(' → ')}`)
    if (!abs.startsWith(srcDir + sep) || !existsSync(abs)) throw new Error(`${chain.at(-1) || 'src/targets.json'} imports ${file}, which is not a file under src/`)
    if (/\s/.test(file)) throw new Error(`${file}: a source path holds no whitespace (the stamp lists them)`)
    state.set(abs, 'open')
    let js = erase(read(abs), parser, file)
    if (target.comments === 'strip') js = stripComments(parser, js).text
    const mod = analyze(js, parser, file)
    for (const imp of mod.imports.filter((x) => x.relative)) {
      imp.abs = resolve(dirname(abs), imp.source)
      visit(imp.abs, [...chain, file])
    }
    state.set(abs, 'done')
    mod.abs = abs
    order.push(mod)
  }
  visit(join(srcDir, target.entry), [])
  return order
}

/** One file from the target's modules, as its runtime runs it; throws on what the runtime would refuse. */
export function merge(target, mods) {
  const entry = mods.at(-1)
  const byAbs = new Map(mods.map((m) => [m.abs, m]))
  const wf = target.runtime === 'workflow'
  // names: one scope for the whole file
  const owner = new Map()
  const bind = (name, where, sig = null) => {
    const had = owner.get(name)
    if (had && !(sig && had.sig === sig)) throw new Error(`\`${name}\` is declared at the top level of both ${had.file} and ${where}: merged modules share one scope, so rename one`)
    if (!had) owner.set(name, { file: where, sig })
  }
  for (const m of mods) {
    for (const { name, node } of m.names) {
      if (wf && WORKFLOW_GLOBALS.includes(name)) throw new Error(`${m.file}:${node.startPosition.row + 1}: \`${name}\` is a global of the Workflow runtime; a workflow never declares it again`)
      bind(name, m.file)
    }
    for (const imp of m.imports) {
      if (imp.relative) {
        const dep = byAbs.get(imp.abs)
        for (const { name } of imp.named) if (!dep.exported.has(name)) throw new Error(`${m.file} imports \`${name}\` from ${dep.file}, which does not export it`)
        continue
      }
      if (wf) throw new Error(`${m.file}: import '${imp.source}' — a Workflow script imports nothing (no module, no filesystem, no Node API)`)
      if (!imp.source.startsWith('node:')) throw new Error(`${m.file}: import '${imp.source}' — a node target imports Node's built-ins only, by their node: name (no runtime dependency)`)
      if (imp.default) bind(imp.default, m.file, `${imp.source}|default`)
      if (imp.namespace) bind(imp.namespace, m.file, `${imp.source}|*`)
      for (const { name, local } of imp.named) bind(local, m.file, `${imp.source}|${name}`)
    }
    for (const d of m.dynamic) {
      const arg = d.childForFieldName('arguments')?.namedChildren[0]
      if (wf) throw new Error(`${m.file}:${d.startPosition.row + 1}: import() — a Workflow script loads no module`)
      if (arg && arg.type === 'string' && specifierOf(arg).startsWith('.')) throw new Error(`${m.file}:${d.startPosition.row + 1}: import('${specifierOf(arg)}') — a relative module is merged by a static import, never loaded at run time`)
    }
    if (m !== entry && m.shebang) throw new Error(`${m.file}: only the entry's first line may be a shebang`)
    if (m !== entry && m.meta) throw new Error(`${m.file}: only the entry exports \`meta\``)
  }
  // One scope also means a module's global can be captured: a name a module uses without declaring or
  // importing it (`process`, `URL`, `setTimeout`) would read another module's top-level binding of
  // that name once merged. tsc cannot see it (each source is a module there), so the build refuses it.
  for (const m of mods) {
    const own = new Set(m.imports.flatMap((imp) => [imp.default, imp.namespace, ...imp.named.map((x) => x.local)]).filter(Boolean))
    for (const name of m.free) {
      if (own.has(name)) continue
      const other = owner.get(name)
      if (other && other.file !== m.file) throw new Error(`${m.file} uses \`${name}\` without declaring or importing it, and ${other.file} binds \`${name}\` at the top level: merged into one scope, ${m.file} would read ${other.file}'s. Rename it in ${other.file}, or import it where it is used`)
    }
  }
  if (wf) {
    if (!entry.meta) throw new Error(`${entry.file}: a workflow's entry exports \`const meta = {…}\`, the Workflow tool's literal`)
    if (entry.meta.kind !== 'const' || !entry.meta.pure) throw new Error(`${entry.file}: \`meta\` must be a const pure literal (no variable, call, spread or template interpolation), as the Workflow tool reads it`)
    if (!entry.mainExported) throw new Error(`${entry.file}: a workflow's entry exports \`function main(input)\`; the build ends the file with \`return main(args)\``)
    if (entry.shebang) throw new Error(`${entry.file}: a Workflow script has no shebang`)
  }
  // node built-ins: each binding imported once, where it first appears
  const imported = new Set()
  const bodies = mods.map((m) => {
    const cuts = [...m.cuts.filter((c) => !c.unexport || m !== entry || wf)]
    if (m !== entry || wf) cuts.push(...m.clauses)
    if (m === entry && m.meta) {
      // the meta statement moves to the top: drop its own `export` cut, cut it whole
      const i = cuts.findIndex((c) => c.unexport && c.s === m.meta.s)
      if (i >= 0) cuts.splice(i, 1)
      cuts.push({ s: m.meta.s, e: m.meta.e, line: true })
    }
    // A built-in import stays as written where its bindings first appear, goes where they all came
    // before, and is rewritten with the new ones only when it brings some of each.
    const fresh = (key) => !imported.has(key) && !!imported.add(key)
    for (const imp of m.imports.filter((x) => !x.relative)) {
      const c = cuts.find((x) => x.s === imp.node.startIndex)
      const keepAsWritten = () => cuts.splice(cuts.indexOf(c), 1)
      const bindings = [
        ...(imp.default ? [{ key: `${imp.source}|default|${imp.default}`, text: imp.default, named: false }] : []),
        ...(imp.namespace ? [{ key: `${imp.source}|*|${imp.namespace}`, text: `* as ${imp.namespace}`, named: false }] : []),
        ...imp.named.map((x) => ({ key: `${imp.source}|${x.name}|${x.local}`, text: x.name === x.local ? x.name : `${x.name} as ${x.local}`, named: true })),
      ]
      if (!bindings.length) { if (fresh(`${imp.source}|side-effect`)) keepAsWritten(); continue }
      const kept = bindings.filter((b) => fresh(b.key))
      if (kept.length === bindings.length) { keepAsWritten(); continue }
      if (!kept.length) continue
      const named = kept.filter((b) => b.named).map((b) => b.text)
      const parts = [...kept.filter((b) => !b.named).map((b) => b.text), ...(named.length ? [`{ ${named.join(', ')} }`] : [])]
      c.line = false
      c.text = `import ${parts.join(', ')} from '${imp.source}'`
    }
    // a module's first statement now follows the one before it in the file: a seam too
    return guardStart(cut(m.js, cuts).replace(/^\n+/, '').replace(/\s+$/, ''))
  })
  const files = mods.map((m) => m.file)
  const banner = (m) => (mods.length > 1 ? `// ── ${m.file}\n` : '')
  const head = wf ? [`${entry.meta.text.replace(/;$/, '')}`, noticeOf(target, files)] : [...(entry.shebang ? [entry.shebang] : []), noticeOf(target, files)]
  const body = mods.map((m, i) => `${banner(m)}${bodies[i]}`).filter((b) => b.trim())
  return { files, text: [head.join('\n'), ...body, ...(wf ? ['return main(args)'] : [])].join('\n\n') + '\n' }
}

/**
 * What the Workflow runtime throws on (they would break resume): Date.now(), Math.random(), an argless
 * new Date, written directly, through globalThis, by subscript (`Date['now']`) or by destructuring
 * (`const { now } = Date`). A lint, not a proof: an alias (`const D = Date; D.now()`) gets past it.
 */
export function workflowLint(text, parser) {
  const tree = parser.parse(text)
  const found = []
  // Date or Math, by name or through globalThis (window, self, global)
  const is = (o, name) => !!o && ((o.type === 'identifier' && o.text === name) || (o.type === 'member_expression' && ['globalThis', 'window', 'self', 'global'].includes(o.childForFieldName('object')?.text) && o.childForFieldName('property')?.text === name))
  const banned = (o, key) => (is(o, 'Date') && key === 'now') || (is(o, 'Math') && key === 'random')
  const keyOf = (k) => (k?.type === 'string' ? k.text.slice(1, -1) : k?.type === 'template_string' && !k.namedChildren.length ? k.text.slice(1, -1) : null)
  const walk = (n) => {
    if (n.type === 'member_expression' && banned(n.childForFieldName('object'), n.childForFieldName('property')?.text)) found.push(`line ${n.startPosition.row + 1}: ${n.text}`)
    if (n.type === 'subscript_expression' && banned(n.childForFieldName('object'), keyOf(n.childForFieldName('index')))) found.push(`line ${n.startPosition.row + 1}: ${n.text}`)
    if (n.type === 'variable_declarator' && n.childForFieldName('name')?.type === 'object_pattern') {
      const v = n.childForFieldName('value')
      for (const p of n.childForFieldName('name').namedChildren) {
        const key = p.type === 'shorthand_property_identifier_pattern' ? p.text : p.type === 'pair_pattern' ? (keyOf(p.childForFieldName('key')) ?? p.childForFieldName('key')?.text) : p.type === 'object_assignment_pattern' ? p.childForFieldName('left')?.text : null
        if (banned(v, key)) found.push(`line ${n.startPosition.row + 1}: ${n.text}`)
      }
    }
    if (n.type === 'new_expression' && is(n.childForFieldName('constructor'), 'Date')) {
      const a = n.childForFieldName('arguments')
      if (!a || a.namedChildren.filter((c) => c.type !== 'comment').length === 0) found.push(`line ${n.startPosition.row + 1}: ${n.text}`)
    }
    for (const c of n.namedChildren) walk(c)
  }
  walk(tree.rootNode)
  return found
}

/** One target's file, built and verified (the file is not written): { text, files, bytes }. */
export function buildTarget(target, parser, { root = ROOT } = {}) {
  const mods = collect(target, parser, { root })
  const { files, text: merged } = merge(target, mods)
  const body = merged.replace(/\n*$/, '')
  const text = body + stampOf(sourcesHash(target, files, (f) => readFileSync(join(root, f))), body, files)
  const bytes = Buffer.byteLength(text)
  if (bytes >= capOf(target)) throw new Error(`${target.out} would be ${bytes} bytes, over its cap of ${capOf(target)}${target.runtime === 'workflow' ? ` (the Workflow tool's limit${target.comments === 'keep' ? ': set "comments": "strip" on its target' : ': the code itself must shrink'})` : ''}`)
  if (target.runtime === 'workflow') {
    const err = workflowCompiles(text)
    if (err) throw new Error(`${target.out} does not compile as a Workflow script: ${err}`)
    const lint = workflowLint(text, parser)
    if (lint.length) throw new Error(`${target.out}: the Workflow runtime throws on these (they would break resume; pass a time in args): ${lint.join('; ')}`)
  } else {
    const dir = mkdtempSync(join(tmpdir(), 'grimoire-build-'))
    try {
      writeFileSync(join(dir, 'check.mjs'), text)
      const err = nodeChecks(join(dir, 'check.mjs'))
      if (err) throw new Error(`${target.out} does not parse as a Node ES module: ${err}`)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  return { text, files, bytes }
}

/** Every target built and written, with its mode. */
export async function buildAll({ root = ROOT, log = console.log } = {}) {
  const { targets, problems } = loadTargets({ root })
  if (problems.length) throw new Error(problems.join('\n'))
  if (!targets.length) { log('no target in src/targets.json'); return [] }
  const parser = await loadParser()
  if (!parser) throw new Error('no parser: run `npm ci --prefix tools/graph` (or set GRIMOIRE_TREE_SITTER_DIR)')
  const built = []
  for (const t of targets) {
    const b = buildTarget(t, parser, { root })
    const file = join(root, t.out)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, b.text)
    chmodSync(file, t.executable ? 0o755 : 0o644)
    const cap = capOf(t)
    log(`✓ ${t.out}: ${b.files.length} module(s) → ${b.bytes} bytes${Number.isFinite(cap) ? ` (cap ${cap})` : ''}, ${t.runtime}, comments ${t.comments === 'keep' ? 'kept' : 'stripped'}`)
    built.push({ target: t, ...b })
  }
  return built
}

// ─────────────────────────── types ───────────────────────────

/** The TypeScript compiler: this checkout's node_modules, else GRIMOIRE_TYPESCRIPT_DIR (a node_modules that holds typescript). */
export function tscPath({ root = ROOT } = {}) {
  for (const d of [join(root, 'node_modules'), process.env.GRIMOIRE_TYPESCRIPT_DIR].filter(Boolean)) {
    const p = join(d, 'typescript', 'bin', 'tsc')
    if (existsSync(p)) return p
  }
  return null
}
/** The projects to check: every src/<dir>/tsconfig.json (one per runtime: their globals differ). */
export const projects = ({ root = ROOT } = {}) => (existsSync(join(root, 'src')) ? readdirSync(join(root, 'src')).filter((d) => existsSync(join(root, 'src', d, 'tsconfig.json'))).sort().map((d) => `src/${d}/tsconfig.json`) : [])

export function typecheck({ root = ROOT, log = console.log } = {}) {
  const tsc = tscPath({ root })
  if (!tsc) throw new Error('TypeScript is not installed here: run `npm ci`')
  let failed = 0
  for (const p of projects({ root })) {
    const r = spawnSync(process.execPath, [tsc, '-p', p, '--pretty', 'false'], { cwd: root, encoding: 'utf8' })
    if (r.status === 0) log(`✓ ${p}: no type error`)
    else { failed++; log(`✗ ${p}:\n${(r.stdout + r.stderr).trim()}`) }
  }
  return failed
}

// ─────────────────────────── CLI ───────────────────────────

const self = (() => { try { return realpathSync(fileURLToPath(import.meta.url)) } catch { return '' } })()
if (process.argv[1] && (() => { try { return realpathSync(process.argv[1]) === self } catch { return false } })()) {
  const argv = process.argv.slice(2)
  try {
    if (argv.includes('--check')) {
      const problems = checkAll()
      if (problems.length) { for (const p of problems) console.error(`✗ ${p}`); process.exit(1) }
      const n = loadTargets().targets.length
      console.log(`✓ ${n} built file(s): each its current sources' build, keeping its runtime's contract`)
    } else if (argv.includes('--typecheck')) {
      if (typecheck()) process.exit(1)
    } else {
      await buildAll()
    }
  } catch (e) { console.error(`✗ ${e.message}`); process.exit(1) }
}
