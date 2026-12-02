#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  build-engine — the engine as the Workflow tool runs it, from its commented source
// ════════════════════════════════════════════════════════════════════════════
//
//  node scripts/build-engine.mjs           → (re)writes workflows/dist/orchestrate-loop.js, and each of
//                                            the engine's stages (workflows/stages/*.js) beside it
//  node scripts/build-engine.mjs --check   → exit 1 when one of them is stale, too large, or does not
//                                            compile, or a built stage has no source (no dependency:
//                                            what the drift check runs)
//
//  The Workflow tool refuses a script over 524,288 bytes, by path or inline. The source,
//  workflows/orchestrate-loop.js, crossed that at 0.23.0 (its comments are a third of it), so every
//  launch since then was refused. The build removes the comments and nothing else: tree-sitter (the
//  code graph's parser runtime, `npm ci --prefix tools/graph`) finds them, and the build proves the
//  token stream unchanged before it writes. Its last line stamps the source's hash, so a stale build
//  is caught without a parser. Edit the source, then rerun this script; never edit the build.
//
//  A STAGE is a script the engine runs through the runtime's workflow({scriptPath}) (0.51.0: the
//  reconcile script, ~11 KB the engine no longer carries). A JavaScript one (workflows/stages/*.js) is
//  built the same way, with its own stamp, into workflows/dist/ beside the engine, where the engine
//  looks for it. A TypeScript one (src/, listed in src/targets.json: the reconcile stage since 0.59.0)
//  is built into the same place by scripts/build-ts.mjs, which checks it; this build leaves it alone.
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SRC = join(ROOT, 'workflows', 'orchestrate-loop.js')
export const DIST = join(ROOT, 'workflows', 'dist', 'orchestrate-loop.js')
export const CAP = 524288 // the Workflow tool's script limit, in bytes (each stage has its own)
export const STAGES_SRC = join(ROOT, 'workflows', 'stages')
export const DIST_DIR = dirname(DIST)
/** The engine's stages: each source in workflows/stages/ and its build in workflows/dist/. */
export const stages = () =>
  (existsSync(STAGES_SRC) ? readdirSync(STAGES_SRC) : []).filter((f) => f.endsWith('.js') && f !== 'orchestrate-loop.js').sort().map((f) => ({ name: f, src: join(STAGES_SRC, f), dist: join(DIST_DIR, f) }))
const STAMP = /\n\/\/ grimoire engine build · source sha256 ([0-9a-f]{64}) · do not edit: scripts\/build-engine\.mjs\n$/

export const sourceHash = (src) => createHash('sha256').update(src).digest('hex')
const stampOf = (hash) => `\n// grimoire engine build · source sha256 ${hash} · do not edit: scripts/build-engine.mjs\n`

// The parser: tools/graph's runtime in this checkout, else in the main checkout (a linked worktree
// shares the main checkout's installed one), else GRIMOIRE_TREE_SITTER_DIR.
function parserDirs() {
  const dirs = [process.env.GRIMOIRE_TREE_SITTER_DIR, join(ROOT, 'tools', 'graph', 'node_modules')]
  const common = spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' })
  if (common.status === 0) dirs.push(join(dirname(common.stdout.trim()), 'tools', 'graph', 'node_modules'))
  return dirs.filter((d) => d && existsSync(join(d, 'web-tree-sitter')) && existsSync(join(d, 'tree-sitter-wasms', 'out', 'tree-sitter-javascript.wasm')))
}
export async function loadParser() {
  const dir = parserDirs()[0]
  if (!dir) return null
  const { Parser, Language } = await import(pathToFileURL(join(dir, 'web-tree-sitter', 'tree-sitter.js')).href)
  await Parser.init()
  const parser = new Parser()
  parser.setLanguage(await Language.load(join(dir, 'tree-sitter-wasms', 'out', 'tree-sitter-javascript.wasm')))
  return parser
}

const leaves = (tree) => {
  const out = []
  const walk = (n) => {
    if (n.type === 'comment') return
    if (n.childCount === 0) out.push(`${n.type}\u0000${n.text}`)
    else for (const c of n.children) walk(c)
  }
  walk(tree.rootNode)
  return out
}

/** The source without its comments. A comment alone on its line takes its indentation and line
 * break with it; one ending a line takes the blanks before it; one between two tokens becomes one
 * space, so they never join. Throws unless the
 * result parses and holds exactly the source's tokens, in order, with the same text. */
export function strip(parser, src) {
  const tree = parser.parse(src)
  if (tree.rootNode.hasError) throw new Error('the source does not parse')
  const cuts = []
  const walk = (n) => { if (n.type === 'comment') cuts.push([n.startIndex, n.endIndex]); else for (const c of n.children) walk(c) }
  walk(tree.rootNode)
  // web-tree-sitter's indices on a JS string are UTF-16 offsets: slice the string itself
  const ws = (c) => c === ' ' || c === '\t'
  const parts = []
  let at = 0
  for (const [s, e] of cuts) {
    let ls = s
    while (ls > 0 && ws(src[ls - 1])) ls--
    let le = e
    while (le < src.length && ws(src[le])) le++
    const eol = le >= src.length || src[le] === '\n'
    const own = (ls === 0 || src[ls - 1] === '\n') && eol
    if (own) { parts.push(src.slice(at, ls)); at = le < src.length ? le + 1 : le } // the whole line
    else if (eol) { parts.push(src.slice(at, ls)); at = le } // the comment ending a line, and the blanks before it
    else { parts.push(src.slice(at, s), ' '); at = e } // between two tokens: one space, so they never join
  }
  parts.push(src.slice(at))
  const out = parts.join('').replace(/^\n+/, '')
  const back = parser.parse(out)
  if (back.rootNode.hasError) throw new Error('the stripped engine does not parse')
  const a = leaves(tree), b = leaves(back)
  const i = a.findIndex((t, k) => t !== b[k])
  if (a.length !== b.length || i >= 0) throw new Error(`the stripped engine's tokens differ from the source's (first at token ${i >= 0 ? i : Math.min(a.length, b.length)})`)
  return { text: out, comments: cuts.length, tokens: a.length }
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
/** Compiles the engine as the Workflow tool runs it (an async function body), without running it. */
export function compiles(text) {
  try {
    new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', text.replace(/^export const meta/m, 'const meta'))
    return null
  } catch (e) { return e.message }
}

/** Dependency-free: is the build on disk the current source's, under the cap, compiling? */
export function checkDist({ src = readFileSync(SRC, 'utf8'), dist = existsSync(DIST) ? readFileSync(DIST, 'utf8') : null, name = 'workflows/dist/orchestrate-loop.js' } = {}) {
  if (dist == null) return [`${name} is missing: run node scripts/build-engine.mjs`]
  const problems = []
  const m = STAMP.exec(dist)
  if (!m) problems.push(`${name} has no build stamp: run node scripts/build-engine.mjs`)
  else if (m[1] !== sourceHash(src)) problems.push(`${name} is stale (built from another source): run node scripts/build-engine.mjs`)
  const bytes = Buffer.byteLength(dist)
  if (bytes >= CAP) problems.push(`${name} is ${bytes} bytes, over the Workflow tool's ${CAP}`)
  if (!dist.startsWith('export const meta')) problems.push(`${name} does not begin with \`export const meta\`, as the Workflow tool requires`)
  const err = compiles(dist)
  if (err) problems.push(`${name} does not compile: ${err}`)
  return problems
}
/** The workflows/dist/ files scripts/build-ts.mjs builds from TypeScript (src/targets.json): not this build's to check. */
function tsBuilt() {
  try {
    const { targets } = JSON.parse(readFileSync(join(ROOT, 'src', 'targets.json'), 'utf8'))
    return new Set(targets.map((t) => t && t.out).filter((o) => typeof o === 'string' && o.startsWith('workflows/dist/')).map((o) => o.slice('workflows/dist/'.length)))
  } catch { return new Set() }
}
/** The engine and every stage: each build current, under the cap, compiling; no built stage without its source. */
export function checkBuild() {
  const problems = checkDist()
  const own = new Set([...stages().map((st) => st.name), ...tsBuilt()])
  for (const st of stages()) problems.push(...checkDist({ src: readFileSync(st.src, 'utf8'), dist: existsSync(st.dist) ? readFileSync(st.dist, 'utf8') : null, name: `workflows/dist/${st.name}` }))
  for (const f of existsSync(DIST_DIR) ? readdirSync(DIST_DIR) : []) if (f.endsWith('.js') && f !== 'orchestrate-loop.js' && !own.has(f)) problems.push(`workflows/dist/${f} has no source in workflows/stages/ or src/targets.json: remove it, or restore its source`)
  return problems
}

/** The build's text for a source, or throws (no parser, a token differs, over the cap). */
export async function buildText(src = readFileSync(SRC, 'utf8')) {
  const parser = await loadParser()
  if (!parser) throw new Error('no parser: run `npm ci --prefix tools/graph` (or set GRIMOIRE_TREE_SITTER_DIR)')
  const { text, comments, tokens } = strip(parser, src)
  const out = `${text.replace(/\n*$/, '')}${stampOf(sourceHash(src))}`
  const bytes = Buffer.byteLength(out)
  if (bytes >= CAP) throw new Error(`the build is ${bytes} bytes, over the Workflow tool's ${CAP}: the engine's code itself must shrink`)
  const err = compiles(out)
  if (err) throw new Error(`the build does not compile: ${err}`)
  return { text: out, comments, tokens, bytes, srcBytes: Buffer.byteLength(src) }
}

const self = (() => { try { return realpathSync(fileURLToPath(import.meta.url)) } catch { return '' } })()
if (process.argv[1] && (() => { try { return realpathSync(process.argv[1]) === self } catch { return false } })()) {
  if (process.argv.includes('--check')) {
    const problems = checkBuild()
    if (problems.length) { for (const p of problems) console.error(`✗ ${p}`); process.exit(1) }
    console.log(`✓ workflows/dist/orchestrate-loop.js${stages().length ? ` and its ${stages().length} stage(s)` : ''}: the current sources' builds, under the cap, compiling`)
  } else {
    try {
      mkdirSync(dirname(DIST), { recursive: true })
      for (const [name, srcPath, distPath] of [['orchestrate-loop.js', SRC, DIST], ...stages().map((st) => [st.name, st.src, st.dist])]) {
        const b = await buildText(readFileSync(srcPath, 'utf8'))
        writeFileSync(distPath, b.text)
        console.log(`✓ workflows/dist/${name}: ${b.srcBytes} → ${b.bytes} bytes (cap ${CAP}), ${b.comments} comments removed, ${b.tokens} tokens identical`)
      }
    } catch (e) { console.error(`✗ ${e.message}`); process.exit(1) }
  }
}
