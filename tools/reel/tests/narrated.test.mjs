// grimoire · tests for `reel narrated` (src/reel/narrated.ts): the narrator's storyboard holds when only
// its words changed (an optional word may be left out), and is refused, with each path, when a number
// was edited, a scene dropped or repeated, a chapter moved, or a word left empty. The brief's word
// limits hold in code: a line of 36 words, a heading of 9 and a label of 4 are refused; a dash between
// words splits them, and each character of an unspaced script (Han, kana, Hangul, Thai) is a word. A bad call exits 2.
//   Run:  node tools/reel/tests/narrated.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, reel, runCli, temp } from './support.mjs'

const RUN = '20261201-090000-ledger-clean'
const WORDS = ['say', 'heading', 'sub', 'label']

/** Video out's skeleton of the clean fixture run, written by `reel facts out`. */
async function skeletonFile() {
  const root = temp('narrated')
  const r = await runCli(['facts', 'out', '--run', path.join(FIXTURES, 'runs', RUN), '--root', root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(r.code, 0, r.stderr)
  return { root, skeleton: path.join(root, '.grimoire', 'reels', `${RUN}-out`, 'skeleton.json') }
}

/** The skeleton with every empty word filled, as a narrator would, each word within the brief's limit. */
function placeholderWords(skeleton) {
  const reel = structuredClone(skeleton)
  for (const chapter of reel.chapters) for (const scene of chapter.scenes) for (const key of WORDS) if (scene[key] === '') scene[key] = key === 'label' ? `Tag ${scene.id}` : `Placeholder ${key} for ${scene.id}.`
  return reel
}

/** `n` words, the first one marked for the accent and a dash between two of them: neither counts as a word more. */
const words = (n) => ['*Ten*', ...Array.from({ length: n - 1 }, (_, i) => `word${i + 1}`)].join(' ').replace(' word1 ', ' word1 — ')

async function narrated(skeleton, reel) {
  const file = path.join(path.dirname(skeleton), 'reel.json')
  writeFileSync(file, JSON.stringify(reel))
  return runCli(['narrated', skeleton, file], process.env)
}

test('words only: the storyboard holds, an optional word left out included', async () => {
  const { skeleton } = await skeletonFile()
  const reel = placeholderWords(JSON.parse(readFileSync(skeleton, 'utf8')))
  delete reel.chapters[0].scenes[0].sub
  delete reel.chapters[3].scenes[0].label
  delete reel.chapters[4].scenes[0].say
  const r = await narrated(skeleton, reel)
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /reel\.json holds: only the words changed/)
})

test('a change outside the words is refused with its path', async () => {
  const { skeleton } = await skeletonFile()
  const words = placeholderWords(JSON.parse(readFileSync(skeleton, 'utf8')))
  const cases = [
    ['an edited number', (r) => (r.chapters[0].scenes[1].items[0].value = '4'), ['chapters[0].scenes[1].items[0].value: changed from "3" to "4"']],
    ['a dropped scene', (r) => r.chapters[5].scenes.splice(1, 1), ['chapters[5].scenes[1]: scene wrong-1 was dropped']],
    ['a repeated scene', (r) => r.chapters[3].scenes.push(structuredClone(r.chapters[3].scenes[0])), ['chapters[3].scenes[1]: scene built-1 is repeated']],
    [
      'a reordered chapter',
      (r) => r.chapters.splice(1, 2, r.chapters[2], r.chapters[1]),
      ['chapters[1]: chapter screens moved (it was chapters[2])', 'chapters[2]: chapter run moved (it was chapters[1])'],
    ],
    ['a word left empty', (r) => (r.chapters[8].scenes[1].heading = ''), ['chapters[8].scenes[1].heading: must be a non-empty string']],
  ]
  for (const [what, change, paths] of cases) {
    const reel = structuredClone(words)
    change(reel)
    const r = await narrated(skeleton, reel)
    assert.equal(r.code, 1, what)
    assert.match(r.stderr, /reel\.json is refused: \d+ changes? outside the words, or a storyboard that does not hold:/, what)
    const listed = r.stderr.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim())
    assert.deepEqual(listed, paths, what)
  }
})

test("the brief's word limits, in code: a line of 35 words, a heading of 8 and a label of 3 hold; one word more is refused", async () => {
  const { skeleton } = await skeletonFile()
  const filled = placeholderWords(JSON.parse(readFileSync(skeleton, 'utf8')))
  const at = (r) => r.chapters[3].scenes[0]
  const kept = structuredClone(filled)
  Object.assign(at(kept), { say: words(35), heading: words(8), label: words(3) })
  const ok = await narrated(skeleton, kept)
  assert.equal(ok.code, 0, ok.stderr)
  const cases = [
    ['say', 36, 'chapters[3].scenes[0].say: 36 words, over the 35 a line holds'],
    ['heading', 9, 'chapters[3].scenes[0].heading: 9 words, over the 8 a heading holds'],
    ['label', 4, 'chapters[3].scenes[0].label: 4 words, over the 3 a label holds'],
  ]
  for (const [key, n, line] of cases) {
    const reel = structuredClone(kept)
    at(reel)[key] = words(n)
    const r = await narrated(skeleton, reel)
    assert.equal(r.code, 1, key)
    assert.deepEqual(r.stderr.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim()), [line], key)
  }
})

test('a word is what a voice says as one: a dash between words splits them, a hyphen does not, and each character of an unspaced script is a word', async () => {
  const cases = [
    ['a—b—c—d', 4],
    ['a – b – c', 3],
    ['a well-known flag', 3],
    ['*Ten* — words', 2],
    ['—', 0],
    ['订单导出', 4],
    ['ひらがな カタカナ', 8],
    ['한국어 문장', 5],
    ['ภาษาไทย', 7],
    ['export 订单 now', 4],
  ]
  for (const [text, n] of cases) assert.equal(reel.wordCount(text), n, text)
  // a 30-character Chinese line is 30 words: within a say's 35; 36 characters are over it
  const { skeleton } = await skeletonFile()
  const kept = placeholderWords(JSON.parse(readFileSync(skeleton, 'utf8')))
  const at = (story) => story.chapters[3].scenes[0]
  for (const [n, code] of [[30, 0], [36, 1]]) {
    const story = structuredClone(kept)
    at(story).say = '订'.repeat(n)
    const r = await narrated(skeleton, story)
    assert.equal(r.code, code, `${n} characters`)
    if (code) assert.deepEqual(r.stderr.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim()), ['chapters[3].scenes[0].say: 36 words, over the 35 a line holds'])
  }
  // and over the label's 3: a four-character tag
  const tag = structuredClone(kept)
  at(tag).label = '订单导出'
  assert.equal((await narrated(skeleton, tag)).code, 1)
})

test('a bad call exits 2', async () => {
  const { skeleton } = await skeletonFile()
  const broken = path.join(path.dirname(skeleton), 'broken.json')
  writeFileSync(broken, '{ not json')
  const cases = [
    [['narrated', skeleton], /narrated takes the skeleton and the narrated storyboard\nusage: reel narrated <skeleton\.json> <reel\.json>/],
    [['narrated', skeleton, path.join(path.dirname(skeleton), 'nope.json')], /nope\.json: no such file/],
    [['narrated', skeleton, broken], /broken\.json: does not read as JSON/],
  ]
  for (const [args, message] of cases) {
    const r = await runCli(args, process.env)
    assert.equal(r.code, 2, args.join(' '))
    assert.match(r.stderr, message)
  }
})
