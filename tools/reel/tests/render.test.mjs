// grimoire · a full render with Chrome and FFmpeg: a storyboard with every scene kind, two clips and
// the fake voice environment, rendered into an MP4 whose duration and chapters ffprobe reads back,
// with a silent line named in the report. The network blocked in the browser for every target (a
// page, its iframe, its worker, a WebSocket), and a scene that tries it stops the render. A Chrome
// that dies mid-render, or a SIGTERM, leaves no process, no folder and no partial MP4. A walk is
// recorded as a clip. It drives a browser and an encoder: it runs alone, after the other test files
// (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CHROME, FIXTURES, HAS_FFMPEG, REEL, makeClip, needs, probe, reel, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')

// Each scene's frames at 10 fps, by the timing's rules, with the fake voices' 1 s sentences:
const EXPECTED = [
  34, // title: two sentences, 2.22 s, from 0.45 s, then 0.75 s: 3.42 s
  25, // points: one sentence, 1 s: 2.2 s, so the shortest scene, 2.5 s
  30, // decision: no line, a hold of 3 s
  25, // bars: no line
  27, // flow: its line fails, so it is silent, read at 2.6 words a second: 1.538 s, so 2.738 s
  36, // compare: the longest clip, 2 s, from 1 s, its last frame held 0.6 s: 3.6 s
  26, // clip: 1 s, so 2.6 s
  25, // stills: no line, and two phone screens, which do not pan
  25, // status
  25, // stats
  25, // ask: one sentence
  25, // html
]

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
    // written under a temporary name, then renamed: only the MP4 and its report are left
    assert.deepEqual(readdirSync(path.join(dir, 'out')).sort(), ['every-kind.mp4', 'every-kind.mp4.report.json'])
    assert.doesNotMatch(r.stderr, /tried to reach the network/)
    const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
    const seconds = EXPECTED.reduce((a, b) => a + b, 0) / 10
    assert.deepEqual(report.scenes.map((s) => Math.round(s.sec * 10)), EXPECTED)
    assert.equal(report.seconds, seconds)

    // what ffprobe reads back: the duration, the picture's size, a sound track, and the chapters
    const p = probe(out)
    assert.ok(Math.abs(Number(p.format.duration) - seconds) < 0.1, `${p.format.duration} s, not ${seconds} s`)
    assert.deepEqual(p.streams.filter((s) => s.codec_type === 'video').map((s) => [s.width, s.height]), [[640, 360]])
    assert.equal(p.streams.filter((s) => s.codec_type === 'audio').length, 1)
    assert.deepEqual(
      p.chapters.map((c) => [c.tags.title, Number(c.start_time), Number(c.end_time)]),
      [['The opening', 0, 5.9], ['The middle; with = and #', 5.9, 22.8], ['The close', 22.8, 32.8]],
    )

    // the silent line: named in the report, with its reason, and its caption still on its page
    assert.deepEqual(report.silent, [{ scene: 'chapters[1].scenes[2]', n: 4, persona: 'Marco', line: 'This line fails (fail).', why: 'Kokoro failed on this line: the fake voice fails on (fail)' }])
    assert.deepEqual(report.scenes.map((s) => s.voice), ['kokoro', 'kokoro', null, null, 'silent', null, null, null, null, null, 'kokoro', null])
    assert.match(readFileSync(path.join(work, 'scenes', '04.html'), 'utf8'), /<p class="cap"><span class="last"[^>]*>This line fails \(fail\)\.<\/span>/)
    assert.deepEqual(report.fallbacks, [])
    assert.equal(report.tools.node, process.version)
    assert.match(report.tools.chrome, /Chrome\/\d+/)
    assert.match(report.tools.ffmpeg, /^\S+$/)
    assert.equal(report.tools.kokoro, 'kokoro-onnx==fake')
    // only the frames that move were captured
    assert.ok(report.captured < report.frames, `${report.captured} of ${report.frames} frames captured`)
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
  assert.ok(r.stderr.includes('chapters[0].scenes[0] (a html scene) tried to reach the network, and was blocked: '), r.stderr)
  assert.ok(r.stderr.includes(`${server.url}/iframe`), r.stderr)
  assert.equal(server.hits(), 0, 'nothing reached the server')
  assert.deepEqual(readdirSync(dir), ['reel.json'])
})

/** A storyboard of `n` still scenes with no voice, long enough to stop in the middle of. */
function stills(dir, n) {
  const scenes = Array.from({ length: n }, (_, i) => ({ kind: 'title', tab: 'T', heading: `Scene ${i + 1}` }))
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Stills', fps: 10, width: 320, height: 180, chapters: [{ id: 'a', title: 'A', scenes }] }))
}

/**
 * Starts a render of `dir`/reel.json with a temp folder of its own (TMPDIR) and a Chrome that writes
 * its pid first. Resolves once the render has captured its first scene: Chrome is then running.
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
  for (let i = 0; i < 1200 && !/scene 1\/\d+ captured/.test(stderr); i++) await sleep(50)
  assert.match(stderr, /scene 1\/\d+ captured/)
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
