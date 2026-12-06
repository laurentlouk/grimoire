// grimoire · tests for `reel film ios` (src/reel/film.ts, spec D13): a native iOS app's user flow,
// filmed on the simulator while its UI test replays it. A fake `xcrun` and a fake `xcodebuild` on PATH
// stand in for Xcode; each writes what it did, and when, to a journal. The fake recorder writes its
// movie with the real FFmpeg once it gets SIGINT, as simctl finalizes its file then.
//   • the recording starts, and only then the test; it stops after the test; the clip is trimmed and stored;
//   • a simulator that is shut down is booted first; one that does not exist is named;
//   • a failed test stops the recording and keeps no clip, its failure named;
//   • a recorder that never starts times out, named, and the test never runs;
//   • SIGTERM mid-test kills the recorder and the test, and leaves nothing behind;
//   • a bad call.
//   Run:  node tools/reel/tests/film.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { HAS_FFMPEG, REEL, needs, probe, runCli, temp } from './support.mjs'

const skip = needs(HAS_FFMPEG, 'FFmpeg')
const TEST = 'ShopUITests/CheckoutFlowTests/testCheckout'
const CASE = '-[ShopUITests.CheckoutFlowTests testCheckout]'
const UDID = 'FAKE-0001-UDID'

/** The fake `xcrun simctl`: lists its devices, boots one, and records until SIGINT (FAKE_NO_START: never starts). */
const FAKE_XCRUN = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const log = (line) => appendFileSync(process.env.FAKE_LOG, line + '\\n')
const args = process.argv.slice(2)
if (args[0] !== 'simctl') process.exit(64)
if (args[1] === 'list') {
  process.stdout.write(process.env.FAKE_DEVICES)
  process.exit(0)
}
if (args[1] === 'bootstatus') {
  log('boot ' + process.pid + ' ' + args.slice(2).join(' '))
  process.exit(0)
}
if (args[1] === 'io' && args[3] === 'recordVideo') {
  const file = args[args.length - 1]
  log('record-start ' + process.pid + ' ' + args.slice(2).join(' '))
  process.on('SIGINT', () => {
    const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=120x260:rate=30', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '4', '-f', 'mov', file])
    log('record-stop ' + process.pid + ' ' + r.status)
    process.exit(r.status === 0 ? 0 : 1)
  })
  if (process.env.FAKE_NO_START !== '1') setTimeout(() => { log('record-ready ' + process.pid); process.stderr.write('Recording started\\n') }, 150)
  setInterval(() => {}, 1000)
} else process.exit(64)
`

/**
 * The fake \`xcodebuild test\`: one test case, passed, failed (FAKE_TEST_FAIL) or never ending (FAKE_TEST_HANG),
 * FAKE_TEST_MS long (400 by default). With FAKE_BUFFERED, it holds its output until it exits, as
 * Foundation buffers a pipe, unless NSUnbufferedIO=YES.
 */
const FAKE_XCODEBUILD = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const log = (line) => appendFileSync(process.env.FAKE_LOG, line + '\\n')
const held = process.env.FAKE_BUFFERED === '1' && process.env.NSUnbufferedIO !== 'YES' ? [] : null
const say = (line) => (held ? held.push(line) : console.log(line))
const exit = (code) => {
  if (held) process.stdout.write(held.join('\\n') + '\\n')
  process.exitCode = code
}
log('test-start ' + process.pid + ' ' + process.argv.slice(2).join(' ') + ' unbuffered=' + (process.env.NSUnbufferedIO || ''))
say('Command line invocation: xcodebuild ' + process.argv.slice(2).join(' '))
say("Test Case '${CASE}' started.")
if (process.env.FAKE_TEST_HANG === '1') setInterval(() => {}, 1000)
else setTimeout(() => {
  if (process.env.FAKE_TEST_FAIL === '1') {
    say('/work/ShopUITests/CheckoutFlowTests.swift:14: error: ${CASE} : XCTAssertTrue failed - the Pay button is not shown')
    say("Test Case '${CASE}' failed (0.400 seconds).")
    say('** TEST FAILED **')
    log('test-end ' + process.pid + ' 65')
    return exit(65)
  }
  say("Test Case '${CASE}' passed (0.400 seconds).")
  say('** TEST SUCCEEDED **')
  log('test-end ' + process.pid + ' 0')
  exit(0)
}, Number(process.env.FAKE_TEST_MS || 400))
`

const devices = (...list) => JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-2': list.map(([name, udid, state]) => ({ udid, name, state, isAvailable: true })) } })

/** A temp folder with the fakes, a stand-in Xcode project, and the environment that puts them on PATH. */
function xcode({ deviceList = devices(['iPhone Test', UDID, 'Booted']), extra = {} } = {}) {
  const dir = temp('film')
  const bin = path.join(dir, 'bin')
  mkdirSync(bin)
  for (const [name, body] of [['xcrun', FAKE_XCRUN], ['xcodebuild', FAKE_XCODEBUILD]]) {
    writeFileSync(path.join(bin, name), body)
    chmodSync(path.join(bin, name), 0o755)
  }
  const project = path.join(dir, 'ios', 'Shop.xcodeproj')
  mkdirSync(project, { recursive: true })
  const journal = path.join(dir, 'journal.log')
  writeFileSync(journal, '')
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: journal, FAKE_DEVICES: deviceList, REEL_WAIT_LOCKS: '', ...extra }
  const out = path.join(dir, 'clips', 'checkout.mp4')
  const args = ['film', 'ios', '--project', project, '--scheme', 'Shop', '--test', TEST, '--device', 'iPhone Test', '--out', out]
  /** What the fakes did, in order: [event, pid, rest]. */
  const events = () => readFileSync(journal, 'utf8').split('\n').filter(Boolean).map((l) => { const [event, pid, ...rest] = l.split(' '); return [event, Number(pid), rest.join(' ')] })
  return { dir, project, out, env, args, events }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** The files the clip's folder holds, when it exists. */
const filesIn = (dir) => (existsSync(dir) ? readdirSync(dir) : [])

test('reel film ios: the recording starts, then the test replays the flow; the recording stops after it, and the clip is trimmed and stored', { skip }, async () => {
  const x = xcode()
  const r = await runCli(x.args, x.env)
  assert.equal(r.code, 0, r.stderr)
  const ev = x.events()
  // the order is the behaviour: no test before the recorder says it started, no stop before the test ends
  assert.deepEqual(ev.map(([e]) => e), ['record-start', 'record-ready', 'test-start', 'test-end', 'record-stop'])
  const [, recorder, recordArgs] = ev[0]
  assert.match(recordArgs, new RegExp(`^${UDID} recordVideo --codec=h264 --force /.+\\.mov$`))
  assert.equal(ev[4][1], recorder)
  assert.equal(ev[2][2], `test -project ${x.project} -scheme Shop -destination platform=iOS Simulator,id=${UDID} -only-testing:${TEST} -parallel-testing-enabled NO unbuffered=YES`)
  // the clip: H.264, trimmed to the test's span (the fake recorder's movie lasts 3 s)
  const p = probe(x.out)
  const seconds = Number(p.format.duration)
  assert.ok(seconds > 0.3 && seconds < 2.9, `the clip lasts ${seconds} s`)
  assert.deepEqual(p.streams.map((s) => s.codec_type), ['video'])
  assert.deepEqual(filesIn(path.dirname(x.out)), ['checkout.mp4'])
  // the recorder's movie went with the work folder
  assert.equal(existsSync(path.dirname(recordArgs.split(' ').at(-1))), false)
  assert.match(r.stdout, new RegExp(`reel: filmed ${x.out.replace(/[.]/g, '\\.')} \\(\\d+\\.\\d s of ${TEST}\\)`))
  assert.match(r.stderr, /reel: recording iPhone Test \(FAKE-0001-UDID\)/)
})

test('xcodebuild runs unbuffered: a test that would print only when it exits is still trimmed to its own span', { skip }, async () => {
  // the test lasts 1.8 s of the recorder's 3 s movie: held back to its exit, its start would read 1.8 s late
  const x = xcode({ extra: { FAKE_BUFFERED: '1', FAKE_TEST_MS: '1800' } })
  const r = await runCli(x.args, x.env)
  assert.equal(r.code, 0, r.stderr)
  const seconds = Number(probe(x.out).format.duration)
  assert.ok(seconds >= 2.2, `the clip lasts ${seconds} s: it holds the whole test`)
})

test('a failed test stops the recording too, keeps no clip, and names the failure', { skip }, async () => {
  const x = xcode({ extra: { FAKE_TEST_FAIL: '1' } })
  const r = await runCli(x.args, x.env)
  assert.equal(r.code, 1)
  assert.deepEqual(x.events().map(([e]) => e), ['record-start', 'record-ready', 'test-start', 'test-end', 'record-stop'])
  assert.match(r.stderr, /reel: the film failed: the flow's test failed: xcodebuild test exited 65, so no clip is kept: .*XCTAssertTrue failed - the Pay button is not shown/)
  assert.match(r.stderr, /Test Case '-\[ShopUITests\.CheckoutFlowTests testCheckout\]' failed/)
  assert.deepEqual(filesIn(path.dirname(x.out)), [])
  assert.equal(existsSync(path.dirname(x.events()[0][2].split(' ').at(-1))), false)
})

test('a recorder that never starts times out, named, and the test never runs', { skip }, async () => {
  const x = xcode({ extra: { FAKE_NO_START: '1', REEL_FILM_START_TIMEOUT: '1' } })
  const r = await runCli(x.args, x.env)
  assert.equal(r.code, 1)
  assert.match(r.stderr, /reel: the film failed: the recorder did not start within 1 s: xcrun simctl io recordVideo printed no "Recording started" \(REEL_FILM_START_TIMEOUT sets the wait\)/)
  const ev = x.events()
  assert.deepEqual(ev.map(([e]) => e), ['record-start'])
  assert.equal(alive(ev[0][1]), false, 'the recorder is killed')
  assert.deepEqual(filesIn(path.dirname(x.out)), [])
})

test('the simulator: a shut-down one is booted before the recording; one that does not exist is named; `booted` is the booted one', { skip }, async () => {
  const shut = xcode({ deviceList: devices(['iPhone Test', UDID, 'Shutdown']) })
  const r = await runCli(shut.args, shut.env)
  assert.equal(r.code, 0, r.stderr)
  assert.deepEqual(shut.events().map(([e, , rest]) => (e === 'boot' ? `boot ${rest}` : e)), [`boot ${UDID} -b`, 'record-start', 'record-ready', 'test-start', 'test-end', 'record-stop'])
  assert.match(r.stderr, /reel: booting iPhone Test \(FAKE-0001-UDID\)/)

  const none = xcode({ deviceList: devices(['iPhone Test', UDID, 'Shutdown'], ['iPad Test', 'FAKE-0002-UDID', 'Booted']) })
  const missing = await runCli(none.args.map((a) => (a === 'iPhone Test' ? 'iPhone Gone' : a)), none.env)
  assert.equal(missing.code, 1)
  assert.match(missing.stderr, /reel: the film failed: no available simulator is called "iPhone Gone" \(available: iPhone Test \(shutdown\), iPad Test \(booted\)\)/)
  assert.deepEqual(none.events(), [])

  // `booted` and a UDID name one too: here the booted iPad, never the shut-down iPhone
  const booted = await runCli(none.args.map((a) => (a === 'iPhone Test' ? 'booted' : a)), none.env)
  assert.equal(booted.code, 0, booted.stderr)
  assert.match(none.events()[0][2], /^FAKE-0002-UDID recordVideo/)
})

test('SIGTERM mid-test kills the recorder and the test, and leaves no clip and no work folder behind', { skip }, async () => {
  const x = xcode({ extra: { FAKE_TEST_HANG: '1' } })
  const child = spawn(process.execPath, [REEL, ...x.args], { env: x.env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d))
  const closed = new Promise((done) => child.on('close', (code) => done(code)))
  for (let i = 0; i < 200 && !x.events().some(([e]) => e === 'test-start'); i++) await new Promise((r) => setTimeout(r, 50))
  child.kill('SIGTERM')
  assert.equal(await closed, 143)
  assert.match(stderr, /reel: stopped by SIGTERM/)
  const ev = x.events()
  const recorder = ev.find(([e]) => e === 'record-start')
  const xcodebuild = ev.find(([e]) => e === 'test-start')
  assert.equal(alive(recorder[1]), false, 'the recorder is killed')
  assert.equal(alive(xcodebuild[1]), false, 'xcodebuild is killed')
  assert.deepEqual(filesIn(path.dirname(x.out)), [])
  assert.equal(existsSync(path.dirname(recorder[2].split(' ').at(-1))), false)
})

test('a bad call: a missing option, a project that is no Xcode project, a test that names no class, a clip that is no MP4', async () => {
  const x = xcode()
  const without = (flag) => {
    const i = x.args.indexOf(flag)
    return [...x.args.slice(0, i), ...x.args.slice(i + 2)]
  }
  const swap = (flag, value) => x.args.map((a, i) => (x.args[i - 1] === flag ? value : a))
  for (const [args, message] of [
    [without('--scheme'), /film ios needs --scheme/],
    [swap('--project', path.join(x.dir, 'Shop.txt')), /--project .*Shop\.txt: an \.xcodeproj or an \.xcworkspace/],
    [swap('--project', path.join(x.dir, 'Gone.xcodeproj')), /--project .*Gone\.xcodeproj: no such project/],
    [swap('--test', 'ShopUITests'), /--test ShopUITests: the flow's UI test as -only-testing names it/],
    [swap('--out', path.join(x.dir, 'clip.mov')), /--out .*clip\.mov: the clip is an \.mp4 file/],
    [['film', 'web', '--project', x.project], /only ios is filmed \(a web flow is a walk: reel walk <walk\.json> <out\.mp4>\)/],
    [[...x.args, '--speed', '2'], /--speed is not an option of film ios/],
    [[...x.args, 'constructor', 'x'], /constructor is not an option of film ios/],
  ]) {
    const r = await runCli(args, x.env)
    assert.equal(r.code, 2, `${args.join(' ')}: ${r.stderr}`)
    assert.match(r.stderr, message)
  }
  assert.deepEqual(x.events(), [])
})
