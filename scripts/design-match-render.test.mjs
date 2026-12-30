// grimoire · tests for `design.mjs match` (built from src/design/match.ts) on pictures Chrome draws: does
// it stay quiet where a phone and a browser only round differently? Each page holds one such detail. Chrome
// draws it at one pixel per point, as a design is, then at the densities phones have. Every pair matches.
// Pages built wrong on purpose are reported, so a comparison that says "match" to everything fails here.
// The densities are Chrome's own: scripts/design-match.test.mjs holds the pictures a phone took.
// It drives Chrome: it runs alone, after the other test files (scripts/run-tests.mjs, SERIAL). Without
// a Chrome (or REEL_CHROME), it is skipped.
//   Run:  node scripts/design-match-render.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CLI = fileURLToPath(new URL('./design.mjs', import.meta.url))
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-design-match-render-test-')))
after(() => rmSync(TMP, { recursive: true, force: true }))
const { Browser, findChrome } = await import(new URL('../tools/reel/reel.mjs', import.meta.url).href)
let chrome = null
try {
  chrome = findChrome(process.env)
} catch {
  chrome = null
}
const skip = chrome === null ? 'needs a Chrome (or REEL_CHROME)' : false

/** The screen, in points: a side every density below makes a whole number of pixels. */
const SIDE = 400
const DENSITIES = [2, 2.625, 2.75, 3]

// ── the pages ──
const box = (style) => `<div style="position:absolute;${style}"></div>`
const button = (top, more = '') => box(`left:16px;top:${top}px;width:358px;height:48px;background:#285ADC;${more}`)
const line = (width, colour, top = 40) => box(`left:0;right:0;top:${top}px;height:56px;box-sizing:border-box;border-bottom:${width}px solid ${colour}`)
const outline = (border, radius) => box(`left:16px;top:40px;width:358px;height:48px;box-sizing:border-box;border:${border};border-radius:${radius}px`)
const card = (shadow) => box(`left:16px;top:40px;width:358px;height:160px;background:#fff;border-radius:16px;box-shadow:${shadow}`)
const fill = (gradient) => box(`inset:0;background:linear-gradient(${gradient})`)
const circle = (radius) => box(`left:20px;top:40px;width:48px;height:48px;background:#285ADC;border-radius:${radius}px`)
const text = (word) => `<p style="position:absolute;left:16px;top:40px;width:358px;margin:0;font:16px/22px sans-serif">The payment was ${word}. Check the card number, the date and the code, then pay again. Nothing was charged to your account.</p><h1 style="position:absolute;left:16px;top:200px;margin:0;font:700 28px/34px sans-serif">Your basket</h1>`
/** A picture of 900 × 600 with soft and sharp parts, the same for one seed: drawn here, so the repository holds no photo. */
const photo = (seed, style) => `<img style="position:absolute;left:16px;top:40px;${style}"><script>
  let s = ${seed}
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647
  const c = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
  const g = c.getContext('2d')
  const sky = g.createLinearGradient(0, 0, 0, 600)
  sky.addColorStop(0, '#9CC4E8')
  sky.addColorStop(1, '#4A5A3C')
  g.fillStyle = sky
  g.fillRect(0, 0, 900, 600)
  for (let i = 0; i < 400; i++) {
    g.fillStyle = 'hsla(' + next() * 360 + ',45%,' + (25 + next() * 50) + '%,.5)'
    g.beginPath()
    g.arc(next() * 900, next() * 600, 4 + next() * 50, 0, 7)
    g.fill()
  }
  document.images[0].src = c.toDataURL()
</script>`

/** What two engines round differently. None is a difference. */
const SAME = {
  'button-rounded': button(40, 'border-radius:12px'),
  'button-at-a-third': button(40.33),
  'button-at-a-half': button(40.5),
  'button-rounded-at-two-thirds': button(40.66, 'border-radius:12px'),
  'line-of-a-third': line(0.333, '#C6C6C8'),
  'line-of-a-third-pale': line(0.333, '#E5E5EA'),
  'line-of-a-half': line(0.5, '#C6C6C8'),
  'line-of-one': line(1, '#C6C6C8'),
  'outline-thick': outline('1.5px solid #285ADC', 12),
  'outline-thin': outline('0.333px solid #8E8E93', 10),
  'shadow-tight': card('0 1px 3px rgba(0,0,0,.2)'),
  'shadow-wide': card('0 8px 24px rgba(0,0,0,.12)'),
  'gradient-faint': fill('#fff,#F2F2F7'),
  'gradient-strong': fill('160deg,#285ADC,#E61E28'),
  circle: circle(24),
  photo: photo(7, 'width:300px;height:200px'),
  'photo-cropped': photo(7, 'width:358px;height:220px;object-fit:cover'),
  'photo-round': photo(7, 'width:40px;height:40px;object-fit:cover;border-radius:20px'),
  text: text('declined'),
}
/** The same details built wrong: [drawn, built]. Each is a difference. */
const WRONG = {
  'button-one-point-lower': [button(40, 'border-radius:12px'), button(41, 'border-radius:12px')],
  'button-square': [button(40, 'border-radius:12px'), button(40)],
  'line-missing': [line(1, '#C6C6C8'), ''],
  'line-elsewhere': [line(1, '#C6C6C8'), line(1, '#C6C6C8', 44)],
  'outline-missing': [outline('1.5px solid #285ADC', 12), ''],
  'shadow-missing': [card('0 1px 3px rgba(0,0,0,.2)'), card('none')],
  'gradient-turned': [fill('160deg,#285ADC,#E61E28'), fill('160deg,#E61E28,#285ADC')],
  'circle-square': [circle(24), circle(0)],
  'photo-another': [photo(7, 'width:300px;height:200px'), photo(8, 'width:300px;height:200px')],
  'text-another-word': [text('declined'), text('accepted')],
}

const put = (file, value) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)) }
const boards = [...Object.entries(SAME).map(([name, page]) => [name, page, page]), ...Object.entries(WRONG).map(([name, [drawn, built]]) => [name, drawn, built])]

/** Draws every page at 1 pixel per point, and what was built from it at each density. */
async function draw() {
  const browser = await Browser.launch(chrome.path, { offline: true })
  try {
    const page = await browser.newPage(SIDE, SIDE)
    const file = join(TMP, 'page.html')
    /** Loads a page once, and takes its picture at each density. */
    const shoot = async (body, pictures) => {
      put(file, `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff;overflow:hidden">${body}</body>`)
      await page.goto(pathToFileURL(file).href)
      await page.eval('Promise.all([...document.images].map((image) => image.decode())).then(() => true)')
      for (const [density, to] of pictures) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: SIDE, height: SIDE, deviceScaleFactor: density, mobile: false })
        put(to, await page.png({ width: SIDE, height: SIDE }))
      }
    }
    for (const [name, drawn, built] of boards) {
      const design = [[1, join(TMP, 'render', `${name}.png`)]]
      const phones = DENSITIES.map((density) => [density, join(TMP, `built-${density}`, `${name}.png`)])
      if (drawn === built) await shoot(drawn, [...design, ...phones])
      else {
        await shoot(drawn, design)
        await shoot(built, phones)
      }
    }
  } finally {
    await browser.close()
  }
  const folder = join(TMP, 'topic.design')
  const files = boards.map(([name]) => `${name}.dc.html`)
  put(join(folder, 'canvas.json'), { v: 3, boards: Object.fromEntries(files.map((file, i) => [file, { x: i * 500, y: 0, w: SIDE, h: SIDE, title: file }])), order: files, pages: [], notes: {} })
  put(join(folder, 'design.json'), { schema: 1, spec: null, canvas: null, assets: {}, boards: Object.fromEntries(files.map((file) => [file, { role: 'new', state: null, route: `/${file}` }])) })
  for (const file of files) put(join(folder, file), '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc></x-dc></body></html>\n')
  put(join(TMP, 'render', 'render.json'), { schema: 1, folder, chrome: null, artboards: boards.map(([name], i) => ({ file: files[i], title: files[i], w: SIDE, h: SIDE, page: false, png: `${name}.png`, size: { width: SIDE, height: SIDE }, cause: null, fallbacks: [] })) })
  return folder
}

test('Chrome’s own rounding at a phone’s densities is no difference, and the same details built wrong are', { skip, timeout: 240000 }, async (t) => {
  const folder = await draw()
  for (const density of DENSITIES) {
    await t.test(`${density} pixels per point`, () => {
      const out = join(TMP, `out-${density}`)
      const r = spawnSync(process.execPath, [CLI, 'match', folder, out, '--shots', join(TMP, `built-${density}`), '--render', join(TMP, 'render')], { encoding: 'utf8', timeout: 60000 })
      assert.equal(r.status, 1, r.stderr)
      const said = JSON.parse(readFileSync(join(out, 'match.json'), 'utf8')).boards.map((b) => [b.file.replace('.dc.html', ''), b.verdict])
      assert.deepEqual(Object.fromEntries(said), Object.fromEntries(boards.map(([name]) => [name, name in SAME ? 'match' : 'differs'])))
    })
  }
})
