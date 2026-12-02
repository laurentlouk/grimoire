// grimoire · tests for scripts/features.mjs: the feature map a runtime verifier works from.
//   Run:  node scripts/features.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validate, touched, checkPaths, globRe, readMap } from './features.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }
const CLI = new URL('./features.mjs', import.meta.url).pathname
const GITENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }

const MAP = {
  schema: 1, app: 'tallyx',
  run: { setup: 'npm ci', start: null, url: null },
  features: [
    { id: 'summary', name: 'Monthly summary', how: 'tallyx summary <file> --month YYYY-MM', paths: ['src/summary.js', 'bin'], try: ['a month with no rows'] },
    { id: 'export', name: 'CSV export', how: 'tallyx export <file>', paths: ['src/export/**/*.js'], try: ['an amount past 2^53'] },
  ],
}

// 1. the map's shape
eq(validate(MAP), { errors: [], warnings: [] }, 'a full map validates with no warning')
eq(validate({ schema: 2, features: [{ id: 'A b', paths: 'src' }, { id: 'x', name: 'X', how: 'x', paths: ['a'] }, { id: 'x', name: 'Y', how: 'y', paths: ['b'], try: 'z' }] }).errors, [
  'schema: must be 1',
  'app: required',
  'features[0] (A b): id must match /^[a-z0-9][a-z0-9._-]{0,63}$/',
  "features[0] (A b): name required, in the user's words",
  'features[0] (A b): how required: the command, URL or screen a user reaches it by',
  'features[0] (A b): paths must list the globs of the code that serves it',
  'features[2] (x): duplicate id',
  'features[2] (x): try must be a list of cases',
], 'every problem named where it is')
eq(validate({ schema: 1, app: 'a', features: [{ id: 'x', name: 'X', how: 'x', paths: ['a'] }] }).warnings, ['features[0] (x): no try cases: name the edges worth running (empty input, the largest value, a hostile one)'], 'no try cases: a warning, not an error')
eq(validate([]).errors, ['the map is not a JSON object'], 'not an object')

// 2. globs and touched features
eq([globRe('src/export/**/*.js').test('src/export/a/b.js'), globRe('src/export/**/*.js').test('src/export/b.js'), globRe('bin').test('bin/tallyx'), globRe('src/summary.js').test('src/summary.json')], [true, true, true, false], 'a folder covers what is under it; ** crosses folders; a file name is not a prefix')
eq(touched(MAP, ['src/summary.js', 'README.md', 'test/summary.test.js']), [{ id: 'summary', name: 'Monthly summary', how: 'tallyx summary <file> --month YYYY-MM', try: ['a month with no rows'], files: ['src/summary.js'] }], 'only the features whose code changed, with the files')
eq(touched(MAP, ['docs/x.md']), [], 'a change to no feature\'s code touches none')
eq(checkPaths(MAP, ['src/summary.js', 'bin/tallyx']), ['export: paths "src/export/**/*.js" matches no tracked file'], 'a glob that matches nothing tracked is an error')

// 3. the CLI against a real repository: the map read at a ref, the diff base...ref
const R = mkdtempSync(join(tmpdir(), 'grimoire-features-'))
const git = (...a) => { const r = spawnSync('git', ['-C', R, ...a], { encoding: 'utf8', env: GITENV }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
const put = (p, s) => { mkdirSync(join(R, p, '..'), { recursive: true }); writeFileSync(join(R, p), s) }
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a, '--repo', R], { encoding: 'utf8', env: GITENV })
try {
  git('init', '-q', '-b', 'main')
  put('src/summary.js', 'x\n'); put('bin/tallyx', 'x\n'); put('README.md', '# t\n')
  git('add', '-A'); git('commit', '-q', '-m', 'base')
  const none = cli('touched', '--base', 'main', '--ref', 'main')
  eq([none.status, /^no feature map \(docs\/features\.json is not in main\)/.test(none.stdout)], [0, true], 'no map: it says so, and how to go on, exit 0')
  put('docs/features.json', JSON.stringify(MAP))
  put('src/export/csv.js', 'x\n')
  git('switch', '-q', '-c', 'feat'); git('add', '-A'); git('commit', '-q', '-m', 'export')
  put('src/summary.js', 'y\n'); git('commit', '-q', '-am', 'summary')
  const t = cli('touched', '--base', 'main', '--ref', 'feat')
  eq(t.stdout.trim().split('\n'), [
    'app tallyx: 3 file(s) changed, 2 of 2 feature(s) touched',
    '  setup: npm ci',
    '- summary · Monthly summary: tallyx summary <file> --month YYYY-MM',
    '    try: a month with no rows',
    '    via src/summary.js',
    '- export · CSV export: tallyx export <file>',
    '    try: an amount past 2^53',
    '    via src/export/csv.js',
  ], 'touched: the features the branch changed, read from the map at the branch, each with how, try and the files')
  const j = JSON.parse(cli('touched', '--base', 'main', '--ref', 'feat', '--json').stdout)
  eq([j.map, j.touched.map((f) => f.id), j.changed], ['docs/features.json', ['summary', 'export'], 3], '--json: the same, as data')
  const ck = cli('check', '--ref', 'feat')
  eq([ck.status, ck.stdout.split('\n')[0]], [0, 'docs/features.json: passes, 0 warning(s), 2 feature(s)'], 'check at the ref: every glob matches a tracked file')
  put('docs/features.json', JSON.stringify({ ...MAP, features: [...MAP.features, { id: 'gone', name: 'Gone', how: 'x', paths: ['src/gone.js'], try: ['a'] }] }))
  const bad = cli('check')
  eq([bad.status, bad.stdout.trim().split('\n').slice(1)], [1, ['  error: gone: paths "src/gone.js" matches no tracked file']], 'check on the working tree: a feature whose code is gone fails, exit 1')
  const opt = cli('touched', '--base', '--output=/tmp/x', '--ref', 'feat')
  eq([opt.status, opt.stderr.trim()], [2, 'features touched: a ref never starts with -'], 'a ref that git would read as an option is refused')
  eq(readMap(R, 'main').missing, 'docs/features.json is not in main', 'readMap names what is missing')
} finally {
  rmSync(R, { recursive: true, force: true })
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
