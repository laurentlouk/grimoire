// Run-durability v0.9.1 · the follow-ups of issue #14: the minor findings of the last review rounds
// of 0.9.0. Each case failed (or could not be shown) before its fix:
//   U-1  a ship whose `gh pr view` (or `gh pr list`) failed treated the PR as a draft: it pushed and
//        rewrote the description of a PR that may have been ready; a halt then claimed "pushed"
//   U-2  the repo's laneSetup ran unbounded in the ship worktree, under the lock
//   U-3  a gate whose pre-push hook ran past the gate lock's stale age lost the lock to a ship
//   U-4  a title, summary or halt reason saying "Closes #99" closed #99 when the PR merged
//   U-5  `SOC-2 …`, `GPT-4 …`, `Q3-2026 …` keyed every project that starts with them on one run
//        branch; "Auth rewrite — PROJ-700" did not key as PROJ-700; two owners' /projects/7 shared `7`;
//        a marker of another wording was taken without a word
//   U-6  the journal's mutex was broken on a 5-s timer alone (live holders too); GRIMOIRE_LOCK_STALE=0
//        broke live locks at once; without `date +%s` the wait never ended; a run directory with a
//        backslash in its path lost landed.jsonl's dedupe (`awk -v`); waiters that removed a stale
//        mutex at once let two writers in around a dead lock (the late remove took a fresh mutex)
//        (U-6g) a writer whose pid write failed counted the lock it made as not held: it waited on
//        its own lock, then wrote without it
//   U-7  a task a replan invented was absorbed from the checkpoint only: another machine redid it
//   U-8  a local checkpoint behind a newer marker kept its counters, with no way to take the marker's
//   U-9  the final flush carried at most 8 landed details: the rest never reached landed.jsonl
//   U-10 the ship lock's wait never ended without `date +%s`
// The scripts run for real in bash, zsh and dash (those installed), side by side, each against a temp git
// sandbox of its own with a fake gh. Integrate's re-ask and the dispatches after the run returns are in run-durability-delivery-fix.

import { run, by, happy, T, impl, BLOCKED, QUIET, PR_URL, RUN_BRANCH, GITENV, body, heredocs, payloadOf, unb64, sandbox, getScripts, scriptOf, lockPrefix, realRepo, SHELLS, spawn, spawnSync, mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync, rmSync, join, tick } from './support/script-harness.mjs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

let PASS = 0
let FAIL = 0
const checks = (log) => ({
  ok: (c, m) => { if (c) { PASS++; log(`   ✓ ${m}`) } else { FAIL++; log(`   ✗ FAIL: ${m}`) } },
  section: (t) => log(`\n── ${t}`),
})
const { ok, section } = checks((l) => console.log(l))
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)
const which = (t) => spawnSync('/bin/sh', ['-c', `command -v ${t}`], { encoding: 'utf8' }).stdout.trim()
const SH = Object.fromEntries(SHELLS.map((s) => [s, which(s)]))
// A case run in every shell at once: each shell's run has a sandbox of its own (they share nothing), and
// gets its own ok/section, whose lines are printed in shell order once all have run, so the output reads
// as it did one shell after another. Most of these cases wait on a deadline or a lock, not on the CPU.
async function perShell(fn) {
  const logs = SHELLS.map(() => [])
  const runs = await Promise.allSettled(SHELLS.map((SHELL, k) => fn(SHELL, checks((l) => logs[k].push(l)), k)))
  for (const l of logs.flat()) console.log(l)
  const bad = runs.find((r) => r.status === 'rejected')
  if (bad) throw bad.reason
}
// X.exec without blocking the event loop (the same cwd, env and PATH), so those runs overlap
const execA = (X, shell, script, env = {}, opts = {}) => new Promise((resolve) => {
  const t = Date.now()
  const c = spawn(shell, ['-c', script], { cwd: X.T0, env: { ...GITENV, PATH: `${X.BIN}:${process.env.PATH}`, ...env }, ...opts })
  let out = '', err = ''
  c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8')
  c.stdout.on('data', (d) => (out += d))
  c.stderr.on('data', (d) => (err += d))
  c.on('close', (status, signal) => resolve({ out, err, ms: Date.now() - t, status, signal }))
})
const { cksum, b64 } = new Function(`${body.slice(body.indexOf('const B64_CHARS'), body.indexOf('// A heredoc that lands as a decoded file'))}\nreturn { cksum, b64 }`)()
const TMP = mkdtempSync(join(tmpdir(), 'grim-fu-'))
let tmpN = 0
const fresh = (tag = 'd') => { const d = join(TMP, `${tag}-${++tmpN}`); mkdirSync(d, { recursive: true }); return d }
const ZW = '​'
// a `date` that cannot tell the time in seconds (some minimal systems): every other format still works
const NODATE = fresh('nodate')
writeFileSync(join(NODATE, 'date'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = +%s ] && exit 1; done\nexec ${which('date')} "$@"\n`)
chmodSync(join(NODATE, 'date'), 0o755)
// a command that writes down each call (`line`, in the shell: its arguments by default) before the real
// one runs. A wait with no clock to read is counted in such calls, and checked by that count, never by
// the wall clock: a loaded machine slows the calls and cannot change how many there are
const logged = (cmd, line = '$*') => {
  const d = fresh(`log-${cmd}`), LOG = join(d, 'calls')
  writeFileSync(LOG, '')
  writeFileSync(join(d, cmd), `#!/bin/sh\necho "${line}" >> '${LOG}'\nexec ${which(cmd)} "$@"\n`)
  chmodSync(join(d, cmd), 0o755)
  return { dir: d, calls: () => readFileSync(LOG, 'utf8').split('\n').filter(Boolean) }
}
// a `sleep` that writes down, with each nap, whose lock stands in D: [nap, 'held:<pid>' | 'gone'] each
const napsIn = (D) => {
  const s = logged('sleep', `$* $(if [ -d '${D}/.lock' ]; then echo "held:$(cat '${D}/.lock/pid' 2>/dev/null)"; else echo gone; fi)`)
  return { dir: s.dir, naps: () => s.calls().map((l) => l.split(' ')).filter(([arg]) => arg !== '0.01') } // 0.01: the writer's probe of fractional sleeps, no nap
}

// ══════════════ U-1 · an unreadable PR is UNKNOWN: nothing pushed, rewritten or claimed ══════════════
await perShell(async (SHELL, { ok, section }) => {
  section(`U-1a · [${SHELL}] gh pr view fails (HTTP 502) on a PR that is in fact ready`)
  const X = sandbox()
  const c1 = X.commit('c1')
  const land = scriptOf((await getScripts(X, c1)).land)
  X.pr.set('url', 'https://github.com/x/y/pull/9'); X.pr.set('draft', 'false'); X.pr.set('body', 'the gate\'s final description\n'); X.pr.set('failview', '1')
  let out = (await execA(X, SHELL, land)).out
  ok(/^UNKNOWN url=https:\/\/github\.com\/x\/y\/pull\/9: the PR could not be read/m.test(out) && /^PUSH skipped unknown=1$/m.test(out) && /^PR ok=1 url=\S+ action=unknown$/m.test(out), 'UNKNOWN; PUSH skipped; the PR step does nothing')
  ok(X.origin() === '' && !X.pr.ops().some((o) => o === 'edit' || o === 'create') && X.pr.body() === 'the gate\'s final description\n', 'nothing reached origin; the description is the gate\'s, untouched')
  X.done()

  section(`U-1b · [${SHELL}] gh pr list fails: the PR may exist (and be ready) — unknown too, never a new draft`)
  const Y = sandbox()
  const d1 = Y.commit('c1')
  const land2 = scriptOf((await getScripts(Y, d1)).land)
  Y.pr.set('url', 'https://github.com/x/y/pull/9'); Y.pr.set('draft', 'false'); Y.pr.set('faillist', '1')
  out = (await execA(Y, SHELL, land2)).out
  ok(/^UNKNOWN url=: /m.test(out) && /^PUSH skipped unknown=1$/m.test(out) && Y.origin() === '' && !Y.pr.ops().includes('create'), 'unknown: no push, no `gh pr create` next to a PR that may be ready')
  Y.pr.set('faillist', '')
  out = (await execA(Y, SHELL, land2)).out
  ok(/^READY url=/m.test(out) && !/^UNKNOWN/m.test(out) && Y.origin() === '', 'control: once gh answers, the ready PR is seen as ready (nothing pushed either)')
  rmSync(join(Y.GH, 'draft')); Y.pr.set('draft', 'true')
  out = (await execA(Y, SHELL, land2)).out
  ok(/^PUSH ok=1 remote=/m.test(out) && /action=edited/m.test(out) && Y.origin() === d1, 'control: a readable draft is pushed and described as before')
  Y.done()
})
{
  const r = await run('U-1c · the engine: an UNKNOWN receipt is a skip, not a failed push — the next ship retries, nothing is disabled', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
    by({ 'impl:PROJ-2': impl('bbbbbbb', 'aaaaaaa'), 'ship:api#1': { pushed: false, unknown: true, prUrl: PR_URL } }), { args: { ...QUIET, builtinEnvChecks: false } })
  ok(r.logs.some((l) => /ship:api#1: api's PR https:\/\/github\.com\/x\/y\/pull\/7 could not be read \(gh failed\) — it may be out of draft, so nothing was pushed or rewritten; the next ship retries/.test(l)), 'logged as unknown')
  ok(r.labels.includes('ship:api#2') && !r.result.shipped.api.disabled && r.result.shipped.api.pushedHead === 'bbbbbbb', 'the next landing ships; incremental delivery stays on')
}
await perShell(async (SHELL, { ok, section }) => {
  section(`U-1d · [${SHELL}] a halt ship that cannot read its PR posts no status comment (each variant claims something)`)
  const X = sandbox()
  const c1 = X.commit('c1')
  let hp = ''
  await run('', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })], by({ 'impl:PROJ-1': impl(c1.slice(0, 7)), 'impl:PROJ-2': BLOCKED, 'replan#1': { decision: 'HALT', reason: 'stuck', learnings: [] }, 'ship:api#1': { pushed: false, failedStep: 'push' }, 'ship:api#halt': (p) => { hp = p; return { pushed: false } } }), { args: { ...QUIET, repos: realRepo(X.W), builtinEnvChecks: false } })
  X.pr.set('url', 'https://github.com/x/y/pull/9'); X.pr.set('draft', 'true'); X.pr.set('failview', '1')
  const out = (await execA(X, SHELL, scriptOf(hp))).out
  ok(/^UNKNOWN /m.test(out) && /^PUSH skipped unknown=1$/m.test(out) && !/^COMMENT/m.test(out) && X.pr.comments().length === 0 && X.origin() === '', 'no push, no comment, no COMMENT line (not a failed comment either)')
  X.done()
})

// ══════════════ U-2 · the lane setup in the ship worktree is bounded ══════════════
{
  section('U-2 · a laneSetup that hangs is cut with the rest of the script (to: its own group, never past the deadline)')
  // the shells at once, each in a sandbox of its own whose setup sleeps a number of its own (3071, 3072,
  // 3073): what is left running is told apart per shell
  await perShell(async (SHELL, { ok }, k) => {
    const n = String(3071 + k)
    const X = sandbox()
    const c1 = X.commit('c1')
    const land = scriptOf((await getScripts(X, c1, { repos: realRepo(X.W, { laneSetup: `sleep ${n}; touch <lane>/never` }) })).land)
    if (!k) ok(land.includes(`to 180 sh -c 'sleep ${n}; touch ${X.W}/.worktrees/ship-api/never'`), 'the setup runs under `to`, at most 180 s, with <lane> substituted')
    // The script's clock is the test's: it reads T until the ship worktree exists (the step right before
    // the setup), then T+58, so of a 60-s deadline the steps before the setup have it all, however slowly a
    // loaded machine runs them, and the setup gets what is left: 2 s. That limit is read off the call `to`
    // makes (perl's first argument after its program, `$3`), never off the wall clock
    const clock = fresh('clock'), EPOCH = Math.floor(Date.now() / 1000)
    writeFileSync(join(clock, 'date'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = +%s ] || continue; if [ -d '${X.W}/.worktrees/ship-api' ]; then echo ${EPOCH + 58}; else echo ${EPOCH}; fi; exit 0; done\nexec ${which('date')} "$@"\n`)
    chmodSync(join(clock, 'date'), 0o755)
    const perl = which('perl') ? logged('perl', '$3 $6') : null
    const r = await execA(X, SHELL, land, { GRIMOIRE_SHIP_DEADLINE: '60', PATH: `${perl ? `${perl.dir}:` : ''}${clock}:${X.BIN}:${process.env.PATH}` }, { timeout: 120000, killSignal: 'SIGKILL' })
    const left = spawnSync('sh', ['-c', `pgrep -f "sleep ${n.slice(0, -1)}[${n.slice(-1)}]" || true`], { encoding: 'utf8' }).stdout.trim() // the last digit in brackets: never this shell's own command line
    const limit = perl ? (perl.calls().find((l) => l.includes(` sleep ${n};`)) || 'no').split(' ')[0] : '2' // no perl here: `to` uses timeout, unseen
    ok(r.signal === null && limit === '2' && left === '' && !existsSync(join(X.W, '.worktrees', 'ship-api', 'never')), `${SHELL}: the setup ran under a ${limit}-s limit, what the deadline had left (its own is 180 s), and was killed with its group: the script returned, nothing of it left running`)
    X.done()
  })
  spawnSync('pkill', ['-f', 'sleep 307[1-3]'])
}

// ══════════════ U-3 · the gate's push keeps its lock alive while its pre-push hook runs ══════════════
{
  section('U-3 · the gate pushes under a heartbeat that renews its lock, and stops with the push')
  await perShell(async (SHELL, { ok }, k) => {
    const X = sandbox()
    const c1 = X.commit('c1')
    const got = await getScripts(X, c1)
    const take = ((/Before you push, take this repo's SHIP LOCK[\s\S]*?```bash\n([\s\S]*?)\n {2}```/.exec(got.gate) || [])[1] || '').replace(/^ {2}/gm, '')
    const push = ((/Push the final head[\s\S]*?```bash\n([\s\S]*?)\n {2}```/.exec(got.gate) || [])[1] || '').replace(/^ {2}/gm, '')
    if (!k) ok(!!take && push.includes(`git -C ${X.W} push -u origin ${RUN_BRANCH}; RC=$?`) && push.includes('echo "PUSH exit=$RC"'), 'the gate prompt hands the push over as one script, ending in PUSH exit=<code>')
    const OWN = join(X.W, '.git', 'grimoire-ship-api.lock', 'owner')
    const epoch = () => Number((readFileSync(OWN, 'utf8').trim().split(' ') || [])[1])
    ok(/^LOCK ok \//m.test((await execA(X, SHELL, take, { GRIMOIRE_SHIP_LOCK_WAIT: '1' })).out), `${SHELL}: the gate takes the lock`)
    const old = Math.floor(Date.now() / 1000) - 1100 // 1100 s old: a ship would take it over 100 s from now
    const id = readFileSync(OWN, 'utf8').trim().split(' ')[0] // this gate's holder id: the heartbeat renews only a line that names it
    writeFileSync(OWN, `${id} ${old} gate\n`)
    // a pre-push hook that outlasts a beat: it returns once the lock's age has been renewed (at most
    // 10 s), not after a fixed sleep — the renewal is checked below
    mkdirSync(join(X.T0, 'hooks'))
    writeFileSync(join(X.T0, 'hooks', 'pre-push'), `#!/bin/sh\ni=0\nwhile [ "$i" -lt 200 ]; do\n  t=$(cut -d ' ' -f 2 '${OWN}' 2>/dev/null)\n  [ "\${t:-0}" -gt ${old} ] 2>/dev/null && exit 0\n  sleep 0.05 2>/dev/null || sleep 1; i=$((i + 1))\ndone\nexit 0\n`)
    chmodSync(join(X.T0, 'hooks', 'pre-push'), 0o755)
    X.sh(`git config core.hooksPath ${join(X.T0, 'hooks')}`, X.W)
    X.sh(`git push -q --no-verify origin ${c1}:refs/heads/x-${SHELL} 2>/dev/null; git commit -q --allow-empty -m more-${SHELL}`, X.W) // setup: the hook is for the gate's push
    const r = await execA(X, SHELL, push, { GRIMOIRE_GATE_LOCK_BEAT: '1' })
    ok(/^PUSH exit=0$/m.test(r.out) && X.origin() === X.sh('git rev-parse HEAD', X.W), `${SHELL}: pushed (exit 0) through a pre-push hook that outlasts a beat`)
    ok(epoch() > old + 1000 && readFileSync(OWN, 'utf8').trim().startsWith(`${id} `) && / gate$/.test(readFileSync(OWN, 'utf8').trim()), `${SHELL}: its lock's age was renewed while the hook ran (still the gate's, its id kept)`)
    writeFileSync(OWN, `${id} ${old} gate\n`)
    await tick(1600)
    ok(epoch() === old, `${SHELL}: the heartbeat stopped with the push (nothing renews it afterwards)`)
    X.done()
  })
}

// ══════════════ U-4 · free text never closes an issue ══════════════
{
  const summary = 'Fixes #99 and closes acme/site#5; resolves https://github.com/acme/site/issues/7. Fixed: #8. A fix for #10 stays as written.'
  const r = await run('U-4 · a title, a summary and a halt reason with closing keywords: only the engine\'s own `Closes #4` closes anything', [T('#4', { title: 'Fix #12 crash on login' }), T('#6', { dependsOn: ['#4'] })],
    by({ 'impl:#4': impl('aaaaaaa', '0000000', summary), 'impl:#6': BLOCKED, 'replan#1': { decision: 'HALT', reason: 'stuck: closes #13 first', learnings: [] } }), { args: { ...QUIET, builtinEnvChecks: false } })
  const hb = heredocs(r.prompt('ship:api#halt'))[0] || ''
  ok(hb.includes('- Closes #4 — F​ix #12 crash on login'), 'the landed line: the engine\'s `Closes #4`, the title\'s "Fix #12" defused')
  ok(hb.includes(`F${ZW}ixes #99`) && hb.includes(`c${ZW}loses acme/site#5`) && hb.includes(`r${ZW}esolves https://github.com/acme/site/issues/7`) && hb.includes(`F${ZW}ixed: #8`) && hb.includes('A fix for #10'), 'the summary: every keyword before a reference defused, "a fix for #10" (no keyword form) left as written')
  ok(hb.includes(`stuck: c${ZW}loses #13 first`), 'the halt reason too')
  const plain = hb.replace(/- Closes #4 /, '')
  ok(!/\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b\s*:?\s*([\w.-]+\/[\w.-]+)?#\d/i.test(plain) && !/\bresolves https:/i.test(plain), 'no closing keyword is left before a reference anywhere else in the body')
  const g = await run('', [T('#4', { title: 'Fix #12 crash on login' })], by({ 'impl:#4': impl('aaaaaaa', '0000000', summary) }), { args: { ...QUIET, builtinEnvChecks: false }, quiet: true })
  const gp = g.prompt('gate:api')
  ok(gp.includes(`F${ZW}ix #12 crash on login`) && gp.includes(`F${ZW}ixes #99`) && !gp.includes('Fixes #99'), 'the gate, which writes the final body, gets them defused too')
}

// ══════════════ U-5 · the run branch key ══════════════
{
  section('U-5a · projectKey: names, versions and periods are no keys; a key at the end after a separator is; project URLs carry their owner')
  const a = body.indexOf('const fnv1a'), b = body.indexOf('const PROJECT_KEY')
  const { projectKey, keyToken } = new Function(`${body.slice(a, b)}\nreturn { projectKey, keyToken }`)()
  const cases = [
    ['SOC-2 compliance audit', 'SOC-2 compliance audit', 'soc-2-compliance-audit'],
    ['GPT-4 integration', 'GPT-4 integration', 'gpt-4-integration'],
    ['COVID-19 vaccination tracker', 'COVID-19 vaccination tracker', 'covid-19-vaccination-tracker'],
    ['Q3-2026 roadmap', 'Q3-2026 roadmap', 'q3-2026-roadmap'],
    ['AES-256 encryption at rest', 'AES-256 encryption at rest', 'aes-256-encryption-at-rest'],
    ['FY26-3 planning', 'FY26-3 planning', 'fy26-3-planning'],
    ['Auth rewrite — PROJ-700', 'PROJ-700', 'proj-700'],
    ['Auth rewrite: PROJ-700', 'PROJ-700', 'proj-700'],
    ['Auth rewrite - PROJ-700', 'PROJ-700', 'proj-700'],
    ['Auth rewrite PROJ-700', 'Auth rewrite PROJ-700', 'auth-rewrite-proj-700'],
    ['Ship it — SOC-2', 'Ship it — SOC-2', 'ship-it-soc-2'],
    ['WEB-12 checkout', 'WEB-12', 'web-12'],
    ['PROJ-700 Points: earn and show points', 'PROJ-700', 'proj-700'],
    ['https://github.com/orgs/acme/projects/7', 'acme/projects/7', 'acme-projects-7'],
    ['https://github.com/orgs/other/projects/7/views/2', 'other/projects/7', 'other-projects-7'],
    ['https://github.com/users/me/projects/12', 'me/projects/12', 'me-projects-12'],
    ['https://gitlab.com/groups/acme/web/-/epics/7', 'acme/web/epics/7', 'acme-web-epics-7'],
    ['Q3 billing rework — see https://github.com/acme/site/issues/44', 'acme/site#44', 'acme-site-44'],
  ]
  for (const [text, key, token] of cases) eq([projectKey(text), keyToken(text)], [key, token], JSON.stringify(text))

  const mk = (extra) => { const t = b64(JSON.stringify({ version: 2, runId: 'run-k', project: 'PROJ-700', repo: 'api', runBranch: RUN_BRANCH, attempt: 1, lastSeq: 5, landedTasks: [['PROJ-1', 'aaaaaaa']], ...extra }), 0); return { prState: [{ repo: 'api', url: PR_URL, state: 'OPEN', isDraft: true, marker: t, len: t.length, sum: cksum(t) }], reconcile: [{ id: 'PROJ-1', repo: 'api', sha: 'aaaaaaa', onBranch: true, inBase: 'no' }], runBranches: [{ repo: 'api', local: 'aaaaaaa', remote: 'aaaaaaa', sync: 'same', fetch: 'ok' }] } }
  const r = await run('U-5b · a marker written for another wording of the same key (its `text`): used, and said before anything lands', [T('PROJ-1'), T('PROJ-2')], happy, { args: QUIET, index: mk({ text: 'PROJ-700 Points: earn and show points' }) })
  ok(r.result.resumedLanded.map((x) => x.id).join() === 'PROJ-1' && r.logs.some((l) => /the state marker in https:\/\/github\.com\/x\/y\/pull\/7 was written for "PROJ-700 Points: earn and show points" — not this project's text, but the same key \(PROJ-700\) and run branch, so its state is used\. If that is another project, relaunch with \{runBranch\} set/.test(l)), 'absorbed, with a warning that names the other wording')
  const same = await run('', [T('PROJ-1'), T('PROJ-2')], happy, { args: { ...QUIET, project: 'PROJ-700 Points: earn and show points' }, index: mk({ text: 'PROJ-700 Points: earn and show points' }), quiet: true })
  ok(!same.logs.some((l) => /not this project's text/.test(l)), 'control: the same wording → no warning')
  const old = await run('', [T('PROJ-1'), T('PROJ-2')], happy, { args: { ...QUIET, project: 'PROJ-700 Points: earn and show points' }, index: mk({}), quiet: true })
  ok(!old.logs.some((l) => /not this project's text/.test(l)) && old.result.resumedLanded.length === 1, 'control: a 0.9.0 marker (the key, no text) → no warning, nothing to compare')
  const ships = []
  await run('', [T('PROJ-1')], by({ 'ship:api#1': (p) => { ships.push(p); return happy('ship:api#1', p) } }), { args: { ...QUIET, project: 'PROJ-700 Points: earn and show points' }, quiet: true })
  const line = (heredocs(ships[0] || '')[0] || '').split('\n').find((l) => l.startsWith('<!-- grimoire:state ')) || ''
  const st = JSON.parse(unb64((/v1 (\S+) -->/.exec(line) || [])[1] || 'e30='))
  eq([st.project, st.text], ['PROJ-700', 'PROJ-700 Points: earn and show points'], 'a run writes the key and, when they differ, its wording')
}

// ══════════════ U-6 · the journal lock ══════════════
const tel = fresh('tel')
const journals = []
const landedWriter = (label, p) => {
  if (label.startsWith('journal#')) {
    journals.push(p)
    const [l, rj, ld] = ['chunk', 'runjson', 'landed'].map((n) => payloadOf(p, n))
    return { runDir: `${tel}/run-u`, lines: l.trim().split('\n').length, bytes: Buffer.byteLength(l), ...(rj === null ? { runJson: 'kept', runJsonBytes: 0, runJsonKept: 'not sent with this script' } : { runJson: 'ok', runJsonBytes: Buffer.byteLength(rj) }), landed: ld ? ld.trim().split('\n').length : 0 }
  }
  return happy(label)
}
await run('', Array.from({ length: 3 }, (_, k) => T(`PROJ-${k + 1}`)), landedWriter, { args: { ...QUIET, runId: 'run-u', telemetry: { dir: tel, flushEvery: 3 } } })
const DIR0 = `${tel}/run-u`
const retarget = (p, to) => scriptOf(p).replaceAll(`DIR='${DIR0}'`, `DIR='${to.replace(/'/g, `'\\''`)}'`)
const script = journals.find((p) => scriptOf(p).includes(`DIR='${DIR0}'`)) || ''
// `hang`: a guard against a writer that never returns, never a bound on one that is slow (nothing is timed)
const runAsync = (shell, s, extraEnv = {}, hang = 120000) => new Promise((res) => {
  const c = spawn(shell, ['-c', s], { env: { ...process.env, ...extraEnv } })
  let out = ''
  const kill = setTimeout(() => c.kill('SIGKILL'), hang)
  c.stdout.on('data', (d) => (out += d))
  c.on('close', () => { clearTimeout(kill); res({ out }) })
})
// The lock's stale age for the trials that count writers inside at once: one no load reaches. Their
// writers' give-up comes at twice it, and the guard after that: on the default 30 s, a waiter starved
// for 60 s on a loaded machine wrote beside the holder, and the old 40-s guard killed waiters (and the
// holders among them, leaving their lock) that the mutex was still letting in, one by one
const UNHURRIED = { GRIMOIRE_LOCK_STALE: '120' }
const PAST_GIVE_UP = 300000
{
  ok(!!script, 'U-6 · captured a journal script')
  // the lock lives in the writer's file: inline it (the file's own text) so the critical section can be marked
  const WRITER = readFileSync(new URL('../scripts/journal-writer.sh', import.meta.url), 'utf8')
  const instr = (D, LOG) => retarget(script, D).replace('\n. "$W"\n', () => `\n${WRITER}`).replace('PREV=$(sed', `echo "in $$" >> '${LOG}'; sleep 0.05; echo "out $$" >> '${LOG}'\nPREV=$(sed`)
  const depth = (LOG) => { let d = 0, max = 0; for (const l of (existsSync(LOG) ? readFileSync(LOG, 'utf8') : '').trim().split('\n').filter(Boolean)) { d += l.startsWith('in') ? 1 : -1; max = Math.max(max, d) } return max }
  // U-6b and U-6e have no time bound to keep (U-6b waits out 7 s and then looks, U-6e counts lines),
  // and directories and holders of their own: they start here and run while U-6a's trials load the CPU,
  // each printing its lines in its own section below. U-6c and U-6d, counted in naps, run after U-6a,
  // side by side.
  const u6b = (async () => {
    const D = fresh('mx')
    const holder = spawn('sleep', ['30'])
    mkdirSync(join(D, '.lock.brk')); writeFileSync(join(D, '.lock.brk', 'pid'), `${holder.pid}\n`)
    const w = runAsync(SH[SHELLS[0]], retarget(script, D), { GRIMOIRE_LOCK_STALE: '2' })
    await tick(7000)
    const held = existsSync(join(D, '.lock.brk')) && readFileSync(join(D, '.lock.brk', 'pid'), 'utf8').trim() === String(holder.pid)
    const gone = new Promise((res) => holder.once('exit', res))
    holder.kill(); await gone
    return { held, out: (await w).out }
  })()
  const withLanded = journals.filter((p) => payloadOf(p, 'landed') !== null)
  const u6e = Promise.all(SHELLS.map(async (shell) => {
    const D = fresh('back\\slash')
    for (const p of [...withLanded, ...withLanded]) await runAsync(SH[shell], retarget(p, D)) // in order: the second pass is the one deduped
    return [shell, readFileSync(join(D, 'landed.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).id)]
  }))
  // U-6f makes the window of a late remover certain, so it needs no load either: an `rm` that holds,
  // of two removals of the same lock (.lock or .lock.brk), the first until the second starts and the
  // second until that lock stands again, made by another (5 s at most each). Two writers per shell, a
  // dead lock and a mutex with no pid: when both waiters remove the stale mutex, the late one removes
  // the fresh one, both holders break the dead lock, and the late break removes the new lock. Which
  // removal is first is a file created with noclobber, never a mkdir (uutils' can say it made a
  // directory another made a moment before).
  const HELDRM = fresh('heldrm')
  writeFileSync(join(HELDRM, 'rm'), `#!/bin/sh
for a in "$@"; do case "$a" in */.lock|*/.lock.brk)
  n=\${a##*/}; i=0
  if ( set -C; : >"$RMT/$n.1" ) 2>/dev/null; then while [ ! -e "$RMT/$n.2" ] && [ $i -lt 100 ]; do sleep 0.05; i=$((i + 1)); done
  elif ( set -C; : >"$RMT/$n.2" ) 2>/dev/null; then while [ $i -lt 100 ]; do p=$(cat "$a/pid" 2>/dev/null); [ -n "$p" ] && [ "$p" != 99999 ] && break; sleep 0.05; i=$((i + 1)); done
  fi ;; esac; done
exec ${which('rm')} "$@"
`)
  chmodSync(join(HELDRM, 'rm'), 0o755)
  const u6f = Promise.all(SHELLS.map(async (shell) => {
    const D = fresh('mx'), LOG = join(D, 'cs.log'), RMT = fresh('rmt')
    mkdirSync(join(D, '.lock')); writeFileSync(join(D, '.lock', 'pid'), '99999\n'); mkdirSync(join(D, '.lock.brk'))
    const s = instr(D, LOG).replace('; sleep 0.05; ', '; sleep 2; ') // inside long enough for the late one to come in
    await Promise.all([0, 1].map(() => runAsync(SH[shell], s, { ...UNHURRIED, RMT, PATH: `${HELDRM}:${process.env.PATH}` })))
    const entered = (existsSync(LOG) ? readFileSync(LOG, 'utf8') : '').split('\n').filter((l) => l.startsWith('in')).length
    return [shell, { depth: depth(LOG), entered, held: existsSync(join(RMT, '.lock.1')), left: existsSync(join(D, '.lock')) || existsSync(join(D, '.lock.brk')) }]
  }))
  // The two kinds of trial run side by side, each kind one trial after another, each trial in a directory
  // of its own: never more than two trials at once, and never the two no-pid trials together (all 16 of
  // their writers poll the mutex through the writer's 5-s age, which loads the CPU)
  const kinds = [['a dead pid', '99999\n', 6], ['no pid (its writer killed between mkdir and writing it)', null, 2]]
  const tallies = await Promise.all(kinds.map(async ([, plant, trials]) => {
    let overlaps = 0, litter = 0, entered = 0
    for (let i = 0; i < trials; i++) {
      const D = fresh('mx'), LOG = join(D, 'cs.log')
      mkdirSync(join(D, '.lock.brk')); if (plant) writeFileSync(join(D, '.lock.brk', 'pid'), plant)
      await Promise.all(Array.from({ length: 16 }, (_, k) => runAsync(SH[SHELLS[(i + k) % SHELLS.length]], instr(D, LOG), UNHURRIED, PAST_GIVE_UP)))
      if (depth(LOG) > 1) overlaps++
      if (existsSync(join(D, '.lock')) || existsSync(join(D, '.lock.brk'))) litter++
      entered += (existsSync(LOG) ? readFileSync(LOG, 'utf8') : '').split('\n').filter((l) => l.startsWith('in')).length
    }
    return { overlaps, litter, entered }
  }))
  kinds.forEach(([what, , trials], j) => {
    const { overlaps, litter, entered } = tallies[j]
    section(`U-6a · 16 writers at once, a stale .lock.brk with ${what} planted, ${trials} trials: never two inside, nothing left`)
    eq({ overlaps, litter }, { overlaps: 0, litter: 0 }, `${trials} trials × 16 writers (${SHELLS.join('/')}): no overlap, no lock or mutex left`)
    ok(entered === trials * 16, `every writer got in (${entered}/${trials * 16})`)
  })
  section('U-6b · a mutex held by a live writer is never broken, however long it is held')
  const { held, out } = await u6b
  ok(held, 'after 7 s (past the old 5-s timer) the live holder still has it')
  ok(/^RUNJSON ok$/m.test(out), 'its holder gone, the writer breaks it at once and writes')
  // Without `date +%s` the writer's seconds are its naps, 20 to the second: each nap is written down
  // with whose lock stands then (napsIn), and the break is checked in naps, not in wall time. The
  // holder's lock must stand through the first second's 20 naps, and fall before the give-up's 40
  const counted = (stale, life) => Promise.all(SHELLS.map(async (shell) => {
    const D = fresh('lk')
    const holder = spawn('sleep', [life])
    mkdirSync(join(D, '.lock')); writeFileSync(join(D, '.lock', 'pid'), `${holder.pid}\n`)
    const sleeps = napsIn(D)
    const r = await runAsync(SH[shell], retarget(script, D), { GRIMOIRE_LOCK_STALE: stale, PATH: `${sleeps.dir}:${NODATE}:${process.env.PATH}` })
    holder.kill()
    const naps = sleeps.naps()
    const stood = naps.every(([, lock]) => lock === `held:${holder.pid}`)
    return [shell, { ...r, n: naps.length, ok: /^RUNJSON ok$/m.test(r.out) && stood && naps.length >= 20 && naps.length < 40 && !existsSync(join(D, '.lock')) && !existsSync(join(D, '.lock.brk')) }]
  }))
  const u6c = counted('0', '30')
  const u6d = counted('1', '60')
  section('U-6c · GRIMOIRE_LOCK_STALE=0 is 1: a lock held by a live pid is not broken at once (timed in counted naps: whole-second clocks blur 0 and 1)')
  for (const [shell, { ok: good, n }] of await u6c) ok(good, `${shell}: the holder's lock stood through ${n} naps, then broken (20 naps: the 1-s floor, under the 40 of the give-up), written, nothing left`)
  section('U-6d · without `date +%s` the wait still ends: the naps are counted')
  for (const [shell, { ok: good, n }] of await u6d) ok(good, `${shell}: the live holder's lock broken after ${n} counted naps (it waited forever), written, nothing left`)
  section('U-6e · a run directory with a backslash in its path: landed.jsonl still holds each task once')
  for (const [shell, ids] of await u6e) ok(ids.length === 3 && new Set(ids).size === 3, `${shell}: ${ids.length} lines for 3 tasks, each once (awk reads the path from ENVIRON, not -v)`)
  section('U-6f · a stale mutex is taken over by one waiter, never removed by two: a late remove cannot let two writers in around a dead lock')
  for (const [shell, { depth: d, entered, held, left }] of await u6f) ok(d === 1 && entered === 2 && held && !left, `${shell}: ${d} inside at most, ${entered}/2 got in, the dead lock broken through the held rm (${held}), nothing left (${!left})`)
}

// ══════════════ U-6g · a writer whose pid cannot be written still holds the lock it made ══════════════
// The writer creates the lock's pid file with noclobber and writes its pid through that same open. A
// write that fails (a full disk) leaves the file empty and the lock still this writer's: it holds it,
// and the lock, with no pid in it, is broken after GRIMOIRE_LOCK_STALE like any lock held by no pid.
// Taking that failed write for a lock not held kept the writer waiting on its own lock, then writing
// without it at twice the stale age. The failing write is an `echo` that fails for this shell's pid
// while the writer takes the lock (no shell lets a file be created and its write fail on demand).
{
  const WRITER = readFileSync(new URL('../scripts/journal-writer.sh', import.meta.url), 'utf8')
  const FAILPID = 'echo() { if [ "${PF:-}" = 1 ] && [ "$1" = "$$" ]; then return 1; fi; command echo "$@"; }\n'
  const failing = WRITER.replace('own "$L"', () => '{ PF=1; own "$L"; _pf=$?; PF=; (exit $_pf); }')
  section('U-6g · a pid write that fails: the writer holds the lock it made at once, and leaves it with no pid')
  ok(failing !== WRITER, 'the writer takes its lock with own "$L"')
  const runs = await Promise.all(SHELLS.map(async (shell) => {
    const D = fresh('nopid'), LOG = join(D, 'held.log')
    const text = retarget(script, D).replace('\n. "$W"\n', () => `\n${FAILPID}${failing}`).replace('PREV=$(sed', () => `echo "held $HELD" >> '${LOG}'\nPREV=$(sed`)
    const t0 = Date.now()
    await runAsync(SH[shell], text, { GRIMOIRE_LOCK_STALE: '3' })
    const pid = join(D, '.lock', 'pid')
    return [shell, { held: existsSync(LOG) ? readFileSync(LOG, 'utf8').trim() : '', sec: (Date.now() - t0) / 1000, pid: existsSync(pid) ? readFileSync(pid, 'utf8') : null }]
  }))
  // held 1 only where the lock counts as held: a writer that took it for not held marks held 0, at twice the stale age
  for (const [shell, { held, sec, pid }] of runs) ok(held === 'held 1' && pid === '', `${shell}: ${held || 'no mark'} after ${sec.toFixed(1)} s (the stale age is 3 s), the lock left with an empty pid for the next writer to break (${JSON.stringify(pid)})`)
}

// ══════════════ U-7 · a task a replan invented, from the marker ══════════════
{
  const tok = (runId) => b64(JSON.stringify({ version: 2, runId, project: 'PROJ-700', repo: 'api', runBranch: RUN_BRANCH, attempt: 1, lastSeq: 9, landedTasks: [['PROJ-1', 'aaaaaaa'], ['1.2', 'bbbbbbb'], ['#9', 'bbbbbbb']], replan: ['1.2', '#9'] }), 0)
  const index = (runId) => ({ prState: [{ repo: 'api', url: PR_URL, state: 'OPEN', isDraft: true, marker: tok(runId), len: tok(runId).length, sum: cksum(tok(runId)) }], reconcile: ['PROJ-1', '1.2', '#9'].map((id) => ({ id, repo: 'api', sha: id === 'PROJ-1' ? 'aaaaaaa' : 'bbbbbbb', onBranch: true, inBase: 'no' })), runBranches: [{ repo: 'api', local: 'bbbbbbb', remote: 'bbbbbbb', sync: 'same', fetch: 'ok' }] })
  const same = await run('U-7a · another machine, the marker alone: the replan\'s task is absorbed when the marker is this runId\'s', [T('PROJ-1')], happy, { args: { ...QUIET, runId: 'run-r' }, index: index('run-r') })
  eq(same.result.resumedLanded.map((x) => x.id).sort(), ['1.2', 'PROJ-1'], 'PROJ-1 and 1.2 absorbed; #9 (it reads as an issue reference) never')
  const other = await run('U-7b · a marker of another runId: its replan tasks are not taken', [T('PROJ-1')], happy, { args: { ...QUIET, runId: 'run-r' }, index: index('run-other') })
  eq(other.result.resumedLanded.map((x) => x.id), ['PROJ-1'], 'only the project\'s issue')
  const ships = []
  await run('U-7c · the marker a run writes lists the replan tasks it holds', [T('PROJ-1'), T('PROJ-2')],
    by({ 'impl:PROJ-2': impl('ccccccc', 'bbbbbbb'), 'ship:api#1': (p) => { ships.push(p); return { pushed: true, remoteHead: 'ccccccc', prUrl: PR_URL, draft: true } } }),
    { args: { ...QUIET, runId: 'run-r', resumeState: { version: 2, runId: 'run-r', attempt: 1, lastSeq: 9, landedTasks: [{ id: 'PROJ-1', repo: 'api', headSha: 'aaaaaaa' }, { id: '1.2', repo: 'api', headSha: 'bbbbbbb', replan: true }] } }, index: { reconcile: [{ id: 'PROJ-1', repo: 'api', sha: 'aaaaaaa', onBranch: true, inBase: 'no' }, { id: '1.2', repo: 'api', sha: 'bbbbbbb', onBranch: true, inBase: 'no' }], runBranches: [{ repo: 'api', local: 'bbbbbbb', remote: 'bbbbbbb', sync: 'same', fetch: 'ok' }] }, quiet: true })
  const line = (heredocs(ships[0] || '')[0] || '').split('\n').find((l) => l.startsWith('<!-- grimoire:state ')) || ''
  const st = JSON.parse(unb64((/v1 (\S+) -->/.exec(line) || [])[1] || 'e30='))
  eq(st.replan, ['1.2'], 'the marker: replan ["1.2"]')
}

// ══════════════ U-8 · a newer marker's counters, when asked ══════════════
{
  const local = { version: 2, attempt: 1, lastSeq: 3, replansUsed: 0, landedTasks: [] }
  const tok = b64(JSON.stringify({ version: 2, runId: 'run-n', project: 'PROJ-700', repo: 'api', runBranch: RUN_BRANCH, attempt: 900, lastSeq: 4000, replansUsed: 2, landedTasks: [] }), 0)
  const index = { prState: [{ repo: 'api', url: PR_URL, state: 'OPEN', isDraft: true, marker: tok, len: tok.length, sum: cksum(tok) }], runBranches: [{ repo: 'api', local: 'bbbbbbb', remote: 'bbbbbbb', sync: 'same', fetch: 'ok' }] }
  const off = await run('U-8a · by default the local checkpoint\'s counters stay, and the log says how to take the marker\'s', [T('PROJ-1')], by({ 'impl:PROJ-1': BLOCKED }), { args: { ...QUIET, maxReplans: 2, resumeState: local }, index })
  ok(off.labels.includes('replan#1') && off.logs.some((l) => /the counters stay the resumeState's \(this machine's run\.json may be behind another machine's: if that run is yours, relaunch with \{trustNewerMarker: true\}/.test(l)), 'a replan runs; the log names {trustNewerMarker: true}')
  const on = await run('U-8b · {trustNewerMarker: true}: the higher of each counter is taken', [T('PROJ-1')], by({ 'impl:PROJ-1': BLOCKED }), { args: { ...QUIET, maxReplans: 2, resumeState: local, trustNewerMarker: true }, index })
  ok(!on.labels.includes('replan#1') && /exhausted replan budget \(2\)/.test((on.result.halt || {}).reason || '') && on.logs.some((l) => /trustNewerMarker: the higher of each counter is taken/.test(l)), 'the 2 replans the other machine spent count: no replan, the budget is exhausted')
}

// ══════════════ U-9 · the end of a run writes every landed detail ══════════════
{
  journals.length = 0
  const D = fresh('tel9')
  // the writer confirms no landed delta until the run is over (a receipt it kept losing): 12 details are unconfirmed at the end
  const confirmed = new Set()
  const r = await run('U-9 · 12 landed details still unconfirmed at the end: the final chunk carries 8, the rest follow until each is confirmed', Array.from({ length: 12 }, (_, k) => T(`PROJ-${k + 1}`)),
    (label, p) => {
      if (!label.startsWith('journal#')) return happy(label)
      const res = landedWriter(label, p)
      const ended = heredocs(p)[0].includes('"type":"run.end"') || heredocs(p)[0].includes('"type":"landed.flush"')
      if (ended) for (const l of (payloadOf(p, 'landed') || '').trim().split('\n').filter(Boolean)) confirmed.add(JSON.parse(l).id)
      return ended ? res : { ...res, landed: 0 }
    }, { args: { ...QUIET, runId: 'run-9', telemetry: { dir: D, flushEvery: 1000 } } })
  ok(confirmed.size === 12, `${confirmed.size} of 12 details confirmed by the end (the final chunk alone carried 8)`)
  const events = journals.flatMap((p) => heredocs(p)[0].trim().split('\n').map((l) => JSON.parse(l).type))
  ok(events.includes('run.end') && events.indexOf('landed.flush') > events.indexOf('run.end'), 'a `landed.flush` chunk after run.end carried the rest')
  ok(r.result.telemetry.journal && r.result.telemetry.journal.lost === 0, 'no chunk lost')
}

// ══════════════ U-10 · the ship lock's wait ends without `date +%s` ══════════════
{
  section('U-10 · a ship lock held by a live ship, and no `date +%s`: LOCK busy after the wait, counted in 1-s sleeps')
  await perShell(async (SHELL, { ok }) => {
    const X = sandbox()
    const c1 = X.commit('c1')
    const land = scriptOf((await getScripts(X, c1)).land)
    const { prefix, close } = lockPrefix(land)
    const holder = spawn('sleep', ['60'])
    const LK = join(X.W, '.git', 'grimoire-ship-api.lock')
    rmSync(LK, { recursive: true, force: true }); mkdirSync(LK, { recursive: true }); writeFileSync(join(LK, 'owner'), `${holder.pid} ${Math.floor(Date.now() / 1000)} ship\n`)
    const sleeps = logged('sleep') // the wait, counted in its sleeps: LOCK busy once they add up to the 2 s it may wait
    const r = await execA(X, SHELL, `${prefix}\nif shiplock ship; then echo GOT; shipunlock; fi${close}`, { GRIMOIRE_SHIP_LOCK_WAIT: '2', PATH: `${sleeps.dir}:${NODATE}:${X.BIN}:${process.env.PATH}` }, { timeout: 120000, killSignal: 'SIGKILL' })
    holder.kill()
    const slept = sleeps.calls()
    ok(r.signal === null && /^LOCK busy: held by ship /m.test(r.out) && slept.join() === '1,1', `${SHELL}: LOCK busy after ${slept.length} counted sleep(s) of ${[...new Set(slept)].join(', ') || 'none'} s, the 2 s it may wait (it waited forever)`)
    X.done()
  })
}

rmSync(TMP, { recursive: true, force: true })
console.log(`\n${PASS} passed · ${FAIL} failed`)
if (FAIL) process.exit(1)
