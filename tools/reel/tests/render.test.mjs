// grimoire · a full render with Chrome and FFmpeg: a storyboard with every scene kind, two clips and
// the fake voice environment, rendered as one page and one segment per chapter into an MP4 whose
// duration and chapters ffprobe reads back, joined with a cut. The report says when each scene
// settles and when each sentence is said, names the silent line, and shows a parked camera's frames
// held. A thumbnail sheet beside the MP4 holds a picture of every 2 s, its layout in the report; a
// render that cannot write it still delivers the MP4, and says why. The network blocked in the browser for every target (a page, its iframe, its worker, a
// WebSocket), and a scene that tries it stops the render. A Chrome that dies mid-render, or a
// SIGTERM, leaves no process, no folder and no partial MP4. A walk is recorded as a clip. A clip
// plays in its beat's time only, its screen fitted above the strip and its corners rounded; its
// first frame waits in the screen before it plays, and its last stays after. A stills scene rings what
// changed, and its report says where, or why there is no ring. A clip right after its stills plays
// in the after's frame. An artboard side is drawn as the render starts: a tall one under Chrome's
// texture limit, one that cannot be drawn an empty frame, one that reaches the network a failure. It drives a browser and an
// encoder: it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CHROME, FIXTURES, HAS_FFMPEG, REEL, makeClip, makePng, needs, probe, reel, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')

// Each scene's frames at 10 fps, by the timing's rules, with the fake voices' 1 s sentences. A line
// starts 0.9 s into its beat and is followed by 0.75 s; a beat of words lasts at least until its last
// reveal is done, and 0.75 s more; a chapter that does not open on a title scene opens on its title
// beat, 1.6 s, counted in its first scene:
const EXPECTED = [
  39, // title: two sentences, 2.22 s, from 0.9 s, then 0.75 s: 3.87 s
  34, // points: its words show 0.7 s in; items at 0.88 and 1.03 s, the pill at 1.63 s, popped by 1.99 s: 0.7 + 1.99 + 0.75 = 3.44 s
  63, // decision: the title beat, then no line: the pull at 0.88 s, its reasons from 1.58 s, its struck option at 2.33 s, its pill at 2.93 s, popped by 3.29 s: 0.7 + 3.29 + 0.75 = 4.74 s, past its hold of 3 s
  25, // bars: no line, so the shortest scene, 2.5 s
  32, // flow: its line fails, so it is silent, read at 2.6 words a second: 1.538 s, so 3.188 s
  // a screen's heading leads in, then the camera pushes into it: its clips start 0.2 s after the push, 0.7 + 0.37 + 0.62 + 0.3 + 0.9 + 0.2 = 3.09 s in
  75, // compare: A's 1 s from 3.09 s, the wipe's 0.8 s, then B's 2 s, its last frame held 0.6 s: 7.49 s
  46, // clip: its 1 s from 2.98 s, its last frame held 0.6 s: 4.58 s
  70, // stills: two phone screens of one size, which do not pan: the before from 2.41 s, the wipe at 3.41 s, the cursor at 4.41 s, the ring drawn by 5.51 s: 0.7 + 5.51 + 0.75 = 6.96 s
  46, // status: the title beat, then its three rows from its heading in (0.77 s), 0.15 s apart, in by 1.55 s: 3 s
  25, // stats
  36, // ask: items at 0.88 and 1.03 s, the footer at 1.63 s, faded in by 2.13 s: 3.58 s
  25, // html
]
/**
 * When each scene settles, in seconds: the camera parked and its heading in. Its words show 0.7 s into
 * its move (at once for the opening title), the first 0.15 s later, the next 0.11 s apart, each risen
 * 0.62 s after it starts. A decision's heading is its choice, in once the 0.7 s focus pull from its
 * question is done. A diagram's fade is done 0.5 s after it parks; a screen's label is in once the push
 * into the screen is done.
 */
const SETTLED = [1, 5.5, 11.2, 15.2, 17.7, 22.2, 29.6, 34.5, 41.5, 44.6, 47.1, 50.7]
/**
 * The share of frames a render of this fixture captures, at most (0.756 measured): its beats are short
 * and their reveals dense, more so since the words move on the voice and the screens lead in, wipe and
 * ring what changed; a parked camera's frames are held.
 */
const CAPTURED_SHARE = 0.8
/**
 * A sheet's picture and the video's frame at its moment, both 240 × 135, differ by less than this, 0 to
 * 255: the JPEG's loss only. Measured: 4.6 at most, on the clips' test pattern. The frame of the next
 * picture's moment differs by up to 56.
 */
const SAME_PICTURE = 8

test('a full render: its duration, its chapters read back by ffprobe, no network request, and its silent line named', { skip, timeout: 600000 }, async () => {
  const dir = temp('render')
  cpSync(path.join(FIXTURES, 'every-kind.json'), path.join(dir, 'reel.json'))
  mkdirSync(path.join(dir, 'clips'))
  makeClip(path.join(dir, 'clips', 'a.mp4'), 1)
  makeClip(path.join(dir, 'clips', 'b.mp4'), 2)
  cpSync(path.join(FIXTURES, 'sigma', 'capture', 'images'), path.join(dir, 'sigma', 'capture', 'images'), { recursive: true })
  const out = path.join(dir, 'out', 'every-kind.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ REEL_KEEP_WORK: '1' }))
  assert.equal(r.code, 0, r.stderr)
  const work = /the work folder is kept: (\S+)/.exec(r.stderr)?.[1]
  try {
    // written under a temporary name, then renamed: only the MP4, its report and its thumbnail sheet are left
    assert.deepEqual(readdirSync(path.join(dir, 'out')).sort(), ['every-kind.mp4', 'every-kind.mp4.report.json', 'every-kind.mp4.thumbs.jpg'])
    assert.doesNotMatch(r.stderr, /tried to reach the network/)
    const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
    // the sheet: a picture every 2 s, so each 20th of the 516 frames (0 to 500), 240 × 135, ten to a row
    assert.deepEqual(report.thumbs, { file: 'every-kind.mp4.thumbs.jpg', every: 2, width: 240, height: 135, columns: 10, rows: 3, count: 26 })
    const sheet = `${out}.thumbs.jpg`
    assert.deepEqual(probe(sheet).streams.map((s) => [s.width, s.height]), [[2400, 405]])
    // each picture is the video at its moment, row by row
    for (let k = 0; k < 26; k++) {
      const tile = grey(sheet, `crop=240:135:${(k % 10) * 240}:${Math.floor(k / 10) * 135}`)
      const near = mad(tile, grey(out, 'scale=240:135', k * 2))
      assert.ok(near < SAME_PICTURE, `picture ${k} differs from the video at ${k * 2} s by ${near.toFixed(2)}`)
    }
    const seconds = EXPECTED.reduce((a, b) => a + b, 0) / 10
    assert.deepEqual(report.scenes.map((s) => Math.round(s.sec * 10)), EXPECTED)
    assert.equal(report.seconds, seconds)
    assert.deepEqual(report.scenes.map((s) => s.settled), SETTLED)
    // each sentence in seconds of the video: its beat's start (after the title beat, if any), then 0.9 s, then its time in the line
    assert.deepEqual(report.scenes.map((s) => s.parts), [
      [{ text: 'One.', start: 0.9, end: 1.9 }, { text: 'Two.', start: 2.12, end: 3.12 }],
      [{ text: 'Only one.', start: 4.8, end: 5.8 }],
      [],
      [],
      [{ text: 'This line fails (fail).', start: 17, end: 18.538 }],
      [],
      [],
      [],
      [],
      [],
      [{ text: 'Your call.', start: 46.4, end: 47.4 }],
      [],
    ])

    // what ffprobe reads back: the duration, the picture's size, a sound track, and the chapters
    const p = probe(out)
    assert.ok(Math.abs(Number(p.format.duration) - seconds) < 0.1, `${p.format.duration} s, not ${seconds} s`)
    assert.deepEqual(p.streams.filter((s) => s.codec_type === 'video').map((s) => [s.width, s.height]), [[640, 360]])
    assert.equal(p.streams.filter((s) => s.codec_type === 'audio').length, 1)
    assert.deepEqual(
      p.chapters.map((c) => [c.tags.title, Number(c.start_time), Number(c.end_time)]),
      [['The opening', 0, 7.3], ['The middle; with = and #', 7.3, 38.4], ['The close', 38.4, 51.6]],
    )
    // one page and one segment per chapter, joined with a cut: no dip to black on either side of a chapter's start
    assert.deepEqual(readdirSync(path.join(work, 'chapters')).sort(), ['00.html', '01.html', '02.html'])
    assert.deepEqual(readdirSync(path.join(work, 'seg')).filter((f) => f.endsWith('.mp4')).sort(), ['00.mp4', '01.mp4', '02.mp4'])
    for (const at of [7.2, 7.3, 38.3, 38.4]) assert.ok(meanLuma(out, at, [640, 360]) > 120, `the frame at ${at} s is dark: ${meanLuma(out, at, [640, 360])}`)

    // the silent line: named in the report, with its reason, and its caption still on its page
    assert.deepEqual(report.silent, [{ scene: 'chapters[1].scenes[2]', n: 4, persona: 'Marco', line: 'This line fails (fail).', why: 'Kitten failed on this line: the fake voice fails on (fail)' }])
    assert.deepEqual(report.scenes.map((s) => s.voice), ['kitten', 'kitten', null, null, 'silent', null, null, null, null, null, 'kitten', null])
    // each screen's ring: a clip has none, and the two phone screens differ in one band, two rows of seven pixels
    const clip = { why: 'a clip: there are no two pictures to compare' }
    assert.deepEqual(report.scenes.map((s) => ('ring' in s ? s.ring : '-')), ['-', '-', '-', '-', '-', clip, clip, { x: 1, y: 12, w: 7, h: 2 }, '-', '-', '-', '-'])
    assert.ok(readFileSync(path.join(work, 'chapters', '01.html'), 'utf8').includes('<div class="capt"><span style="--a:9.700s;--b:11.800s">This line fails (fail).</span></div>'))
    assert.deepEqual(report.fallbacks, [])
    assert.equal(report.tools.node, process.version)
    assert.match(report.tools.chrome, /Chrome\/\d+/)
    assert.match(report.tools.ffmpeg, /^\S+$/)
    assert.equal(report.tools.kitten, 'onnxruntime==fake')
    // only the frames that move were captured: a parked camera's are held
    assert.ok(report.capturedShare <= CAPTURED_SHARE, `${report.captured} of ${report.frames} frames captured (${report.capturedShare})`)
    assert.equal(report.capturedShare, Number((report.captured / report.frames).toFixed(3)))
  } finally {
    if (work) rmSync(work, { recursive: true, force: true })
  }
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** An HTTP server on 127.0.0.1 that counts every connection made to it. */
async function countingServer() {
  let hits = 0
  const server = createServer((req, res) => res.end('reached'))
  server.on('connection', () => hits++)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, hits: () => hits, close: () => new Promise((r) => server.close(r)) }
}

/** HTML that tries the network four ways: a fetch, an iframe, a worker's fetch and a WebSocket. */
const reaching = (url) =>
  `<iframe src="${url}/iframe"></iframe><script>
fetch('${url}/fetch').catch(() => {})
new Worker(URL.createObjectURL(new Blob(["fetch('${url}/worker').catch(() => {})"], { type: 'text/javascript' })))
try { new WebSocket('${url.replace('http', 'ws')}/socket') } catch {}
</script>`

test('the browser blocks the network for every target: a page, its iframe, its worker and a WebSocket reach nothing', { skip, timeout: 120000 }, async () => {
  const server = await countingServer()
  const dir = temp('blocked')
  writeFileSync(path.join(dir, 'page.html'), `<!DOCTYPE html><body>${reaching(server.url)}</body>`)
  const want = ['fetch', 'iframe', 'worker'].map((p) => `${server.url}/${p}`).concat(`${server.url.replace('http', 'ws')}/socket`).sort()
  const browser = await reel.Browser.launch(CHROME, { offline: true })
  try {
    const page = await browser.newPage(320, 180)
    await page.goto(pathToFileURL(path.join(dir, 'page.html')).href)
    for (let i = 0; i < 200 && !want.every((u) => browser.network.includes(u)); i++) await sleep(50)
    assert.deepEqual([...new Set(browser.network)].sort(), want)
  } finally {
    await browser.close()
    await server.close()
  }
  assert.equal(server.hits(), 0, 'nothing reached the server')
})

test('a scene that tries the network stops the render, naming the scene and the URL, and nothing reaches it', { skip, timeout: 120000 }, async () => {
  const server = await countingServer()
  const dir = temp('network')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Net', fps: 10, width: 320, height: 180, chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'html', html: reaching(server.url) }] }] }))
  const r = await runCli(['render', path.join(dir, 'reel.json'), path.join(dir, 'net.mp4')], renderEnv())
  await server.close()
  assert.equal(r.code, 1)
  // the iframe holds the page's load until its request fails: it is always seen
  assert.ok(r.stderr.includes('chapter 1 (chapters[0].scenes[0], a html scene) tried to reach the network, and was blocked: '), r.stderr)
  assert.ok(r.stderr.includes(`${server.url}/iframe`), r.stderr)
  assert.equal(server.hits(), 0, 'nothing reached the server')
  assert.deepEqual(readdirSync(dir), ['reel.json'])
})

/** A storyboard of `n` chapters of one still scene with no voice, long enough to stop in the middle of. */
function stills(dir, n) {
  const chapters = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, title: `Chapter ${i + 1}`, scenes: [{ kind: 'title', tab: 'T', heading: `Scene ${i + 1}` }] }))
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Stills', fps: 10, width: 320, height: 180, chapters }))
}

/**
 * Starts a render of `dir`/reel.json with a temp folder of its own (TMPDIR) and a Chrome that writes
 * its pid first. Resolves once the render has captured its first chapter: Chrome is then running.
 */
async function renderUntilCaptured(dir) {
  const tmp = path.join(dir, 'tmp')
  mkdirSync(tmp)
  const pidFile = path.join(dir, 'chrome.pid')
  const chrome = path.join(dir, 'chrome')
  writeFileSync(chrome, `#!/bin/sh\necho $$ > '${pidFile}'\nexec '${CHROME}' "$@"\n`)
  chmodSync(chrome, 0o755)
  const child = spawn(process.execPath, [REEL, 'render', path.join(dir, 'reel.json'), path.join(dir, 'out', 'stills.mp4')], { env: renderEnv({ TMPDIR: tmp, REEL_CHROME: chrome }), stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d))
  const closed = new Promise((r) => child.on('close', (code) => r(code)))
  for (let i = 0; i < 1200 && !/chapter 1\/\d+ captured/.test(stderr); i++) await sleep(50)
  assert.match(stderr, /chapter 1\/\d+ captured/)
  return { child, closed, tmp, out: path.join(dir, 'out'), chromePid: Number(readFileSync(pidFile, 'utf8')), stderr: () => stderr }
}

/** What a render left in its temp folder: its work folder and Chrome's profile are both named reel-…. */
const leftIn = (tmp) => readdirSync(tmp).filter((name) => name.startsWith('reel-'))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('a Chrome that dies mid-render fails it at once, with no work folder, profile or partial MP4 left', { skip, timeout: 120000 }, async () => {
  const dir = temp('chrome-dies')
  stills(dir, 8)
  const r = await renderUntilCaptured(dir)
  const t0 = performance.now()
  process.kill(r.chromePid, 'SIGKILL')
  assert.equal(await r.closed, 1, r.stderr())
  assert.ok(performance.now() - t0 < 15000, 'it did not wait for a deadline')
  assert.match(r.stderr(), /reel: the render failed: [\w.]+: (Chrome closed its DevTools connection|Chrome exited \(SIGKILL\)|the DevTools connection to Chrome broke)\n/)
  assert.deepEqual(leftIn(r.tmp), [])
  assert.deepEqual(readdirSync(r.out), [])
})

test('SIGTERM stops a render: Chrome and its helpers killed, no work folder, profile or partial MP4 left, exit 143', { skip, timeout: 120000 }, async () => {
  const dir = temp('sigterm')
  stills(dir, 8)
  const r = await renderUntilCaptured(dir)
  r.child.kill('SIGTERM')
  assert.equal(await r.closed, 143, r.stderr())
  assert.match(r.stderr(), /reel: stopped by SIGTERM/)
  assert.doesNotMatch(r.stderr(), /the render failed/)
  assert.equal(alive(r.chromePid), false, 'Chrome is gone')
  // no process is left that names the render's temp folder: Chrome's helpers carry its profile
  let left = ''
  for (let i = 0; i < 40; i++) {
    left = spawnSync('pgrep', ['-f', r.tmp], { encoding: 'utf8' }).stdout.trim()
    if (left === '') break
    await sleep(50)
  }
  assert.equal(left, '', 'no Chrome helper is left')
  assert.deepEqual(leftIn(r.tmp), [])
  assert.deepEqual(readdirSync(r.out), [])
})

test('a walk records a page, scrolled step by step, as a clip', { skip, timeout: 120000 }, async () => {
  const dir = temp('walk')
  writeFileSync(path.join(dir, 'page.html'), `<!DOCTYPE html><body style="margin:0">${Array.from({ length: 6 }, (_, i) => `<section id="s${i}" style="height:400px;background:hsl(${i * 60} 60% 50%)">${i}</section>`).join('')}</body>`)
  writeFileSync(path.join(dir, 'walk.json'), JSON.stringify({ url: 'page.html', width: 320, height: 180, fps: 10, seconds: 1.5, steps: [{ at: 0, to: 0 }, { at: 1, to: '#s3' }] }))
  const out = path.join(dir, 'walk.mp4')
  const r = await runCli(['walk', path.join(dir, 'walk.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const p = probe(out)
  assert.ok(Math.abs(Number(p.format.duration) - 1.5) < 0.1, `${p.format.duration} s`)
  assert.deepEqual(p.streams.map((s) => [s.codec_type, s.width, s.height]), [['video', 320, 180]])
  assert.equal(existsSync(path.join(dir, `.walk.${r.child.pid}.part.mp4`)), false)
})

/** A clip of one flat colour, `size` (WxH), 1 s long. */
function flatClip(file, size, color) {
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:size=${size}:rate=10`, '-t', '1', '-pix_fmt', 'yuv420p', '-threads', '4', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg could not make ${file}: ${r.stderr}`)
}

/** A frame's pixels at `at` seconds, as RGB. */
function frameAt(file, at, [w, h], fmt = 'rgb24') {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', fmt, '-threads', '4', '-'], { maxBuffer: w * h * 3 + 1024 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read a frame of ${file}: ${r.stderr}`)
  return r.stdout
}

/** A picture's grey pixels, through the filter `vf`: the frame of a video at `at` seconds, or an image's only one. */
function grey(file, vf, at) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...(at === undefined ? [] : ['-ss', String(at)]), '-i', file, '-frames:v', '1', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'gray', '-threads', '4', '-'], { maxBuffer: 1 << 24 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${r.stderr}`)
  return r.stdout
}

/** The mean difference between two pictures of the same size, 0 to 255. */
function mad(a, b) {
  return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
}

/** A frame's mean brightness, 0 to 255. */
function meanLuma(file, at, size) {
  const px = frameAt(file, at, size, 'gray')
  return px.reduce((a, v) => a + v, 0) / px.length
}

/** The blue a clip draws in the frame at `at` seconds: its tallest run in any column and its widest run in any row. */
function blueOf(file, at, [w, h]) {
  const px = frameAt(file, at, [w, h])
  const blue = (x, y) => {
    const i = (y * w + x) * 3
    return px[i + 2] > 170 && px[i] < 90 && px[i + 1] < 90
  }
  let height = 0
  let width = 0
  for (let x = 0; x < w; x++) {
    let n = 0
    for (let y = 0; y < h; y++) if (blue(x, y)) n++
    height = Math.max(height, n)
  }
  for (let y = 0; y < h; y++) {
    let n = 0
    for (let x = 0; x < w; x++) if (blue(x, y)) n++
    width = Math.max(width, n)
  }
  return { height, width }
}

test('a screen fills the frame above the strip: a portrait clip and a landscape one both take its full height, each in its own beat\'s time', { skip, timeout: 120000 }, async () => {
  const dir = temp('portrait')
  mkdirSync(path.join(dir, 'clips'))
  flatClip(path.join(dir, 'clips', 'tall.mp4'), '300x660', 'blue')
  flatClip(path.join(dir, 'clips', 'wide.mp4'), '640x400', 'blue')
  const scene = (heading, clip) => ({ kind: 'clip', heading, clip })
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Clips', fps: 10, width: 640, height: 360, chapters: [{ id: 'clips', title: 'Clips', scenes: [scene('A phone', 'clips/tall.mp4'), scene('A page', 'clips/wide.mp4')] }] }))
  const out = path.join(dir, 'clips.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  // a frame late in each beat: its clip has played and holds its last frame
  const [tall, wide] = report.scenes.map((s) => blueOf(out, s.start + s.sec - 0.4, [640, 360]))
  // the screen's area is 1840 × 796 of the page's 1920 × 1080, above the strip: at a third of the size, 613 × 265
  // a 300 × 660 clip fits it at 362 × 796, a 640 × 400 one at 1274 × 796
  assert.ok(Math.abs(tall.height - 265) <= 3 && Math.abs(tall.width - 121) <= 3, `the portrait clip is ${tall.width} × ${tall.height}`)
  assert.ok(Math.abs(wide.height - 265) <= 3 && Math.abs(wide.width - 425) <= 3, `the landscape clip is ${wide.width} × ${wide.height}`)
  // never an empty frame: before its clip plays, once the camera has pushed into the screen (0.2 s before the clip starts), the
  // screen shows the clip's first frame; as the camera leaves for the next beat, its last
  const [first, second] = report.scenes
  const clipAt = (s, lead) => s.start + lead + 2.98 // 0.7 + 0.15 + 0.11 + 0.62 + 0.3 + 0.9 + 0.2 s into its beat, past the title beat
  const near = (a, b, what) => assert.ok(Math.abs(a.height - b.height) <= 2 && Math.abs(a.width - b.width) <= 2, `${what}: ${a.width} × ${a.height}, not ${b.width} × ${b.height}`)
  near(blueOf(out, clipAt(first, 1.6) - 0.1, [640, 360]), tall, 'the first frame waits in the screen')
  near(blueOf(out, second.start, [640, 360]), tall, 'the last frame stays as the camera leaves')
  near(blueOf(out, clipAt(second, 0) - 0.1, [640, 360]), wide, 'the first frame waits in the screen')
  // the clip's corners are the screen's, rounded: a corner of the box around the clip is the set, its edges the clip
  const late = second.start + second.sec - 0.4
  const [x, y, w, h] = boxOf(out, late, [640, 360], (r, g, b) => b > 170 && r < 90 && g < 90)
  const px = frameAt(out, late, [640, 360])
  const isBlue = (px2, py) => px[(py * 640 + px2) * 3 + 2] > 170 && px[(py * 640 + px2) * 3] < 90
  assert.deepEqual([isBlue(x, y), isBlue(x + w - 1, y), isBlue(x, y + h - 1), isBlue(x + w - 1, y + h - 1)], [false, false, false, false], `corners of ${[x, y, w, h]}`)
  assert.deepEqual([isBlue(x + (w >> 1), y), isBlue(x, y + (h >> 1))], [true, true])
})

/** The accent's pixels in a frame, inside a box of the video ([x, y, w, h]): the ring's border, #c8372e, give or take the encoding. */
function accentIn(file, at, [w, h], [bx, by, bw, bh]) {
  const px = frameAt(file, at, [w, h])
  let n = 0
  for (let y = by; y < by + bh; y++)
    for (let x = bx; x < bx + bw; x++) {
      const i = (y * w + x) * 3
      if (px[i] > 150 && px[i + 1] < 110 && px[i + 2] < 110) n++
    }
  return n
}

test('a stills scene rings what changed: the page compares the two pictures and the report gives the box, or why there is none', { skip, timeout: 240000 }, async () => {
  const dir = temp('rings')
  // a screen of soft stripes, and the same screen with one rectangle changed: 120 × 80 at (60, 200)
  const screen = (x, y) => (Math.floor(y / 40) % 2 ? [236, 238, 242] : [250, 250, 250])
  const changed = (x, y) => (x >= 60 && x < 180 && y >= 200 && y < 280 ? [40, 110, 200] : screen(x, y))
  makePng(path.join(dir, 'before.png'), 360, 640, screen)
  makePng(path.join(dir, 'after.png'), 360, 640, changed)
  makePng(path.join(dir, 'narrow.png'), 300, 640, changed)
  makePng(path.join(dir, 'dark.png'), 360, 640, () => [30, 34, 44])
  makePng(path.join(dir, 'long-a.png'), 100, 400, screen)
  makePng(path.join(dir, 'long-b.png'), 100, 400, changed)
  const stills = (heading, a, b) => ({ kind: 'stills', heading, a: a ? { label: 'Before', image: a } : { label: 'Before: none, a new state' }, b: { label: 'After', image: b } })
  const scenes = [stills('Changed', 'before.png', 'after.png'), stills('Narrower', 'before.png', 'narrow.png'), stills('Darker', 'before.png', 'dark.png'), stills('Added', null, 'after.png'), stills('Long', 'long-a.png', 'long-b.png')]
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Rings', fps: 10, width: 640, height: 360, chapters: [{ id: 'screens', title: 'What changed', scenes }] }))
  const out = path.join(dir, 'rings.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  const [one, ...none] = report.scenes.map((s) => s.ring)
  // the box around the changed rectangle, in the after's own pixels, within a few
  assert.ok(['x', 'y', 'w', 'h'].every((k) => Math.abs(one[k] - { x: 60, y: 200, w: 120, h: 80 }[k]) <= 2), JSON.stringify(one))
  // no ring when the sizes differ, when more than half the picture changed, when there is no before, and when the page pans
  assert.deepEqual(none, [
    { why: 'the two pictures differ in size' },
    { why: 'more than half the picture differs: the whole screen changed' },
    { why: 'there is no before: a new state' },
    { why: 'the page pans: it is more than 3 times as tall as it is wide' },
  ])
  // at the end of each beat: the ring drawn around the rectangle, and none on the screens with no ring. The phone's
  // frame fills the area's height, 796 px of the page: the rectangle lies at (810, 357) to (960, 456), a third of that in the video
  const end = (s) => s.start + s.sec - 0.2
  const [first, ...rest] = report.scenes
  assert.ok(accentIn(out, end(first), [640, 360], [262, 112, 66, 46]) > 40, 'the ring is drawn around what changed')
  assert.equal(accentIn(out, end(first), [640, 360], [275, 125, 40, 20]), 0, 'the ring leaves what changed in view')
  for (const s of rest) assert.equal(accentIn(out, end(s), [640, 360], [14, 36, 612, 266]), 0, `scene ${s.n} has no ring`)
})

test("an artboard a model drew: its helmet's styles go to the head, its frame is measured, and nothing is mounted or run", { skip: needs(CHROME !== null, 'a Chrome (or REEL_CHROME)'), timeout: 120000 }, async () => {
  const dir = temp('artboard-frame')
  const frame = '<div data-sigma-state="home" style="width: 300px; height: 500px"><p data-sigma-ref="sigma://shop/ios/home#0.0" data-sigma-changed="changed">Total</p></div>'
  writeFileSync(
    path.join(dir, 'board.dc.html'),
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>A</title>\n</head>\n<body>\n<x-dc>\n<helmet>\n<style>\nbody{margin:0}\n${reel.CV_OUTLINE_CSS}\n</style>\n</helmet>\n${frame}\n</x-dc>\n<script type="text/x-dc" data-dc-script>class Component extends DCLogic { renderVals() { document.title = 'ran'; return {} } }</script>\n</body>\n</html>\n`,
  )
  const browser = await reel.Browser.launch(CHROME, { offline: true })
  try {
    const page = await browser.newPage(320, 180)
    await page.goto(pathToFileURL(path.join(dir, 'board.dc.html')).href)
    assert.deepEqual(await page.eval(reel.ARTBOARD_SCRIPT), { w: 300, h: 500 })
    const drawn = await page.eval(`({ title: document.title, helmets: document.querySelectorAll('helmet').length, head: [...document.head.querySelectorAll('style')].map((s) => s.textContent.trim()), outline: getComputedStyle(document.querySelector('p')).outlineStyle })`)
    assert.deepEqual(drawn, { title: 'A', helmets: 0, head: [`body{margin:0}\n${reel.CV_OUTLINE_CSS}`], outline: 'solid' })
  } finally {
    await browser.close()
  }
})

test('an artboard is drawn as the render starts: a tall one under Chrome\'s limit, one that cannot be drawn an empty frame, one that reaches the network fails the render', { skip, timeout: 240000 }, async () => {
  // twice its size, less for an artboard whose double would pass 16,000 px
  assert.deepEqual([reel.artboardScale(844), reel.artboardScale(8000), reel.artboardScale(9000)], [2, 2, 16000 / 9000])
  const dir = temp('artboards')
  const artboard = (name, body) => writeFileSync(path.join(dir, name), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>A</title>\n</head>\n<body>\n<x-dc>\n${body}\n</x-dc>\n</body>\n</html>\n`)
  artboard('tall.dc.html', '<div style="width: 100px; height: 9000px; background-color: #d9e8f5"></div>')
  artboard('bad.dc.html', '')
  artboard('net.dc.html', '<div style="width: 100px; height: 100px"><img src="https://example.invalid/x.png" alt=""></div>')
  const write = (a, b) => writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Artboards', fps: 10, width: 640, height: 360, chapters: [{ id: 'screens', title: 'What changed', scenes: [{ kind: 'stills', heading: 'Changed', a: { label: 'Before', canvas: a }, b: { label: 'After', canvas: b } }] }] }))

  write('tall.dc.html', 'bad.dc.html')
  const out = path.join(dir, 'artboards.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ REEL_KEEP_WORK: '1' }))
  assert.equal(r.code, 0, r.stderr)
  const work = /the work folder is kept: (\S+)/.exec(r.stderr)?.[1]
  assert.ok(work, r.stderr)
  try {
    // the tall artboard's picture: 9,000 px drawn at 16000/9000, so 16,000 px tall at most
    const png = readFileSync(path.join(work, 'canvas', '00-a.png'))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [178, 16000])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  // the bad one: an empty frame that says why, logged, a fallback in the report, and no ring
  assert.match(r.stderr, /reel: chapters\[0\]\.scenes\[0\]\.b\.canvas \(\S+bad\.dc\.html\) could not be drawn, an empty frame instead: .*not an artboard/)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.deepEqual(report.fallbacks.map((f) => [f.what, f.used]), [['chapters[0].scenes[0].b.canvas', 'an empty frame']])
  assert.match(report.fallbacks[0].why, /not an artboard/)
  assert.deepEqual(report.scenes[0].ring, { why: 'an artboard could not be drawn' })

  // one that reaches the network stops the render, and writes no video
  write('net.dc.html', 'tall.dc.html')
  const blocked = path.join(dir, 'blocked.mp4')
  const n = await runCli(['render', path.join(dir, 'reel.json'), blocked], renderEnv())
  assert.notEqual(n.code, 0)
  assert.match(n.stderr, /chapters\[0\]\.scenes\[0\]\.a\.canvas \(\S+net\.dc\.html\) tried to reach the network, and was blocked: https:\/\/example\.invalid\/x\.png/)
  assert.ok(!existsSync(blocked))
})

/** The box around the pixels `is` picks in a frame, [x, y, w, h]; null when there are none. */
function boxOf(file, at, [w, h], is) {
  const px = frameAt(file, at, [w, h])
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (!is(px[i], px[i + 1], px[i + 2])) continue
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]
}

test('a clip right after its stills plays in its place: the after\'s frame exactly, with no move', { skip, timeout: 120000 }, async () => {
  const dir = temp('in-place')
  // a green screen, and the same with a blue rectangle; then its motion, a blue clip of the same size
  const screen = () => [40, 170, 90]
  makePng(path.join(dir, 'before.png'), 360, 640, screen)
  makePng(path.join(dir, 'after.png'), 360, 640, (x, y) => (x >= 60 && x < 180 && y >= 200 && y < 280 ? [40, 110, 200] : screen()))
  mkdirSync(path.join(dir, 'clips'))
  flatClip(path.join(dir, 'clips', 'motion.mp4'), '360x640', 'blue')
  const scenes = [{ kind: 'stills', heading: 'Changed', a: { label: 'Before', image: 'before.png' }, b: { label: 'After', image: 'after.png' } }, { kind: 'clip', heading: 'In motion', clip: 'clips/motion.mp4' }]
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'In place', fps: 10, width: 640, height: 360, chapters: [{ id: 'screens', title: 'What changed', scenes }] }))
  const out = path.join(dir, 'in-place.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const [still, clip] = JSON.parse(readFileSync(`${out}.report.json`, 'utf8')).scenes
  // no move into the clip: it settles as it starts, right after the still
  assert.equal(clip.start, Number((still.start + still.sec).toFixed(3)))
  assert.equal(clip.settled, clip.start)
  // the after's frame at the end of the still's beat, and the clip's at the end of its own: one box, within 3 px of the video.
  // The page's box is the after's exactly (scenes.test.mjs); FFmpeg lays the clip at even sizes, and its colour bleeds a pixel
  const green = boxOf(out, still.start + still.sec - 0.2, [640, 360], (r, g, b) => g > 130 && r < 90 && b < 130)
  const blue = boxOf(out, clip.start + clip.sec - 0.2, [640, 360], (r, g, b) => b > 170 && r < 90 && g < 90)
  // the phone's frame is 448 × 796 at (736, 108) of the page: a third of that in the video
  assert.ok(green && green.every((v, i) => Math.abs(v - [245, 36, 149, 265][i]) <= 2), `the after's frame: ${green}`)
  assert.ok(blue && blue.every((v, i) => Math.abs(v - green[i]) <= 3), `the clip's frame ${blue}, the after's ${green}`)
  // the clip's first frame is there at the cut, before it plays from 0.5 s: never an empty frame
  const cut = boxOf(out, clip.start + 0.1, [640, 360], (r, g, b) => b > 170 && r < 90 && g < 90)
  assert.ok(cut && cut.every((v, i) => Math.abs(v - green[i]) <= 2), `the frame at the cut: ${cut}`)
})

test('a work folder whose path holds a quote still joins its chapters', { skip, timeout: 120000 }, async () => {
  const dir = temp('quote')
  const tmp = path.join(dir, "it's here")
  mkdirSync(tmp)
  const scene = (heading) => ({ kind: 'points', heading, points: ['One', 'Two'] })
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Quoted', fps: 10, width: 320, height: 180, chapters: [{ id: 'one', title: 'One', scenes: [scene('First')] }, { id: 'two', title: 'Two', scenes: [scene('Second')] }] }))
  const out = path.join(dir, 'quoted.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ TMPDIR: tmp }))
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.ok(Math.abs(Number(probe(out).format.duration) - report.seconds) < 0.1, `${probe(out).format.duration} s, not ${report.seconds} s`)
})

test('a render that cannot write its thumbnail sheet still delivers its MP4, says why, and leaves no sheet of an earlier render', { skip, timeout: 120000 }, async () => {
  const dir = temp('no-sheet')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Plain', fps: 10, width: 320, height: 180, chapters: [{ id: 'one', title: 'One', scenes: [{ kind: 'title', tab: 'T', heading: 'Only one' }] }] }))
  // an FFmpeg that refuses the sheet's grid, and runs the real one for anything else
  const bin = temp('bin')
  const real = spawnSync('sh', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).stdout.trim()
  writeFileSync(path.join(bin, 'ffmpeg'), `#!/bin/sh\nfor a in "$@"; do case "$a" in *tile=*) echo 'no grid here' >&2; exit 1;; esac; done\nexec '${real}' "$@"\n`)
  chmodSync(path.join(bin, 'ffmpeg'), 0o755)
  const out = path.join(dir, 'out', 'plain.mp4')
  mkdirSync(path.dirname(out))
  writeFileSync(`${out}.thumbs.jpg`, 'the sheet of an earlier render')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv({ PATH: `${bin}${path.delimiter}${process.env.PATH}` }))
  assert.equal(r.code, 0, r.stderr)
  assert.deepEqual(readdirSync(path.dirname(out)).sort(), ['plain.mp4', 'plain.mp4.report.json'])
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.equal(report.thumbs, null)
  const used = "no thumbnail sheet: the review page's timeline shows its chapters without pictures"
  assert.deepEqual(report.fallbacks, [{ what: 'thumbnails', used, why: 'ffmpeg failed: no grid here' }])
  assert.ok(r.stderr.includes(`reel: fallback: thumbnails: ${used} (ffmpeg failed: no grid here)\n`), r.stderr)
  assert.ok(Math.abs(Number(probe(out).format.duration) - report.seconds) < 0.1, `${probe(out).format.duration} s, not ${report.seconds} s`)
})
