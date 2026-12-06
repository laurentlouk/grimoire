#!/usr/bin/env node
// grimoire · a fake `sigma` for reel's tests, run as REEL_SIGMA. It never captures anything:
//   • `states` prints FAKE_SIGMA_STATES (JSON), or fails as Sigma does when it is `error`;
//   • `recapture` copies the fixture capture (FAKE_SIGMA_CAPTURE) into the hub's capture folder,
//     sigma/captures/<app>, and records it as Sigma does: recaptures/latest.json, with this call's
//     `--since` and time. FAKE_SIGMA_RECAPTURE: ok (the default); fail (exit 1, nothing recorded);
//     stale (the fixture's record is left as it is: an earlier recapture's).
// Each call is appended to FAKE_SIGMA_LOG: its command, arguments, folder, and the owner of Sigma's
// gate lock (SIGMA_GATE_LOCK_DIR) at that moment.
import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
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
  process.stdout.write(`${process.env.FAKE_SIGMA_STATES}\n`)
  process.exit(0)
}
if (cmd === 'recapture') {
  const mode = process.env.FAKE_SIGMA_RECAPTURE ?? 'ok'
  const app = opt('--app')
  const capture = path.join(opt('--hub'), 'sigma', 'captures', app)
  const record = path.join(capture, 'recaptures', 'latest.json')
  process.stderr.write(`sigma recapture: ${app}: capturing 4 states again\n`)
  if (mode === 'fail') {
    process.stdout.write(`${app}: 3 changed files reach 4 states, the capture failed (exit 1): nothing recorded\n`)
    process.exit(1)
  }
  cpSync(process.env.FAKE_SIGMA_CAPTURE, capture, { recursive: true })
  if (mode !== 'stale') writeFileSync(record, `${JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), at: new Date().toISOString(), since: opt('--since') }, null, 2)}\n`)
  process.stdout.write(`${app}: 3 changed files reach 4 states, captured again, recorded in ${record}\n`)
  process.exit(0)
}
process.stderr.write(`fake sigma: no command ${cmd}\n`)
process.exit(2)
