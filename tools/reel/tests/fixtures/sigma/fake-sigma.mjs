#!/usr/bin/env node
// grimoire · a fake `sigma` for reel's tests, run as REEL_SIGMA. It never captures anything:
//   • `states` prints the hub's .fake-sigma-states.json when it holds one, else FAKE_SIGMA_STATES
//     (JSON), or fails as Sigma does when that is `error`;
//   • `recapture` copies the fixture capture (FAKE_SIGMA_CAPTURE) into the hub's capture folder,
//     sigma/captures/<app>, and records it as Sigma does: recaptures/latest.json, with this call's
//     `--since` and time. FAKE_SIGMA_RECAPTURE: ok (the default); fail (exit 1, nothing recorded);
//     stale (the fixture's record is left as it is: an earlier recapture's); sleep (it starts a
//     child, writes both pids to FAKE_SIGMA_PIDS, and captures forever, until it is killed).
//     FAKE_SIGMA_HUGE names a picture made over 16 MB once copied (a sparse file);
//     FAKE_SIGMA_UNREADABLE names one made unreadable; FAKE_SIGMA_RECORD (JSON) is merged into the
//     record, as a preview's `preview`, `left` and `stale`.
// Each call is appended to FAKE_SIGMA_LOG: its command, arguments, folder, and the owner of Sigma's
// gate lock (SIGMA_GATE_LOCK_DIR) at that moment.
import { spawn } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [cmd, ...args] = process.argv.slice(2)
const opt = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
let gate = null
try {
  gate = JSON.parse(readFileSync(path.join(process.env.SIGMA_GATE_LOCK_DIR ?? '/tmp/grimoire-sigma-gate.lock', 'owner'), 'utf8'))
} catch {}
if (process.env.FAKE_SIGMA_LOG) appendFileSync(process.env.FAKE_SIGMA_LOG, `${JSON.stringify({ cmd, args, cwd: process.cwd(), gate })}\n`)

if (cmd === 'states') {
  if (process.env.FAKE_SIGMA_STATES === 'error') {
    process.stderr.write('sigma states: git cannot compare with main: fatal: bad revision\n')
    process.exit(1)
  }
  // a hub that holds .fake-sigma-states.json answers with it (video in asks each variant's worktree)
  let own = null
  try {
    own = readFileSync(path.join(opt('--hub'), '.fake-sigma-states.json'), 'utf8').trim()
  } catch {}
  process.stdout.write(`${own ?? process.env.FAKE_SIGMA_STATES}\n`)
  process.exit(0)
}
if (cmd === 'recapture') {
  const mode = process.env.FAKE_SIGMA_RECAPTURE ?? 'ok'
  const app = opt('--app')
  const capture = path.join(opt('--hub'), 'sigma', 'captures', app)
  const record = path.join(capture, 'recaptures', 'latest.json')
  process.stderr.write(`sigma recapture: ${app}: capturing 4 states again\n`)
  if (mode === 'sleep') {
    const child = spawn('sleep', ['60'], { stdio: 'ignore' })
    writeFileSync(process.env.FAKE_SIGMA_PIDS, `${process.pid} ${child.pid}`)
    setInterval(() => {}, 1000)
    await new Promise(() => {})
  }
  if (mode === 'fail') {
    process.stdout.write(`${app}: 3 changed files reach 4 states, the capture failed (exit 1): nothing recorded\n`)
    process.exit(1)
  }
  cpSync(process.env.FAKE_SIGMA_CAPTURE, capture, { recursive: true })
  const picture = (hash) => path.join(capture, 'images', `${hash}.png`)
  if (process.env.FAKE_SIGMA_HUGE) truncateSync(picture(process.env.FAKE_SIGMA_HUGE), 16 * 1024 * 1024 + 1)
  if (process.env.FAKE_SIGMA_UNREADABLE) chmodSync(picture(process.env.FAKE_SIGMA_UNREADABLE), 0o000)
  const extra = process.env.FAKE_SIGMA_RECORD ? JSON.parse(process.env.FAKE_SIGMA_RECORD) : {}
  if (mode !== 'stale') writeFileSync(record, `${JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), ...extra, at: new Date().toISOString(), since: opt('--since') }, null, 2)}\n`)
  process.stdout.write(`${app}: 3 changed files reach 4 states, captured again, recorded in ${record}\n`)
  process.exit(0)
}
process.stderr.write(`fake sigma: no command ${cmd}\n`)
process.exit(2)
