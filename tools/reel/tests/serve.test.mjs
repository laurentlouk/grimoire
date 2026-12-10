// grimoire · tests for the review page (src/reel/serve.ts, tools/reel/site/): `reel serve` started
// through the CLI on a hand-made reels folder, and asked over HTTP as a browser would:
//   • the list of .grimoire/reels/*, a folder that leaves it never listed;
//   • a reel's page: its chapters, each card under its chapter with its moment from the render report
//     (when its scene settles, else its scene's start, else its chapter's), and the page's own markup
//     (review.js) drawing them, its texts escaped;
//   • a reel's transcript, sentence by sentence from the report's `parts`, else each scene's `say` at its
//     start, and its thumbnail sheet's address and layout; an old reel with neither still opens, and a
//     sheet the page cannot use is named;
//   • a note saved to notes.json (written to a .part file, then renamed), and a bad note refused;
//   • a link planted at the .part file's name never followed: nothing lands outside the folder;
//   • an entry of notes.json it does not know kept; 2000 notes at most; a write too big answered 413;
//   • keep or remove, for an added item only (a reel `reel facts out` wrote);
//   • a Host that is not 127.0.0.1 or localhost at the server's port refused (DNS rebinding);
//   • a write whose Origin is not the server's own refused, and a body that is not application/json;
//   • a path outside the reels folder refused: through .., its encodings, or a symlink;
//   • a card's pictures (a screen's before and after, A and B, a drawing today and with the change),
//     served under /api/reels/<id>/pictures/ from the reel's own folder only, drawn first in a chapter;
//   • two notes sent at once both land, and so do eight;
//   • the MP4 served with HTTP Range (206), so a <video> can seek, and its file closed when a request
//     is cut short;
//   • the page loads nothing from the network; a card click seeks without playing; a reel id that
//     does not decode shown as an error; a bad call.
//   Run:  node tools/reel/tests/serve.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FIXTURES, REEL, runCli, temp } from './support.mjs'
import * as page from '../site/review.js'
import { KEYS, STEP, chapterAt, chapterJump, keyAction, lineAt, linkTarget, listHtml, notesHtml, reelHtml, sheetStyle, thumbAt, timelineHtml, transcriptHtml } from '../site/review.js'

const SITE = path.join(path.dirname(REEL), 'site')
const ADDED = '20261203-110000-ledger-added'
const ADDED_REEL = `${ADDED}-out`

/** A card of cards.json, as `reel facts out` writes one. */
const card = (id, group, kind, text, fields = {}) => ({ id, group, kind, task: null, text, cause: null, detail: null, missing: null, from: null, seq: null, scene: null, path: null, ...fields })

/** The hand-made reel: three chapters, a card shown in a scene, an added item shown only on the page. */
const DEMO_CARDS = {
  schema: 1,
  reel: 'r1-out',
  runId: 'r1',
  chapters: [
    { id: 'got', title: 'What you got', cards: [card('got-1', 'got', 'landed', '#1 Parse the ledger', { task: '#1', detail: 'landed', from: 'landed.jsonl', scene: 'got-1', path: 'chapters[0].scenes[1]' })] },
    {
      id: 'added',
      title: 'What was added',
      cards: [
        card('added-1', 'added', 'unplanned', 'A --quiet flag on the CLI', { from: 'recap.json', scene: 'added-1', path: 'chapters[1].scenes[0]' }),
        card('added-2', 'added', 'outside-declared', '#1 Parse the ledger: changed <img src=x onerror=alert(1)>', { task: '#1', detail: 'outside its declared files', from: 'landed.jsonl' }),
      ],
    },
    { id: 'bill', title: 'The bill and your call', cards: [card('call-1', 'call', 'decide', 'Decide on #2: resume, replan or drop', { scene: 'call-1', path: 'chapters[2].scenes[0]' })] },
  ],
}
const DEMO_REPORT = {
  schema: 1,
  reel: 'Video out · acme/ledger#12',
  seconds: 30,
  chapters: [
    { title: 'What you got', start: 0, end: 12.5 },
    { title: 'What was added', start: 12.5, end: 20 },
    { title: 'The bill and your call', start: 20, end: 30 },
  ],
  thumbs: { file: 'video.mp4.thumbs.jpg', every: 2, width: 240, height: 135, columns: 10, rows: 2, count: 15 },
  scenes: [
    { n: 0, scene: 'chapters[0].scenes[0]', chapter: 'What you got', kind: 'title', persona: null, start: 0, sec: 6, say: null, parts: [] },
    { n: 1, scene: 'chapters[0].scenes[1]', chapter: 'What you got', kind: 'status', persona: 'Ada', start: 6, sec: 6.5, settled: 7.5, say: 'Two tasks landed. One <b>halted</b>.', parts: [{ text: 'Two tasks landed.', start: 6.9, end: 7.9 }, { text: 'One <b>halted</b>.', start: 8.12, end: 9.12 }] },
    { n: 2, scene: 'chapters[1].scenes[0]', chapter: 'What was added', kind: 'status', persona: 'Ada', start: 12.5, sec: 7.5, settled: 15.6, say: 'A flag was added.', parts: [{ text: 'A flag was added.', start: 14, end: 15 }] },
    // a scene of a report written before the stage: no settled moment, and no sentence times
    { n: 3, scene: 'chapters[2].scenes[0]', chapter: 'The bill and your call', kind: 'ask', persona: 'Marco', start: 20, sec: 10, say: 'Your call.' },
  ],
}
/** The demo's transcript as the API serves it: each sentence the report times, else its scene's line at its start, to its end. */
const DEMO_TRANSCRIPT = [
  { text: 'Two tasks landed.', start: 6.9, end: 7.9, chapter: 'got', persona: 'Ada' },
  { text: 'One <b>halted</b>.', start: 8.12, end: 9.12, chapter: 'got', persona: 'Ada' },
  { text: 'A flag was added.', start: 14, end: 15, chapter: 'added', persona: 'Ada' },
  { text: 'Your call.', start: 20, end: 30, chapter: 'bill', persona: 'Marco' },
]
/** The demo's thumbnail sheet as the API serves it: its address, and its layout as the report gives it. */
const DEMO_THUMBS = { url: '/reels/demo/video.mp4.thumbs.jpg', every: 2, width: 240, height: 135, columns: 10, rows: 2, count: 15 }
/** The sheet's bytes: a stand-in, as the server only serves it. */
const SHEET = Buffer.from('a stand-in for the sheet')
/** The MP4's bytes: a pattern, so any range of it is known. */
const VIDEO = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251))

/** The demo reel as the API serves it: each card with its moment and whether it can be kept or removed. */
const DEMO_CHAPTERS = [
  { id: 'got', title: 'What you got', start: 0, end: 12.5, cards: [{ ...DEMO_CARDS.chapters[0].cards[0], at: 7.5, keepable: false, pictures: [] }] }, // when its scene settles
  {
    id: 'added',
    title: 'What was added',
    start: 12.5,
    end: 20,
    cards: [
      { ...DEMO_CARDS.chapters[1].cards[0], at: 15.6, keepable: true, pictures: [] },
      { ...DEMO_CARDS.chapters[1].cards[1], at: 12.5, keepable: true, pictures: [] }, // on the page only: its chapter's start
    ],
  },
  { id: 'bill', title: 'The bill and your call', start: 20, end: 30, cards: [{ ...DEMO_CARDS.chapters[2].cards[0], at: 20, keepable: false, pictures: [] }] }, // no settled moment: its scene's start
]

/**
 * A project root whose reels folder holds the demo reel, a reel `reel facts out` wrote (cards only),
 * a stray file, a dot folder, and two symlinks that leave it: a reel folder and a file in the demo.
 */
async function makeRoot() {
  const root = temp('root')
  const reels = path.join(root, '.grimoire', 'reels')
  const demo = path.join(reels, 'demo')
  mkdirSync(demo, { recursive: true })
  writeFileSync(path.join(demo, 'cards.json'), JSON.stringify(DEMO_CARDS))
  writeFileSync(path.join(demo, 'video.mp4'), VIDEO)
  writeFileSync(path.join(demo, 'video.mp4.report.json'), JSON.stringify(DEMO_REPORT))
  writeFileSync(path.join(demo, 'video.mp4.thumbs.jpg'), SHEET)
  const r = await runCli(['facts', 'out', '--run', path.join(FIXTURES, 'runs', ADDED), '--recap', path.join(FIXTURES, 'runs', 'recaps', `${ADDED}.json`), '--root', root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(r.code, 0, r.stderr)
  writeFileSync(path.join(reels, 'stray.txt'), 'not a reel')
  mkdirSync(path.join(reels, '.hidden'))
  const outside = path.join(root, 'outside')
  mkdirSync(outside)
  const secret = `secret-${randomBytes(8).toString('hex')}`
  writeFileSync(path.join(outside, 'secret.txt'), secret)
  writeFileSync(path.join(outside, 'cards.json'), JSON.stringify({ schema: 1, chapters: [{ id: 'x', title: secret, cards: [] }] }))
  symlinkSync(outside, path.join(reels, 'escape'))
  symlinkSync(path.join(outside, 'secret.txt'), path.join(demo, 'peek.json'))
  // the newest first: the demo, then the reel facts out wrote
  utimesSync(demo, new Date('2026-12-06T10:00:00Z'), new Date('2026-12-06T10:00:00Z'))
  utimesSync(path.join(reels, ADDED_REEL), new Date('2026-12-05T10:00:00Z'), new Date('2026-12-05T10:00:00Z'))
  return { root, reels, demo, outside, secret }
}

const servers = []
after(() => {
  for (const child of servers) child.kill('SIGTERM')
})

/** Starts `reel serve` on any free port, `env` added to the environment; resolves once it printed its address. */
function serve(root, env = {}) {
  const child = spawn(process.execPath, [REEL, 'serve', '--root', root, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  servers.push(child)
  let out = ''
  let err = ''
  child.stderr.on('data', (d) => (err += d))
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += d
      const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out)
      if (m) resolve({ port: Number(m[1]), child, out: () => out, err: () => err })
    })
    child.on('exit', (code) => reject(new Error(`reel serve exited ${code} before it listened: ${err}`)))
  })
}

/** One HTTP request, sent as written (its path is not normalized): { status, headers, body (a Buffer) }. */
function ask(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, agent: false, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })
}
const json = (r) => JSON.parse(r.body.toString('utf8'))

/** A write as the page sends it: JSON, from the server's own origin. */
const post = (port, p, body, headers = {}) => ask(port, { method: 'POST', path: p, body, headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}`, ...headers } })

/** A ranged request for a whole file, cut once its first bytes arrive; resolves to its status once it is closed. */
function cut(port, p) {
  return new Promise((resolve) => {
    let status = null
    const req = http.request({ host: '127.0.0.1', port, path: p, agent: false, headers: { host: `127.0.0.1:${port}`, range: 'bytes=0-' } }, (res) => {
      status = res.statusCode
      res.once('data', () => req.destroy())
    })
    req.on('error', () => {}) // the cut itself
    req.on('close', () => resolve(status))
    req.end()
  })
}

/** How many descriptors process `pid` holds open on `file`: read from /proc where it is (Linux), else from lsof (macOS). */
function openOn(pid, file) {
  const fds = `/proc/${pid}/fd`
  if (existsSync(fds)) {
    const real = realpathSync(file)
    return readdirSync(fds).filter((fd) => {
      try {
        return readlinkSync(path.join(fds, fd)) === real
      } catch {
        return false // closed while it was read
      }
    }).length
  }
  const r = spawnSync('lsof', ['-a', '-p', String(pid), '-Fn', file], { encoding: 'utf8' })
  if (r.error) throw new Error(`no /proc and no lsof to count a process's open files: ${r.error.message}`)
  return r.stdout.split('\n').filter((line) => line.startsWith('f')).length
}

/** The descriptors the server holds on a file once its closes have landed: a stream closes its file a moment after the answer ends (5 s at most). */
async function openAfterClose(pid, file) {
  let open = openOn(pid, file)
  for (const until = Date.now() + 5000; open > 0 && Date.now() < until; open = openOn(pid, file)) await new Promise((r) => setTimeout(r, 100))
  return open
}

const readNotes = (dir) => JSON.parse(readFileSync(path.join(dir, 'notes.json'), 'utf8'))
const isNow = (iso) => typeof iso === 'string' && Math.abs(Date.parse(iso) - Date.now()) < 60000
/** A notes.json with each `at` checked to be now, then left out. */
function withoutTimes(doc) {
  for (const n of doc.notes) assert.ok(isNow(n.at), `${n.id}'s at: ${n.at}`)
  for (const [id, c] of Object.entries(doc.choices)) assert.ok(isNow(c.at), `${id}'s at: ${c.at}`)
  return { ...doc, notes: doc.notes.map(({ at, ...n }) => n), choices: Object.fromEntries(Object.entries(doc.choices).map(([id, { at, ...c }]) => [id, c])) }
}

test('the list: every reel in .grimoire/reels, the newest first, and nothing that leaves the folder', async () => {
  const { root, reels } = await makeRoot()
  const s = await serve(root)
  assert.match(s.out(), new RegExp(`reel: the review page is at http://127\\.0\\.0\\.1:${s.port}/ \\(the reels in ${realpathSync(reels).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))

  const page = await ask(s.port, { path: '/' })
  assert.equal(page.status, 200)
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8')
  assert.match(page.body.toString(), /<script type="module" src="\/site\/review\.js"><\/script>/)

  const list = await ask(s.port, { path: '/api/reels' })
  assert.equal(list.status, 200)
  assert.equal(list.headers['content-type'], 'application/json; charset=utf-8')
  const addedCards = JSON.parse(readFileSync(path.join(reels, ADDED_REEL, 'cards.json'), 'utf8')).chapters.flatMap((c) => c.cards).length
  assert.deepEqual(json(list), {
    dir: realpathSync(reels),
    reels: [
      { id: 'demo', title: 'Video out · acme/ledger#12', video: 'video.mp4', seconds: 30, chapters: 3, cards: 4, notes: 0, choices: 0, updated: '2026-12-06T10:00:00.000Z' },
      { id: ADDED_REEL, title: 'Video out · acme/ledger#12', video: null, seconds: null, chapters: 10, cards: addedCards, notes: 0, choices: 0, updated: '2026-12-05T10:00:00.000Z' },
    ],
  })

  // the page's own markup: a link to each reel, its title escaped
  const html = listHtml({ dir: '/x', reels: [{ id: 'a b', title: 'A <b>bold</b> run', video: null, seconds: null, chapters: 0, cards: 0, notes: 2, choices: 1, updated: '2026-12-06T10:00:00.000Z' }] })
  assert.match(html, /<a href="\/reel\/a%20b">/)
  assert.match(html, /A &lt;b&gt;bold&lt;\/b&gt; run/)
  assert.doesNotMatch(html, /<b>bold<\/b>/)
})

test("a reel's page: the video, its chapters, each card under its chapter at its moment", async () => {
  const { root } = await makeRoot()
  const s = await serve(root)
  const page = await ask(s.port, { path: '/reel/demo' })
  assert.equal(page.status, 200)
  assert.match(page.body.toString(), /<script type="module" src="\/site\/review\.js"><\/script>/)
  assert.equal((await ask(s.port, { path: '/reel/nope' })).status, 404)

  const r = await ask(s.port, { path: '/api/reels/demo' })
  assert.equal(r.status, 200)
  const view = json(r)
  assert.deepEqual(view, {
    id: 'demo',
    title: 'Video out · acme/ledger#12',
    video: '/reels/demo/video.mp4',
    seconds: 30,
    chapters: DEMO_CHAPTERS,
    transcript: DEMO_TRANSCRIPT,
    thumbs: DEMO_THUMBS,
    notes: { schema: 1, reel: 'demo', notes: [], choices: {} },
    missing: [],
  })
  assert.equal((await ask(s.port, { path: '/api/reels/nope' })).status, 404)
  // the sheet is one of the reel's images, served where the JSON says
  const sheet = await ask(s.port, { path: DEMO_THUMBS.url })
  assert.deepEqual([sheet.status, sheet.headers['content-type']], [200, 'image/jpeg'])
  assert.ok(sheet.body.equals(SHEET))

  // the page draws it: the player, each chapter in order with its start, each card under it with its moment
  const html = reelHtml(view)
  assert.match(html, /<video [^>]*src="\/reels\/demo\/video\.mp4"/)
  const chapters = [...html.matchAll(/<section class="chapter[^"]*" data-chapter="([^"]+)" data-start="([^"]+)" data-end="([^"]+)"/g)].map((m) => [m[1], Number(m[2]), Number(m[3])])
  assert.deepEqual(chapters, [['got', 0, 12.5], ['added', 12.5, 20], ['bill', 20, 30]])
  const cards = [...html.matchAll(/<article class="card[^"]*" data-card="([^"]+)" data-chapter="([^"]+)" data-at="([^"]+)"/g)].map((m) => [m[1], m[2], Number(m[3])])
  assert.deepEqual(cards, [['got-1', 'got', 7.5], ['added-1', 'added', 15.6], ['added-2', 'added', 12.5], ['call-1', 'bill', 20]])
  // keep or remove, on the added items only
  assert.deepEqual([...html.matchAll(/<button class="choice" data-card="([^"]+)" data-choice="(keep|remove)" aria-pressed="false"[^>]*>/g)].map((m) => `${m[1]}:${m[2]}`), ['added-1:keep', 'added-1:remove', 'added-2:keep', 'added-2:remove'])
  // a choice made shows pressed
  const chosen = reelHtml({ ...view, notes: { ...view.notes, choices: { 'added-2': { choice: 'remove' } } } })
  assert.deepEqual([...chosen.matchAll(/<button class="choice" data-card="added-2" data-choice="(keep|remove)" aria-pressed="(true|false)"/g)].map((m) => `${m[1]}:${m[2]}`), ['keep:false', 'remove:true'])
  // a card's text is the run's, never markup
  assert.match(html, /changed &lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /<textarea id="note"/)

  // with no render report, the cards cannot seek, and the page says why
  const bare = json(await ask(s.port, { path: `/api/reels/${ADDED_REEL}` }))
  assert.equal(bare.video, null)
  assert.deepEqual([bare.transcript, bare.thumbs], [[], null])
  assert.deepEqual(bare.missing, ['no MP4 in the reel\'s folder: render it with reel render', 'no render report: the cards cannot seek to their moment'])
  assert.deepEqual(bare.chapters.map((c) => [c.id, c.start, c.end]), [['got', null, null], ['run', null, null], ['screens', null, null], ['built', null, null], ['plan', null, null], ['well-wrong', null, null], ['added', null, null], ['hard', null, null], ['quality', null, null], ['bill', null, null]])
  assert.ok(bare.chapters.flatMap((c) => c.cards).every((c) => c.at === null))
})

/** A reel rendered before the thumbnail sheet and the sentences' times: no `thumbs`, no `parts`, no `settled`. */
const OLD_CARDS = { schema: 1, chapters: [{ id: 'before', title: 'Before', cards: [] }, { id: 'after', title: 'After', cards: [card('after-1', 'plan', 'planned', 'A card', { scene: 'after-1', path: 'chapters[1].scenes[0]' })] }] }
const OLD_REPORT = {
  schema: 1,
  reel: 'An old reel',
  seconds: 12,
  chapters: [{ title: 'Before', start: 0, end: 5 }, { title: 'After', start: 5, end: 12 }],
  scenes: [
    { n: 0, scene: 'chapters[0].scenes[0]', chapter: 'Before', kind: 'title', persona: null, start: 0, sec: 5, say: 'It began <here>.' },
    { n: 1, scene: 'chapters[1].scenes[0]', chapter: 'After', kind: 'points', persona: 'Ada', start: 5, sec: 4, say: null },
    { n: 2, scene: 'chapters[1].scenes[1]', chapter: 'After', kind: 'ask', persona: 'Ada', start: 9, sec: 3, say: 'Then it ended. For good.' },
  ],
}
/** The old reel as the API serves it: each scene's line at its start, to its end, and no sheet. */
const OLD_VIEW = {
  id: 'old',
  title: 'An old reel',
  video: '/reels/old/video.mp4',
  seconds: 12,
  chapters: [
    { id: 'before', title: 'Before', start: 0, end: 5, cards: [] },
    { id: 'after', title: 'After', start: 5, end: 12, cards: [{ ...OLD_CARDS.chapters[1].cards[0], at: 5, keepable: false, pictures: [] }] },
  ],
  transcript: [
    { text: 'It began <here>.', start: 0, end: 5, chapter: 'before', persona: null },
    { text: 'Then it ended. For good.', start: 9, end: 12, chapter: 'after', persona: 'Ada' },
  ],
  thumbs: null,
  notes: { schema: 1, reel: 'old', notes: [], choices: {} },
  missing: ['no thumbnail sheet: the timeline shows its chapters without pictures', "the render report has no sentence times: the transcript shows each scene's line at its start"],
}

/** Writes the old reel in `reels`/old. */
function makeOld(reels) {
  const dir = path.join(reels, 'old')
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'cards.json'), JSON.stringify(OLD_CARDS))
  writeFileSync(path.join(dir, 'video.mp4'), VIDEO)
  writeFileSync(path.join(dir, 'video.mp4.report.json'), JSON.stringify(OLD_REPORT))
  return dir
}

test('an old reel, rendered before the thumbnail sheet and the sentences\' times, still opens: each scene\'s line at its start, and no sheet', async () => {
  const { root, reels } = await makeRoot()
  makeOld(reels)
  const s = await serve(root)
  const r = await ask(s.port, { path: '/api/reels/old' })
  assert.equal(r.status, 200)
  assert.deepEqual(json(r), OLD_VIEW)

  // the page: a mark per chapter, with no picture
  const html = reelHtml(json(r))
  assert.deepEqual(marksOf(html), [['before', 0, 5, 0, 41.667], ['after', 5, 12, 41.667, 58.333]])
  assert.match(html, /<div class="preview" id="preview" hidden><span class="at" id="preview-at"><\/span>/)
  assert.doesNotMatch(html, /class="thumb"/)
  assert.equal(thumbAt(OLD_VIEW.thumbs, 3), null)
  // its transcript: each scene's line at its start, escaped
  assert.deepEqual(linesOf(html), [[0, 5, 'It began &lt;here&gt;.'], [9, 12, 'Then it ended. For good.']])
  // and why there is no picture
  assert.ok(html.includes("<ul class=\"missing-list\"><li>no thumbnail sheet: the timeline shows its chapters without pictures</li><li>the render report has no sentence times: the transcript shows each scene&#39;s line at its start</li></ul>"), html)
})

/** The timeline's marks in a page's markup: each chapter's id, start, end, and its left and width in % of the video. */
const marksOf = (html) => [...html.matchAll(/<button class="mark" type="button" data-chapter="([^"]*)" data-start="([^"]*)" data-end="([^"]*)" data-left="([^"]*)" data-width="([^"]*)"/g)].map((m) => [m[1], ...m.slice(2).map(Number)])
/** The transcript's lines in a page's markup: each one's start, end and text. */
const linesOf = (html) => [...html.matchAll(/<button class="line" type="button" data-line="\d+" data-at="([^"]*)" data-end="([^"]*)">.*?<span class="text">(.*?)<\/span><\/button>/g)].map((m) => [Number(m[1]), Number(m[2]), m[3]])

/** The demo reel as the page receives it. */
const demoView = (fields = {}) => ({ id: 'demo', title: 'T', video: '/reels/demo/video.mp4', seconds: 30, chapters: DEMO_CHAPTERS, transcript: DEMO_TRANSCRIPT, thumbs: DEMO_THUMBS, notes: { schema: 1, reel: 'demo', notes: [], choices: {} }, missing: [], ...fields })

test('the timeline replaces the strip of buttons: a mark per chapter, at its share of the video, every text escaped', () => {
  const chapters = [
    { id: 'one', title: 'One', start: 0, end: 10, cards: [] },
    { id: 'x"<y>', title: 'A <b>bold</b> & "quoted" one', start: 10, end: 40, cards: [] },
  ]
  const view = demoView({ seconds: 40, chapters, transcript: [], thumbs: null })
  assert.equal(
    timelineHtml(view),
    '<div class="timeline" id="timeline" data-seconds="40"><div class="track" id="track" role="group" aria-label="The timeline: a picture of the moment under the pointer, and a click goes to it">' +
      '<button class="mark" type="button" data-chapter="one" data-start="0" data-end="10" data-left="0" data-width="25"><span class="n">1</span><span class="label">One</span></button>' +
      '<button class="mark" type="button" data-chapter="x&quot;&lt;y&gt;" data-start="10" data-end="40" data-left="25" data-width="75"><span class="n">2</span><span class="label">A &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; one</span></button>' +
      '<span class="playhead" id="playhead"></span></div>' +
      '<div class="preview" id="preview" hidden><span class="at" id="preview-at"></span><span class="title" id="preview-title"></span></div></div>',
  )
  // with a sheet, the preview holds a picture
  assert.match(timelineHtml(demoView()), /<div class="preview" id="preview" hidden><span class="thumb" id="thumb"><\/span><span class="at" id="preview-at"><\/span>/)
  // the demo's three chapters in its 30 s
  assert.deepEqual(marksOf(timelineHtml(demoView())), [['got', 0, 12.5, 0, 41.667], ['added', 12.5, 20, 41.667, 25], ['bill', 20, 30, 66.667, 33.333]])
  // no timeline without the chapters' times
  assert.equal(timelineHtml(demoView({ seconds: null, chapters: chapters.map((c) => ({ ...c, start: null, end: null })) })), '')
  // the page draws it under the video, in place of the strip
  const html = reelHtml(view)
  assert.ok(html.includes(`<video id="video" src="/reels/demo/video.mp4" controls preload="metadata" playsinline></video>${timelineHtml(view)}`), html)
  assert.doesNotMatch(html, /class="strip"|class="seg"/)
})

test('a picture of the moment under the pointer, cut from the sheet with CSS', () => {
  assert.deepEqual(sheetStyle(DEMO_THUMBS), { backgroundImage: 'url("/reels/demo/video.mp4.thumbs.jpg")', backgroundSize: '2400px 270px', width: '240px', height: '135px' })
  // a picture every 2 s, ten to a row: the moment's latest, never one past the sheet's last
  for (const [t, index, position] of [
    [0, 0, '0px 0px'],
    [1.99, 0, '0px 0px'],
    [2, 1, '-240px 0px'],
    [19.5, 9, '-2160px 0px'],
    [20, 10, '0px -135px'],
    [29.9, 14, '-960px -135px'],
    [300, 14, '-960px -135px'],
    [-3, 0, '0px 0px'],
  ]) {
    assert.deepEqual(thumbAt(DEMO_THUMBS, t), { index, position }, String(t))
  }
  assert.equal(thumbAt(DEMO_THUMBS, Number.NaN), null)
  // a quote or a backslash in the sheet's address stays inside its CSS string
  assert.equal(sheetStyle({ ...DEMO_THUMBS, url: '/reels/a"b\\c/x.jpg' }).backgroundImage, 'url("/reels/a\\22 b\\5c c/x.jpg")')
})

test('the transcript beside the video: each sentence at its moment, under its chapter, with its speaker, every text escaped', () => {
  const line = (k, at, end, time, who, text) => `<li><button class="line" type="button" data-line="${k}" data-at="${at}" data-end="${end}"><span class="time">${time}</span>${who ? `<span class="who">${who}</span>` : ''}<span class="text">${text}</span></button></li>`
  assert.equal(
    transcriptHtml(demoView()),
    '<section class="transcript" aria-label="Transcript"><h2>Transcript</h2><ol class="lines" id="lines">' +
      '<li class="from">What you got</li>' +
      line(0, 6.9, 7.9, '0:06', 'Ada', 'Two tasks landed.') +
      line(1, 8.12, 9.12, '0:08', '', 'One &lt;b&gt;halted&lt;/b&gt;.') +
      '<li class="from">What was added</li>' +
      line(2, 14, 15, '0:14', 'Ada', 'A flag was added.') +
      '<li class="from">The bill and your call</li>' +
      line(3, 20, 30, '0:20', 'Marco', 'Your call.') +
      '</ol></section>',
  )
  // a chapter's title and a speaker are escaped too; a line with no end or no chapter still shows
  const odd = transcriptHtml({ chapters: [{ id: 'c', title: '<i>C</i>', start: 0, end: 9, cards: [] }], transcript: [{ text: 'a', start: 1, end: null, chapter: 'c', persona: '<b>Bo</b>' }, { text: 'b', start: 2, end: 3, chapter: null, persona: null }] })
  assert.equal(odd, `<section class="transcript" aria-label="Transcript"><h2>Transcript</h2><ol class="lines" id="lines"><li class="from">&lt;i&gt;C&lt;/i&gt;</li>${line(0, 1, '', '0:01', '&lt;b&gt;Bo&lt;/b&gt;', 'a')}${line(1, 2, 3, '0:02', '', 'b')}</ol></section>`)
  // nothing said, no transcript
  assert.equal(transcriptHtml(demoView({ transcript: [] })), '')
  // the page sets it beside the video, above the note box
  const html = reelHtml(demoView())
  assert.match(html, /<\/div>\n<section class="transcript" aria-label="Transcript">[^]*<\/section>\n<section class="notes" aria-label="Notes">/)
  assert.ok(html.includes(transcriptHtml(demoView())))
})

test('the sentence being said is lit: the last one begun, until it ends', () => {
  for (const [t, k] of [[0, -1], [6.9, 0], [7.5, 0], [7.9, -1], [8, -1], [8.12, 1], [14.99, 2], [15, -1], [20, 3], [29.99, 3], [30, -1]]) assert.equal(lineAt(DEMO_TRANSCRIPT, t), k, String(t))
  // a line with no end is said until the next one begins
  const open = [{ text: 'a', start: 1, end: null }, { text: 'b', start: 4, end: null }]
  for (const [t, k] of [[0.5, -1], [1, 0], [3.99, 0], [4, 1], [100, 1]]) assert.equal(lineAt(open, t), k, String(t))
  assert.equal(lineAt([], 3), -1)
})

test('the keys: Space, ← →, [ ] and N; none acts while the note box or any text field has focus, or with ⌘, Ctrl or Alt held', () => {
  assert.deepEqual(KEYS, { ' ': 'play', ArrowLeft: 'back', ArrowRight: 'forward', '[': 'previous', ']': 'next', n: 'note', N: 'note' })
  assert.equal(STEP, 5)
  const body = { tagName: 'BODY' }
  for (const [key, action] of Object.entries(KEYS)) assert.equal(keyAction({ key, target: body }), action, key)
  // on a button, the checkbox or the video, Space plays or pauses rather than presses it
  for (const target of [{ tagName: 'BUTTON' }, { tagName: 'INPUT', type: 'checkbox' }, { tagName: 'VIDEO' }, { tagName: 'A' }]) assert.equal(keyAction({ key: ' ', target }), 'play', target.tagName)
  // the note box, or any text field, has focus: every key goes to it
  for (const target of [{ tagName: 'TEXTAREA', id: 'note' }, { tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT', type: 'search' }, { tagName: 'INPUT' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) {
    for (const key of Object.keys(KEYS)) assert.equal(keyAction({ key, target }), null, `${key} in ${JSON.stringify(target)}`)
  }
  // with ⌘, Ctrl or Alt held, the browser keeps its own keys
  for (const held of ['metaKey', 'ctrlKey', 'altKey']) for (const key of Object.keys(KEYS)) assert.equal(keyAction({ key, target: body, [held]: true }), null, `${held} ${key}`)
  assert.equal(keyAction({ key: 'N', target: body, shiftKey: true }), 'note')
  // a key held down: ← and → go on moving, Space and N act once
  assert.equal(keyAction({ key: 'ArrowRight', target: body, repeat: true }), 'forward')
  for (const key of [' ', 'n']) assert.equal(keyAction({ key, target: body, repeat: true }), null, key)
  for (const key of ['x', 'Enter', 'Escape', 'ArrowUp', 'Tab']) assert.equal(keyAction({ key, target: body }), null, key)
  // the page names them under the video
  assert.match(reelHtml(demoView()), /<p class="keys"><kbd>Space<\/kbd> plays or pauses · <kbd>←<\/kbd> <kbd>→<\/kbd> 5 s · <kbd>\[<\/kbd> <kbd>\]<\/kbd> chapters · <kbd>N<\/kbd> the note box<\/p>/)
})

test('[ and ] go to the chapter before or after the one playing; past the last, nowhere', () => {
  const to = (t, step) => chapterJump(DEMO_CHAPTERS, t, step)?.id ?? null
  for (const [t, step, id] of [
    [0, 1, 'added'],
    [3, 1, 'added'],
    [12.49, 1, 'added'],
    [12.4995, 1, 'bill'], // a seek that lands a hair before the chapter's start is in it
    [12.5, 1, 'bill'],
    [25, 1, null],
    [25, -1, 'added'],
    [20, -1, 'added'],
    [15, -1, 'got'],
    [3, -1, 'got'], // the first chapter's previous is its own start
  ]) {
    assert.equal(to(t, step), id, `${t} ${step}`)
  }
  for (const [t, n] of [[0, 0], [12.49, 0], [12.4995, 1], [29, 2], [300, 2]]) assert.equal(chapterAt(DEMO_CHAPTERS, t), n, String(t))
  assert.equal(chapterJump(DEMO_CHAPTERS.map((c) => ({ ...c, start: null, end: null })), 3, 1), null)
})

test('a link per chapter: /reel/<id>#<chapter id> opens paused at its start; an unknown chapter opens at the start, and the page says so', () => {
  assert.deepEqual(linkTarget(DEMO_CHAPTERS, '#added'), { at: 12.5, chapter: 'added', say: null })
  for (const hash of ['', '#', undefined]) assert.equal(linkTarget(DEMO_CHAPTERS, hash), null, String(hash))
  assert.deepEqual(linkTarget(DEMO_CHAPTERS, '#gone'), { at: 0, chapter: null, say: 'No chapter "gone" in this reel\'s video: it opens at the start.' })
  // an id is encoded in its link, and decoded back; one that does not decode is taken as it is
  const odd = [{ id: 'a b/ç', title: 'Odd', start: 4, end: 9, cards: [] }]
  assert.deepEqual(linkTarget(odd, `#${encodeURIComponent('a b/ç')}`), { at: 4, chapter: 'a b/ç', say: null })
  assert.deepEqual(linkTarget(odd, '#%E0%A4%A'), { at: 0, chapter: null, say: 'No chapter "%E0%A4%A" in this reel\'s video: it opens at the start.' })
  // a chapter the video does not hold (no render report) is unknown to it
  assert.deepEqual(linkTarget([{ ...odd[0], start: null, end: null }], `#${encodeURIComponent('a b/ç')}`), { at: 0, chapter: null, say: 'No chapter "a b/ç" in this reel\'s video: it opens at the start.' })
  // each chapter's heading carries its link; the page has a line to say so
  const html = reelHtml(demoView({ id: 'a b' }))
  assert.deepEqual([...html.matchAll(/<a class="link-to" href="([^"]+)"/g)].map((m) => m[1]), ['/reel/a%20b#got', '/reel/a%20b#added', '/reel/a%20b#bill'])
  assert.match(html, /<p class="linked" id="linked" role="status" hidden><\/p>/)
  // no link to a chapter the video does not hold
  assert.doesNotMatch(reelHtml(demoView({ chapters: odd.map((c) => ({ ...c, start: null, end: null })) })), /class="link-to"/)
})

test('a sheet the report names but the page cannot use: no sheet, and the page says why', async () => {
  const { root, reels, outside } = await makeRoot()
  const dir = makeOld(reels)
  writeFileSync(path.join(outside, 'secret.jpg'), 'outside')
  symlinkSync(path.join(outside, 'secret.jpg'), path.join(dir, 'peek.jpg'))
  writeFileSync(path.join(dir, 'video.mp4.thumbs.jpg'), SHEET)
  const s = await serve(root)
  const good = { file: 'video.mp4.thumbs.jpg', every: 2, width: 240, height: 135, columns: 10, rows: 1, count: 6 }
  const without = "the timeline shows its chapters without pictures"
  for (const [thumbs, why] of [
    [null, `no thumbnail sheet: ${without}`],
    [{ ...good, file: 'gone.jpg' }, `no gone.jpg in the reel's folder: ${without}`],
    [{ ...good, file: 'peek.jpg' }, `peek.jpg leaves the reel's folder: ${without}`],
    [{ ...good, file: '../escape/secret.jpg' }, `the render report's thumbnail sheet is not one: ${without}`],
    [{ ...good, file: 'video.mp4.report.json' }, `the render report's thumbnail sheet is not one: ${without}`],
    [{ ...good, count: 11 }, `the render report's thumbnail sheet is not one: ${without}`],
    [{ ...good, every: 0 }, `the render report's thumbnail sheet is not one: ${without}`],
    [{ ...good, width: 240.5 }, `the render report's thumbnail sheet is not one: ${without}`],
  ]) {
    writeFileSync(path.join(dir, 'video.mp4.report.json'), JSON.stringify({ ...OLD_REPORT, thumbs }))
    const view = json(await ask(s.port, { path: '/api/reels/old' }))
    assert.equal(view.thumbs, null, JSON.stringify(thumbs))
    assert.deepEqual(view.missing, [why, OLD_VIEW.missing[1]], JSON.stringify(thumbs))
  }
  // the same report, with its sheet in place
  writeFileSync(path.join(dir, 'video.mp4.report.json'), JSON.stringify({ ...OLD_REPORT, thumbs: good }))
  const view = json(await ask(s.port, { path: '/api/reels/old' }))
  assert.deepEqual(view.thumbs, { url: '/reels/old/video.mp4.thumbs.jpg', every: 2, width: 240, height: 135, columns: 10, rows: 1, count: 6 })
  assert.deepEqual(view.missing, [OLD_VIEW.missing[1]])
})

test('a note is saved to notes.json, beside the reel, through a renamed .part file', async () => {
  const { root, demo } = await makeRoot()
  const s = await serve(root)
  const r = await post(s.port, '/api/reels/demo/notes', { text: '  The halt card should say who to call.  ', chapter: 'got', card: 'got-1', moment: 7.25 })
  assert.equal(r.status, 201, r.body.toString())
  const want = { schema: 1, reel: 'demo', notes: [{ id: 'note-1', text: 'The halt card should say who to call.', moment: 7.25, chapter: 'got', card: 'got-1', about: '#1 Parse the ledger' }], choices: {} }
  assert.deepEqual(withoutTimes(json(r).notes), want)
  assert.deepEqual(withoutTimes(readNotes(demo)), want)
  // a note on the whole video
  assert.equal((await post(s.port, '/api/reels/demo/notes', { text: 'Shorter, please.' })).status, 201)
  assert.deepEqual(withoutTimes(readNotes(demo)).notes[1], { id: 'note-2', text: 'Shorter, please.', moment: null, chapter: null, card: null, about: null })
  assert.deepEqual(readdirSync(demo).filter((f) => f.startsWith('notes.json')), ['notes.json'])
  assert.match(s.err(), /reel: demo: note-1 saved to notes\.json/)
  // the reel's page reads them back
  assert.deepEqual(withoutTimes(json(await ask(s.port, { path: '/api/reels/demo' })).notes).notes.map((n) => n.id), ['note-1', 'note-2'])
  assert.equal(json(await ask(s.port, { path: '/api/reels' })).reels[0].notes, 2)

  // a bad note is refused, and nothing is written
  const before = readFileSync(path.join(demo, 'notes.json'), 'utf8')
  for (const [body, error] of [
    [{ text: '   ' }, 'a note needs its text'],
    [{ text: 'x'.repeat(4001) }, 'a note holds 4000 characters at most'],
    [{ text: 'x', card: 'got-9' }, 'no card got-9 in this reel'],
    [{ text: 'x', chapter: 'nope' }, 'no chapter nope in this reel'],
    [{ text: 'x', moment: -1 }, 'moment: a number of seconds, 0 or more'],
    [['x'], 'a note is a JSON object'],
  ]) {
    const bad = await post(s.port, '/api/reels/demo/notes', body)
    assert.deepEqual([bad.status, json(bad)], [400, { error }])
  }
  const notJson = await post(s.port, '/api/reels/demo/notes', '{"text":')
  assert.equal(notJson.status, 400)
  const plain = await post(s.port, '/api/reels/demo/notes', JSON.stringify({ text: 'x' }), { 'content-type': 'text/plain' })
  assert.equal(plain.status, 415)
  assert.equal(readFileSync(path.join(demo, 'notes.json'), 'utf8'), before)

  // a notes.json that no longer parses (edited by hand) is never written over
  writeFileSync(path.join(demo, 'notes.json'), '{ broken')
  const broken = await post(s.port, '/api/reels/demo/notes', { text: 'x' })
  assert.equal(broken.status, 409)
  assert.match(json(broken).error, /notes\.json does not parse/)
  assert.equal(readFileSync(path.join(demo, 'notes.json'), 'utf8'), '{ broken')
})

test('keep or remove: each added item, and only an added item', async () => {
  const { root, reels } = await makeRoot()
  const dir = path.join(reels, ADDED_REEL)
  const s = await serve(root)
  const view = json(await ask(s.port, { path: `/api/reels/${ADDED_REEL}` }))
  const added = view.chapters.find((c) => c.id === 'added').cards
  assert.deepEqual(added.map((c) => [c.id, c.kind, c.keepable]), [
    ['added-1', 'kept-unplanned', true],
    ['added-2', 'unplanned', true],
    ['added-3', 'outside-declared', true],
    ['added-4', 'outside-declared', true],
  ])
  assert.ok(view.chapters.filter((c) => c.id !== 'added').flatMap((c) => c.cards).every((c) => c.keepable === false))

  assert.equal((await post(s.port, `/api/reels/${ADDED_REEL}/choices`, { card: 'added-1', choice: 'keep' })).status, 200)
  const r = await post(s.port, `/api/reels/${ADDED_REEL}/choices`, { card: 'added-3', choice: 'remove' })
  assert.equal(r.status, 200)
  const want = {
    schema: 1,
    reel: ADDED_REEL,
    notes: [],
    choices: {
      'added-1': { choice: 'keep', kind: 'kept-unplanned', task: null, text: 'A shared date helper in src/util.js' },
      'added-3': { choice: 'remove', kind: 'outside-declared', task: '#31', text: '#31 Export a month as CSV: changed src/util.js' },
    },
  }
  assert.deepEqual(withoutTimes(json(r).notes), want)
  assert.deepEqual(withoutTimes(readNotes(dir)), want)
  // the owner changes their mind, then takes the choice back
  await post(s.port, `/api/reels/${ADDED_REEL}/choices`, { card: 'added-1', choice: 'remove' })
  await post(s.port, `/api/reels/${ADDED_REEL}/choices`, { card: 'added-3', choice: null })
  assert.deepEqual(withoutTimes(readNotes(dir)).choices, { 'added-1': { choice: 'remove', kind: 'kept-unplanned', task: null, text: 'A shared date helper in src/util.js' } })
  assert.equal(json(await ask(s.port, { path: '/api/reels' })).reels.find((x) => x.id === ADDED_REEL).choices, 1)

  for (const [body, error] of [
    [{ card: 'got-1', choice: 'keep' }, 'got-1 is not an item added without a plan line: only those are kept or removed'],
    [{ card: 'added-1', choice: 'maybe' }, 'choice: "keep", "remove", or null to take it back'],
    [{ card: 'nope', choice: 'keep' }, 'no card nope in this reel'],
  ]) {
    const bad = await post(s.port, `/api/reels/${ADDED_REEL}/choices`, body)
    assert.deepEqual([bad.status, json(bad)], [400, { error }])
  }
})

test('a request whose Host is not 127.0.0.1 or localhost at the server\'s port is refused', async () => {
  const { root, demo } = await makeRoot()
  const s = await serve(root)
  assert.equal((await ask(s.port, { path: '/api/reels', headers: { host: `localhost:${s.port}` } })).status, 200)
  for (const host of [`evil.example:${s.port}`, 'evil.example', `127.0.0.1:${s.port + 1}`, '127.0.0.1', `127.0.0.1.evil.example:${s.port}`, `0.0.0.0:${s.port}`]) {
    for (const p of ['/', '/api/reels', '/api/reels/demo', '/reels/demo/video.mp4', '/site/review.js']) {
      const r = await ask(s.port, { path: p, headers: { host } })
      assert.equal(r.status, 403, `${host} ${p}`)
      assert.deepEqual(json(r), { error: 'wrong host: this server answers 127.0.0.1 and localhost at its own port only' })
    }
    const w = await post(s.port, '/api/reels/demo/notes', { text: 'x' }, { host, origin: `http://${host}` })
    assert.equal(w.status, 403, host)
  }
  assert.equal(existsSync(path.join(demo, 'notes.json')), false)
})

test('a write whose Origin is not the server\'s own is refused', async () => {
  const { root, demo } = await makeRoot()
  const s = await serve(root)
  for (const origin of ['http://evil.example', `http://127.0.0.1:${s.port + 1}`, `https://127.0.0.1:${s.port}`, `http://localhost:${s.port}`, 'null', undefined]) {
    const headers = { 'content-type': 'application/json', ...(origin === undefined ? {} : { origin }) }
    for (const [p, body] of [['/api/reels/demo/notes', { text: 'x' }], ['/api/reels/demo/choices', { card: 'added-1', choice: 'keep' }]]) {
      const r = await ask(s.port, { method: 'POST', path: p, headers, body })
      assert.deepEqual([r.status, json(r)], [403, { error: 'refused: a write comes from this server\'s own page only' }], `${origin} ${p}`)
    }
  }
  // a read from another page is refused too
  assert.equal((await ask(s.port, { path: '/api/reels/demo', headers: { origin: 'http://evil.example' } })).status, 403)
  assert.equal(existsSync(path.join(demo, 'notes.json')), false)
  // from localhost, its own origin is localhost's
  const own = await post(s.port, '/api/reels/demo/notes', { text: 'x' }, { host: `localhost:${s.port}`, origin: `http://localhost:${s.port}` })
  assert.equal(own.status, 201)
  // any other method is refused
  assert.equal((await ask(s.port, { method: 'PUT', path: '/api/reels/demo/notes', headers: { origin: `http://127.0.0.1:${s.port}` } })).status, 405)
  assert.equal((await ask(s.port, { method: 'OPTIONS', path: '/api/reels/demo/notes', headers: { origin: 'http://evil.example' } })).status, 403)
})

test('a path outside the reels folder is refused: through .., its encodings, or a symlink', async () => {
  const { root, outside, secret } = await makeRoot()
  const s = await serve(root)
  assert.equal((await ask(s.port, { path: '/reels/demo/cards.json' })).status, 200)
  for (const p of [
    '/reels/../../outside/secret.txt',
    '/reels/demo/../../../outside/secret.txt',
    '/reels/%2e%2e/%2e%2e/outside/secret.txt',
    '/reels/%2E%2E/%2E%2E/outside/secret.txt',
    '/reels/demo%2f..%2f..%2f..%2foutside%2fsecret.txt',
    '/reels/demo/..%5c..%5c..%5coutside%5csecret.txt',
    '/reels/escape/secret.txt',
    '/reels/demo/peek.json',
    '/api/reels/escape',
    '/api/reels/..',
    '/api/reels/%2e%2e',
    '/reel/escape',
    '/reel/..%2f..%2foutside',
    '/site/..%2f..%2f..%2fpackage.json',
  ]) {
    const r = await ask(s.port, { path: p })
    assert.equal(r.status, 403, p)
    assert.deepEqual(json(r), { error: 'refused: that path leaves the reels folder' }, p)
    assert.ok(!r.body.toString().includes(secret), p)
  }
  assert.equal((await ask(s.port, { path: '/reels/demo/%zz' })).status, 400)
  const w = await post(s.port, '/api/reels/escape/notes', { text: 'x' })
  assert.equal(w.status, 403)
  assert.equal(existsSync(path.join(outside, 'notes.json')), false)
  const list = json(await ask(s.port, { path: '/api/reels' }))
  assert.ok(!list.reels.some((x) => x.id === 'escape'))
  assert.ok(!JSON.stringify(list).includes(secret))

  // a reel whose own files are symlinks out of it: never read, never written through
  const sneaky = path.join(root, '.grimoire', 'reels', 'sneaky')
  mkdirSync(sneaky)
  symlinkSync(path.join(outside, 'cards.json'), path.join(sneaky, 'cards.json'))
  symlinkSync(path.join(outside, 'secret.txt'), path.join(sneaky, 'notes.json'))
  const view = await ask(s.port, { path: '/api/reels/sneaky' })
  assert.equal(view.status, 200)
  assert.ok(!view.body.toString().includes(secret))
  assert.deepEqual(json(view).missing, ["cards.json leaves the reel's folder: it is not read", "no MP4 in the reel's folder: render it with reel render", 'no render report: the cards cannot seek to their moment', "notes.json leaves the reel's folder: it is not read"])
  assert.ok(!JSON.stringify(json(await ask(s.port, { path: '/api/reels' }))).includes(secret))
  const through = await post(s.port, '/api/reels/sneaky/notes', { text: 'x' })
  assert.deepEqual([through.status, json(through)], [403, { error: 'refused: that path leaves the reels folder' }])
  assert.equal(readFileSync(path.join(outside, 'secret.txt'), 'utf8'), secret)
})

const DRAWN = '20261211-090000-ledger-drawn' // a run with a delta: its recap's drawings (fixtures/runs/changes)
/** A picture's bytes: a stand-in, as the server only serves it. */
const PNG = (name) => Buffer.from(`a stand-in for ${name}`)

/**
 * A root whose reels folder holds the reel `reel facts out` wrote for a run with a delta (its drawings
 * under drawings/), and a hand-made reel whose cards hold a screen of each video, a pair and a drawing,
 * one picture missing, one a link out of the folder.
 */
async function pictureRoot() {
  const { root, reels, outside, secret } = await makeRoot()
  cpSync(path.join(FIXTURES, 'runs', DRAWN), path.join(root, '.grimoire', 'runs', DRAWN), { recursive: true })
  cpSync(path.join(FIXTURES, 'runs', 'changes', DRAWN), path.join(root, '.grimoire', 'changes', DRAWN), { recursive: true })
  const r = await runCli(['facts', 'out', '--run', path.join(root, '.grimoire', 'runs', DRAWN), '--root', root], { ...process.env, CLAUDE_CONFIG_DIR: temp('claude') })
  assert.equal(r.code, 0, r.stderr)
  const pics = path.join(reels, 'pics')
  mkdirSync(path.join(pics, 'screens'), { recursive: true })
  mkdirSync(path.join(pics, 'drawings'))
  for (const f of ['before.png', 'after.png', 'a.png', 'b.png']) writeFileSync(path.join(pics, 'screens', f), PNG(f))
  writeFileSync(path.join(pics, 'drawings', 'flows.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><text>flows</text></svg>')
  writeFileSync(path.join(outside, 'peek.svg'), `<svg xmlns="http://www.w3.org/2000/svg"><text>${secret}</text></svg>`)
  symlinkSync(path.join(outside, 'peek.svg'), path.join(pics, 'drawings', 'peek.svg'))
  const shot = { app: 'shop', platform: 'web', state: 'cart', title: 'Cart', tall: false }
  writeFileSync(path.join(pics, 'cards.json'), JSON.stringify({
    schema: 1,
    reel: 'pics',
    chapters: [
      {
        id: 'screens',
        title: 'What changed on screen',
        cards: [
          // a pictures field typed into cards.json by hand: never served as it is
          card('screens-1', 'screens', 'unchanged', 'Nothing else changed', { pictures: [{ kind: 'screen', label: 'x', url: '/api/reels/demo/pictures/video.mp4.thumbs.jpg', alt: 'x', missing: null }] }),
          card('screens-2', 'screens', 'screen', 'Cart (shop, web)', { screen: { ...shot, before: 'screens/before.png', after: 'screens/after.png', isNew: false, clip: null, scene: null } }),
          card('screens-3', 'screens', 'screen', 'Checkout (shop, web)', { screen: { ...shot, title: 'Checkout', before: null, after: 'screens/gone.png', isNew: true, clip: null, scene: null } }),
        ],
      },
      {
        id: 'side',
        title: 'Side by side',
        cards: [
          card('side-1', 'side', 'differs', 'Where the export runs'),
          card('side-2', 'side', 'both', 'Cart (shop, web)', { pair: { a: { ...shot, variant: 'a', image: 'screens/a.png' }, b: { ...shot, variant: 'b', image: 'screens/b.png' } } }),
          card('side-3', 'side', 'screen', 'Cart (shop, web)', { screen: { ...shot, variant: 'a', image: 'screens/a.png', clip: null }, pictures: [{ kind: 'screen', label: 'forged', url: '/api/reels/escape/pictures/peek.svg', alt: 'forged', missing: null }] }),
        ],
      },
      {
        id: 'shared',
        title: 'What A and B share',
        cards: [
          card('shared-1', 'shared', 'drawing', 'shop: what this plan changes', { drawing: { kind: 'flows', today: { title: 'shop: today', alt: 'shop, user flows', image: 'drawings/peek.svg' }, change: { title: 'shop: what this plan changes', alt: 'shop, user flows: 1 added', image: 'drawings/flows.svg' }, empty: false } }),
          card('shared-2', 'shared', 'drawing', 'A bad picture', { drawing: { kind: 'flows', today: null, change: { title: 'A bad picture', alt: 'x', image: '../demo/video.mp4.thumbs.jpg' }, empty: true } }),
        ],
      },
    ],
  }))
  return { root, reels, pics, secret }
}

test("a card holds its picture: a screen's before and after, A and B, a drawing today and with the change; a chapter shows its pictures first", async () => {
  const { root, secret } = await pictureRoot()
  const s = await serve(root)
  const view = json(await ask(s.port, { path: '/api/reels/pics' }))
  const url = (file) => `/api/reels/pics/pictures/${file}`
  const pic = (kind, label, file, alt) => ({ kind, label, alt, url: url(file), missing: null })
  const gone = (kind, label, file, alt) => ({ kind, label, alt, url: null, missing: `${file} is not in the reel's folder` })
  assert.deepEqual(view.chapters.map((c) => c.cards.map((x) => [x.id, x.pictures])), [
    [
      ['screens-1', []],
      ['screens-2', [pic('screen', 'Before', 'screens/before.png', 'Cart · web, before'), pic('screen', 'After', 'screens/after.png', 'Cart · web, after')]],
      ['screens-3', [gone('screen', 'After', 'screens/gone.png', 'Checkout · web, after')]],
    ],
    [
      ['side-1', []],
      ['side-2', [pic('screen', 'A: Cart · web', 'screens/a.png', 'A: Cart · web'), pic('screen', 'B: Cart · web', 'screens/b.png', 'B: Cart · web')]],
      ['side-3', [pic('screen', 'Cart · web', 'screens/a.png', 'Cart · web')]],
    ],
    [
      // a link out of the folder and a path that climbs out are no pictures of the reel
      ['shared-1', [gone('drawing', 'shop: today', 'drawings/peek.svg', 'shop, user flows'), pic('drawing', 'shop: what this plan changes', 'drawings/flows.svg', 'shop, user flows: 1 added')]],
      ['shared-2', [gone('drawing', 'A bad picture', '../demo/video.mp4.thumbs.jpg', 'x')]],
    ],
  ])
  assert.ok(!JSON.stringify(view).includes(secret))

  // each picture is served: its type, its bytes; an SVG under a policy that runs nothing and loads nothing
  for (const f of ['before.png', 'after.png', 'a.png', 'b.png']) {
    const r = await ask(s.port, { path: url(`screens/${f}`) })
    assert.deepEqual([r.status, r.headers['content-type'], r.body.toString()], [200, 'image/png', PNG(f).toString()], f)
    assert.equal(r.headers['content-security-policy'], undefined)
  }
  const svg = await ask(s.port, { path: url('drawings/flows.svg') })
  assert.deepEqual([svg.status, svg.headers['content-type'], svg.headers['content-security-policy'], svg.headers['x-content-type-options']], [200, 'image/svg+xml', "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'nosniff'])
  assert.equal(svg.body.toString(), '<svg xmlns="http://www.w3.org/2000/svg"><text>flows</text></svg>')
  assert.equal((await ask(s.port, { method: 'HEAD', path: url('drawings/flows.svg') })).status, 200)

  // nothing else: a file that is no picture, one that is not there, a link out, another reel's picture
  for (const p of [url('cards.json'), url('screens/gone.png'), url('drawings/peek.svg'), url('video.mp4.thumbs.jpg'), url('screens'), '/api/reels/demo/pictures/video.mp4', '/api/reels/pics/pictures/screens/a.png.json', '/api/reels/nope/pictures/a.png']) {
    const r = await ask(s.port, { path: p })
    assert.equal(r.status, 404, p)
    assert.ok(!r.body.toString().includes(secret), p)
  }
  // the demo's own sheet is a picture of the demo: served under its own reel, never under another
  assert.equal((await ask(s.port, { path: '/api/reels/demo/pictures/video.mp4.thumbs.jpg' })).status, 200)
  for (const p of ['/api/reels/pics/pictures/../../demo/video.mp4.thumbs.jpg', '/api/reels/pics/pictures/%2e%2e/demo/video.mp4.thumbs.jpg', '/api/reels/pics/pictures/screens%2f..%2f..%2fdemo%2fvideo.mp4.thumbs.jpg', '/api/reels/escape/pictures/peek.svg']) {
    const r = await ask(s.port, { path: p })
    assert.deepEqual([r.status, json(r)], [403, { error: 'refused: that path leaves the reels folder' }], p)
  }
  assert.equal((await post(s.port, url('screens/a.png'), {})).status, 405)

  // the page draws each card's pictures, the cards with a picture first in their chapter
  const html = reelHtml(view)
  assert.deepEqual([...html.matchAll(/<article class="card[^"]*" data-card="([^"]+)"/g)].map((m) => m[1]), ['screens-2', 'screens-3', 'screens-1', 'side-2', 'side-3', 'side-1', 'shared-1', 'shared-2'])
  const two = /<article class="card[^"]*" data-card="screens-2"[\s\S]*?<\/article>/.exec(html)[0]
  assert.match(two, /<div class="pictures"><figure class="pic pic-screen"><img src="\/api\/reels\/pics\/pictures\/screens\/before\.png" alt="Cart · web, before" loading="lazy"><figcaption>Before<\/figcaption><\/figure><figure class="pic pic-screen"><img src="\/api\/reels\/pics\/pictures\/screens\/after\.png" alt="Cart · web, after" loading="lazy"><figcaption>After<\/figcaption><\/figure><\/div>/)
  const drawn = /<article class="card[^"]*" data-card="shared-1"[\s\S]*?<\/article>/.exec(html)[0]
  assert.match(drawn, /<figure class="pic pic-drawing"><p class="pic-missing">drawings\/peek\.svg is not in the reel&#39;s folder<\/p><figcaption>shop: today<\/figcaption><\/figure><figure class="pic pic-drawing"><img src="\/api\/reels\/pics\/pictures\/drawings\/flows\.svg"/)
  assert.doesNotMatch(/<article class="card[^"]*" data-card="screens-1"[\s\S]*?<\/article>/.exec(html)[0], /class="pictures"/)
  // an address that is not this server's own is never drawn
  assert.equal(page.picturesHtml({ pictures: [{ kind: 'screen', label: 'x', url: 'https://example.invalid/a.png', alt: 'x', missing: null }] }), '<div class="pictures"><figure class="pic pic-screen"><p class="pic-missing">not in the reel&#39;s folder</p><figcaption>x</figcaption></figure></div>')
})

test('a run with a delta: its reel serves each drawing in its light form, and each card of "How it\'s built" holds its own', async () => {
  const { root } = await pictureRoot()
  const s = await serve(root)
  const id = `${DRAWN}-out`
  const view = json(await ask(s.port, { path: `/api/reels/${id}` }))
  const built = view.chapters.find((c) => c.id === 'built')
  const url = (file) => `/api/reels/${id}/pictures/drawings/${file}`
  const pic = (label, file, alt) => ({ kind: 'drawing', label, alt, url: url(file), missing: null })
  assert.deepEqual(built.cards.map((c) => [c.id, c.pictures]), [
    ['built-1', [pic('ledger: before the run', 'recap.flows-ledger.today.svg', 'ledger, user flows, with no change marked'), pic('ledger: what was built against the plan', 'recap.flows-ledger.svg', 'ledger, user flows: 1 planned and built')]],
    ['built-2', [pic('The table this run changed: before the run', 'recap.tables.today.svg', 'entries, with no change marked; 1 neighbour in gray'), pic('The table this run changed: as built, against the plan', 'recap.tables.svg', 'entries: 1 planned and built; 1 neighbour in gray')]],
    ['built-3', [pic('ledger: what was built against the plan', 'recap.arch.svg', 'ledger, architecture: 1 planned and built')]],
    ['built-4', []],
  ])
  for (const p of built.cards.flatMap((c) => c.pictures)) {
    const r = await ask(s.port, { path: p.url })
    assert.equal(r.status, 200, p.url)
    const file = decodeURIComponent(p.url.split('/').at(-1))
    assert.equal(r.body.toString(), readFileSync(path.join(root, '.grimoire', 'reels', id, 'drawings', file), 'utf8'))
    assert.doesNotMatch(r.body.toString(), /prefers-color-scheme/, file)
  }
})

test('a key a later step wrote in notes.json is kept when a note is added', async () => {
  const { root, demo } = await makeRoot()
  writeFileSync(path.join(demo, 'notes.json'), JSON.stringify({ schema: 1, reel: 'demo', notes: [{ id: 'note-4', at: '2026-12-06T09:00:00.000Z', text: 'Said in the session.', moment: null, chapter: null, card: null, about: null }], choices: {}, routed: { 'note-4': 'issue #9' } }))
  const s = await serve(root)
  assert.equal((await post(s.port, '/api/reels/demo/notes', { text: 'Typed on the page.' })).status, 201)
  const doc = readNotes(demo)
  assert.deepEqual(doc.routed, { 'note-4': 'issue #9' })
  assert.deepEqual(doc.notes.map((n) => [n.id, n.text]), [['note-4', 'Said in the session.'], ['note-5', 'Typed on the page.']])
})

test(".part: a link planted at the write's file name is never followed, and nothing lands outside the folder", async () => {
  const { root, demo, outside, secret } = await makeRoot()
  const planted = path.join(outside, 'planted.json')
  // REEL_SERVE_PART_SUFFIX fixes the random part of the name, so a link can be planted there
  const s = await serve(root, { REEL_SERVE_PART_SUFFIX: 'planted' })
  const names = [`notes.json.${s.child.pid}.planted.part`, `notes.json.${s.child.pid}.part`]
  symlinkSync(planted, path.join(demo, names[0]))
  symlinkSync(path.join(outside, 'secret.txt'), path.join(demo, names[1]))
  const r = await post(s.port, '/api/reels/demo/notes', { text: 'Through the link?' })
  assert.equal(existsSync(planted), false, 'a note was written outside the reels folder')
  assert.equal(readFileSync(path.join(outside, 'secret.txt'), 'utf8'), secret, 'a file outside the reels folder was written over')
  assert.deepEqual([r.status, json(r)], [409, { error: `${names[0]} is in the way of the write, in the reel's folder: nothing was written` }])
  assert.equal(existsSync(path.join(demo, 'notes.json')), false)
  for (const name of names) assert.ok(lstatSync(path.join(demo, name)).isSymbolicLink(), `${name} is left as it was`)

  // with the random part, the same write lands, beside the reel, as a file of its own
  const t = await serve(root)
  symlinkSync(planted, path.join(demo, `notes.json.${t.child.pid}.part`))
  const ok = await post(t.port, '/api/reels/demo/notes', { text: 'Beside the reel.' })
  assert.equal(ok.status, 201, ok.body.toString())
  assert.ok(lstatSync(path.join(demo, 'notes.json')).isFile())
  assert.deepEqual(readNotes(demo).notes.map((n) => n.text), ['Beside the reel.'])
  assert.equal(existsSync(planted), false)
  assert.deepEqual(readdirSync(outside).sort(), ['cards.json', 'secret.txt'])
  assert.deepEqual(readdirSync(demo).filter((f) => f.startsWith('notes.json') && !lstatSync(path.join(demo, f)).isSymbolicLink()), ['notes.json'])
})

test('an entry of notes.json it does not know is kept; a "notes" or "choices" of the wrong type is never written over', async () => {
  const { root, demo } = await makeRoot()
  const file = path.join(demo, 'notes.json')
  const odd = ['a line typed by hand', 42, null, ['x'], { id: 'note-3', at: '2026-12-06T09:00:00.000Z', text: 'Said in the session.', moment: 7, chapter: null, card: null, about: null }]
  writeFileSync(file, JSON.stringify({ schema: 1, reel: 'demo', notes: odd, choices: {} }))
  const s = await serve(root)
  const r = await post(s.port, '/api/reels/demo/notes', { text: 'Typed on the page.' })
  assert.equal(r.status, 201, r.body.toString())
  const doc = readNotes(demo)
  assert.deepEqual(doc.notes.slice(0, 5), odd)
  assert.deepEqual([doc.notes.length, doc.notes[5].id, doc.notes[5].text], [6, 'note-4', 'Typed on the page.'])
  // the page shows the notes, and passes over what is not one
  const view = json(await ask(s.port, { path: '/api/reels/demo' }))
  assert.equal(view.notes.notes.length, 6)
  assert.deepEqual([...reelHtml(view).matchAll(/<li data-note="([^"]+)"/g)].map((m) => m[1]), ['note-3', 'note-4'])
  assert.equal(notesHtml({ notes: [null, 'x'] }), '<li class="none">No note yet.</li>')
  assert.equal(json(await ask(s.port, { path: '/api/reels' })).reels.find((x) => x.id === 'demo').notes, 2)

  for (const [wrong, error] of [
    [{ notes: 'one note' }, 'notes.json\'s "notes" is not a list: fix it by hand; nothing was written'],
    [{ choices: ['keep'] }, 'notes.json\'s "choices" is not an object: fix it by hand; nothing was written'],
  ]) {
    const text = JSON.stringify({ schema: 1, reel: 'demo', notes: [], choices: {}, ...wrong })
    writeFileSync(file, text)
    const bad = await post(s.port, '/api/reels/demo/notes', { text: 'x' })
    assert.deepEqual([bad.status, json(bad)], [409, { error }])
    assert.equal(readFileSync(file, 'utf8'), text)
  }
})

test('a reel takes 2000 notes at most: the next one is refused, and notes.json is left as it is', async () => {
  const { root, demo } = await makeRoot()
  const file = path.join(demo, 'notes.json')
  const note = (n) => ({ id: `note-${n}`, at: '2026-12-06T09:00:00.000Z', text: `Note ${n}`, moment: null, chapter: null, card: null, about: null })
  writeFileSync(file, JSON.stringify({ schema: 1, reel: 'demo', notes: Array.from({ length: 1999 }, (_, i) => note(i + 1)), choices: {} }))
  const s = await serve(root)
  const last = await post(s.port, '/api/reels/demo/notes', { text: 'The last one.' })
  assert.deepEqual([last.status, json(last).note.id], [201, 'note-2000'])
  const before = readFileSync(file, 'utf8')
  const r = await post(s.port, '/api/reels/demo/notes', { text: 'One too many.' })
  assert.deepEqual([r.status, json(r)], [409, { error: 'this reel holds 2000 notes, the most it takes: nothing was written' }])
  assert.equal(readFileSync(file, 'utf8'), before)
  // a keep or remove is no note: it is still recorded
  assert.equal((await post(s.port, '/api/reels/demo/choices', { card: 'added-1', choice: 'keep' })).status, 200)
})

test('a write too big is answered 413, then its connection is closed; a write is application/json exactly', async () => {
  const { root, demo } = await makeRoot()
  const s = await serve(root)
  const big = await post(s.port, '/api/reels/demo/notes', JSON.stringify({ text: 'x'.repeat(200 * 1024) }))
  assert.deepEqual([big.status, big.headers.connection, json(big)], [413, 'close', { error: 'a write is 64 KB at most' }])
  assert.equal(existsSync(path.join(demo, 'notes.json')), false)

  for (const type of ['application/json-foo', 'application/jsonp', 'application/json+x', 'text/json', 'application/x-json']) {
    const r = await post(s.port, '/api/reels/demo/notes', { text: 'x' }, { 'content-type': type })
    assert.deepEqual([r.status, json(r)], [415, { error: 'a write is JSON (application/json) only' }], type)
  }
  assert.equal(existsSync(path.join(demo, 'notes.json')), false)
  for (const type of ['application/json; charset=utf-8', 'Application/JSON', 'application/json ;charset=UTF-8']) {
    const r = await post(s.port, '/api/reels/demo/notes', { text: type }, { 'content-type': type })
    assert.equal(r.status, 201, type)
  }
  assert.equal(readNotes(demo).notes.length, 3)
})

test('two notes sent at once both land, and so do eight', async () => {
  const { root, demo } = await makeRoot()
  const s = await serve(root)
  const two = await Promise.all(['First, at once.', 'Second, at once.'].map((text) => post(s.port, '/api/reels/demo/notes', { text })))
  assert.deepEqual(two.map((r) => r.status), [201, 201])
  let notes = readNotes(demo).notes
  assert.deepEqual(notes.map((n) => n.text).sort(), ['First, at once.', 'Second, at once.'])
  assert.deepEqual(notes.map((n) => n.id), ['note-1', 'note-2'])
  const eight = await Promise.all(Array.from({ length: 8 }, (_, i) => post(s.port, '/api/reels/demo/notes', { text: `Note ${i}` })))
  assert.ok(eight.every((r) => r.status === 201))
  notes = readNotes(demo).notes
  assert.equal(notes.length, 10)
  assert.deepEqual(notes.map((n) => n.id), Array.from({ length: 10 }, (_, i) => `note-${i + 1}`))
  assert.deepEqual(notes.slice(2).map((n) => n.text).sort(), Array.from({ length: 8 }, (_, i) => `Note ${i}`))
  assert.deepEqual(readdirSync(demo).filter((f) => f.startsWith('notes.json')), ['notes.json'])
})

test('the MP4 is served with HTTP Range, so the video can seek', async () => {
  const { root } = await makeRoot()
  const s = await serve(root)
  const whole = await ask(s.port, { path: '/reels/demo/video.mp4' })
  assert.equal(whole.status, 200)
  assert.equal(whole.headers['content-type'], 'video/mp4')
  assert.equal(whole.headers['accept-ranges'], 'bytes')
  assert.equal(whole.headers['content-length'], '5000')
  assert.ok(whole.body.equals(VIDEO))
  for (const [range, start, end] of [['bytes=100-199', 100, 199], ['bytes=4990-', 4990, 4999], ['bytes=-10', 4990, 4999], ['bytes=4000-9999', 4000, 4999], ['bytes=0-0', 0, 0]]) {
    const r = await ask(s.port, { path: '/reels/demo/video.mp4', headers: { range } })
    assert.equal(r.status, 206, range)
    assert.equal(r.headers['content-range'], `bytes ${start}-${end}/5000`, range)
    assert.equal(r.headers['content-length'], String(end - start + 1), range)
    assert.ok(r.body.equals(VIDEO.subarray(start, end + 1)), range)
  }
  const head = await ask(s.port, { method: 'HEAD', path: '/reels/demo/video.mp4', headers: { range: 'bytes=10-19' } })
  assert.deepEqual([head.status, head.headers['content-range'], head.headers['content-length'], head.body.length], [206, 'bytes 10-19/5000', '10', 0])
  const beyond = await ask(s.port, { path: '/reels/demo/video.mp4', headers: { range: 'bytes=5000-' } })
  assert.deepEqual([beyond.status, beyond.headers['content-range']], [416, 'bytes */5000'])
  // a range it does not read is ignored: the whole file
  for (const range of ['bytes=20-10', 'items=0-5', 'bytes=0-5,10-15']) {
    const r = await ask(s.port, { path: '/reels/demo/video.mp4', headers: { range } })
    assert.deepEqual([r.status, r.body.length], [200, 5000], range)
  }
  // only what a reel holds is served: no page, no script
  writeFileSync(path.join(root, '.grimoire', 'reels', 'demo', 'page.html'), '<script>alert(1)</script>')
  assert.equal((await ask(s.port, { path: '/reels/demo/page.html' })).status, 404)
})

test('a request for the MP4 cut short closes its file: the server holds no descriptor on it after', async () => {
  const { root, reels } = await makeRoot()
  const dir = path.join(reels, 'long')
  mkdirSync(dir)
  const file = path.join(dir, 'long.mp4')
  writeFileSync(file, Buffer.alloc(24 * 1024 * 1024, 7)) // far more than a socket holds: each read is still under way when it is cut
  const s = await serve(root)
  assert.equal(openOn(s.child.pid, file), 0, 'the baseline')
  const statuses = await Promise.all(Array.from({ length: 20 }, () => cut(s.port, '/reels/long/long.mp4')))
  assert.deepEqual([...new Set(statuses)], [206])
  const open = await openAfterClose(s.child.pid, file)
  assert.equal(open, 0, `${open} descriptors on the MP4 still open, 5 s after 20 requests were cut`)
  // and it still serves it
  const r = await ask(s.port, { path: '/reels/long/long.mp4', headers: { range: 'bytes=0-9' } })
  assert.deepEqual([r.status, r.body.length], [206, 10])
  assert.equal(await openAfterClose(s.child.pid, file), 0, 'the answered request closes its file too')
})

test('the page loads nothing from the network: its own files only, and a policy that says so', async () => {
  const { root } = await makeRoot()
  const s = await serve(root)
  const files = readdirSync(SITE).sort()
  assert.deepEqual(files, ['index.html', 'review.css', 'review.js'])
  for (const file of files) {
    const text = readFileSync(path.join(SITE, file), 'utf8')
    assert.doesNotMatch(text, /https?:\/\/|(?:src|href)=["']?\/\/|@import|url\(\s*["']?(?!data:)[a-z]+:/i, file)
    const r = await ask(s.port, { path: `/site/${file}` })
    assert.equal(r.status, 200, file)
    assert.equal(r.body.toString(), text, file)
  }
  const page = await ask(s.port, { path: '/' })
  assert.equal(page.headers['content-security-policy'], "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
  for (const r of [page, await ask(s.port, { path: '/api/reels' }), await ask(s.port, { path: '/reels/demo/video.mp4' })]) {
    assert.equal(r.headers['x-content-type-options'], 'nosniff')
    assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin')
    assert.equal(r.headers['access-control-allow-origin'], undefined)
    // never no-referrer: under it a browser may send a write's Origin as null, and the write is refused
    assert.equal(r.headers['referrer-policy'], 'same-origin')
  }
  assert.equal((await ask(s.port, { path: '/site/nope.js' })).status, 404)
  assert.equal((await ask(s.port, { path: '/nope' })).status, 404)
})

test("a card, a sentence or the timeline seeks without playing, so a paused video stays on its moment; a chapter's button plays", () => {
  const html = reelHtml(demoView({ notes: { schema: 1, reel: 'demo', notes: [{ id: 'note-1', text: 'x', moment: 3 }], choices: {} } }))
  const buttons = (cls) => [...html.matchAll(new RegExp(`<button class="${cls}"[^>]*>`, 'g'))].map((m) => m[0])
  assert.equal(buttons('seek chapter-seek').length, 3)
  for (const b of buttons('seek chapter-seek')) assert.match(b, / data-play="true"/, b)
  for (const [cls, n] of [['card-seek', 4], ['seek moment', 1], ['line', 4], ['mark', 3]]) {
    assert.equal(buttons(cls).length, n, cls)
    for (const b of buttons(cls)) assert.doesNotMatch(b, /data-play/, b)
  }
  assert.doesNotMatch(html, /<article [^>]*data-play/)
})

test("a card seeks to its scene's settled moment, as reel serve gives it: the page adds nothing to it", () => {
  assert.equal('cardMoment' in page, false)
  const html = reelHtml(demoView())
  const ats = [...html.matchAll(/<article class="card[^"]*" data-card="([^"]+)" data-chapter="[^"]+" data-at="([^"]+)"/g)].map((m) => [m[1], Number(m[2])])
  assert.deepEqual(ats, DEMO_CHAPTERS.flatMap((c) => c.cards.map((x) => [x.id, x.at])))
  assert.deepEqual(ats, [['got-1', 7.5], ['added-1', 15.6], ['added-2', 12.5], ['call-1', 20]])
})

test('a reel id that does not decode: the page shows the error, never "Loading…" for good', async () => {
  const app = { innerHTML: '<p class="loading">Loading…</p>' }
  globalThis.document = { title: '', getElementById: (id) => (id === 'app' ? app : null) }
  globalThis.location = { pathname: '/reel/%E0%A4%A' }
  try {
    await import('../site/review.js?boot') // a fresh copy of the page's script, which boots as it loads
    await new Promise((r) => setImmediate(r))
  } finally {
    delete globalThis.document
    delete globalThis.location
  }
  assert.match(app.innerHTML, /<h1>This page could not load<\/h1>/)
  assert.match(app.innerHTML, /<p class="error">URI malformed<\/p>/)
})

test('a bad call: an unknown flag, a port out of range, a root that is no folder', async () => {
  for (const [args, message] of [
    [['serve', '--nope', 'x'], /--nope is not an option of serve/],
    [['serve', '--port', '70000'], /--port: a port from 0 to 65535, not "70000"/],
    [['serve', '--port'], /--port needs a value/],
    [['serve', '--root', path.join(temp('root'), 'nope')], /--root .*nope: no such folder/],
  ]) {
    const r = await runCli(args, process.env)
    assert.equal(r.code, 2, args.join(' '))
    assert.match(r.stderr, message)
    assert.match(r.stderr, /usage: reel serve \[--root <dir>\] \[--port <n>\]/)
  }
  // the test's fixed .part name: letters, digits and dashes only, so it never leaves the reel's folder
  const suffix = await runCli(['serve', '--root', temp('root')], { ...process.env, REEL_SERVE_PART_SUFFIX: '../x' })
  assert.equal(suffix.code, 2)
  assert.match(suffix.stderr, /REEL_SERVE_PART_SUFFIX: letters, digits and dashes, 32 at most, not "\.\.\/x"/)
  const help = await runCli(['--help'], process.env)
  assert.match(help.stdout, /reel serve \[--root <dir>\] \[--port <n>\]/)
})

test('an empty project: the list says where reels go, and SIGTERM stops the server', async () => {
  const root = temp('empty')
  const s = await serve(root)
  assert.deepEqual(json(await ask(s.port, { path: '/api/reels' })), { dir: path.join(realpathSync(root), '.grimoire', 'reels'), reels: [] })
  const code = await new Promise((resolve) => {
    s.child.on('exit', (c) => resolve(c))
    s.child.kill('SIGTERM')
  })
  assert.equal(code, 0)
  assert.match(s.err(), /reel: stopped by SIGTERM/)
})
