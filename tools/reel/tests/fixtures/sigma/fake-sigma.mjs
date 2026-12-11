#!/usr/bin/env node
// grimoire · a fake `sigma` for reel's tests, run as REEL_SIGMA. It never captures anything:
//   • `states` prints the hub's .fake-sigma-states.json when it holds one, else FAKE_SIGMA_STATES
//     (JSON), or fails as Sigma does when that is `error`;
//   • `recapture` copies the fixture capture (FAKE_SIGMA_CAPTURE) into the hub's capture folder,
//     sigma/captures/<app>, and records it as Sigma does: recaptures/latest.json, with this call's
//     `--since` and time. FAKE_SIGMA_RECAPTURE: ok (the default); fail (exit 1, nothing recorded);
//     stale (the fixture's record is left as it is: an earlier recapture's); sleep (it starts a
//     child, writes both pids to FAKE_SIGMA_PIDS, and captures forever, until it is killed).
//     FAKE_SIGMA_RECORD (JSON) is merged into the
//     record, as a preview's `preview`, `left` and `stale`. FAKE_SIGMA_DESIGN names the canvases the
//     recapture draws again: its <app>/ takes the place of the hub's sigma/design/<app>/, as Sigma
//     rewrites the app's canvas from the new trees (empty: the app canvas is gone). The app's canvas
//     is in the design folder the hub's sigma block names, resolved from the hub as Sigma does;
//   • `to-draw` lists the screens of the hub's app canvas whose frame is still marked to draw, as Sigma
//     does (--json): each with its brief, <capture>/draw/<state>/index.json, when that file exists.
//     FAKE_SIGMA_TO_DRAW=error: it fails as Sigma does.
// Each call is appended to FAKE_SIGMA_LOG: its command, arguments, folder, and the owner of Sigma's
// gate lock (SIGMA_GATE_LOCK_DIR) at that moment.
import { spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
/** The app's canvas folder: in the sigma block's design folder, from the hub, else sigma/design. */
const designOf = (hub, app) => {
  let design = 'sigma/design'
  try {
    const named = JSON.parse(readFileSync(path.join(hub, 'grimoire.config.json'), 'utf8')).sigma?.design
    if (typeof named === 'string' && named !== '') design = named
  } catch {}
  return path.join(path.resolve(hub, design), app)
}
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
  if (process.env.FAKE_SIGMA_DESIGN !== undefined) {
    const design = designOf(opt('--hub'), app)
    rmSync(design, { recursive: true, force: true })
    if (process.env.FAKE_SIGMA_DESIGN) cpSync(path.join(process.env.FAKE_SIGMA_DESIGN, app), design, { recursive: true })
  }
  const extra = process.env.FAKE_SIGMA_RECORD ? JSON.parse(process.env.FAKE_SIGMA_RECORD) : {}
  if (mode !== 'stale') writeFileSync(record, `${JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), ...extra, at: new Date().toISOString(), since: opt('--since') }, null, 2)}\n`)
  process.stdout.write(`${app}: 3 changed files reach 4 states, captured again, recorded in ${record}\n`)
  process.exit(0)
}
if (cmd === 'to-draw') {
  if (process.env.FAKE_SIGMA_TO_DRAW === 'error') {
    process.stderr.write('sigma to-draw: the hub has no sigma block\n')
    process.exit(1)
  }
  const app = opt('--app')
  const design = designOf(opt('--hub'), app)
  let states = []
  try {
    states = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8')).states
  } catch {}
  const list = states
    .filter((state) => state.kind === 'screen' && state.artboard && existsSync(path.join(design, state.artboard)))
    .filter((state) => {
      const html = readFileSync(path.join(design, state.artboard), 'utf8')
      const at = html.indexOf(`data-sigma-state="${state.id}"`)
      return at >= 0 && html.slice(at, html.indexOf('>', at)).includes('data-sigma-draw="to draw"')
    })
    .map((state) => {
      const brief = path.join(opt('--hub'), 'sigma', 'captures', app, 'draw', state.id, 'index.json')
      return { app, state: state.id, kind: 'screen', artboard: path.join(design, state.artboard), brief: existsSync(brief) ? brief : null }
    })
  process.stdout.write(`${JSON.stringify(list, null, 2)}\n`)
  process.exit(0)
}
process.stderr.write(`fake sigma: no command ${cmd}\n`)
process.exit(2)
