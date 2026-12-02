// grimoire · tests for scripts/build-ts.mjs: the TypeScript in src/, built into the files the runtimes run.
//   Run:  node scripts/build-ts.test.mjs
// What this locks down:
//   • the committed builds are current and keep their runtime's contract (no dependency needed)
//   • the check catches a stale, hand-edited, oversized, wrongly-moded or orphaned file, and a bad target
//   • with the parser (npm ci --prefix tools/graph) and Node's stripper (Node 22.13+): a fresh build equals
//     each committed file byte for byte; types erase into readable code proven token-identical to the
//     stripper's; modules merge into one scope or the build says why not; a Workflow script runs, and
//     what its runtime throws on is refused
// Fixtures live in temp directories; nothing here writes to this repository.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, cpSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import * as nodeModule from 'node:module'
import { ROOT, loadTargets, checkAll, checkTarget, buildTarget, erase, workflowCompiles, WORKFLOW_GLOBALS } from './build-ts.mjs'
import { loadParser } from './build-engine.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const section = (s) => console.log(`\n── ${s}`)
const T = realpathSync(mkdtempSync(join(tmpdir(), 'grim-ts-')))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))
let n = 0
/** A fresh root holding `files` ({ path: text }); returns its path. */
function fixture(files) {
  const root = join(T, `r${++n}`)
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
  return root
}
const targets = (list) => JSON.stringify({ targets: list })

section('1 · the committed builds')
{
  const { targets: list, problems } = loadTargets()
  ok(problems.length === 0 && list.length >= 2, `src/targets.json reads clean (${list.length} targets: ${list.map((t) => t.out).join(', ')})`)
  const all = checkAll()
  ok(all.length === 0, `every built file is its sources' current build and keeps its runtime's contract${all.length ? ` — ${all.join(' · ')}` : ''}`)
}

section('2 · the check, on a copy of the repository\'s targets')
{
  // the committed sources and builds, copied: each case breaks one thing
  const copy = () => {
    const root = join(T, `c${++n}`)
    for (const p of ['src', '.gitattributes', ...loadTargets().targets.map((t) => t.out)]) cpSync(join(ROOT, p), join(root, p), { recursive: true })
    return root
  }
  const wf = loadTargets().targets.find((t) => t.runtime === 'workflow')
  const node = loadTargets().targets.find((t) => t.runtime === 'node')
  let root = copy()
  ok(checkAll({ root }).length === 0, 'the copy checks clean')
  writeFileSync(join(root, 'src', wf.entry), readFileSync(join(root, 'src', wf.entry), 'utf8') + '\n// edited\n')
  ok(checkTarget(wf, { root }).some((p) => p.includes('is stale')), 'a source edited after the build: stale, by the file\'s name')
  root = copy()
  writeFileSync(join(root, node.out), readFileSync(join(root, node.out), 'utf8').replace(/\n\/\/ grimoire build ·[^\n]*\n$/, '\n'))
  ok(checkTarget(node, { root }).some((p) => p.includes('no build stamp')), 'a built file edited by hand (its stamp gone): refused')
  for (const [t, edit] of [[wf, (x) => x.replace('\nreturn main(args)\n', '\nargs.extra = 1\nreturn main(args)\n')], [node, (x) => x.replace('\nexport ', '\nconsole.log(1)\nexport ')]]) {
    root = copy()
    const was = readFileSync(join(root, t.out), 'utf8'), now = edit(was)
    writeFileSync(join(root, t.out), now)
    const problems = checkTarget(t, { root })
    ok(now !== was && problems.length === 1 && problems[0].includes('was edited after it was built'), `a ${t.runtime} file edited by hand, its stamp kept: refused, and only for that${problems.length !== 1 ? ` — ${problems.join(' · ')}` : ''}`)
  }
  root = copy()
  writeFileSync(join(root, wf.out), readFileSync(join(root, wf.out), 'utf8').replace('export const meta', 'const meta'))
  ok(checkTarget(wf, { root }).some((p) => p.includes('does not begin with `export const meta`')), 'a Workflow script that does not begin with its meta: refused')
  root = copy()
  ok(checkTarget({ ...wf, maxBytes: 1000 }, { root }).some((p) => /over its cap of 1000/.test(p)), 'a file over its cap: refused, with the cap')
  root = copy()
  chmodSync(join(root, node.out), 0o755)
  ok(process.platform === 'win32' || checkTarget(node, { root }).some((p) => p.includes('is executable; its target says false')), 'the wrong mode: refused (a node target is 644 unless it says executable)')
  root = copy()
  rmSync(join(root, node.out))
  mkdirSync(join(root, node.out))
  ok(checkAll({ root }).some((p) => p === `${node.out} is not a file: remove what is there, then npm run build`), 'a directory where a built file should be: reported, not a crash')
  root = copy()
  writeFileSync(join(root, '.gitattributes'), '')
  ok(checkTarget(wf, { root }).some((p) => p.includes('linguist-generated')), 'a built file .gitattributes does not mark generated: refused')
  root = copy()
  cpSync(join(root, wf.out), join(root, dirname(wf.out), 'old-stage.js'))
  ok(checkAll({ root }).some((p) => p.includes('old-stage.js carries the build\'s stamp but no target')), 'a stamped file whose target is gone: refused')
  root = copy()
  mkdirSync(join(root, 'lib', 'deep'), { recursive: true })
  cpSync(join(root, node.out), join(root, 'lib', 'deep', 'moved.mjs'))
  ok(checkAll({ root }).some((p) => p.includes('lib/deep/moved.mjs carries the build\'s stamp')), 'a stamped file in a directory no target writes to: refused')
  root = copy()
  rmSync(join(root, 'src', 'targets.json'))
  const orphans = checkAll({ root })
  ok(loadTargets().targets.every((t) => orphans.some((p) => p.startsWith(`${t.out} carries the build's stamp`))), `src/targets.json removed: every built file is reported, none left unchecked${orphans.length ? '' : ' — nothing reported'}`)
  root = copy()
  writeFileSync(join(root, wf.out), readFileSync(join(root, wf.out), 'utf8').replace('return main(args)', 'return main(args) +'))
  ok(checkTarget(wf, { root }).some((p) => p.includes('does not compile as a Workflow script')), 'a Workflow script that does not compile: refused')
  const bad = fixture({ 'src/a.ts': 'export const a = 1\n', 'src/targets.json': targets([{ entry: 'a.ts', out: 'x/a.js', runtime: 'node' }, { entry: 'a.ts', out: 'x/b.mjs', runtime: 'deno' }, { entry: 'a.ts', out: 'x/c.mjs', runtime: 'node', minify: true }, { entry: 'nope.ts', out: 'x/d.mjs', runtime: 'node' }]) })
  const p = loadTargets({ root: bad }).problems.join(' | ')
  ok(/\[0\].*builds a \.mjs file/.test(p) && /\[1\].*runtime must be/.test(p) && /\[2\].*unknown key\(s\) minify/.test(p) && /\[3\].*src\/nope\.ts does not exist/.test(p), 'a bad target is named with what is wrong: a .js node file, an unknown runtime or key, a missing entry')
  ok(workflowCompiles('export const meta = {}\nreturn args') === null && workflowCompiles('import x from "y"') !== null, `workflowCompiles: an async body with the runtime's ${WORKFLOW_GLOBALS.length} globals, never an import`)
}

const parser = await loadParser()
const stripper = typeof nodeModule.stripTypeScriptTypes === 'function'
const can = parser && stripper
const skip = can ? '' : ` — SKIPPED: ${parser ? '' : 'no parser (npm ci --prefix tools/graph)'}${!parser && !stripper ? ', ' : ''}${stripper ? '' : `Node ${process.version} has no stripTypeScriptTypes`}`

section(`3 · a fresh build equals each committed file${skip}`)
if (can) {
  for (const t of loadTargets().targets) {
    const b = buildTarget(t, parser)
    ok(b.text === readFileSync(join(ROOT, t.out), 'utf8'), `${t.out}: byte for byte (${b.files.length} module(s), ${b.bytes} bytes)`)
  }
}

section(`4 · types erase into readable code, proven the stripper's${skip}`)
if (can) {
  const cases = [
    ['annotations, a default, a return type', 'function f(a: string, b: number = 1): void {}\n', 'function f(a, b = 1) {}\n'],
    ['an optional parameter, a generic arrow', 'const g = <T,>(x?: T): T | undefined => x\n', 'const g = (x) => x\n'],
    ['`as`, `satisfies` and `!`', 'const a = (b as any).c!.d satisfies number\n', 'const a = (b).c.d\n'],
    ['a `this` parameter', 'function h(this: Window, a: number) {}\n', 'function h(a) {}\n'],
    ['type arguments on a call', 'foo<string>(1)\n', 'foo(1)\n'],
    ['a type-only import goes with its line', "import type { A } from './a.ts'\nconst x = 1\n", 'const x = 1\n'],
    ['an inline `type` specifier goes', "import { type A, b } from './a.ts'\n", "import { b } from './a.ts'\n"],
    ['a type alias goes with its doc comment and one blank line', 'const a = 1\n\n/** A row. */\ntype R = {\n  x: string\n}\n\nconst b = 2\n', 'const a = 1\n\nconst b = 2\n'],
    ['class members: modifiers, declare, implements', 'class K implements I {\n  private readonly x: number = 1\n  declare y: string\n}\n', 'class K {\n  x = 1\n}\n'],
    ['a type in a template\'s ${…}; the template\'s own text untouched', 'const s = `a  ${x as string}  b:  c`\n', 'const s = `a  ${x}  b:  c`\n'],
    ['comments the source had stay', '// keep\nconst a: number = 1 // and this\n', '// keep\nconst a = 1 // and this\n'],
  ]
  for (const [name, src, want] of cases) {
    let got
    try { got = erase(src, parser, 'case.ts') } catch (e) { got = `THREW ${e.message}` }
    ok(got === want, `${name}${got === want ? '' : ` — got ${JSON.stringify(got)}`}`)
  }
  let why = ''
  try { erase('enum E { A }\n', parser, 'enum.ts') } catch (e) { why = e.message }
  ok(/enum\.ts/.test(why), `syntax that is not erasable (an enum) is refused, naming the file (${why.split('\n')[0].slice(0, 80)})`)
}

section(`5 · modules merge into one scope, or the build says why${skip}`)
if (can) {
  const wfTarget = { entry: 'w/main.ts', out: 'out/w.js', runtime: 'workflow', comments: 'keep', executable: false, maxBytes: null }
  const nodeTarget = { entry: 'n/main.ts', out: 'out/n.mjs', runtime: 'node', comments: 'keep', executable: false, maxBytes: null }
  const META = "export const meta = { name: 'w', description: 'a test' } satisfies WorkflowMeta\n"
  const build = (target, files) => { try { return buildTarget(target, parser, { root: fixture(files) }) } catch (e) { return { error: e.message } } }
  const AF = Object.getPrototypeOf(async function () {}).constructor
  const run = (text, args) => new AF(...WORKFLOW_GLOBALS, text.replace(/^export const meta/, 'const meta'))(null, null, null, () => {}, () => {}, args, null, null)

  const w = build(wfTarget, {
    'src/w/main.ts': `${META}import { twice } from './math.ts'\nimport type { In } from './types.ts'\nexport function main(input: unknown): number {\n  return twice((input as In).n)\n}\n`,
    'src/w/math.ts': "/** Two of it. */\nexport const twice = (n: number): number => n * 2\n",
    'src/w/types.ts': 'export type In = { n: number }\n',
  })
  ok(!w.error && w.text.startsWith("export const meta = { name: 'w', description: 'a test' }\n// Built from src/w/main.ts and 1 more module(s)"), `a Workflow script begins with its meta, then says where it comes from${w.error ? ` — ${w.error}` : ''}`)
  ok(!w.error && w.text.includes('// ── src/w/math.ts\n/** Two of it. */\nconst twice = (n) => n * 2') && !w.text.includes('import') && !/^export (?!const meta)/m.test(w.text), 'modules follow, dependencies first, each under its path: no import, no export but meta, comments kept')
  ok(!w.error && w.files.join(' ') === 'src/w/math.ts src/w/main.ts' && /\nreturn main\(args\)\n\/\/ grimoire build · sha256 [0-9a-f]{64} · body [0-9a-f]{64} · from src\/w\/math\.ts src\/w\/main\.ts · /.test(w.text), 'a type-only import adds no module; the file ends `return main(args)` and its stamp lists its sources')
  ok(!w.error && (await run(w.text, { n: 21 })) === 42, 'it runs as the Workflow tool runs it: main(args) is the result')
  const stripped = build({ ...wfTarget, comments: 'strip' }, { 'src/w/main.ts': `${META}// a comment\nexport function main(): number { return 1 } // another\n` })
  ok(!stripped.error && !stripped.text.includes('a comment') && !stripped.text.includes('another') && stripped.text.includes('// Built from'), `"comments": "strip" removes the sources' comments, never the build's own lines${stripped.error ? ` — ${stripped.error}` : ''}`)

  const refusals = [
    ['a name declared at the top of two modules', wfTarget, { 'src/w/main.ts': `${META}import { a } from './a.ts'\nconst helper = 1\nexport function main() { return a + helper }\n`, 'src/w/a.ts': 'const helper = 2\nexport const a = helper\n' }, /`helper` is declared at the top level of both src\/w\/a\.ts and src\/w\/main\.ts/],
    ['a cycle', wfTarget, { 'src/w/main.ts': `${META}import { a } from './a.ts'\nexport function main() { return a }\n`, 'src/w/a.ts': "import { b } from './b.ts'\nexport const a = b\n", 'src/w/b.ts': "import { a } from './a.ts'\nexport const b = () => a\n" }, /an import cycle: src\/w\/main\.ts → src\/w\/a\.ts → src\/w\/b\.ts → src\/w\/a\.ts/],
    ['an import renamed', wfTarget, { 'src/w/main.ts': `${META}import { a as b } from './a.ts'\nexport function main() { return b }\n`, 'src/w/a.ts': 'export const a = 1\n' }, /`a as b`/],
    ['a default export', wfTarget, { 'src/w/main.ts': `${META}import { a } from './a.ts'\nexport function main() { return a }\n`, 'src/w/a.ts': 'export const a = 1\nexport default a\n' }, /export default/],
    ['a re-export', wfTarget, { 'src/w/main.ts': `${META}export { a } from './a.ts'\nexport function main() { return 1 }\n`, 'src/w/a.ts': 'export const a = 1\n' }, /re-export/],
    ['a name its module does not export', wfTarget, { 'src/w/main.ts': `${META}import { b } from './a.ts'\nexport function main() { return b }\n`, 'src/w/a.ts': 'export const a = 1\nconst b = 2\n' }, /imports `b` from src\/w\/a\.ts, which does not export it/],
    ['a Workflow script importing a Node API', wfTarget, { 'src/w/main.ts': `${META}import { readFileSync } from 'node:fs'\nexport function main() { return readFileSync }\n` }, /a Workflow script imports nothing/],
    ['a Workflow script declaring a runtime global again', wfTarget, { 'src/w/main.ts': `${META}function log(m: string) { return m }\nexport function main() { return log('x') }\n` }, /`log` is a global of the Workflow runtime/],
    ['a meta that is not a pure literal', wfTarget, { 'src/w/main.ts': "const NAME = 'w'\nexport const meta = { name: NAME, description: 'd' }\nexport function main() { return 1 }\n" }, /`meta` must be a const pure literal/],
    ['a workflow without main', wfTarget, { 'src/w/main.ts': `${META}export function run() { return 1 }\n` }, /exports `function main\(input\)`/],
    ['Date.now(), Math.random() and an argless new Date', wfTarget, { 'src/w/main.ts': `${META}export function main() { return [Date.now(), Math.random(), new Date(), new Date(0)] }\n` }, /Date\.now; line \d+: Math\.random; line \d+: new Date\(\)$/],
    ['a node script importing a package', nodeTarget, { 'src/n/main.ts': "import ts from 'typescript'\nexport const v = ts\n" }, /Node's built-ins only, by their node: name/],
    ['a node: built-in by its bare name', nodeTarget, { 'src/n/main.ts': "import { readFileSync } from 'fs'\nexport const r = readFileSync\n" }, /by their node: name/],
    ['a global another module would read as this one\'s top-level name', nodeTarget, { 'src/n/main.ts': "import { flags } from './b.ts'\nexport const args = (): string[] => [...process.argv, ...flags]\n", 'src/n/b.ts': 'const process = { argv: [] as string[] }\nexport const flags: string[] = process.argv\n' }, /src\/n\/main\.ts uses `process` without declaring or importing it, and src\/n\/b\.ts binds `process` at the top level/],
    ['a built-in one module imports, read as a global by another', nodeTarget, { 'src/n/main.ts': "import { wait } from './b.ts'\nexport const later = (f: () => void): unknown => setTimeout(f, 1) && wait\n", 'src/n/b.ts': "import { setTimeout } from 'node:timers/promises'\nexport const wait = setTimeout\n" }, /src\/n\/main\.ts uses `setTimeout` without declaring or importing it, and src\/n\/b\.ts binds `setTimeout`/],
    ['a global used in one function, when another function names a local the same', nodeTarget, { 'src/n/main.ts': "import { flags } from './b.ts'\nconst f = (process: string): string => process\nexport const n = (): number => process.argv.length + f('x').length + flags.length\n", 'src/n/b.ts': 'const process = { argv: [] as string[] }\nexport const flags: string[] = process.argv\n' }, /src\/n\/main\.ts uses `process` without declaring or importing it/],
    ['a global read beside a class static block whose var has its name', nodeTarget, { 'src/n/main.ts': "import { Q } from './b.ts'\nconst URL = 1\nexport const q = new Q().x + URL\n", 'src/n/b.ts': 'export class Q { static { var URL = 1; void URL } x = String(URL) }\n' }, /src\/n\/b\.ts uses `URL` without declaring or importing it, and src\/n\/main\.ts binds `URL`/],
    ['Date.now through globalThis, by subscript, by destructuring', wfTarget, { 'src/w/main.ts': `${META}export function main() { const { now } = Date; return [globalThis.Date.now(), Date['now'](), Math["random"](), new globalThis.Date(), now] }\n` }, /globalThis\.Date\.now.*Date\['now'\].*Math\["random"\].*new globalThis\.Date\(\)/s],
    ['a Workflow script over its cap', { ...wfTarget, maxBytes: 200 }, { 'src/w/main.ts': `${META}export function main() { return 1 }\n` }, /would be \d+ bytes, over its cap of 200 .*"comments": "strip"/],
  ]
  for (const [name, target, files, want] of refusals) {
    const r = build(target, files)
    ok(!!r.error && want.test(r.error), `refused: ${name}${r.error && want.test(r.error) ? '' : ` — got ${r.error ? JSON.stringify(r.error) : 'a build'}`}`)
  }

  // ASI: a statement after a seam that begins with `(` or `[` keeps a `;` before it, guarded or not in the source
  const asi = build(nodeTarget, {
    'src/n/main.ts': "import { c, seen } from './b.ts'\n;(function () { seen.push(typeof c) })()\nimport { d } from './d.ts'\n;[1, 2].forEach((x) => seen.push(x + d))\nexport { seen }\n",
    'src/n/b.ts': "export const seen: unknown[] = []\nexport const b = (x: number): number => x\nexport const c = b\n",
    'src/n/d.ts': 'export const d = 10\n',
  })
  if (asi.error) ok(false, `a statement after a cut import keeps its guard — ${asi.error}`)
  else {
    const mod = await import(join(fixture({ 'n.mjs': asi.text }), 'n.mjs'))
    ok(/\n;\(function \(\) \{/.test(asi.text) && /\n;\[1, 2\]\.forEach/.test(asi.text) && JSON.stringify(mod.seen) === '["function",11,12]', `a \`;(\` or \`;[\` after a cut import keeps its \`;\`, and the module runs as written${JSON.stringify(mod.seen) === '["function",11,12]' ? '' : ` — seen ${JSON.stringify(mod.seen)}`}`)
  }
  const bare = build(nodeTarget, { 'src/n/main.ts': "import { d } from './d.ts'\n[1, 2].forEach((x) => x + d)\n", 'src/n/d.ts': 'export const d = 1\n' })
  ok(!!bare.error && bare.error.includes('needs a `;` before it'), `a \`[\` line right after an import with no \`;\`: refused, saying so${bare.error ? '' : ' — built'}`)
  const asiW = build(wfTarget, { 'src/w/main.ts': `${META};[0].forEach(() => {})\nlet total = 0\n;[1, 2].forEach((x) => { total += x })\nexport function main() { return total }\n` })
  ok(!asiW.error && /\n;\[0\]\.forEach/.test(asiW.text) && (await run(asiW.text, {})) === 3, `a Workflow module's first statement, after the meta, keeps its \`;\`, and the script runs${asiW.error ? ` — ${asiW.error}` : ''}`)
  const shadow = build(nodeTarget, {
    'src/n/main.ts': "import { one } from './b.ts'\nconst g = (later: number): number => later\nfunction h(x: boolean): number { if (x) { var later = 2 } return later + g(1) + one }\nexport const v = h(true)\n",
    'src/n/b.ts': 'export const later = 5\nexport const one = later - 4\n',
  })
  ok(!shadow.error, `a local, a parameter or a var named like another module's top-level name is no capture: built${shadow.error ? ` — ${shadow.error}` : ''}`)

  const nb = build(nodeTarget, {
    'src/n/main.ts': "#!/usr/bin/env node\n// the entry\nimport { join } from 'node:path'\nimport { readFileSync } from 'node:fs'\nimport { helper } from './lib.ts'\nexport const here = (p: string): string => join(helper(p), 'x')\nexport { helper }\nexport const read = readFileSync\n",
    'src/n/lib.ts': "import { join, dirname } from 'node:path'\nexport function helper(p: string): string { return join(dirname(p), 'y') }\n",
  })
  ok(!nb.error && nb.text.startsWith('#!/usr/bin/env node\n// Built from src/n/main.ts and 1 more module(s)'), `a node script keeps its shebang first, then says where it comes from${nb.error ? ` — ${nb.error}` : ''}`)
  ok(!nb.error && nb.text.includes("// ── src/n/lib.ts\nimport { join, dirname } from 'node:path'\nfunction helper(p) {") && !nb.text.includes("import { join } from 'node:path'") && nb.text.includes("import { readFileSync } from 'node:fs'"), 'a built-in imported in two modules is imported once; a dependency\'s exports become plain declarations')
  ok(!nb.error && nb.text.includes('export const here = (p) =>') && nb.text.includes('export { helper }') && nb.text.includes('export const read = readFileSync'), 'the entry\'s exports stay, re-exporting a merged name included')
  if (!nb.error) {
    const dir = fixture({ 'n.mjs': nb.text })
    const mod = await import(join(dir, 'n.mjs'))
    ok(mod.here('/a/b') === '/a/y/x' && typeof mod.read === 'function', 'the merged module imports and runs')
  }
}

console.log(`\n${'═'.repeat(60)}\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
