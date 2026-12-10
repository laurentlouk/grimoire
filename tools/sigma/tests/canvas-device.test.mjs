// grimoire · tests for a screen drawn as it looks on the device (#281): the bundled pictures wherever
// the app keeps them, react-native-svg drawings as inline svg, text inputs' hints and values, masked
// gradient text, the fonts the app loads anywhere, and a placeholder that never lies under text.
//   Run:  node tools/sigma/tests/canvas-device.test.mjs
// The capture is faked: it writes the trees a React Native capture writes, with the new fields.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, testPng } from './support.mjs'
import { appRepo, git } from './gate-support.mjs'
import { TITLES, init, initCapture, initHub, node } from './canvas-support.mjs'

/**
 * A font file with only the tables a line's height is read from: `head` (units per em) and `hhea`
 * (ascender, descender), here 800 and -200 of 1000: a line with no leading is one em.
 */
const fontWithMetrics = () => {
  const header = Buffer.alloc(12 + 2 * 16)
  header.writeUInt32BE(0x00010000, 0)
  header.writeUInt16BE(2, 4)
  const head = Buffer.alloc(54)
  head.writeUInt16BE(1000, 18)
  const hhea = Buffer.alloc(36)
  hhea.writeInt16BE(800, 4)
  hhea.writeInt16BE(-200, 6)
  for (const [at, tag, table, offset] of [[0, 'head', head, 44], [1, 'hhea', hhea, 98]]) {
    header.write(tag, 12 + at * 16, 'latin1')
    header.writeUInt32BE(offset, 12 + at * 16 + 8)
    header.writeUInt32BE(table.length, 12 + at * 16 + 12)
  }
  return Buffer.concat([header, head, hhea])
}

/** The fixture app with a picture outside its assets folder, one kept under another name's folder, and a font loaded outside its root layout. */
function deviceApp() {
  const app = appRepo()
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    writeFileSync(path.join(app, file), content)
  }
  write('src/media/backdrop.png', testPng(6, 4, () => [20, 20, 40, 255]))
  write('.storybook/art/glow@3x.png', testPng(9, 6, () => [250, 200, 0, 255]))
  write('static/type/Acme-Bold.ttf', fontWithMetrics())
  write('src/theme/fonts.ts', "import { useFonts } from 'expo-font'\n\nexport const useAcmeFonts = () => useFonts({ 'Acme-Bold': require('../../static/type/Acme-Bold.ttf') })\n")
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'pictures and a font')
  return app
}

const box = (x, y, width, height) => ({ x, y, width, height })
const svgNode = (type, svg, children = [], extra = {}) => node(type, ['Home'], {}, { svg, children, ...extra })
const STOPS = [
  { offset: 0, color: '#ff00aa', opacity: 1 },
  { offset: 1, color: '#00ccff', opacity: 0.5 },
]

/** One screen with each case of the issue's "Done when". */
const DEVICE_TREE = node('RCTView', ['Home'], { flex: 1, backgroundColor: '#101018' }, {
  box: box(0, 0, 390, 844),
  children: [
    node('RCTImageView', ['Home'], { position: 'absolute', top: 0, left: 0, width: 390, height: 844 }, { asset: { file: 'backdrop.png', resizeMode: 'cover', dir: 'src/media' }, box: box(0, 0, 390, 844) }),
    node('RCTImageView', ['Home'], { width: 120, height: 80 }, { asset: { file: 'glow@3x.png', resizeMode: 'contain' }, box: box(0, 0, 120, 80) }),
    node('RCTView', ['Home'], { height: 48, marginHorizontal: 35 }, {
      box: box(35, 80, 320, 48),
      children: [
        node('RNSVGSvgView', ['Home'], { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, {
          svg: { viewBox: '0 0 320 48', preserveAspectRatio: 'none' },
          box: box(35, 80, 320, 48),
          children: [
            svgNode('RNSVGGroup', {}, [
              svgNode('RNSVGDefs', {}, [
                svgNode('RNSVGRadialGradient', { id: 'ring', cx: '50%', cy: '50%', rx: '50%', ry: '50%', stops: STOPS }),
                svgNode('RNSVGClipPath', { id: 'round' }, [svgNode('RNSVGRect', { x: 0, y: 0, width: 320, height: 48, rx: 12 })]),
              ]),
              svgNode('RNSVGRect', { x: 1, y: 1, width: 318, height: 46, rx: 12, fill: 'none', stroke: 'url(#ring)', strokeWidth: 2, clipPath: 'url(#round)' }),
            ]),
          ],
        }),
        node('RCTSinglelineTextInputView', ['Home'], { flex: 1, paddingHorizontal: 16, fontFamily: 'Acme-Bold', fontSize: 16, color: '#ffffff' }, { input: { placeholder: 'type your number…', placeholderTextColor: '#8a8aa0' }, box: box(35, 80, 320, 48) }),
      ],
    }),
    node('RCTSinglelineTextInputView', ['Home'], { height: 40, fontSize: 16, color: '#ffffff' }, { input: { length: 7, secureTextEntry: true }, box: box(0, 128, 390, 40) }),
    node('RNCMaskedView', ['Home'], { height: 40 }, {
      box: box(0, 168, 390, 40),
      children: [
        node('RCTView', ['Home'], { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, {
          role: 'mask',
          box: box(0, 168, 390, 40),
          children: [node('RCTText', ['Home'], { fontFamily: 'Acme-Bold', fontSize: 32, textAlign: 'center' }, { text: 'Hello', box: box(0, 168, 390, 40) })],
        }),
        node('RCTView', ['Home'], { flex: 1 }, {
          gradients: [{ kind: 'linear', paint: 'fill', units: 'objectBoundingBox', x1: '0', y1: '0', x2: '1', y2: '0', transform: null, stops: [{ offset: 0, color: '#ffc5ed', opacity: 1 }, { offset: 1, color: '#fbff31', opacity: 1 }] }],
          box: box(0, 168, 390, 40),
        }),
      ],
    }),
    node('RCTView', ['Home'], { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }, {
      box: box(0, 208, 390, 44),
      children: [
        node('RNSVGSvgView', ['Home'], { width: 20, height: 20 }, {
          svg: { viewBox: '0 0 24 24' },
          box: box(170, 220, 20, 20),
          children: [svgNode('RNSVGGroup', { fill: 'none' }, [svgNode('RNSVGPath', { d: 'M4 12h16', stroke: '#ffffff', strokeWidth: 2, strokeLinecap: 'round' })])],
        }),
        node('RCTText', ['Home'], { color: '#ffffff' }, { text: 'Go', box: box(190, 222, 30, 17) }),
      ],
    }),
  ],
})

const DEVICE = { 'screens-home--default': DEVICE_TREE }
const DEVICE_TITLES = { 'screens-home--default': TITLES['screens-home--default'] }

/** The artboard's body: the markup inside `<x-dc>`, after its helmet. */
const bodyOf = (html) => html.slice(html.indexOf('</helmet>\n') + '</helmet>\n'.length, html.indexOf('\n</x-dc>'))

test('a screen with each of the issue’s cases is drawn with no native placeholder and nothing left out: pictures, svg, input hints, masked text, the app’s font', { skip: NEEDS_DEPS }, async () => {
  const app = deviceApp()
  const { hub, dir } = initHub(app)
  const { report } = await init(hub, initCapture(dir, app, [], { trees: DEVICE, titles: DEVICE_TITLES, failed: [] }))
  assert.equal(report.status, 'done')
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const html = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  assert.equal(html.includes('· native'), false)
  assert.deepEqual(report.apps[0].canvas.notes.filter((note) => note.includes('left out')), [])
  // Both pictures are copied: one from the folder its address named, one found by its name in a folder of the app, a dot folder too.
  assert.deepEqual(readFileSync(path.join(design, 'system/project/assets/Images/backdrop.png')), readFileSync(path.join(app, 'src/media/backdrop.png')))
  assert.deepEqual(readFileSync(path.join(design, 'system/project/assets/Images/glow@3x.png')), readFileSync(path.join(app, '.storybook/art/glow@3x.png')))
  // The font loaded outside the root layout is copied, under the family its styles name.
  assert.deepEqual(readFileSync(path.join(design, 'system/project/fonts/Acme-Bold.ttf')), fontWithMetrics())
  assert.equal(readFileSync(path.join(design, 'system/project/tokens.css'), 'utf8').includes("@font-face { font-family: 'Acme'; src: url('fonts/Acme-Bold.ttf'); font-weight: 700; font-style: normal; }"), true)
  assert.equal(bodyOf(html).replace(/s[0-9a-f]{8}-/g, 'S-'), EXPECTED_BODY)
})

test('a secure input is drawn as its dots; one an older capture kept with its value too, never its characters', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  // Built at run time: no secret-looking literal in the repository.
  const password = ['correct', 'horse', String(7 * 6)].join('-')
  const input = (extra) => node('RCTSinglelineTextInputView', ['Home'], { height: 40 }, { input: { secureTextEntry: true, ...extra }, box: box(0, 0, 390, 40) })
  const trees = { 'screens-home--default': node('RCTView', ['Home'], {}, { box: box(0, 0, 390, 844), children: [input({ length: 4 }), input({ value: password })] }) }
  await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [] }))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const html = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  assert.deepEqual(html.split('\n').flatMap((line) => /•+/.exec(line) ?? []), ['••••', '•'.repeat(password.length)])
  for (const word of password.split('-')) assert.equal(html.includes(word), false)
})

test('two pictures of one name in two folders are two copies, each drawn where its own address puts it; the same bytes twice are one', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    writeFileSync(path.join(app, file), content)
  }
  const red = testPng(4, 4, () => [255, 0, 0, 255])
  const blue = testPng(4, 4, () => [0, 0, 255, 255])
  write('src/home/logo.png', red)
  write('src/about/logo.png', blue)
  write('src/again/logo.png', red)
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'two logos')
  const { hub, dir } = initHub(app)
  const logo = (folder, y) => node('RCTImageView', ['Home'], { width: 4, height: 4 }, { asset: { file: 'logo.png', resizeMode: 'cover', dir: `src/${folder}` }, box: box(0, y, 4, 4) })
  const trees = { 'screens-home--default': node('RCTView', ['Home'], {}, { box: box(0, 0, 390, 844), children: [logo('home', 0), logo('about', 4), logo('again', 8)] }) }
  await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [] }))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const images = readdirSync(path.join(design, 'system/project/assets/Images')).filter((file) => file.endsWith('.png')).sort()
  assert.equal(images.length, 2)
  const copyOf = (bytes) => images.find((file) => readFileSync(path.join(design, 'system/project/assets/Images', file)).equals(bytes))
  assert.match(copyOf(red) ?? '', /^logo-[0-9a-f]{8}\.png$/)
  assert.match(copyOf(blue) ?? '', /^logo-[0-9a-f]{8}\.png$/)
  // Each element's class paints the copy of its own folder's picture.
  const html = readFileSync(path.join(design, 'screens/project/screens-home--default.dc.html'), 'utf8')
  const paints = Object.fromEntries([...html.matchAll(/\.(sigma-asset-\d+)\{background-image:url\('[^']*assets\/Images\/([^']+)'\)/g)].map((match) => [match[1], match[2]]))
  const drawn = [...html.matchAll(/class="(sigma-asset-\d+)"/g)].map((match) => paints[match[1]])
  assert.deepEqual(drawn, [copyOf(red), copyOf(blue), copyOf(red)])
})

test('a placeholder left for a native host with nothing to draw keeps its measured box, and never lays its label under another element’s text', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const trees = {
    'screens-home--default': node('RCTView', ['Home'], {}, {
      box: box(0, 0, 390, 844),
      children: [
        node('RCTView', ['Home'], { height: 44, alignItems: 'center', justifyContent: 'center' }, {
          box: box(0, 0, 390, 44),
          children: [
            node('RNSVGSvgView', ['Home'], { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, { box: box(0, 0, 390, 44) }),
            node('RCTText', ['Home'], {}, { text: 'Continue', box: box(160, 12, 70, 20) }),
          ],
        }),
        node('AIRMap', ['Home'], { height: 100 }, { box: box(0, 44, 390, 100) }),
      ],
    }),
  }
  await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
  assert.deepEqual(
    html.split('\n').filter((line) => line.includes('data-native')),
    [
      '      <div data-native="RNSVGSvgView" style="display: flex; align-items: center; justify-content: center; position: absolute; flex-shrink: 0; top: 0px; right: 0px; bottom: 0px; left: 0px; box-sizing: border-box; width: 390px; height: 44px; overflow: hidden; border: 1px dashed #8a8a8a"></div>',
      '    <div data-native="AIRMap" style="display: flex; align-items: center; justify-content: center; position: relative; flex-shrink: 0; box-sizing: border-box; width: 390px; height: 100px; overflow: hidden; border: 1px dashed #8a8a8a; background-color: #f2f2f2; color: #555555; font-family: system-ui, sans-serif; font-size: 11px">Map · native</div>',
    ],
  )
})

test('a bundled picture the app keeps nowhere is left out with a note naming the folders looked in', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = initHub(app)
  const trees = { 'screens-home--default': node('RCTView', ['Home'], {}, { box: box(0, 0, 390, 844), children: [node('RCTImageView', ['Home'], { width: 10, height: 10 }, { asset: { file: 'gone.png', resizeMode: 'cover', dir: 'src/lost' }, box: box(0, 0, 10, 10) })] }) }
  const { report } = await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [] }))
  assert.deepEqual(report.apps[0].canvas.notes, ["gone.png: not found in the app: looked in src/lost, assets and the app's other folders (not node_modules, ios, android, build, dist, .git): left out"])
})

test('each element lands where the device measured it: a native inset as padding, a margin Yoga dropped, an absolute offset, iOS gradients and line heights', { skip: NEEDS_DEPS }, async () => {
  const app = deviceApp()
  const { hub, dir } = initHub(app)
  const label = (text, at, style = {}) => node('RCTText', ['Home'], { fontFamily: 'Acme-Bold', fontSize: 16, color: '#ffffff', ...style }, { text, box: at })
  const trees = {
    'screens-home--default': node('RCTView', ['Home'], { flex: 1 }, {
      box: box(0, 0, 390, 844),
      children: [
        // The safe area view pads by the status bar and the home indicator: its style says nothing of it.
        node('RNCSafeAreaView', ['Home'], { flex: 1, justifyContent: 'space-between' }, {
          box: box(0, 0, 390, 844),
          children: [
            node('RCTView', ['Home'], { alignItems: 'flex-start' }, {
              box: box(0, 47, 390, 100),
              children: [
                // Its style asks for 7 points on the left; the device laid it out at none.
                label('Hi', box(0, 47, 20, 24), { marginLeft: 7, lineHeight: 24 }),
                // A margin of 4 points; the device left 10 between it and the one above.
                label('There', box(0, 81, 40, 19), { marginTop: 4 }),
                // Placed 12 points from the top, measured 20 points down.
                node('RCTView', ['Home'], { position: 'absolute', top: 12, left: 0, width: 10, height: 10 }, { box: box(0, 67, 10, 10) }),
                // Moved by its own offset: the flow put it 70 points higher.
                node('RCTView', ['Home'], { position: 'relative', top: 70, marginTop: -70, height: 0 }, { box: box(0, 100, 390, 0) }),
              ],
            }),
            node('ViewManagerAdapter_ExpoLinearGradient', ['Home'], { height: 30 }, {
              box: box(0, 780, 390, 30),
              gradients: [{ kind: 'linear', paint: 'fill', units: 'objectBoundingBox', x1: '0.15', y1: '0', x2: '1', y2: '1', transform: null, stops: [{ offset: 0, color: '#ffc5ed', opacity: 1 }, { offset: 1, color: '#fbff31', opacity: 1 }] }],
            }),
          ],
        }),
      ],
    }),
  }
  await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [] }))
  const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
  assert.deepEqual(bodyOf(html).split('\n').slice(2, 11), [
    '    <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; justify-content: space-between; padding-top: 47px; padding-bottom: 34px; flex-shrink: 0; width: 390px; height: 844px">',
    '      <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; align-items: flex-start; flex-shrink: 0; width: 390px; height: 100px">',
    // A line 24 points tall in a font one em high at 16 points: 2 points of its leading above the glyphs.
    "        <div style=\"position: relative; box-sizing: border-box; color: #ffffff; font-size: 16px; line-height: 24px; font-family: 'Acme', system-ui, sans-serif; font-weight: 700; padding-top: 2px; white-space: pre; flex-shrink: 0; min-width: 20px; min-height: 24px; margin-left: 0px\">Hi</div>",
    "        <div style=\"position: relative; box-sizing: border-box; color: #ffffff; font-size: 16px; font-family: 'Acme', system-ui, sans-serif; font-weight: 700; white-space: pre; flex-shrink: 0; min-width: 40px; min-height: 19px; margin-top: 10px\">There</div>",
    '        <div style="display: flex; flex-direction: column; position: absolute; box-sizing: border-box; left: 0px; flex-shrink: 0; width: 10px; height: 10px; top: 20px; bottom: auto"></div>',
    '        <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; margin-top: -70px; top: 70px; flex-shrink: 0; width: 390px; height: 0px"></div>',
    '      </div>',
    // On iOS a gradient's points are in the box's unit square, stretched with it.
    `      <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; background-image: url(&quot;data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><linearGradient id="g" x1="0.15" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc5ed"/><stop offset="1" stop-color="#fbff31"/></linearGradient><rect width="1" height="1" fill="url(#g)"/></svg>').replace(/\(/g, '%28').replace(/\)/g, '%29')}&quot;); flex-shrink: 0; width: 390px; height: 30px"></div>`,
    '    </div>',
  ])
})

test('the glyphs of a line taller than its font are set lower only on iOS: Android draws them as the browser does', { skip: NEEDS_DEPS }, async () => {
  const lineOf = async (platform) => {
    const app = deviceApp()
    const { hub, dir } = initHub(app)
    const trees = {
      'screens-home--default': node('RCTView', ['Home'], { flex: 1 }, {
        box: box(0, 0, 390, 844),
        children: [node('RCTText', ['Home'], { fontFamily: 'Acme-Bold', fontSize: 16, lineHeight: 24, color: '#ffffff' }, { text: 'Hi', box: box(0, 0, 20, 24) })],
      }),
    }
    await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [], platform }))
    const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
    return bodyOf(html).split('\n').find((line) => line.endsWith('>Hi</div>'))
  }
  assert.match(await lineOf('ios'), /padding-top: 2px/)
  assert.doesNotMatch(await lineOf('android'), /padding-top/)
})

test('a fade along one side is drawn on iOS as CAGradientLayer blends it, unpremultiplied; on Android as a CSS gradient', { skip: NEEDS_DEPS }, async () => {
  const fadeOn = async (platform) => {
    const app = appRepo()
    const { hub, dir } = initHub(app)
    const fade = { kind: 'linear', paint: 'fill', units: 'objectBoundingBox', x1: '0.5', y1: '0', x2: '0.5', y2: '1', transform: null, stops: [{ offset: 0, color: 'transparent', opacity: 1 }, { offset: 1, color: '#111111', opacity: 1 }] }
    const trees = { 'screens-home--default': node('RCTView', ['Home'], { flex: 1 }, { box: box(0, 0, 390, 844), children: [node('ViewManagerAdapter_ExpoLinearGradient', ['Home'], { height: 100 }, { box: box(0, 0, 390, 100), gradients: [fade] })] }) }
    await init(hub, initCapture(dir, app, [], { trees, titles: DEVICE_TITLES, failed: [], platform }))
    const html = readFileSync(path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
    return /background-image: (url\(&quot;.*?&quot;\)|[^;"]*)/.exec(bodyOf(html))?.[1]
  }
  assert.match(await fadeOn('ios'), /^url\(&quot;data:image\/svg\+xml,.*viewBox%3D%220%200%201%201%22.*x1%3D%220\.5%22%20y1%3D%220%22%20x2%3D%220\.5%22%20y2%3D%221%22/)
  assert.equal(await fadeOn('android'), 'linear-gradient(180deg, transparent 0%, #111111 100%)')
})

/** The artboard of DEVICE_TREE, its svg id prefixes written S-. */
const EXPECTED_BODY = [
  '<div data-sigma-state="screens-home--default" style="width: 390px; height: 844px; position: relative; overflow: hidden; display: flex; flex-direction: column; box-sizing: border-box; flex-shrink: 0; background-color: #ffffff; color: #000000; font-family: system-ui, sans-serif">',
  '  <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; background-color: #101018; flex-shrink: 0; width: 390px; height: 844px">',
  '    <div class="sigma-asset-1" style="display: flex; flex-direction: column; position: absolute; box-sizing: border-box; top: 0px; left: 0px; flex-shrink: 0; width: 390px; height: 844px"></div>',
  '    <div class="sigma-asset-2" style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; flex-shrink: 0; width: 120px; height: 80px"></div>',
  '    <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; margin-left: 35px; margin-right: 35px; flex-shrink: 0; width: 320px; height: 48px">',
  '      <div style="display: flex; position: absolute; box-sizing: border-box; top: 0px; right: 0px; bottom: 0px; left: 0px; flex-shrink: 0; width: 320px; height: 48px"><svg xmlns="http://www.w3.org/2000/svg" width="320" height="48" viewBox="0 0 320 48" preserveAspectRatio="none" style="display: block; overflow: hidden"><g><defs><radialGradient rx="50%" ry="50%" cx="50%" cy="50%" id="S-ring"><stop offset="0" stop-color="#ff00aa"/><stop offset="1" stop-color="#00ccff" stop-opacity="0.5"/></radialGradient><clipPath id="S-round"><rect x="0" y="0" width="320" height="48" rx="12"></rect></clipPath></defs><rect x="1" y="1" width="318" height="46" rx="12" fill="none" stroke="url(#S-ring)" stroke-width="2" clip-path="url(#S-round)"></rect></g></svg></div>',
  "      <div style=\"display: flex; flex-direction: column; position: relative; box-sizing: border-box; padding-left: 16px; padding-right: 16px; color: #8a8aa0; font-size: 16px; font-family: 'Acme', system-ui, sans-serif; font-weight: 700; justify-content: center; white-space: pre; overflow: hidden; flex-shrink: 0; width: 320px; height: 48px\">type your number…</div>",
  '    </div>',
  '    <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; color: #ffffff; font-size: 16px; justify-content: center; white-space: pre; overflow: hidden; flex-shrink: 0; width: 390px; height: 40px">•••••••</div>',
  // On iOS the text's gradient is drawn in its box's unit square, as CAGradientLayer blends it.
  `    <div style="display: flex; flex-direction: column; position: relative; box-sizing: border-box; background-clip: text; -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-image: url(&quot;data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffc5ed"/><stop offset="1" stop-color="#fbff31"/></linearGradient><rect width="1" height="1" fill="url(#g)"/></svg>').replace(/\(/g, '%28').replace(/\)/g, '%29')}&quot;); background-size: 100% 100%; background-repeat: no-repeat; flex-shrink: 0; width: 390px; height: 40px">`,
  '      <div style="display: flex; flex-direction: column; position: absolute; box-sizing: border-box; top: 0px; right: 0px; bottom: 0px; left: 0px; flex-shrink: 0; width: 390px; height: 40px">',
  "        <div style=\"position: relative; box-sizing: border-box; font-size: 32px; text-align: center; font-family: 'Acme', system-ui, sans-serif; font-weight: 700; white-space: pre; flex-shrink: 0; min-width: 390px; min-height: 40px\">Hello</div>",
  '      </div>',
  '    </div>',
  '    <div style="display: flex; flex-direction: row; position: relative; box-sizing: border-box; justify-content: center; align-items: center; flex-shrink: 0; width: 390px; height: 44px">',
  '      <div style="display: flex; position: relative; box-sizing: border-box; flex-shrink: 0; width: 20px; height: 20px"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" style="display: block; overflow: hidden"><g fill="none"><path d="M4 12h16" stroke="#ffffff" stroke-width="2" stroke-linecap="round"></path></g></svg></div>',
  '      <div style="position: relative; box-sizing: border-box; color: #ffffff; font-size: 14px; white-space: pre; flex-shrink: 0; min-width: 30px; min-height: 17px">Go</div>',
  '    </div>',
  '  </div>',
  '</div>',
].join('\n')
