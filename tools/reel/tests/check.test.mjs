// grimoire · tests for the pinned tools (spec D16), with fake binaries and a stand-in render: the
// versions read from fake binaries, FFmpeg's SSIM summary line parsed, and the check's course. The
// first check stores the reference. An unchanged check renders nothing. A changed version renders the
// reference and gives a verdict, passed or failed. A new engine stores it again. The reference renders
// as a stage, with title beats and every kind of move. Its before and after are of one size and differ
// in one box, so its ring is drawn. The real renders are in check-render.test.mjs.
//   Run:  node tools/reel/tests/check.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { HAS_FFMPEG, ROOT, fakeFfmpeg, fakeVoiceHome, needs, reel, renderEnv, runCli, temp } from './support.mjs'

test('the reference reel holds every scene kind, once, and holds as a storyboard', () => {
  const reference = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'reel', 'reference.json'), 'utf8'))
  const kinds = reference.chapters.flatMap((c) => c.scenes.map((s) => s.kind))
  assert.deepEqual([...kinds].sort(), [...reel.SCENE_KINDS].sort())
  assert.deepEqual(reel.checkReel(reference).problems, [])
})

test('the reference reel renders as a stage: two title beats, and a pan, a push and a pull, so the check covers the camera and its focus pulls', () => {
  const reference = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'reel', 'reference.json'), 'utf8'))
  const scenes = reel.planScenes(reference, path.join(ROOT, 'tools', 'reel'))
  reel.layout(scenes, reference.fps)
  const staged = reference.chapters.map((_, c) => reel.stage(scenes.filter((t) => t.chapter === c), reference.fps))
  // the first chapter opens on its title scene; the two others on their title beats
  assert.deepEqual(staged.map((s) => s.beats.map((b) => b.kind)), [
    ['title', 'points', 'decision'],
    ['chapter', 'bars', 'flow', 'stats'],
    ['chapter', 'compare', 'clip', 'stills', 'status', 'ask', 'html'],
  ])
  // after a title, the camera pushes; it pans onto each diagram; it pushes onto each screen; onto words it pushes and pulls in turn
  assert.deepEqual(staged.map((s) => s.moves.map((m) => m.kind)), [
    ['push', 'pull'],
    ['pan', 'pan', 'pan'],
    ['push', 'push', 'push', 'pull', 'push', 'pan'],
  ])
})

test('the versions come from fake binaries: Chrome from REEL_CHROME, FFmpeg from PATH, Kitten from installed.json', () => {
  const bin = fakeFfmpeg('9.1-fake', null)
  const chrome = path.join(bin, 'chrome')
  writeFileSync(chrome, '#!/bin/sh\necho "Google Chrome 999.0.1.2 "\n')
  chmodSync(chrome, 0o755)
  const env = { PATH: bin, REEL_CHROME: chrome, GRIMOIRE_VOICE_HOME: fakeVoiceHome() }
  assert.deepEqual(reel.toolVersions(env, { node: 'v99.0.0' }), { chrome: 'Google Chrome 999.0.1.2', ffmpeg: '9.1-fake', node: 'v99.0.0', kitten: 'onnxruntime==fake' })
  assert.equal(reel.toolVersions(env).node, process.version)
  // no Kitten is a version too: none
  assert.equal(reel.toolVersions({ ...env, GRIMOIRE_VOICE_HOME: temp('no-voice') }).kitten, null)
  // no FFmpeg, or no Chrome: the check cannot run, and says what is missing and how to install it
  assert.throws(() => reel.toolVersions({ ...env, PATH: temp('empty') }), { message: 'FFmpeg is not installed (no ffmpeg on PATH): install it, e.g. brew install ffmpeg' })
  assert.throws(() => reel.toolVersions({ ...env, REEL_CHROME: path.join(bin, 'none') }), /^Error: REEL_CHROME names .*none, which does not exist$/)
  // both missing: both named, in one message, so one install round fixes both
  assert.throws(() => reel.toolVersions({ ...env, PATH: temp('empty'), REEL_CHROME: path.join(bin, 'none') }),
    /^Error: REEL_CHROME names .*none, which does not exist; FFmpeg is not installed \(no ffmpeg on PATH\): install it, e\.g\. brew install ffmpeg$/)
})

test('reel check with a tool missing: one line that names it and how to install it, exit 1, and nothing rendered or recorded', async () => {
  const env = renderEnv({ PATH: temp('empty'), REEL_CHROME: path.join(temp('no-chrome'), 'chrome') })
  const r = await runCli(['check'], env)
  assert.equal(r.code, 1)
  assert.equal(r.stdout, '')
  const lines = r.stderr.trim().split('\n')
  assert.equal(lines.length, 1, r.stderr)
  assert.match(lines[0], /^reel check: a tool is missing: REEL_CHROME names \S+, which does not exist; FFmpeg is not installed \(no ffmpeg on PATH\): install it, e\.g\. brew install ffmpeg$/)
  assert.equal(existsSync(path.dirname(reel.toolsFile(env))), false, 'no tools.json and no reference')
})

test('FFmpeg\'s SSIM summary line is parsed: its All value, the last one when there are two', () => {
  const stderr = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'fresh.mp4':",
    '  Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 640x360, 10 fps',
    'frame=   25 fps=0.0 q=-0.0 Lsize=N/A time=00:00:02.50 bitrate=N/A speed= 120x',
    '[Parsed_ssim_4 @ 0x895029200] SSIM Y:0.805976 (7.121442) U:0.753192 (6.076406) V:0.703186 (5.275151) All:0.780047 (6.576698)',
  ].join('\n')
  assert.equal(reel.parseSsim(stderr), 0.780047)
  assert.equal(reel.parseSsim('[Parsed_ssim_0 @ 0xb1] SSIM Y:1.000000 (inf) U:1.000000 (inf) V:1.000000 (inf) All:1.000000 (inf)'), 1)
  assert.equal(reel.parseSsim(`${stderr}\n[Parsed_ssim_9 @ 0x1] SSIM R:0.99 (20.0) G:0.99 (20.0) B:0.99 (20.0) All:0.990000 (20.0)`), 0.99)
  // no frame compared: no summary, or not a number
  assert.equal(reel.parseSsim('Output file is empty, nothing was encoded'), null)
  assert.equal(reel.parseSsim('[Parsed_ssim_4 @ 0x1] SSIM Y:nan (nan) All:nan (nan)'), null)
})

/**
 * A stand-in for the engine's render: two scenes of FFmpeg's test pattern, 1 s each at 10 fps, and
 * the report a render writes. `box` covers half of the second scene in red.
 */
function standIn({ box = false } = {}) {
  const calls = []
  const render = async (reelFile, out) => {
    calls.push(reelFile)
    const vf = box ? ['-vf', "drawbox=x=0:y=0:w=iw/2:h=ih:color=red:t=fill:enable='gte(n,10)'"] : []
    const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10', '-t', '2', ...vf, '-pix_fmt', 'yuv420p', '-threads', '4', out], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(r.stderr)
    const scenes = [{ scene: 'chapters[0].scenes[0]', kind: 'title', start: 0, sec: 1 }, { scene: 'chapters[0].scenes[1]', kind: 'bars', start: 1, sec: 1 }]
    writeFileSync(`${out}.report.json`, JSON.stringify({ fps: 10, scenes }))
    return 0
  }
  return { render, calls }
}

/** What every check of a test shares: a user cache of its own, no wait, an engine id, and a reference reel with no clip. */
function checking() {
  const reference = path.join(temp('reference'), 'reference.json')
  writeFileSync(reference, JSON.stringify({ title: 'R', chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }] }] }))
  const lines = []
  const env = { ...process.env, XDG_CACHE_HOME: temp('cache') }
  return { env, lines, base: { env, log: (l) => lines.push(l), wait: async () => null, engine: 'engine-1', reference, now: new Date('2026-12-06T09:00:00Z') } }
}

const V1 = { chrome: 'Google Chrome 158.0.1', ffmpeg: '4.4.8', node: 'v26.13.1', kitten: null }
const skip = needs(HAS_FFMPEG, 'FFmpeg')

test('the first check stores the reference; an unchanged one renders nothing; a changed version renders it and passes', { skip }, async () => {
  const { env, lines, base } = checking()
  const good = standIn()
  const first = await reel.checkTools({ ...base, render: good.render, versions: V1 })
  assert.equal(first.state, 'stored')
  assert.equal(first.why, 'no tools are recorded yet')
  assert.equal(good.calls.length, 1)
  assert.deepEqual(reel.readPinned(env).tools, V1)
  assert.deepEqual(reel.readPinned(env).reference.scenes.map((s) => [s.scene, s.start, s.frames]), [['chapters[0].scenes[0]', 0, 10], ['chapters[0].scenes[1]', 10, 10]])
  assert.ok(existsSync(path.join(path.dirname(reel.toolsFile(env)), 'reference.mp4')))

  assert.equal((await reel.checkTools({ ...base, render: good.render, versions: V1 })).state, 'unchanged')
  assert.equal(good.calls.length, 1, 'no render while nothing changed')

  const V2 = { ...V1, ffmpeg: '7.1' }
  const passed = await reel.checkTools({ ...base, render: good.render, versions: V2 })
  assert.equal(good.calls.length, 2)
  assert.equal(passed.state, 'passed')
  assert.deepEqual(passed.changes, [{ tool: 'ffmpeg', was: '4.4.8', now: '7.1' }])
  assert.deepEqual(passed.scenes.map((s) => [s.scene, s.ssim, s.differs]), [['chapters[0].scenes[0]', 1, null], ['chapters[0].scenes[1]', 1, null]])
  assert.ok(lines.includes(`reel check: ffmpeg changed (4.4.8 → 7.1): rendering the reference (${base.reference}) to compare its frames with the stored ones`), lines.join('\n'))
  assert.equal(reel.readPinned(env).tools.ffmpeg, '7.1')
  assert.match(reel.verdictLine(passed, env), /^reel check: passed: ffmpeg changed \(4\.4\.8 → 7\.1\), and every scene of the reference is at 0\.98 or above/)

  // a new grimoire, the same tools: the reference is stored again, compared with nothing
  const again = await reel.checkTools({ ...base, engine: 'engine-2', render: good.render, versions: V2 })
  assert.equal(again.state, 'stored')
  assert.equal(again.why, 'grimoire\'s engine changed, and the tools did not')
  assert.equal(reel.readPinned(env).engine, 'engine-2')
})

test('a record from an older grimoire, with Kokoro among its tools, is named as such; one that is not JSON cannot be read: both store the reference again', { skip }, async () => {
  const { env, lines, base } = checking()
  const good = standIn()
  mkdirSync(path.dirname(reel.toolsFile(env)), { recursive: true })
  const old = { chrome: 'Google Chrome 158.0.1', ffmpeg: '4.4.8', node: 'v26.13.1', kokoro: 'kokoro-onnx==0.6.1' }
  writeFileSync(reel.toolsFile(env), JSON.stringify({ schema: 1, engine: 'engine-1', tools: old, reference: { scenes: [] } }))
  assert.equal(reel.readPinned(env), null)
  const stored = await reel.checkTools({ ...base, render: good.render, versions: V1 })
  assert.equal(stored.state, 'stored')
  assert.equal(stored.why, `${reel.toolsFile(env)} was recorded by an older grimoire, with other tools (chrome, ffmpeg, kokoro, node)`)
  assert.ok(lines.some((l) => l.startsWith(`reel check: ${stored.why}: rendering the reference`)), lines.join('\n'))
  assert.deepEqual(reel.readPinned(env).tools, V1)

  writeFileSync(reel.toolsFile(env), '{ not json')
  assert.equal((await reel.checkTools({ ...base, render: good.render, versions: V1 })).why, `${reel.toolsFile(env)} cannot be read`)
})

test('the reference\'s before and after are of one size and differ in one box, so the page draws its ring (spec D11)', { skip }, async () => {
  const { base } = checking()
  const reference = path.join(ROOT, 'tools', 'reel', 'reference.json')
  const story = JSON.parse(readFileSync(reference, 'utf8'))
  const stills = story.chapters.flatMap((c) => c.scenes).filter((x) => x.kind === 'stills')
  assert.deepEqual(stills.map((x) => [x.a.image, x.b.image]), [['stills/a.png', 'stills/b.png']])
  // the pictures are made beside the reference's copy, then rendered: read them as the render starts
  const seen = []
  const stand = standIn()
  const render = async (reelFile, out) => {
    const dir = path.dirname(reelFile)
    for (const name of ['a', 'b']) {
      const file = path.join(dir, 'stills', `${name}.png`)
      const bytes = readFileSync(file)
      const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-threads', '4', '-'], { maxBuffer: 1 << 22 })
      seen.push({ size: [bytes.readUInt32BE(16), bytes.readUInt32BE(20)], px: r.stdout })
    }
    return stand.render(reelFile, out)
  }
  assert.equal((await reel.checkTools({ ...base, reference, render, versions: V1 })).state, 'stored')
  const [a, b] = seen
  assert.deepEqual([a.size, b.size], [[180, 320], [180, 320]])
  // the box around the pixels that differ, as the page's ring finds it: the one box drawn on the after
  let [x0, y0, x1, y1] = [180, 320, -1, -1]
  for (let y = 0; y < 320; y++)
    for (let x = 0; x < 180; x++) {
      const i = (y * 180 + x) * 3
      if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]) <= reel.RING_THRESHOLD) continue
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
  assert.deepEqual([x0, y0, x1 - x0 + 1, y1 - y0 + 1], [36, 150, 72, 40])
})

test('a changed version whose frames differ fails: the tool and the scene named, nothing recorded, the new frames kept', { skip }, async () => {
  const { env, base } = checking()
  await reel.checkTools({ ...base, render: standIn().render, versions: V1 })
  const failed = await reel.checkTools({ ...base, render: standIn({ box: true }).render, versions: { ...V1, chrome: 'Google Chrome 159.0.1' } })
  assert.equal(failed.state, 'failed')
  assert.deepEqual(failed.changes, [{ tool: 'chrome', was: 'Google Chrome 158.0.1', now: 'Google Chrome 159.0.1' }])
  assert.deepEqual(failed.scenes.map((s) => s.differs === null), [true, false])
  assert.match(failed.scenes[1].differs, /^SSIM 0\.\d{4}, under 0\.98$/)
  assert.deepEqual(reel.readPinned(env).tools, V1, 'nothing is recorded')
  assert.ok(existsSync(failed.kept), 'the new frames are kept to watch')
  assert.match(
    reel.verdictLine(failed, env),
    /^reel check: failed: chrome changed \(Google Chrome 158\.0\.1 → Google Chrome 159\.0\.1\), and 1 of 2 scenes of the reference differ from the stored ones: chapters\[0\]\.scenes\[1\] \(bars\): SSIM 0\.\d{4}, under 0\.98\. Nothing is recorded\. .* The fix is a grimoire change\. To accept the new frames as they are, remove .*tools\.json: the next check stores them as the reference\.$/,
  )
})

test('a record that cannot be written fails the check, and leaves no part file behind', { skip }, async () => {
  const { env, base } = checking()
  // tools.json is a folder: the record is written under its part name, and the rename fails
  mkdirSync(reel.toolsFile(env), { recursive: true })
  await assert.rejects(reel.checkTools({ ...base, render: standIn().render, versions: V1 }))
  assert.deepEqual(readdirSync(path.dirname(reel.toolsFile(env))).filter((f) => f.endsWith('.part')), [])
})
