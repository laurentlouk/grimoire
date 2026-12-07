// Run-durability · the ship lock is a file (workflows/scripts/ship-lock.sh), not text an agent retypes.
//
// The lock's functions (its mutex, take, release, the gate's heartbeat, the ship's unlock) were pasted
// into every ship, seal and gate prompt: the gate retyped about 13 kB of them per repo (its prompt grew
// from about 10 kB to 18 kB), the ship about 7 kB of its 16-kB script, and a mistyped line is a broken
// lock. Like the journal writer, they now ship with the engine as a file that every lock script
// sources after a SHA-256 check; a file missing or altered prints LOCK missing and moves nothing, and the
// engine sends that dispatch again, and every later lock script, with the lock inline.
//   SL-1  the file is the engine's SHIP_LOCK byte for byte; --check fails on a drifted file
//   SL-2  no lock script carries the functions; the gate's prompt and its lock scripts are bounded
//   SL-3  a missing file: the first ship prints LOCK missing and moves nothing; it is sent again inline
//   SL-4  an altered file of the same size (only its cksum differs): the same
//   SL-4b an altered file FORGED to keep the engine's cksum and size: the same (the check is SHA-256)
//   SL-5  the gate finds the file missing: BLOCKED (lock), sent again inline, takes, pushes, releases;
//         gates (and ships) built with the file that answer after another switched the run: the same
//   SL-6  the seal finds the file missing: sent again inline, the marker sealed
//   SL-7  lkin alone, in every shell: its pid is written in the open that created it; a pid write that
//         fails leaves no mutex; another's fresh mutex with no pid yet, which this shell's mkdir said it
//         made (uutils'), is left to the age rule, never removed
// The scripts run for real against a temp git sandbox with a fake gh (the lock windows themselves, in
// both modes and every shell, are run-durability-final's F-6).

import { run, by, happy, later, headOf, API, T, impl, QUIET, PR_URL, RUN_BRANCH, SCRIPTS, sandbox, getScripts, scriptOf, realRepo, receipt, SHELLS, spawnSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, join } from './support/script-harness.mjs'
import { mkdtempSync, cpSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'

let PASS = 0
let FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const section = (t) => console.log(`\n── ${t}`)
const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const FILE = join(SCRIPTS, 'ship-lock.sh')
const read = (f) => { try { return readFileSync(f, 'utf8') } catch (e) { return null } }
const block = (re, p) => ((re.exec(p || '') || [])[1] || '').replace(/^ {2}/gm, '')
const gateTake = (p) => block(/Before you push, take this repo's SHIP LOCK[\s\S]*?```bash\n([\s\S]*?)\n {2}```/, p)
const gateRelease = (p) => block(/Release it once the PR is done[^\n]*\n {2}```bash\n([\s\S]*?)\n {2}```/, p)
const gatePush = (p) => block(/Push the (?:final head|run branch)[\s\S]*?```bash\n([\s\S]*?)\n {2}```/, p)
const FUNCS = ['lkin() {', 'shiplock() {', 'lkrel() {', 'lkbeat() {', 'shipunlock() {']
const carriesLock = (s) => FUNCS.some((f) => s.includes(f))
const bytes = (s) => Buffer.byteLength(s || '')
const missingLog = (logs) => logs.filter((l) => /ship-lock\.sh is missing or differs/.test(l)).length
const TMP = mkdtempSync(join(tmpdir(), 'grim-sl-'))
let n = 0
const fresh = (tag) => { const d = join(TMP, `${tag}-${++n}`); mkdirSync(d, { recursive: true }); return d }
const SHELL = SHELLS[0] || 'sh'
// POSIX cksum over raw bytes (CRC-32, polynomial 0x04C11DB7, the length folded in, complemented): what
// the old check ran. For a fixed length it is affine in the bits, so 32 chosen bits can be solved for to
// give an altered file the original's cksum: what a planted file can do against a CRC, not a SHA-256.
function cksumOf(buf) {
  let c = 0
  const step = (x) => { c = (c ^ (x << 24)) >>> 0; for (let k = 0; k < 8; k++) c = (c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) : c << 1) >>> 0 }
  for (const x of buf) step(x)
  for (let n = buf.length; n > 0; n = Math.floor(n / 256)) step(n & 0xff)
  return ~c >>> 0
}
function forgeCksum(orig, altered, at) {
  const buf = Buffer.from(altered)
  const want = (cksumOf(Buffer.from(orig)) ^ cksumOf(buf)) >>> 0
  const base = cksumOf(buf)
  const basis = [] // Gaussian elimination over GF(2): each row is a cksum change and the bits that make it
  for (let i = 0; i < 32; i++) {
    const b = Buffer.from(buf); b[at + (i >> 3)] ^= 1 << (i & 7)
    let v = (cksumOf(b) ^ base) >>> 0, m = 2 ** i
    for (const r of basis) if (((v ^ r.v) >>> 0) < v) { v = (v ^ r.v) >>> 0; m = Number(BigInt(m) ^ BigInt(r.m)) }
    if (v) { basis.push({ v, m }); basis.sort((x, y) => y.v - x.v) }
  }
  let v = want, m = 0
  for (const r of basis) if (((v ^ r.v) >>> 0) < v) { v = (v ^ r.v) >>> 0; m = Number(BigInt(m) ^ BigInt(r.m)) }
  if (v) return null
  for (let i = 0; i < 32; i++) if (Number((BigInt(m) >> BigInt(i)) & 1n)) buf[at + (i >> 3)] ^= 1 << (i & 7)
  return buf
}
const sysCksum = (f) => (spawnSync('sh', ['-c', 'cksum < "$1"', 'sh', f], { encoding: 'utf8' }).stdout || '').trim()
const LAST = SHELLS[SHELLS.length - 1] || 'sh' // dash where it is installed (CI)

// ══════════════ SL-1 · the file is the engine's lock; --check fails on drift ══════════════
{
  section('SL-1 · workflows/scripts/ship-lock.sh is the engine\'s SHIP_LOCK, and --check fails on a drifted copy')
  const builder = await import('../../scripts/build-ship-lock.mjs').catch(() => null)
  ok(!!builder && typeof builder.lockText === 'function' && builder.LOCK_FILE === FILE, 'scripts/build-ship-lock.mjs exports lockText() and LOCK_FILE (workflows/scripts/ship-lock.sh)')
  const text = builder ? builder.lockText() : ''
  ok(!!text && read(FILE) === text, 'the file is the engine\'s SHIP_LOCK byte for byte (else: node scripts/build-ship-lock.mjs)')
  ok(FUNCS.every((f) => text.includes(f)) && text.includes('now() {'), 'it holds the clock, the mutex, the take, the release, the heartbeat and the ship\'s unlock')
  const check = (root) => spawnSync(process.execPath, [join(root, 'scripts', 'build-ship-lock.mjs'), '--check'], { encoding: 'utf8' })
  const here = check(ROOT)
  ok(here.status === 0, `node scripts/build-ship-lock.mjs --check passes on this tree${here.status ? ` (${(here.stderr || '').trim()})` : ''}`)
  // a copy of the tree whose file drifted from its engine: same layout, one character changed
  const T1 = fresh('tree')
  mkdirSync(join(T1, 'scripts')); mkdirSync(join(T1, 'workflows', 'scripts'), { recursive: true })
  if (existsSync(join(ROOT, 'scripts', 'build-ship-lock.mjs'))) cpSync(join(ROOT, 'scripts', 'build-ship-lock.mjs'), join(T1, 'scripts', 'build-ship-lock.mjs'))
  cpSync(join(ROOT, 'workflows', 'orchestrate-loop.js'), join(T1, 'workflows', 'orchestrate-loop.js'))
  writeFileSync(join(T1, 'workflows', 'scripts', 'ship-lock.sh'), (read(FILE) || '').replace('LOCK busy', 'LOCK bust'))
  const drifted = check(T1)
  ok(drifted.status === 1 && /ship-lock\.sh differs from the engine's SHIP_LOCK/.test(drifted.stderr) && /node scripts\/build-ship-lock\.mjs/.test(drifted.stderr), 'a drifted file fails --check, naming the command that rewrites it')
  const rebuilt = spawnSync(process.execPath, [join(T1, 'scripts', 'build-ship-lock.mjs')], { encoding: 'utf8' })
  ok(rebuilt.status === 0 && check(T1).status === 0 && read(join(T1, 'workflows', 'scripts', 'ship-lock.sh')) === text, 'the builder rewrites it, and --check passes again')
}

// ══════════════ SL-2 · no lock script retypes the lock; the gate's prompt is bounded ══════════════
{
  section('SL-2 · every lock script sources the file; the gate\'s prompt and its lock scripts are bounded')
  const X = sandbox()
  const c1 = X.commit('c1')
  const file = await getScripts(X, c1, {}, { inline: false })
  const inline = await getScripts(X, c1, {}, { inline: true })
  const scripts = (g) => ({ take: gateTake(g.gate), release: gateRelease(g.gate), push: gatePush(g.gate), land: scriptOf(g.land), seal: scriptOf(g.seal) })
  const f = scripts(file), i = scripts(inline)
  ok(Object.values(f).every((s) => s.includes('. "$LKF"') && !carriesLock(s)), 'the ship, the seal and the gate\'s take, release and push each source the file and carry none of its functions')
  ok(Object.values(i).every((s) => carriesLock(s) && !s.includes('$LKF')), 'their fallback (the file missing) carries the lock inline')
  // The scripts name the sandbox and this checkout's scripts directory by absolute path, whose length
  // is the machine's (macOS's TMPDIR, a deep worktree), not the engine's: the bounds measure the shell
  // besides those paths. Each one is the earlier bound less the paths it held on CI's runner (about
  // 263 bytes for the three lock scripts), rounded down.
  const shell = (s) => bytes((s || '').replaceAll(X.W, '').replaceAll(X.T0, '').replaceAll(SCRIPTS, ''))
  const locks = shell(f.take) + shell(f.release) + shell(f.push)
  const was = shell(i.take) + shell(i.release) + shell(i.push)
  console.log(`   besides their paths · gate prompt: ${shell(file.gate)} bytes (${shell(inline.gate)} with the lock inline) · its three lock scripts: ${locks} bytes (${was} inline) · ship script: ${shell(f.land)} (${shell(i.land)}) · seal script: ${shell(f.seal)} (${shell(i.seal)})`)
  ok(shell(file.gate) < 7700, `the gate's prompt is under 7,700 bytes besides its paths (${shell(file.gate)})`)
  ok(locks < 2300, `the gate's three lock scripts together are under 2,300 bytes besides their paths (${locks}, against ${was} inline)`)
  // 9,500 since 0.51.0: the check that the landed head is on the run branch and that a known PR is the
  // run branch's added about 500 bytes (the bound was 9,350)
  ok(shell(f.land) < 9500 && shell(i.land) - shell(f.land) > 6100, `the ship script retypes ${shell(i.land) - shell(f.land)} bytes fewer (${shell(f.land)} against ${shell(i.land)}, besides their paths)`)
  ok(shell(f.seal) < 4400, `the seal script is under 4,400 bytes besides its paths (${shell(f.seal)})`)
  ok(/`LOCK missing`[^\n]*failedStep `lock`/.test(file.gate) && !/`LOCK missing`/.test(inline.gate), 'the gate is told what LOCK missing means (only while its scripts use the file)')
  const ship = read(join(ROOT, 'workflows', 'briefs', 'ship.md')) || '', gate = read(join(ROOT, 'workflows', 'briefs', 'gate.md')) || ''
  ok(/A lone `LOCK missing` line means the file is missing or altered/.test(ship) && /never write, copy\s+or look for/i.test(ship), 'ship.md says what LOCK missing means, and forbids fixing the file by hand')
  ok(/`LOCK missing`/.test(gate) && /`failedStep: lock`/.test(gate), 'gate.md: LOCK missing → BLOCKED with failedStep lock')
  X.done()
}

// A run with its own scriptsDir: land ships, the gate and the seal as stubs or real runs
// what the sandbox holds right after a script ran: the lock, the ship worktree, the gh calls, the PR body
const state = (X) => ({ lock: existsSync(join(X.W, '.git', 'grimoire-ship-api.lock')), worktrees: existsSync(join(X.W, '.worktrees')), gh: X.pr.ops().length, body: X.pr.body(), origin: X.origin() })
const shipReal = (X, shell, outs, tag) => (p) => { outs[tag] = X.exec(shell, scriptOf(p)).out; outs[`${tag}.after`] = state(X); return receipt(outs[tag]) }

// ══════════════ SL-3 · a missing file: LOCK missing, nothing moves, sent again inline ══════════════
for (const [id, shell, what, setup] of [
  ['SL-3', SHELL, 'missing', (d) => d],
  // the same size, other bytes: only the cksum tells it apart
  ['SL-4', LAST, 'altered (same size, other bytes)', (d) => { writeFileSync(join(d, 'ship-lock.sh'), (read(FILE) || '').replace('LOCK busy', 'LOCK bust')); return d }],
  // the same size AND the same cksum: four bytes of its first comment solved for, after the change
  ['SL-4b', SHELL, 'forged (same size, same cksum, other bytes)', (d) => {
    const orig = read(FILE) || ''
    const forged = forgeCksum(orig, orig.replace('LOCK busy', 'LOCK bust'), 2)
    writeFileSync(join(d, 'ship-lock.sh'), forged || '')
    return d
  }],
]) {
  const X = sandbox()
  const c1 = X.commit('c1')
  const dir = setup(fresh('scripts'))
  const outs = {}
  const r = await run(`${id} · [${shell}] the lock's file is ${what}: the first ship moves nothing and is sent again inline`, [T('PROJ-1')],
    by({ 'impl:PROJ-1': impl(c1.slice(0, 7)), 'ship:api#1': shipReal(X, shell, outs, 1), 'ship:api#1.inline': shipReal(X, shell, outs, 2) }),
    { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false, scriptsDir: dir } })
  if (what !== 'missing') ok(readFileSync(join(dir, 'ship-lock.sh')).length === readFileSync(FILE).length, 'the altered file has the engine\'s byte count')
  if (id === 'SL-4b') {
    const planted = readFileSync(join(dir, 'ship-lock.sh'))
    ok(!planted.equals(readFileSync(FILE)) && planted.includes('LOCK bust') && sysCksum(join(dir, 'ship-lock.sh')) === sysCksum(FILE) && !!sysCksum(FILE), `the planted file differs from the engine's yet the system cksum gives both ${sysCksum(FILE)}: the old check would have sourced it`)
  }
  const first = (outs[1] || '').trim()
  ok(first === `LOCK missing: ${join(dir, 'ship-lock.sh')}`, `the first ship prints LOCK missing and nothing else (${JSON.stringify(first.slice(0, 120))})`)
  const after = outs['1.after'] || {}
  ok(after.lock === false && after.worktrees === false && after.gh === 0 && after.origin === '', 'it took no lock, made no worktree, called no gh and pushed nothing')
  ok(r.labels.filter((l) => l === 'ship:api#1.inline').length === 1, 'it is sent again, once, with the lock inline')
  ok(/^LOCK ok$/m.test(outs[2] || '') && /^PUSH ok=1 /m.test(outs[2] || '') && /^PR ok=1 url=\S+ action=created$/m.test(outs[2] || '') && X.origin() === c1, 'the inline ship takes the lock, pushes the landed SHA and opens the draft PR')
  const later = r.calls.filter((c) => /^(gate|seal):/.test(c.label))
  ok(later.length >= 2 && later.every((c) => carriesLock(c.prompt) && !c.prompt.includes('$LKF')), 'every later lock script (the gate\'s, the seal\'s) carries the lock inline')
  ok(missingLog(r.logs) === 1 && r.result.telemetry.inlineShipLock === true, 'logged once; telemetry.inlineShipLock')
  X.done()
}

// ══════════════ SL-5 · the gate finds the file missing ══════════════
{
  const X = sandbox()
  const c1 = X.commit('c1')
  const dir = fresh('scripts')
  const outs = {}
  const gate = (tag, status) => (p) => {
    outs[tag] = { take: X.exec(SHELL, gateTake(p)).out }
    if (/^LOCK missing/m.test(outs[tag].take)) return { status: 'BLOCKED', summary: 'LOCK missing', failedStep: 'lock' }
    outs[tag].push = X.exec(SHELL, gatePush(p)).out
    outs[tag].release = X.exec(SHELL, gateRelease(p)).out
    return { status, summary: 'green', prUrl: PR_URL, headSha: c1 }
  }
  const r = await run(`SL-5 · [${SHELL}] deliver: end — the gate is the first to find the lock's file missing`, [T('PROJ-1')],
    by({ 'impl:PROJ-1': impl(c1.slice(0, 7)), 'gate:api': gate(1, 'DONE'), 'gate:api.inline': gate(2, 'DONE'), 'seal:api': (p) => { outs.seal = p; return { sealed: true, already: true, prUrl: PR_URL } } }),
    { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false, deliver: 'end', scriptsDir: dir } })
  ok(/^LOCK missing: /m.test(outs[1] ? outs[1].take : '') && !outs[1].push && !existsSync(join(X.W, '.git', 'grimoire-ship-api.lock')), 'the first gate\'s take prints LOCK missing and takes nothing; it returns BLOCKED (lock) without pushing')
  ok(r.labels.filter((l) => l === 'gate:api').length === 1 && r.labels.filter((l) => l === 'gate:api.inline').length === 1, 'the gate is sent again, once, with the lock inline')
  const o = outs[2] || {}
  ok(/^LOCK ok \//m.test(o.take || '') && /^PUSH exit=0$/m.test(o.push || '') && /^LOCK released$/m.test(o.release || '') && X.origin() === c1 && !existsSync(join(X.W, '.git', 'grimoire-ship-api.lock')), 'the inline gate takes the lock, pushes the run branch and releases the lock')
  ok(r.result.prs.some((p) => p.repo === 'api') && !(r.result.ungatedRepos || []).includes('api'), 'the repo gated: its PR is reported, not an ungated repo')
  ok(!!outs.seal && carriesLock(outs.seal) && missingLog(r.logs) === 1 && r.result.telemetry.inlineShipLock === true, 'the seal after it carries the lock inline; logged once')
  X.done()
}

// ══════════════ SL-5b · dispatches built with the file, answered after another switched the run ══════════════
// The terminal slots run in parallel, and so do ships of different repos: a dispatch built while the run
// still used the file can answer LOCK missing after another dispatch already switched it to inline. It is
// sent again all the same (its prompt was the file's), never booked as a failure or a busy lock.
{
  const WEB = { name: 'web', path: 'repositories/web', agent: 'web-engineer', tags: ['frontend'], gate: null }
  const repos = [{ ...API, path: 'repositories/api' }, WEB]
  const tasks = [T('PROJ-1'), T('PROJ-2', { repo: 'web', agent: 'web-engineer', files: ['web/proj2.ts — add it'] })]
  const viaFile = (p) => p.includes('LOCK missing: $LKF')
  const delay = { api: 10, web: 120 } // web's answer comes back after api's switched the run to inline
  const repoOf = (label) => (/^\w+:(\w+)/.exec(label) || [])[1]
  const answers = (label, p) => {
    if (/^gate:/.test(label)) return later(viaFile(p) ? { status: 'BLOCKED', summary: 'LOCK missing', failedStep: 'lock' } : { status: 'DONE', summary: 'green', prUrl: `${PR_URL}${repoOf(label)}` }, viaFile(p) ? delay[repoOf(label)] : 0)
    if (/^ship:/.test(label)) return later(viaFile(p) ? { pushed: false, lockMissing: true } : { pushed: true, remoteHead: headOf(p), prUrl: `${PR_URL}${repoOf(label)}`, draft: true }, viaFile(p) ? delay[repoOf(label)] : 0)
    if (/^impl:/.test(label)) return impl(label.endsWith('PROJ-1') ? 'aaaaaaa' : 'bbbbbbb')
    return happy(label, p)
  }
  const gates = await run('SL-5b · deliver: end — two gates built with the file, api\'s LOCK missing first, web\'s after the switch', tasks, answers,
    { args: { ...QUIET, repos, builtinEnvChecks: false, deliver: 'end', scriptsDir: fresh('scripts') } })
  ok(['gate:api', 'gate:web', 'gate:api.inline', 'gate:web.inline'].every((l) => gates.labels.filter((x) => x === l).length === 1), `both gates are sent again inline, once each (${gates.labels.filter((l) => /^gate:/.test(l)).join(' ')})`)
  ok((gates.result.ungatedRepos || []).length === 0 && ['api', 'web'].every((r) => gates.result.prs.some((p) => p.repo === r)), `no repo is left ungated (ungated: ${JSON.stringify(gates.result.ungatedRepos || [])})`)
  ok(missingLog(gates.logs) === 1, 'the switch is logged once')
  const ships = await run('SL-5c · two land ships built with the file, api\'s LOCK missing first, web\'s after the switch', tasks, answers,
    { args: { ...QUIET, repos, builtinEnvChecks: false, scriptsDir: fresh('scripts') } })
  ok(['ship:api#1.inline', 'ship:web#1.inline'].every((l) => ships.labels.includes(l)), `both ships are sent again inline (${ships.labels.filter((l) => /^ship:/.test(l)).join(' ')})`)
  ok(ships.result.shipped.web.pushedHead === 'bbbbbbb' && !ships.logs.some((l) => /ship:web#1: .*nothing pushed or rewritten/.test(l)), 'web\'s landing is pushed by its inline ship, not booked as a skipped lock')
}

// ══════════════ SL-6 · the seal finds the file missing ══════════════
{
  const X = sandbox()
  const c1 = X.commit('c1')
  const dir = fresh('scripts')
  writeFileSync(join(dir, 'ship-lock.sh'), read(FILE) || '')
  X.pr.set('url', PR_URL); X.pr.set('draft', 'false'); X.pr.set('body', 'The gate\'s body\n')
  const outs = {}
  const seal = (tag) => (p) => { outs[tag] = X.exec(SHELL, scriptOf(p)).out; outs[`${tag}.after`] = state(X); return { sealed: /^SEAL ok=1/m.test(outs[tag]), already: /already=1/.test(outs[tag]), prUrl: PR_URL, lockMissing: /^LOCK missing/m.test(outs[tag]) } }
  const r = await run(`SL-6 · [${SHELL}] the lock's file goes missing after the gate: the seal moves nothing and is sent again inline`, [T('PROJ-1')],
    by({ 'impl:PROJ-1': impl(c1.slice(0, 7)), 'gate:api': () => { rmSync(join(dir, 'ship-lock.sh')); return { status: 'DONE', summary: 'green', prUrl: PR_URL } }, 'seal:api': seal(1), 'seal:api.inline': seal(2) }),
    { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false, scriptsDir: dir } })
  const after = outs['1.after'] || {}
  ok((outs[1] || '').trim() === `LOCK missing: ${join(dir, 'ship-lock.sh')}` && after.body === 'The gate\'s body\n' && after.gh === 0 && after.lock === false, 'the seal prints LOCK missing, takes no lock and calls no gh')
  ok(r.labels.filter((l) => l === 'seal:api.inline').length === 1 && /^SEAL ok=1 url=\S+ edited=1$/m.test(outs[2] || '') && /<!-- grimoire:state v1 [A-Za-z0-9+/=]+ -->\n?$/.test(X.pr.body()), 'it is sent again inline, and seals the marker as the body\'s last line')
  ok(missingLog(r.logs) === 1 && r.result.telemetry.inlineShipLock === true, 'logged once; telemetry.inlineShipLock')
  X.done()
}

// ══════════════ SL-7 · lkin, one try at the mutex ══════════════
// The lock's file is sourced in each shell and lkin called alone. The mutex's holder is the shell that
// created its pid file with noclobber, its pid written through that same open. A `mkdir` that says it
// made a directory another made a moment before (uutils' can) is played by a mkdir on PATH; a pid
// write that fails (a full disk), by an `echo` that fails for this shell's pid.
{
  const realMkdir = spawnSync('/bin/sh', ['-c', 'command -v mkdir'], { encoding: 'utf8' }).stdout.trim()
  const LIAR = fresh('liar')
  writeFileSync(join(LIAR, 'mkdir'), `#!/bin/sh\n[ -d "$1" ] && exit 0\nexec ${realMkdir} "$@"\n`)
  chmodSync(join(LIAR, 'mkdir'), 0o755)
  const LYING = { PATH: `${LIAR}:${process.env.PATH}` }
  const FAILPID = 'echo() { if [ "$1" = "$$" ]; then return 1; fi; command echo "$@"; }'
  const once = (shell, D, pre = '', env = {}) => {
    const s = `. '${FILE}'; LKP='${join(D, 'lk')}'; ${pre}\nlkin; rc=$?; pid=; [ -e "$LKP.brk/pid" ] && read -r pid < "$LKP.brk/pid"; [ -d "$LKP.brk" ] && d=1 || d=0; command echo "rc=$rc dir=$d pid=$pid self=$$"`
    const out = (spawnSync(shell, ['-c', s], { encoding: 'utf8', env: { ...process.env, ...env } }).stdout || '').trim()
    const m = /^rc=(\d+) dir=(\d) pid=(\S*) self=(\d+)$/.exec(out) || []
    return { rc: Number(m[1]), dir: m[2] === '1', pid: m[3] ?? null, self: m[4] ?? null, out }
  }
  for (const shell of SHELLS) {
    section(`SL-7 · [${shell}] lkin, one try at the mutex: its pid in the open that created it, a mutex with no pid left to the age rule`)
    const free = once(shell, fresh('lkin'))
    ok(free.rc === 0 && free.dir && free.pid === free.self, `a free mutex: in (0), its pid this shell's (${free.out})`)
    const unwritten = once(shell, fresh('lkin'), FAILPID)
    ok(unwritten.rc === 2 && !unwritten.dir, `its pid not written: not in (2), the mutex it made removed again (${unwritten.out})`)
    const D = fresh('lkin')
    mkdirSync(join(D, 'lk.brk')); writeFileSync(join(D, 'lk.brk', 'pid'), `${process.pid}\n`)
    const busy = once(shell, D, '', LYING)
    ok(busy.rc === 1 && busy.dir && busy.pid === String(process.pid), `another's live mutex, this mkdir saying it made it: another's (1), its pid untouched (${busy.out})`)
    if (process.getuid?.() === 0) { ok(true, 'another\'s fresh mutex with no pid yet: skipped as root (a directory it cannot write is how the test fails the create)'); continue }
    // Another made the mutex a moment before and has not created its pid yet; this shell's mkdir says
    // it made it, and its create fails (here: a directory it cannot write; in a race, another's pid
    // there at the create, removed by the time it looks). Removing it would take another's mutex.
    const E = fresh('lkin')
    mkdirSync(join(E, 'lk.brk')); chmodSync(join(E, 'lk.brk'), 0o555)
    const fresh0 = once(shell, E, '', LYING)
    if (existsSync(join(E, 'lk.brk'))) chmodSync(join(E, 'lk.brk'), 0o755) // gone: removed by this shell
    ok(fresh0.rc === 2 && fresh0.dir, `another's fresh mutex with no pid yet, this mkdir saying it made it, its create failing: not in (2), the mutex left to the age rule (${fresh0.out})`)
  }
}

rmSync(TMP, { recursive: true, force: true })
void RUN_BRANCH
console.log(`\n${PASS} passed · ${FAIL} failed`)
if (FAIL) process.exit(1)
