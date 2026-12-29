// grimoire · what the two test files of scripts/conduct.mjs share: a project with a forge of its own, whose
// gh answers what a test last told it, and the short way to build a task in it.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let PASS = 0, FAIL = 0
delete process.env.GRIMOIRE_HEAVY // a suite may itself run in a heavy turn
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)
const has = (s, part, m) => ok(String(s).includes(part), `${m}${String(s).includes(part) ? '' : ` (got ${JSON.stringify(s)})`}`)

const CLI = new URL('./conduct.mjs', import.meta.url).pathname
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-conduct-')))
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }))

/** The machine's turns of these tests, never the real ones, and a machine that is always the same. */
const HEAVY = join(TMP, 'turns')
const MACHINE = JSON.stringify({ cores: 10, idle: 0.8, load: 3, ramFree: 40, ramTotal: 64, diskFree: 200 })

const CONFIG = { baseBranch: 'origin/main', repos: [
  { name: 'api', path: 'repositories/api', remote: 'git@github.com:acme/api.git', agent: 'api-engineer', branchModel: 'project', strictPaths: [' src/ledger/** '] },
  { name: 'web', path: 'repositories/web', remote: 'https://github.com/acme/web', agent: 'web-engineer' },
] }
const TASKS = [
  { id: 'SHOP-1', title: 'Orders table', repo: 'api', slice: 1, files: ['src/orders/table.ts'] },
  { id: 'SHOP-2', title: 'Export route', repo: 'api', slice: 2, files: ['src/export/route.ts'], blockedBy: ['SHOP-1'] },
  { id: 'SHOP-3', title: 'Export button', repo: 'web', slice: 2, files: ['app/export.tsx'], blockedBy: ['SHOP-2'] },
]
let n = 0
/** A project with its own forge: gh answers what `pr` was last told of a URL. */
function shop(tasks = TASKS, config = CONFIG, own = {}) {
  const root = join(TMP, `p${n++}`)
  mkdirSync(root)
  writeFileSync(join(root, 'grimoire.config.json'), JSON.stringify(config))
  writeFileSync(join(root, 'tasks.json'), JSON.stringify(tasks))
  const gh = join(root, 'gh')
  writeFileSync(gh, `#!/bin/sh\nif [ "$1" = api ]; then n=\${5%/files*}; cat "${root}/files-\${n##*/}"; else f="${root}/pr-$(basename "$3").json"; cat "$f"; if [ -f "$f.next" ]; then mv "$f.next" "$f"; fi; fi\n`)
  chmodSync(gh, 0o755)
  const run = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args, '--root', root], { encoding: 'utf8', cwd: root, env: { ...process.env, GRIMOIRE_HEAVY_DIR: HEAVY, GRIMOIRE_MACHINE: MACHINE, GRIMOIRE_DEVICES: '[]', GRIMOIRE_GH: gh, CLAUDE_PROJECT_DIR: root, ...own } }); return { code: r.status, out: r.stdout, err: r.stderr } }
  const init = (...extra) => run('init', '--project', 'SHOP export', '--key', 'shop', '--tasks', join(root, 'tasks.json'), '--run', 'r1', '--unchecked', ...extra)
  const next = () => JSON.parse(run('next', '--json').out)
  const state = () => JSON.parse(readFileSync(join(root, '.grimoire/runs/r1/conduct.json'), 'utf8'))
  /** What the forge says of pull request `num`, for `task`: open, at its head, where it should be, until told otherwise. */
  const pr = (num, task, over = {}) => {
    const t = task && state().tasks[task], at = t && state().targets[t.repo]
    const { files = [{ path: t?.files[0] ?? 'src/x.ts' }], ...rest } = over
    writeFileSync(join(root, `pr-${num}.json`), JSON.stringify({ state: 'OPEN', isDraft: false, headRefOid: head(num), headRefName: t?.final ? at.branch : `issue/${num}`, baseRefName: t ? (t.final ? at.base : at.branch) : 'main', mergeCommit: null, changedFiles: files.length, ...rest }))
    writeFileSync(join(root, `files-${num}`), files.map((f) => `${f.path}\t${f.from ?? ''}\n`).join(''))
  }
  const merged = (num, task, over = {}) => pr(num, task, { state: 'MERGED', mergeCommit: { oid: 'f'.repeat(40) }, ...over })
  const send = (task, raw) => { const f = join(root, `report-${task.replace(':', '-')}.json`); writeFileSync(f, JSON.stringify(raw)); return run('report', task, '--file', f) }
  const full = (task, num, over = {}) => { const t = state().tasks[task]; return { ...REPORT(task, num, t), ...over } }
  const report = (task, num, over = {}, forge = {}) => { pr(num, task, forge); return send(task, full(task, num, over)) }
  const begin = (task, w = 'w', ...more) => run('start', task, '--worker', w, ...(state().workers[w] || more.length ? more : ['--id', `local_${w}`]))
  /** From start to landed, in the conversation `w`. */
  const build = (task, num, w = `w${num}`) => { const all = [begin(task, w), report(task, num)]; merged(num, task); all.push(run('land', task)); return all.find((x) => x.code) ?? all[2] }
  return { root, run, init, next, state, pr, merged, send, full, report, begin, build }
}
const head = (num) => String(num).padStart(40, 'a')
const REPORT = (task, num, t = { repo: 'api', policy: 'strict' }) => ({ task, status: 'DONE', summary: `Built ${task}`, pr: `https://github.com/acme/${t.repo}/pull/${num}`, head: head(num), branch: t.final ? `project/shop` : `issue/${num}`, checks: [{ command: 'npm test', exit: 0 }], review: { verdict: 'PASS', policy: t.policy, by: 'reviewer', open: [] } })
const ids = (l) => l.map((x) => x.task)
/** The last line, and the exit code. */
const finish = () => { console.log(`\n${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0) }

export { ok, eq, has, CLI, TMP, HEAVY, MACHINE, CONFIG, TASKS, shop, head, REPORT, ids, finish }
