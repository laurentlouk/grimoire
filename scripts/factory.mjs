#!/usr/bin/env node
// grimoire · factory: where a factory stands, and the one thing to do next (skills/factory/SKILL.md).
// A conversation forgets, and a step that ended well reads like the end. This reads the files instead:
// the prototype, its video, the owner's pick, the run, the done check, the last video. Only exit 0 is over.
//
//   node scripts/factory.mjs next --prototype docs/prototypes/<id> [--root <project>] [--json]
//
// Exit 0: over, both videos made and everything built. 1: something is left, and it says what. 3: only the
// owner can go on (the pick, or two prototypes that failed). 2: a bad call, or a file that does not read.
// Read-only. Plain Node, no dependency.
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig, mainCheckout } from './project-config.mjs'
import { pickOf, videoVerdict } from './done.mjs'

class BadCall extends Error {}
const bad = (why) => { throw new BadCall(why) }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const mtime = (file) => { try { return statSync(file).mtimeMs } catch { return 0 } }
function readJson(file) {
  if (!existsSync(file)) return null
  let v
  try { v = JSON.parse(readFileSync(file, 'utf8')) } catch { bad(`${file} is not JSON`) }
  return isObj(v) ? v : bad(`${file} is not a JSON object`)
}

/** Why there is no such video, or null: a whole MP4 (a cut one has no index), made after what it tells. */
export function videoFault(file, since = 0) {
  if (!existsSync(file)) return 'it is not made yet'
  const boxes = []
  const fd = openSync(file, 'r')
  try {
    const { size } = statSync(file), head = Buffer.alloc(16)
    for (let at = 0; at + 8 <= size;) {
      const n = readSync(fd, head, 0, 16, at)
      const wide = head.readUInt32BE(0) === 1 && n === 16
      const length = wide ? Number(head.readBigUInt64BE(8)) : head.readUInt32BE(0) || size - at
      if (length < 8 || at + length > size) break
      boxes.push(head.toString('latin1', 4, 8))
      at += length
    }
  } finally { closeSync(fd) }
  if (!['ftyp', 'moov', 'mdat'].every((b) => boxes.includes(b))) return 'its file is cut, or is no video'
  return mtime(file) < since ? 'it was made before the last thing it tells' : null
}

/** The runs built from this pick, by `conduct` or by the closed loop, the newest last. */
function runsOf(runs, pick) {
  let names = []
  try { names = readdirSync(runs) } catch { return [] }
  return names.flatMap((n) => {
    const dir = path.join(runs, n), s = readJson(path.join(dir, 'conduct.json'))
    if (s) return pickOf(s.spec) === pick ? [{ ...s, dir }] : []
    const spec = ['result.json', 'preview.json'].map((f) => readJson(path.join(dir, f))?.inputs?.specPath).find(Boolean)
    const run = spec && pickOf(spec) === pick ? readJson(path.join(dir, 'run.json')) : null
    return run ? [{ runId: n, status: run.status, startedAt: run.startedAt, halt: run.summary?.halt, loop: true, dir }] : []
  }).sort((a, b) => (String(a.startedAt) < String(b.startedAt) ? -1 : 1))
}

/** { step, who: 'you' | 'owner' | null, why, run? }: the next step, or over. */
export function nextStep(folder, root) {
  const id = path.basename(folder)
  const prototype = readJson(path.join(folder, 'prototype.json'))
  if (!prototype) return { step: 'prototype', who: 'you', why: `${folder} has no prototype.json: run the prototype skill` }
  const built = ['a', 'b'].filter((v) => { const x = prototype.variants?.[v]; return isObj(x) && x.stoppedBy !== 'failed' && x.built > 0 })
  if (!built.length) return { step: 'failed', who: 'owner', why: 'no variant built anything: tell the owner why' }
  const home = mainCheckout(root) ?? root
  const reels = [...new Set([root, home])].map((r) => path.join(r, '.grimoire', 'reels'))
  /** The video in the first place that has a good one; else why the place that has its folder has none. */
  const video = (dir, file, since) => {
    const faults = reels.map((r) => { const at = path.join(r, dir); return videoFault(path.join(at, file), Math.max(since, mtime(path.join(at, 'facts.json')), mtime(path.join(at, 'reel.json')))) })
    return faults.includes(null) ? null : faults.find((f) => f !== 'it is not made yet') ?? faults[0]
  }
  const pick = readJson(path.join(folder, 'pick.json'))
  const inFault = video(`${id}-in`, 'video-in.mp4', 0)
  if (inFault) return { step: 'video-in', who: 'you', why: `video in: ${inFault}` }
  if (!pick) return { step: 'pick', who: 'owner', why: 'the pick question has no answer yet: ask it' }
  if (pick.pick === 'neither') return { step: 'round', who: 'you', why: 'the owner wants neither: a new round, in a folder of its own' }
  if (!['a', 'b'].includes(pick.pick)) bad(`${path.join(folder, 'pick.json')} holds no pick`)
  const { config, error } = loadConfig(root)
  if (error) bad(error)
  const run = runsOf(path.resolve(home, config.telemetry?.dir || '.grimoire/runs'), `${id}/${pick.pick}`).at(-1)
  if (!run) return { step: 'build', who: 'you', why: `${pick.pick.toUpperCase()} is picked, and nothing builds it: to-plan, to-issues, then conduct` }
  const at = { run: run.runId }
  if (run.status === 'running') return { step: 'build', who: 'you', why: run.loop ? `${run.runId} is a run of the closed loop, not ended: orchestrate goes on with it` : `${run.runId} is under way: do what \`conduct.mjs next --run ${run.runId}\` says`, ...at }
  if (run.status === 'halted') return { step: 'build', who: 'you', why: `${run.runId} was stopped (${run.halt?.reason ?? (typeof run.halt === 'string' ? run.halt : 'no reason kept')}): settle that, then ${run.loop ? 'launch orchestrate on it again' : `\`conduct.mjs reopen --run ${run.runId}\``}`, ...at }
  const done = videoVerdict(run.dir, root)
  const asItIs = run.approvals?.includes('unfinished') // the owner's word: the video says that it is not finished
  if (!done.ok && !asItIs) return { step: 'check', who: 'you', why: `not everything is built: ${done.why}`, ...at }
  const outFault = video(`${run.runId}-out`, 'video-out.mp4', mtime(path.join(run.dir, 'landed.jsonl')))
  if (outFault) return { step: 'video-out', who: 'you', why: `video out: ${outFault}`, ...at }
  return { step: 'over', who: null, why: asItIs && !done.ok ? 'both videos are made, and the owner took the build as it is' : 'everything is built, and both videos are made', ...at }
}

export function main(argv, say = (x) => process.stdout.write(`${x}\n`)) {
  try {
    const [cmd, ...rest] = argv
    if (cmd !== 'next') bad('usage: node scripts/factory.mjs next --prototype docs/prototypes/<id> [--root <project>] [--json]')
    const o = {}
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--json') o.json = true
      else if (['--prototype', '--root'].includes(rest[i]) && rest[i + 1] && !rest[i + 1].startsWith('--')) { o[rest[i].slice(2)] = rest[i + 1]; i++ }
      else bad(`${rest[i]}: not known, or it needs a value`)
    }
    const root = path.resolve(o.root ?? '.')
    const folder = path.resolve(root, o.prototype ?? bad('--prototype is required'))
    if (!existsSync(folder)) bad(`no such folder: ${folder}`)
    const n = nextStep(folder, root)
    say(o.json ? JSON.stringify(n, null, 2) : `${n.step === 'over' ? 'over' : `next: ${n.step}${n.who === 'owner' ? ' (the owner)' : ''}`} · ${n.why}`)
    return n.who === null ? 0 : n.who === 'owner' ? 3 : 1
  } catch (e) {
    if (!(e instanceof BadCall)) throw e
    process.stderr.write(`factory: ${e.message}\n`)
    return 2
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2))
