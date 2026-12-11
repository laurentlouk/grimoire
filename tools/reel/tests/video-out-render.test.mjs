// grimoire · video out rendered: the skeleton `reel facts out` writes for a rough run, its words filled
// with placeholders, holds under `reel narrated`, then renders with Chrome and FFmpeg into an MP4
// whose ten chapters and duration ffprobe reads back. Its screens chapter, from the fixture Sigma
// recapture (the fake `sigma` of sigma-screens.test.mjs) and the model pass (the fixture's drawings, then
// --drawn), renders full frame from the changes canvas:
// each artboard drawn as the render starts, the changed screen wipes to its after and its ring is
// drawn, its clip plays in the after's place, the new screen shows alone, and no picture is kept. It drives a browser and an encoder: it runs alone, after the other test files
// (scripts/run-tests.mjs, SERIAL).
//   Run:  node tools/reel/tests/video-out-render.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CHROME, FIXTURES, HAS_FFMPEG, needs, probe, renderEnv, runCli, temp } from './support.mjs'

const skip = needs(CHROME !== null, 'a Chrome (or REEL_CHROME)') || needs(HAS_FFMPEG, 'FFmpeg')
const RUN = '20261202-100000-ledger-rough'

test('the skeleton with placeholder words renders, with video out\'s ten chapters', { skip, timeout: 600000 }, async () => {
  const root = temp('video-out')
  const facts = await runCli(['facts', 'out', '--run', path.join(FIXTURES, 'runs', RUN), '--root', root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(facts.code, 0, facts.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${RUN}-out`)
  const skeleton = JSON.parse(readFileSync(path.join(dir, 'skeleton.json'), 'utf8'))

  // the narrator's part, as placeholders: every empty word filled
  const reel = structuredClone(skeleton)
  for (const chapter of reel.chapters) for (const scene of chapter.scenes) for (const key of ['say', 'heading', 'sub', 'label']) if (scene[key] === '') scene[key] = key === 'label' ? `Tag ${scene.id}` : `Placeholder ${key} for ${scene.id}.`
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(reel))
  const held = await runCli(['narrated', path.join(dir, 'skeleton.json'), path.join(dir, 'reel.json')], process.env)
  assert.equal(held.code, 0, held.stderr)

  // a small, fast render: the size and the frame rate are the render's, not the narrator's
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ ...reel, fps: 10, width: 640, height: 360 }))
  const out = path.join(dir, 'video-out.mp4')
  const r = await runCli(['render', path.join(dir, 'reel.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  assert.equal(report.scenes.length, skeleton.chapters.reduce((n, c) => n + c.scenes.length, 0))
  assert.deepEqual(report.fallbacks, [])
  const p = probe(out)
  assert.ok(Math.abs(Number(p.format.duration) - report.seconds) < 0.1, `${p.format.duration} s, not ${report.seconds} s`)
  assert.deepEqual(p.streams.filter((s) => s.codec_type === 'video').map((s) => [s.width, s.height]), [[640, 360]])
  assert.deepEqual(p.chapters.map((c) => c.tags.title), [
    'What you got',
    'See it run',
    'What changed on screen',
    "How it's built",
    'Changes to the plan',
    'Went well and went wrong',
    'What was added',
    'What was hard',
    'Quality',
    'The bill and your call',
  ])
})

const CLEAN = '20261201-090000-ledger-clean'
const RUN_BRANCH = 'grimoire/shop-run'

/** A git command in a test's own repository, unsigned. */
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
}

/**
 * The fixture recapture, as sigma-screens.test.mjs sets it up: a hub in git holding main's app canvas,
 * whose shop app is a repo on the run branch, its board captured before the run (the summary and the
 * cart), the clean run landed there, and the fake `sigma` that copies the fixture capture and writes
 * the branch's canvas, its changed frames left to draw. Its summary changed and has a clip; its promo
 * code is a new state.
 */
function sigmaFixture() {
  const hub = temp('hub')
  git(hub, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(hub, '.gitignore'), '/shop/\n/sigma/captures/\n')
  cpSync(path.join(FIXTURES, 'sigma', 'design', 'main'), path.join(hub, 'sigma', 'design'), { recursive: true })
  const shop = path.join(hub, 'shop')
  mkdirSync(path.join(shop, 'src'), { recursive: true })
  git(shop, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 1\n')
  git(shop, 'add', '.')
  git(shop, 'commit', '-q', '-m', 'the base')
  git(shop, 'checkout', '-q', '-b', RUN_BRANCH)
  writeFileSync(path.join(shop, 'src', 'Summary.tsx'), 'export const total = 2\n')
  git(shop, 'commit', '-q', '-am', 'the run')
  const app = { name: 'shop', repo: 'shop', kind: 'react-native', build: 'sigma/shop.build.json', capture: 'sigma/shop.capture.json' }
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'shop', path: 'shop' }], sigma: { out: 'sigma/captures', apps: [app] } }))
  mkdirSync(path.join(hub, 'sigma', 'captures', 'shop'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'shop.capture.json'), JSON.stringify({ outDir: 'sigma/captures/shop' }))
  const story = (id, title, name, hash) => ({ id, title, name, level: 'screen', platform: 'ios', status: 'captured', image: { hash, width: 9, height: 16 }, failure: null, clip: null })
  const board = [story('checkout--summary', 'Checkout', 'Summary', '51174918fc0d1b7e'), story('cart--empty', 'Cart', 'Empty', 'a116d80a41fe6372')]
  writeFileSync(path.join(hub, 'sigma', 'captures', 'shop', 'manifest.json'), JSON.stringify({ version: 1, stories: board }))
  git(hub, 'add', '.')
  git(hub, 'commit', '-q', '-m', "main's canvas")
  const run = path.join(temp('runs'), CLEAN)
  cpSync(path.join(FIXTURES, 'runs', CLEAN), run, { recursive: true })
  const landed = path.join(run, 'landed.jsonl')
  const rows = readFileSync(landed, 'utf8').trim().split('\n').map((l) => ({ ...JSON.parse(l), repo: 'shop', runBranch: RUN_BRANCH }))
  writeFileSync(landed, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`)
  const recap = path.join(temp('recap'), 'recap.json')
  writeFileSync(recap, JSON.stringify({ schema: 1, kind: 'recap', id: CLEAN, title: 'Shop', base: 'main', drift: [], counts: {} }))
  const state = (id, via) => ({ id, platforms: ['ios'], via: [via] })
  const states = { shop: { changed: ['src/checkout/Promo.tsx', 'src/checkout/Summary.tsx'], states: [state('checkout--summary', 'src/checkout/Summary.tsx'), state('checkout--promo', 'src/checkout/Promo.tsx')], unreached: [], unmapped: [] } }
  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: temp('claude'),
    REEL_SIGMA: path.join(FIXTURES, 'sigma', 'fake-sigma.mjs'),
    REEL_WAIT_LOCKS: '',
    REEL_WAIT_TIMEOUT: '',
    FAKE_SIGMA_CAPTURE: path.join(FIXTURES, 'sigma', 'capture'),
    FAKE_SIGMA_STATES: JSON.stringify(states),
    FAKE_SIGMA_DESIGN: path.join(FIXTURES, 'sigma', 'design', 'branch'),
    SIGMA_GATE_LOCK_DIR: path.join(temp('lock'), 'gate.lock'),
  }
  return { hub, run, recap, env }
}

test('video out\'s screens chapter, from the changes canvas: its artboards drawn as the render starts, the wipe and its ring, the clip in the after\'s place, the new state alone, no picture kept', { skip, timeout: 600000 }, async () => {
  const { hub, run, recap, env } = sigmaFixture()
  const root = temp('video-out-screens')
  const design = path.join(root, 'docs', 'specs', '2026-12-10-shop.design')
  const args = ['facts', 'out', '--run', run, '--root', root, '--recap', recap, '--sigma', hub, '--design', design]
  const facts = await runCli(args, env)
  assert.equal(facts.code, 0, facts.stderr)
  // the session's model pass: the fixture's drawings of the frames the recapture left to draw, then --drawn
  assert.match(facts.stderr, /reel: to draw: shop\/checkout--summary/)
  const frames = path.join(hub, 'sigma', 'design', 'shop', 'screens', 'project')
  for (const file of ['checkout--summary.dc.html', 'checkout--promo.dc.html']) cpSync(path.join(FIXTURES, 'sigma', 'design', 'drawn', 'shop', 'screens', 'project', file), path.join(frames, file))
  const drawn = await runCli([...args, '--drawn'], env)
  assert.equal(drawn.code, 0, drawn.stderr)
  const dir = path.join(root, '.grimoire', 'reels', `${CLEAN}-out`)
  const skeleton = JSON.parse(readFileSync(path.join(dir, 'skeleton.json'), 'utf8'))
  const reel = structuredClone(skeleton)
  for (const chapter of reel.chapters) for (const scene of chapter.scenes) for (const key of ['say', 'heading', 'sub', 'label']) if (scene[key] === '') scene[key] = key === 'label' ? `Tag ${scene.id}` : `Placeholder ${key} for ${scene.id}.`
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(reel))
  const held = await runCli(['narrated', path.join(dir, 'skeleton.json'), path.join(dir, 'reel.json')], process.env)
  assert.equal(held.code, 0, held.stderr)

  // the screens chapter alone, small and fast: the changed summary, its clip, the new promo code, then the rows
  const screens = { ...reel, fps: 10, width: 640, height: 360, chapters: reel.chapters.filter((c) => c.id === 'screens') }
  writeFileSync(path.join(dir, 'screens.json'), JSON.stringify(screens))
  const out = path.join(dir, 'screens.mp4')
  const r = await runCli(['render', path.join(dir, 'screens.json'), out], renderEnv())
  assert.equal(r.code, 0, r.stderr)
  const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
  // each screen's ring: the summary's artboards differ from its total down to its button; a clip and a new state have none
  assert.deepEqual(report.scenes.map((s) => [s.scene, s.kind, s.ring?.why ?? (s.ring ? 'ring' : '-')]), [
    ['chapters[0].scenes[0]', 'stills', 'ring'],
    ['chapters[0].scenes[1]', 'clip', 'a clip: there are no two pictures to compare'],
    ['chapters[0].scenes[2]', 'stills', 'there is no before: a new state'],
    ['chapters[0].scenes[3]', 'status', '-'],
  ])
  const ring = report.scenes[0].ring
  // drawn at twice the artboard's 390 × 844: the heading's band (above y 160) is the same, the change lies below it
  assert.ok(ring.y >= 160 && ring.y + ring.h <= 844 * 2 && ring.x >= 0 && ring.x + ring.w <= 390 * 2 && ring.h > 0, JSON.stringify(ring))
  // the frames came from the canvas and went with the render: no picture beside the reel or in the design folder
  const pictures = (folder) => readdirSync(folder, { recursive: true }).filter((f) => String(f).endsWith('.png'))
  assert.deepEqual([...pictures(dir), ...pictures(design)], [])
  // the clip in the after's place: no move into it, so it settles as it starts, right after the still
  const [shot, motion] = report.scenes
  assert.equal(motion.start, Number((shot.start + shot.sec).toFixed(3)))
  assert.equal(motion.settled, motion.start)
  assert.deepEqual(report.fallbacks, [])
  const p = probe(out)
  assert.ok(Math.abs(Number(p.format.duration) - report.seconds) < 0.1, `${p.format.duration} s, not ${report.seconds} s`)
  assert.deepEqual(p.chapters.map((c) => c.tags.title), ['What changed on screen'])
})
