// grimoire · tests for `sigma init` on a web app (spec docs/specs/2026-12-11-sigma-web-canvas-design.md):
// its captured pages written as the screens canvas, each a frame to draw the viewport wide and the
// page tall, its Design System with the fonts and images the pages drew, and a brief per frame.
//   Run:  node tools/sigma/tests/init-web.test.mjs
// The capture is faked (no browser): it writes the trees, fonts and images a web capture writes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, needsChromium, sigma, testPng } from './support.mjs'
import { git, versionKeyOf, webHubOver } from './gate-support.mjs'
import { AT, briefIn, bytesUnder, drawFrameIn, filesUnder, json, sha256, sortedJson } from './canvas-support.mjs'

const LOGO = testPng(3, 2, () => [17, 24, 39, 255])
const MONTSERRAT = Buffer.from('wOF2 montserrat 400')
const LOGO_FILE = `assets/${sha256(LOGO).slice(0, 16)}.png`
const FONT_FILE = `fonts/${sha256(MONTSERRAT).slice(0, 16)}.woff2`

const node = (type, owners, keys, box, extra = {}) => ({ type, testID: null, className: null, style: {}, text: null, owners, ownerKeys: keys, box, children: [], ...extra })
const ink = { color: 'rgb(17, 24, 39)', fontFamily: 'Montserrat', fontSize: 16, fontWeight: '400' }

/** A page's tree: html, body, then `body`; 40 wide, `height` tall, its viewport 40×30. */
const pageTree = (storyId, height, body, web) => ({
  storyId,
  platform: 'web',
  window: { width: 40, height, scale: 2, fontScale: 1, viewport: { width: 40, height: 30 } },
  root: node('html', [], [], { x: 0, y: 0, width: 40, height }, { children: [node('body', [], [], { x: 0, y: 0, width: 40, height }, { children: body })] }),
  web,
})

const WEB = { images: { '/images/logo.png': { file: LOGO_FILE } }, fonts: [{ family: 'Montserrat', weight: 400, italic: false, file: FONT_FILE }] }

/** The two pages the fake capture takes: about, 60 tall (the page past the fold), and terms. */
const PAGES = {
  'en-about--40x30': {
    title: 'Pages/[lng]/about',
    name: 'en · 40×30',
    tree: pageTree('en-about--40x30', 60, [
      node('main', ['About'], [1], { x: 0, y: 0, width: 40, height: 60 }, {
        children: [
          node('img', ['About'], [1], { x: 2, y: 2, width: 3, height: 2 }, { images: ['/images/logo.png'] }),
          node('p', ['About'], [1], { x: 2, y: 8, width: 36, height: 10 }, { text: 'Read the', style: ink, children: [node('a', ['About'], [1], { x: 20, y: 8, width: 18, height: 10 }, { text: 'terms', style: ink })] }),
        ],
      }),
    ], WEB),
  },
  'terms--40x30': {
    title: 'Pages/terms',
    name: '40×30',
    tree: pageTree('terms--40x30', 30, [node('main', ['Terms'], [7], { x: 0, y: 0, width: 40, height: 30 }, { text: 'Terms', style: ink })], { images: {}, fonts: WEB.fonts }),
  },
}

/** A web capture of `pages`, its fonts and images kept by content, as the Chromium capture writes them; the calls recorded. */
const webInitCapture = (dir, app, calls, pages = PAGES) => async (args) => {
  calls.push(args)
  const stories = Object.entries(pages).map(([id, page]) => {
    const png = testPng(80, page.tree.window.height * 2, () => page.paper ?? [250, 250, 250, 255])
    const hash = sigma.imageHash(png)
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${hash}.png`), png)
    json(path.join(dir, 'trees', 'web', `${id}.json`), page.tree)
    const entry = { id, title: page.title, name: page.name, level: 'pages', platform: 'web', status: 'captured', durationMs: 1000, image: { hash, width: 80, height: page.tree.window.height * 2 }, tree: `trees/web/${id}.json`, clip: null, failure: null, quarantine: null }
    // The capture's journal: one result per page, stamped with the code version it was made from.
    json(path.join(dir, 'results', 'web', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    return entry
  })
  mkdirSync(path.join(dir, 'assets'), { recursive: true })
  mkdirSync(path.join(dir, 'fonts'), { recursive: true })
  writeFileSync(path.join(dir, LOGO_FILE), LOGO)
  writeFileSync(path.join(dir, FONT_FILE), MONTSERRAT)
  const counts = { captured: stories.length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: { web: { device: 'Chromium 159.0', seconds: 2, clipSeconds: 0, counts } }, stories })
  return 0
}

/** The fixture web app on main, clean, and a hub over it (app `site`). */
function webInitHub() {
  const made = webHubOver()
  git(made.app, 'checkout', '-q', 'main')
  return made
}

const initWeb = (hub, capture, options = {}) => {
  const logs = []
  return sigma
    .runInit({ hub, app: null, full: options.only === undefined, resume: false, dryRun: false, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture, now: () => new Date(AT), log: (line) => logs.push(line), fetch: async () => new Response(null, { status: 404 }), browser: () => true, ...options })
    .then((report) => ({ report, logs, text: sigma.formatInitReport(report) }))
}

test('sigma init writes a web app: each captured page a frame to draw, the viewport wide and the page tall, on a canvas page per route folder, with the fonts and images the pages drew', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const calls = []
  const { report, logs, text } = await initWeb(hub, webInitCapture(dir, app, calls))
  assert.equal(report.status, 'done', text)
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'site', 'capture.json'), '--full']])
  assert.deepEqual(logs, ['site: capturing it whole'])
  const design = path.join(hub, 'sigma', 'design', 'site')
  const commit = git(app, 'rev-parse', 'HEAD')

  // sigma.json: platform web, a screen per page state, its tree hash covering the image and the font it names.
  const record = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  assert.equal(record.platform, 'web')
  const named = (id) => [...(id === 'en-about--40x30' ? [`image /images/logo.png ${sha256(LOGO)}`] : []), `font ${FONT_FILE} ${sha256(MONTSERRAT)}`].sort()
  const hashOf = (id) => sha256(`${sortedJson(PAGES[id].tree)}${named(id).map((line) => `\n${line}`).join('')}`)
  assert.deepEqual(
    record.states.map((state) => [state.id, state.kind, state.artboard, state.treeHash]),
    [
      ['en-about--40x30', 'screen', 'screens/project/en-about--40x30.dc.html', hashOf('en-about--40x30')],
      ['terms--40x30', 'screen', 'screens/project/terms--40x30.dc.html', hashOf('terms--40x30')],
    ],
  )

  // Each page is a frame to draw, the viewport wide and the whole page tall.
  const about = readFileSync(path.join(design, 'screens/project/en-about--40x30.dc.html'), 'utf8')
  assert.equal(about.includes('<div data-sigma-state="en-about--40x30" data-sigma-draw="to draw" style="width: 40px; height: 60px;'), true, about)
  const canvas = JSON.parse(readFileSync(path.join(design, 'screens/project/canvas.json'), 'utf8'))
  assert.deepEqual(canvas.pages.map((page) => page.name), ['src/app/(legal)/terms', 'src/app/[lng]/about'])

  // The system: the font the pages loaded, as an @font-face of its family, and the image they drew, copied by content.
  const system = path.join(design, 'system/project')
  const logoCopy = `assets/cdn/${sha256(LOGO).slice(0, 16)}.png`
  assert.deepEqual(readFileSync(path.join(system, logoCopy)), LOGO)
  assert.deepEqual(readFileSync(path.join(system, 'fonts', `${sha256(MONTSERRAT).slice(0, 16)}.woff2`)), MONTSERRAT)
  assert.match(readFileSync(path.join(system, 'tokens.css'), 'utf8'), new RegExp(`@font-face \\{ font-family: 'Montserrat'; src: url\\('fonts/${sha256(MONTSERRAT).slice(0, 16)}\\.woff2'\\); font-weight: 400; font-style: normal; \\}`))
  // The code's components are listed; these pages show none of them, so none has a frame to draw.
  const components = filesUnder(design).filter((file) => file.startsWith('system/project/components/'))
  assert.deepEqual(components, ['Button', 'Container', 'Heading'].flatMap((name) => [`system/project/components/${name}/README.md`, `system/project/components/${name}/preview.html`]).concat(['system/project/components/Cover/preview.html', 'system/project/components/bundle.js']).sort())
  assert.equal(components.some((file) => readFileSync(path.join(design, file), 'utf8').includes('data-sigma-draw="to draw"')), false)

  // The brief: platform web, the page's frame, no inset, the system's font and image.
  const { index, system: drawn, tree } = briefIn(dir, 'en-about--40x30')
  assert.deepEqual([index.platform, index.kind, index.frame, index.leftOut, index.viewport], ['web', 'screen', { x: 0, y: 0, width: 40, height: 60, scale: 2 }, null, { width: 40, height: 30 }])
  assert.deepEqual(drawn.fonts, [{ family: 'Montserrat', weight: 400, italic: false, file: `ds/site/fonts/${sha256(MONTSERRAT).slice(0, 16)}.woff2` }])
  assert.deepEqual(drawn.images, [`ds/site/${logoCopy}`])
  assert.deepEqual(tree.find((entry) => entry.ref.endsWith('/img')).images, [{ address: '/images/logo.png', file: `ds/site/${logoCopy}` }])

  assert.equal(
    text.split('\n')[0],
    `site: wrote ${design} from ${commit.slice(0, 7)} on web: 3 components, 2 artboards on 2 pages`,
  )
  assert.equal(existsSync(path.join(hub, '.gate-lock')), false)
})

test('a variable font a page loads at several weights is one file in the system, with an @font-face per weight naming it, so each weight draws as the page drew it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const faces = [400, 600].map((weight) => ({ family: 'Montserrat', weight, italic: false, file: FONT_FILE }))
  const pages = {
    'terms--40x30': { title: 'Pages/terms', name: '40×30', tree: pageTree('terms--40x30', 30, [node('main', ['Terms'], [7], { x: 0, y: 0, width: 40, height: 30 }, { text: 'Terms', style: { ...ink, fontWeight: '600' } })], { images: {}, fonts: faces }) },
  }
  const { report, text } = await initWeb(hub, webInitCapture(dir, app, [], pages))
  assert.equal(report.status, 'done', text)
  const system = path.join(hub, 'sigma', 'design', 'site', 'system/project')
  const file = `fonts/${sha256(MONTSERRAT).slice(0, 16)}.woff2`
  assert.deepEqual(readdirSync(path.join(system, 'fonts')), [path.basename(file)])
  assert.deepEqual(
    readFileSync(path.join(system, 'tokens.css'), 'utf8').split('\n').filter((line) => line.startsWith('@font-face')),
    [400, 600].map((weight) => `@font-face { font-family: 'Montserrat'; src: url('${file}'); font-weight: ${weight}; font-style: normal; }`),
  )
  assert.deepEqual(briefIn(dir, 'terms--40x30').system.fonts, [400, 600].map((weight) => ({ family: 'Montserrat', weight, italic: false, file: `ds/site/${file}` })))
})

test('a web app with no Chromium is refused before its capture, naming sigma install-browser: nothing is captured or written', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const calls = []
  const { report, text } = await initWeb(hub, webInitCapture(dir, app, calls), { browser: () => false })
  assert.deepEqual(calls, [])
  assert.equal(report.status, 'done')
  assert.equal(text, 'site: skipped: Chromium is not installed, and a web app is captured in it: run sigma install-browser, then sigma init\n')
  assert.equal(existsSync(path.join(hub, 'sigma', 'design')), false)
})

test('a web page is compared whole, with nothing left out and no --insets hint; a paragraph and the link inside it are two texts, each looked for', { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { app, hub, dir } = webInitHub()
  await initWeb(hub, webInitCapture(dir, app, []))
  const design = path.join(hub, 'sigma', 'design', 'site')
  const artboard = path.join(design, 'screens', 'project', 'en-about--40x30.dc.html')
  const ref = (pathOf) => `sigma://site/web/en-about--40x30#${pathOf}`
  drawFrameIn(
    artboard,
    'en-about--40x30',
    [
      `<div data-sigma-state="en-about--40x30" data-sigma-ref="${ref('html')}" style="width: 40px; height: 60px; position: relative; background-color: #fafafa; color: rgb(17, 24, 39)">`,
      `  <p data-sigma-ref="${ref('html/body/main/p')}" style="position: absolute; left: 2px; top: 8px; margin: 0; font: 6px/10px sans-serif; letter-spacing: -0.5px; white-space: nowrap">Read the <a data-sigma-ref="${ref('html/body/main/p/a')}" style="color: inherit">terms</a></p>`,
      '</div>',
    ].join('\n'),
  )
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const shot = path.join(dir, 'images', `${manifest.stories.find((story) => story.id === 'en-about--40x30').image.hash}.png`)
  writeFileSync(shot, (await sigma.playwrightRender(() => {})(artboard, 'en-about--40x30', { width: 40, height: 60, scale: 2, fontScale: 1 }, design)).png)
  const result = spawnSync(process.execPath, [SIGMA, 'compare-artboard', '--hub', hub, '--app', 'site', '--state', 'en-about--40x30'], { encoding: 'utf8' })
  const lines = result.stdout.split('\n')
  assert.equal(lines.find((line) => line.startsWith('  texts:')), '  texts: 2 of 2 in place', result.stdout)
  assert.equal(lines.find((line) => line.startsWith('  compared at')), '  compared at 2 px per point, a channel apart by more than 16 of 255; nothing left out: a web page has no status bar or home indicator')
})

/** A button the pages draw: primary (ink on paper) or quiet; 20 × 8 at `y`. */
const button = (owners, keys, y, text, quiet) =>
  node('button', [...owners, 'Button'], keys, { x: 2, y, width: 20, height: 8 }, {
    text,
    className: quiet ? 'rounded-lg px-4 py-2 text-ink' : 'rounded-lg bg-ink px-4 py-2 text-paper',
    style: quiet ? ink : { ...ink, color: 'rgb(250, 250, 250)', backgroundColor: 'rgb(17, 24, 39)' },
  })
const heading = (owners, keys, text) => node('h1', [...owners, 'Heading'], keys, { x: 2, y: 2, width: 36, height: 8 }, { text, style: ink })

/**
 * The fixture's pages as its code draws them: about holds a Container, a Heading and two Buttons, one
 * primary and one quiet; terms a Heading and a primary Button, each in about's look. Their pictures
 * differ, so a look told apart by its pixels would split each one.
 */
const COMPONENT_PAGES = {
  'en-about--40x30': {
    title: 'Pages/[lng]/about',
    name: 'en · 40×30',
    paper: [250, 250, 250, 255],
    tree: pageTree('en-about--40x30', 60, [
      node('div', ['About', 'Container'], [1, 2], { x: 0, y: 0, width: 40, height: 60 }, {
        className: 'mx-auto max-w-2xl p-6',
        style: { backgroundColor: 'rgb(250, 250, 250)' },
        children: [
          heading(['About', 'Container'], [1, 2, 3], 'About us'),
          button(['About', 'Container'], [1, 2, 4], 12, 'Join', false),
          button(['About', 'Container'], [1, 2, 5], 22, 'Later', true),
        ],
      }),
    ], { images: {}, fonts: WEB.fonts }),
  },
  'terms--40x30': {
    title: 'Pages/terms',
    name: '40×30',
    paper: [200, 200, 200, 255],
    tree: pageTree('terms--40x30', 30, [
      node('main', ['Terms'], [1], { x: 0, y: 0, width: 40, height: 30 }, { children: [heading(['Terms'], [1, 2], 'Terms'), button(['Terms'], [1, 3], 12, 'Accept', false)] }),
    ], { images: {}, fonts: WEB.fonts }),
  },
}

/** A node and its children with every box moved by `-at`: an instance in its own frame's points. */
const shifted = (n, at) => ({ ...n, box: { ...n.box, x: n.box.x - at.x, y: n.box.y - at.y }, children: n.children.map((child) => shifted(child, at)) })

test("sigma init on a web app draws each component's looks as variants, each its own state at its instance: its frame, its tree, its hash and its brief", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const { report, text } = await initWeb(hub, webInitCapture(dir, app, [], COMPONENT_PAGES))
  assert.equal(report.status, 'done', text)
  const design = path.join(hub, 'sigma', 'design', 'site')
  const about = COMPONENT_PAGES['en-about--40x30'].tree
  const [container] = about.root.children[0].children
  const [aboutHeading, join, later] = container.children
  const font = `\nfont ${FONT_FILE} ${sha256(MONTSERRAT)}`
  const variantHash = (id, root) => sha256(`${sortedJson({ storyId: id, platform: 'web', window: { width: root.box.width, height: root.box.height, scale: 2, fontScale: 1 }, root: shifted(root, root.box) })}${font}`)

  // A state per page and per look of a component, the variant's id its first page's then the
  // component's: the second look on that page numbered. A look is its tree, never its pixels:
  // terms' heading and button are about's looks, though its picture differs.
  const record = JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
  assert.deepEqual(
    record.states.map((state) => [state.id, state.kind, state.component ?? null, state.variant ?? null, state.treeHash]),
    [
      ['en-about--40x30', 'screen', null, null, record.states[0].treeHash],
      ['en-about--40x30--button', 'component', 'Button', '/[lng]/about · en · 40×30', variantHash('en-about--40x30--button', join)],
      ['en-about--40x30--button-2', 'component', 'Button', '/[lng]/about · en · 40×30 (2)', variantHash('en-about--40x30--button-2', later)],
      ['en-about--40x30--container', 'component', 'Container', '/[lng]/about · en · 40×30', variantHash('en-about--40x30--container', container)],
      ['en-about--40x30--heading', 'component', 'Heading', '/[lng]/about · en · 40×30', variantHash('en-about--40x30--heading', aboutHeading)],
      ['terms--40x30', 'screen', null, null, record.states[5].treeHash],
    ],
  )

  // Each variant is a frame to draw in its component's preview, the size of its instance.
  const preview = (name) => readFileSync(path.join(design, 'system/project/components', name, 'preview.html'), 'utf8')
  const toDraw = (id, width, height) => `<div data-sigma-state="${id}" data-sigma-draw="to draw" style="width: ${width}px; height: ${height}px;`
  assert.equal(preview('Button').includes(toDraw('en-about--40x30--button', 20, 8)), true, preview('Button'))
  assert.equal(preview('Button').includes(toDraw('en-about--40x30--button-2', 20, 8)), true)
  assert.equal(preview('Container').includes(toDraw('en-about--40x30--container', 40, 60)), true)
  assert.equal(preview('Heading').includes(toDraw('en-about--40x30--heading', 36, 8)), true)

  // Its brief: the instance's box in the page, the page's screenshot, and the instance's subtree,
  // each element named by its reference in the page, which resolves to the code.
  const page = briefIn(dir, 'en-about--40x30')
  // The deepest element at a box: html, body and the container share the page's.
  const refAt = (box) => page.tree.findLast((line) => line.box.join(',') === [box.x, box.y, box.width, box.height].join(',')).ref
  const brief = briefIn(dir, 'en-about--40x30--button-2')
  assert.deepEqual([brief.index.kind, brief.index.frame, brief.index.screenshot, brief.index.leftOut], ['component', { x: 2, y: 22, width: 20, height: 8, scale: 2 }, page.index.screenshot, null])
  assert.deepEqual(brief.tree.map((line) => [line.depth, line.ref, line.text]), [[0, refAt(later.box), 'Later']])
  // The colour the page draws behind it: the container's, which the button's own tree does not say. Nothing is behind the container.
  assert.deepEqual([brief.index.backdrop, briefIn(dir, 'en-about--40x30--container').index.backdrop, page.index.backdrop], ['rgb(250, 250, 250)', undefined, undefined])
  const whole = briefIn(dir, 'en-about--40x30--container')
  assert.deepEqual(whole.tree.map((line) => [line.depth, line.ref]), [[0, refAt(container.box)], [1, refAt(aboutHeading.box)], [1, refAt(join.box)], [1, refAt(later.box)]])

  // to-draw: the pages, then the variants, no id twice.
  const listed = JSON.parse(spawnSync(process.execPath, [SIGMA, 'to-draw', '--hub', hub, '--json'], { encoding: 'utf8' }).stdout)
  assert.deepEqual(listed.map((frame) => [frame.state, frame.kind]), [
    ['en-about--40x30', 'screen'],
    ['terms--40x30', 'screen'],
    ['en-about--40x30--button', 'component'],
    ['en-about--40x30--button-2', 'component'],
    ['en-about--40x30--container', 'component'],
    ['en-about--40x30--heading', 'component'],
  ])
  assert.equal(text.split('\n')[0].endsWith('on web: 3 components, 2 artboards on 2 pages'), true, text)
})

test('sigma init --only one web page carries the other pages through, and the component variants drawn from them: every design file as the whole init wrote it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const whole = await initWeb(hub, webInitCapture(dir, app, [], COMPONENT_PAGES))
  assert.equal(whole.report.status, 'done', whole.text)
  const design = path.join(hub, 'sigma', 'design', 'site')
  const was = bytesUnder(design)
  // Terms alone is captured again; about, with the Container, the Heading and the two Buttons it shows, is carried from the journal.
  const calls = []
  const { report, text } = await initWeb(hub, webInitCapture(dir, app, calls, { 'terms--40x30': COMPONENT_PAGES['terms--40x30'] }), { only: ['terms--40x30'] })
  assert.equal(report.status, 'done', text)
  assert.deepEqual(calls.map((args) => args.slice(args.indexOf('--only'))), [['--only', '^(?:terms--40x30)$']])
  const is = bytesUnder(design)
  assert.deepEqual([...is.keys()], [...was.keys()])
  assert.deepEqual([...is.keys()].filter((file) => !is.get(file).equals(was.get(file))), [])
})

/** A recapture's web capture: the pages `--only` names, from `pages`, captured again and journalled with a new code version; the calls recorded. */
const webRecapture = (dir, calls, pages) => async (args) => {
  calls.push(args)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const stories = manifest.stories.filter((entry) => only.test(entry.id)).map((entry) => {
    const png = testPng(80, pages[entry.id].tree.window.height * 2, () => [240, 240, 240, 255])
    const hash = sigma.imageHash(png)
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${hash}.png`), png)
    json(path.join(dir, entry.tree), pages[entry.id].tree)
    const after = { ...entry, image: { hash, width: 80, height: png.readUInt32BE(20) } }
    json(path.join(dir, 'results', 'web', `${entry.id}.json`), { ...after, versionKey: 'v-after' })
    return after
  })
  json(path.join(dir, 'manifest.json'), { ...manifest, platforms: { web: { ...manifest.platforms.web, counts: { ...manifest.platforms.web.counts, captured: stories.length } } }, stories })
  return 0
}

/** What a model draws for the primary Button's variant: its frame, no longer to draw. */
const DRAWN_JOIN = '<div data-sigma-state="en-about--40x30--button" data-sigma-ref="sigma://site/web/en-about--40x30#html/body/Container:div/Button:button" style="width: 20px; height: 8px; background: #111827; color: #fafafa">Join</div>'

test('a recapture of a web page rewrites only what its trees changed: a component that only moved keeps its variant, its hash and its drawing; the one whose look changed is drawn again, under the same id', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webInitHub()
  const init = await initWeb(hub, webInitCapture(dir, app, [], COMPONENT_PAGES))
  assert.equal(init.report.status, 'done', init.text)
  const design = path.join(hub, 'sigma', 'design', 'site')
  const preview = path.join(design, 'system', 'project', 'components', 'Button', 'preview.html')
  drawFrameIn(preview, 'en-about--40x30--button', DRAWN_JOIN)
  await sigma.runHubBuild({ hub })
  const was = bytesUnder(design)
  const record = (bytes) => JSON.parse(bytes.toString('utf8'))

  // On a feature branch, about's page changes: Join moves 2 points down, Later gets a border.
  git(app, 'checkout', '-qb', 'about-later')
  const page = path.join(app, 'src', 'app', '[lng]', 'about', 'page.tsx')
  writeFileSync(page, `${readFileSync(page, 'utf8')}\n// later\n`)
  const pages = structuredClone(COMPONENT_PAGES)
  const [, join, later] = pages['en-about--40x30'].tree.root.children[0].children[0].children
  join.box.y += 2
  later.style = { ...later.style, borderWidth: 1, borderColor: 'rgb(17, 24, 39)' }
  const calls = []
  const report = await sigma.runRecapture({ hub, app: 'site', since: 'HEAD', files: ['src/app/[lng]/about/page.tsx'], dryRun: false, capture: webRecapture(dir, calls, pages), now: () => new Date(AT), fetch: async () => new Response(null, { status: 404 }) })
  assert.deepEqual(calls.map((args) => args.slice(args.indexOf('--only'))), [['--only', '^(?:en-about--40x30)$']])

  // The page, its Container (Join moved in it) and Later changed; Join and the Heading did not.
  const canvas = report.apps[0].canvas
  assert.deepEqual(canvas.changed, ['en-about--40x30', 'en-about--40x30--button-2', 'en-about--40x30--container'])
  const is = bytesUnder(design)
  assert.deepEqual([...is.keys()], [...was.keys()])
  assert.deepEqual(canvas.written, [...is.keys()].filter((file) => !is.get(file).equals(was.get(file))))
  // The same states under the same ids; Join's drawing stays, Later is to draw again in the same preview.
  const ids = (bytes) => record(bytes).states.map((state) => state.id)
  assert.deepEqual(ids(is.get('sigma.json')), ids(was.get('sigma.json')))
  const html = is.get('system/project/components/Button/preview.html').toString('utf8')
  assert.equal(html.includes(DRAWN_JOIN), true)
  assert.equal(html.includes('<div data-sigma-state="en-about--40x30--button-2" data-sigma-draw="to draw"'), true)
  assert.deepEqual(canvas.toDraw, ['en-about--40x30', 'en-about--40x30--button-2', 'en-about--40x30--container', 'en-about--40x30--heading', 'terms--40x30'])
  // Later's brief is the recapture's: its frame and its tree, with the page's new screenshot.
  const brief = briefIn(dir, 'en-about--40x30--button-2')
  assert.deepEqual(brief.index.frame, { x: 2, y: 22, width: 20, height: 8, scale: 2 })
  assert.equal(readFileSync(brief.index.screenshot).equals(testPng(80, 120, () => [240, 240, 240, 255])), true, brief.index.screenshot)
})

test("a web component's variant is compared with its page's screenshot, cut to its instance's box, its texts looked for in the variant's own points", { skip: NEEDS_DEPS || needsChromium() }, async () => {
  const { app, hub, dir } = webInitHub()
  await initWeb(hub, webInitCapture(dir, app, [], COMPONENT_PAGES))
  const design = path.join(hub, 'sigma', 'design', 'site')
  const ref = (pathOf) => `sigma://site/web/en-about--40x30#${pathOf}`
  const join = 'background-color: #111827; color: #fafafa; font: 6px/8px sans-serif; white-space: nowrap; overflow: hidden'
  // The page's screenshot: Join at (2, 12) on the paper, drawn as the page's artboard renders it.
  const artboard = path.join(design, 'screens', 'project', 'en-about--40x30.dc.html')
  drawFrameIn(
    artboard,
    'en-about--40x30',
    [
      `<div data-sigma-state="en-about--40x30" data-sigma-ref="${ref('html')}" style="width: 40px; height: 60px; position: relative; background-color: #fafafa">`,
      `  <div data-sigma-ref="${ref('html/body/Container:div/Button:button')}" style="position: absolute; left: 2px; top: 12px; width: 20px; height: 8px; ${join}">Join</div>`,
      '</div>',
    ].join('\n'),
  )
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const shot = path.join(dir, 'images', `${manifest.stories.find((story) => story.id === 'en-about--40x30').image.hash}.png`)
  writeFileSync(shot, (await sigma.playwrightRender(() => {})(artboard, 'en-about--40x30', { width: 40, height: 60, scale: 2, fontScale: 1 }, design)).png)
  // The variant, drawn in its own frame: the button alone, at (0, 0).
  drawFrameIn(
    path.join(design, 'system', 'project', 'components', 'Button', 'preview.html'),
    'en-about--40x30--button',
    `<div data-sigma-state="en-about--40x30--button" data-sigma-ref="${ref('html/body/Container:div/Button:button')}" style="width: 20px; height: 8px; ${join}">Join</div>`,
  )
  const result = spawnSync(process.execPath, [SIGMA, 'compare-artboard', '--hub', hub, '--app', 'site', '--state', 'en-about--40x30--button'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  // Cut at the page's corner, the dark button would be compared with the paper: it passes only at the instance's box.
  assert.equal(result.stdout.split('\n').find((line) => line.startsWith('  texts:')), '  texts: 1 of 1 in place', result.stdout)
})
