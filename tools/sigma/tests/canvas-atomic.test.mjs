// grimoire · tests for what makes an update atomic (spec 2026-12-12-sigma-atomic-update): the trees kept
// beside the canvas read back as they were, a drawing corrected in place where one value of its tree
// changed, and each correction checked in a browser before it is kept.
//   Run:  node tools/sigma/tests/canvas-atomic.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { needsChromium, sigma, testPng } from './support.mjs'

const { correctedFrames, decodeKeptTree, encodeKeptTree, elementPaths, formatRef, healTokens, marksFirstRead, patchFrame, sameTreeHash, tokensOfCss, treeHashOf } = sigma

const STATE = 'atoms-button--primary'
const BLUE = '#1b17fc'
const TOKENS = tokensOfCss(':root {\n  --BRAND: #1b17fc;\n  --WARM: #ff8a65;\n  --space-2\\.5: 10px;\n  --space-4: 16px;\n}\n')

const node = (type, owners, style, extra = {}) => ({ type, testID: null, className: null, style, text: null, owners, box: null, children: [], ...extra })

/** A button: its fill, its label, an icon in its colour, and a gradient behind it. */
const button = ({ fill = BLUE, label = 'Save', padding = 10, width = 120, icon = '#ffffff', outline = 'aaaaaaaaaaaaaaaa', stops = ['#000000', '#1b17fc'], owner = 'Button', extra = [] } = {}) =>
  node('RCTView', [], {}, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: [
      node('RCTView', [owner], { backgroundColor: fill, paddingHorizontal: padding, borderRadius: 8 }, {
        box: { x: 20, y: 40, width, height: 40 },
        gradients: [{ kind: 'linear', paint: 'fill', units: 'objectBoundingBox', transform: null, x1: '0', y1: '0', x2: '1', y2: '0', stops: stops.map((color, index) => ({ offset: index, color, opacity: 1 })) }],
        children: [
          node('RCTText', [owner, 'Text'], { color: '#ffffff', fontSize: 14 }, { text: label, box: { x: 30, y: 50, width: 60, height: 20 } }),
          node('RNSVGSvgView', [owner, 'Icon'], {}, { box: { x: 100, y: 50, width: 24, height: 24 }, svg: { shape: '0000000000000001' }, children: [node('RNSVGPath', [owner, 'Icon'], {}, { svg: { stroke: icon, shape: outline } })] }),
          ...extra,
        ],
      }),
    ],
  })
const treeOf = (root) => ({ storyId: STATE, platform: 'ios', window: { width: 390, height: 844, scale: 2, fontScale: 1 }, root })
/** A tree as the design folder keeps it: what every correction starts from. */
const keptOf = (tree) => decodeKeptTree(encodeKeptTree({ tree })).tree
const FRAME = { x: 0, y: 0, width: 390, height: 844 }
const side = (root, kept = (tree) => tree) => {
  const tree = kept(treeOf(root))
  const refs = new Map([...elementPaths(tree)].map(([at, where]) => [at, formatRef({ app: 'mobile', platform: 'ios', state: STATE, path: where })]))
  return { tree, refs, frame: FRAME, image: () => null, asset: () => null }
}
const REF = 'sigma://mobile/ios/atoms-button--primary#RCTView/Button:RCTView'

/** What a model drew of the button, its values as tokens or as literals. */
const DRAWN = `<div data-sigma-state="${STATE}" data-sigma-ref="sigma://mobile/ios/atoms-button--primary#RCTView" style="position: relative; width: 390px; height: 844px; background: #fff">
  <div data-sigma-ref="${REF}" style="position: absolute; left: 20px; top: 40px; width: 120px; height: 40px; box-sizing: border-box; background-color: var(--BRAND); background-image: linear-gradient(90deg, #000 0%, rgb(27, 23, 252) 100%); padding: 0 var(--space-2\\.5); border-radius: 8px">
    <span data-sigma-ref="${REF}/Text:RCTText" style="color: #ffffff; font: 14px/20px sans-serif">Save</span>
    <svg data-sigma-ref="${REF}/Icon:RNSVGSvgView" viewBox="0 0 24 24" style="position: absolute; left: 80px; top: 10px; width: 24px; height: 24px"><path d="M18 6 6 18" stroke="#FFF" fill="none"></path></svg>
  </div>
</div>`
const patched = (change, drawn = DRAWN, was = {}) => patchFrame({ drawn, was: side(button(was), keptOf), is: side(button(change)), tokens: TOKENS })
/** The frame with one part of it replaced: every other byte must be the drawing's. */
const only = (...swaps) => swaps.reduce((html, [from, to]) => {
  assert.equal(html.split(from).length, 2, `${from} is in the drawing once`)
  return html.replace(from, () => to)
}, DRAWN)

test('a kept tree reads back as it was, so its hash is the same, and a colour that changed is one line of its file', () => {
  const tree = treeOf(button())
  tree.root.children[0].ownerKeys = [3]
  const kept = encodeKeptTree({ tree, frame: FRAME })
  assert.deepEqual(decodeKeptTree(kept), { tree, frame: FRAME })
  const hashOf = (value) => treeHashOf(value, { images: new Map(), cdn: new Map(), fonts: [] })
  assert.equal(hashOf(decodeKeptTree(kept).tree), hashOf(tree))
  const lines = (root) => encodeKeptTree({ tree: treeOf(root) }).toString('utf8').split('\n')
  const [was, is] = [lines(button()), lines(button({ fill: '#ff8a65' }))]
  assert.deepEqual([was.length, is.filter((line, index) => line !== was[index]).length], [is.length, 1])
  assert.deepEqual(decodeKeptTree(encodeKeptTree({ of: 'home--light', paths: ['html/body/button'] })), { of: 'home--light', paths: ['html/body/button'] })
  assert.equal(decodeKeptTree(Buffer.from('{"of":1}')), null)
})

test("a tree hash says an icon's colours apart from the rest: a tree captured before they were read is the same tree", () => {
  const inputs = { images: new Map(), cdn: new Map(), fonts: [] }
  const bare = (value) => ({ ...value, svg: undefined, children: value.children.map(bare) })
  const before = treeHashOf(treeOf(JSON.parse(JSON.stringify(bare(button())))), inputs)
  const white = treeHashOf(treeOf(button()), inputs)
  const blue = treeHashOf(treeOf(button({ icon: BLUE })), inputs)
  assert.match(before, /^[0-9a-f]{64}$/)
  assert.match(white, new RegExp(`^${before}\\+[0-9a-f]{16}$`), 'the tree part is what it was before icons were read')
  assert.deepEqual([sameTreeHash(before, white), sameTreeHash(white, blue), sameTreeHash(blue, blue), sameTreeHash(null, null)], [true, false, true, false])
  assert.deepEqual([marksFirstRead(before, white), marksFirstRead(white, blue), marksFirstRead(null, white)], [true, false, false])
})

test('one colour of the tree changed: that value of the drawing changes, as a token when the system has it, and not one other byte', () => {
  assert.equal(patched({ fill: '#ff8a65' }).frame, only(['background-color: var(--BRAND)', 'background-color: var(--WARM)']))
  assert.equal(patched({ fill: '#123456' }).frame, only(['background-color: var(--BRAND)', 'background-color: #123456']))
  assert.deepEqual(patched({ fill: '#123456' }).touched, [REF])
})

test("a text, a padding and a size are written where the drawing states them, and an owner's new name in the references", () => {
  assert.equal(patched({ label: 'Save & close' }).frame, only(['>Save</span>', '>Save &amp; close</span>']))
  assert.equal(patched({ padding: 16 }).frame, only(['var(--space-2\\.5)', 'var(--space-4)']))
  assert.equal(patched({ width: 160 }).frame, only(['width: 120px', 'width: 160px']))
  const renamed = patched({ owner: 'Cta' })
  assert.equal(renamed.frame, DRAWN.replaceAll('/Button:RCTView', '/Cta:RCTView'))
  assert.deepEqual(renamed.boxes[REF.replace('Button', 'Cta')].from, REF, 'each box says the reference it was drawn under')
})

test("a gradient's stop and an icon's stroke are corrected, each only where the old colour is stated", () => {
  assert.equal(patched({ stops: ['#000000', '#ff8a65'] }).frame, only(['rgb(27, 23, 252) 100%', 'var(--WARM) 100%']))
  assert.equal(patched({ icon: '#ff8a65' }).frame, only(['stroke="#FFF"', 'stroke="var(--WARM)"']))
  assert.deepEqual(patched({ icon: '#ff8a65' }).touched, [`${REF}/Icon:RNSVGSvgView`])
})

test('what the drawing cannot be corrected for is refused with why, and left to a model', () => {
  const added = node('RCTText', ['Button', 'Badge'], { color: '#ffffff' }, { text: '3', box: { x: 90, y: 42, width: 10, height: 10 } })
  for (const [change, drawn, said] of [
    [{ extra: [added] }, DRAWN, /./],
    [{ outline: 'bbbbbbbbbbbbbbbb' }, DRAWN, /its icon's outline changed/],
    [{ icon: BLUE }, DRAWN.replace('stroke="#FFF"', 'stroke="currentColor"'), /does not state its icon's stroke #ffffff/],
    [{ fill: '#ff8a65' }, DRAWN.replace('background-color: var(--BRAND); ', ''), /does not state its backgroundColor/],
    [{ label: 'Keep' }, DRAWN.replace('>Save<', '>Sa<b>ve</b><'), /does not hold its text "Save" in one run/],
    [{ fill: '#ff8a65' }, DRAWN.replace('</svg>', ''), /its drawing does not read/],
  ]) {
    const result = patched(change, drawn)
    assert.ok('refused' in result, `${said} was corrected`)
    assert.match(result.refused, said)
  }
})

/** One element, 100 × 50 at the frame's corner, drawn with `drawn` and captured with `was`, then `is`: what its style becomes, else why not. */
const restyled = (drawn, was, is, { tokens = TOKENS, more = {} } = {}) => {
  const root = (style, rest) => node('div', ['Box'], style, { box: { x: 0, y: 0, width: 100, height: 50 }, ...rest })
  const result = patchFrame({ drawn: `<div data-sigma-ref="sigma://mobile/ios/${STATE}#Box:div" style="${drawn}">${more.text ?? ''}</div>`, was: side(root(was, more)), is: side(root(is, more)), tokens })
  return result.refused ?? / style="([^"]*)"/.exec(result.frame)[1]
}

test('a shorthand is corrected on the sides that changed, and on no other', () => {
  const corners = (a, b, c, d) => ({ borderTopLeftRadius: a, borderTopRightRadius: b, borderBottomRightRadius: c, borderBottomLeftRadius: d })
  for (const [drawn, was, is, then] of [
    ['padding: 16px', { paddingHorizontal: 16, paddingVertical: 16 }, { paddingHorizontal: 8, paddingVertical: 16 }, 'padding: 16px 8px'],
    ['padding: 16px', { padding: 16 }, { padding: 16, paddingTop: 4 }, 'padding: 4px 16px 16px'],
    ['padding: 16px 8px', { paddingHorizontal: 8, paddingVertical: 16 }, { padding: 8 }, 'padding: 8px'],
    ['margin: 4px 0', { marginTop: 4, marginBottom: 4 }, { marginTop: 4, marginBottom: 12 }, 'margin: 4px 0 12px'],
    ['margin: 0 auto', {}, { marginTop: 12 }, 'margin: 12px auto 0'],
    ['padding: 16px; padding-left: 4px', { padding: 16, paddingLeft: 4 }, { padding: 12, paddingLeft: 4 }, 'padding: 12px 12px 12px 16px; padding-left: 4px'],
    ['border-radius: 8px', { borderRadius: 8 }, corners(0, 8, 8, 8), 'border-radius: 0px 8px 8px'],
    ['border-radius: 50%', { borderRadius: '50%' }, { borderRadius: 8 }, 'border-radius: 8px'],
    ['border: 1px solid #1b17fc', { borderWidth: 1, borderColor: '#1b17fc' }, { borderWidth: 2, borderColor: '#123456' }, 'border: 2px solid #123456'],
    ['border-bottom: 1px solid #1b17fc', { borderBottomWidth: 1, borderBottomColor: '#1b17fc' }, { borderBottomWidth: 1, borderBottomColor: '#123456' }, 'border-bottom: 1px solid #123456'],
    ['gap: 8px', { rowGap: 8, columnGap: 8 }, { rowGap: 8, columnGap: 12 }, 'gap: 8px 12px'],
    // Stated nowhere and new: each side's own, and a border's line.
    ['color: red', {}, { paddingLeft: 8 }, 'color: red; padding-left: 8px'],
    ['color: red', {}, { borderWidth: 1, borderColor: '#123456' }, 'color: red; border-width: 1px; border-style: solid; border-color: #123456'],
  ])
    assert.equal(restyled(drawn, was, is), then, `${drawn}, ${JSON.stringify(was)} → ${JSON.stringify(is)}`)

  // One side of what is said of all four at once, or an ellipse, is a model's to draw.
  assert.match(restyled('border: 1px solid #1b17fc', { borderWidth: 1, borderColor: '#1b17fc' }, { borderWidth: 1, borderTopColor: '#123456', borderRightColor: '#1b17fc', borderBottomColor: '#1b17fc', borderLeftColor: '#1b17fc' }), /does not state its border/)
  assert.match(restyled('border-radius: 40px / 20px', { borderRadius: '40px / 20px' }, { borderRadius: 8 }), /does not state its borderRadius/)
  // A padding the drawing states another way moves what it holds: the boxes say it, but of its own text nothing does.
  assert.equal(restyled('display: flex', { padding: 16 }, { padding: 8 }), 'display: flex')
  assert.match(restyled('display: flex', { padding: 16 }, { padding: 8 }, { more: { text: 'Save' } }), /does not state its padding/)
})

test('an image is swapped wherever the drawing names it, as it writes it: an address, a style, a name with a space', () => {
  const files = { '/a': 'assets/cdn/a b.png', '/c': "assets/cdn/c d's (1).png", '/e': 'assets/cdn/e.png' }
  const imaged = (drawn, was, is) => {
    const sideOf = (images) => ({ ...side(node('div', ['Box'], {}, { box: { x: 0, y: 0, width: 100, height: 50 }, images })), image: (address) => files[address] ?? null })
    const result = patchFrame({ drawn: `<div data-sigma-ref="sigma://mobile/ios/${STATE}#Box:div"${drawn}</div>`, was: sideOf(was), is: sideOf(is), tokens: TOKENS })
    return result.refused ?? result.frame.slice(result.frame.indexOf('#Box:div"') + 9, -6)
  }
  const now = 'assets/cdn/c%20d%27s%20%281%29.png'
  assert.equal(imaged(' style="background-image: url(assets/cdn/a%20b.png)">', ['/a'], ['/c']), ` style="background-image: url(${now})">`)
  assert.equal(imaged(" style=\"background-image: url('assets/cdn/a b.png')\">", ['/a'], ['/c']), ` style="background-image: url('${now}')">`)
  assert.equal(imaged('><img src="assets/cdn/a%20b.png">', ['/a'], ['/c']), `><img src="${now}">`)
  assert.equal(imaged('><i style="background: url(assets/cdn/a%20b.png)"></i>', ['/a'], ['/e']), '><i style="background: url(assets/cdn/e.png)"></i>')
  assert.match(imaged('><img src="assets/cdn/a%20b.png"><img src="assets/cdn/e.png">', ['/a', '/e'], ['/e', '/a']), /its images changed places/)
})

test("the stop of a web icon's gradient is corrected where the drawing states it, and refused where it does not", () => {
  const icon = (stop) => node('svg', ['Icon'], {}, { box: { x: 0, y: 0, width: 24, height: 24 }, svg: { shape: '0000000000000001' }, children: [node('stop', ['Icon'], {}, { svg: { stop, shape: '0000000000000002' } }), node('path', ['Icon'], {}, { svg: { fill: 'url', shape: '0000000000000003' } })] })
  const drawn = (stop) => `<svg data-sigma-ref="sigma://mobile/ios/${STATE}#Icon:svg"><linearGradient id="g"><stop offset="0" ${stop}></stop></linearGradient><path fill="url(#g)" d="M0 0h24"></path></svg>`
  const recoloured = (stop) => patchFrame({ drawn: drawn(stop), was: side(icon('rgb(255, 0, 0)')), is: side(icon('rgb(18, 52, 86)')), tokens: TOKENS })
  assert.equal(recoloured('stop-color="#f00"').frame, drawn('stop-color="rgb(18, 52, 86)"'))
  assert.equal(recoloured('style="stop-color: #f00"').frame, drawn('style="stop-color: rgb(18, 52, 86)"'))
  assert.match(recoloured('stop-color="tomato"').refused, /does not state its icon's stop rgb\(255, 0, 0\)/)
})

test("an icon whose tree was captured before its colours were read is not corrected, and stops nothing", () => {
  const bare = (value) => {
    const { svg: _svg, ...rest } = value
    return { ...rest, children: value.children.map(bare) }
  }
  const result = patchFrame({ drawn: DRAWN, was: side(bare(button())), is: side(button({ fill: '#ff8a65' })), tokens: TOKENS })
  assert.equal(result.frame, only(['background-color: var(--BRAND)', 'background-color: var(--WARM)']))
})

test('a token that goes, or takes another value, leaves each kept drawing its colour', () => {
  const was = tokensOfCss('--BRAND: #1b17fc;\n--BRAND-DARK: #0a0a0a;\n')
  const html = '<div style="color: var(--BRAND); border-color: var(--BRAND-DARK)"></div>'
  assert.equal(healTokens(html, was, was), html)
  assert.equal(healTokens(html, was, tokensOfCss('--PRIMARY: #1b17fc;\n--BRAND-DARK: #0a0a0a;\n')), '<div style="color: var(--PRIMARY); border-color: var(--BRAND-DARK)"></div>', 'renamed')
  assert.equal(healTokens(html, was, tokensOfCss('--BRAND: #ff0000;\n')), '<div style="color: #1b17fc; border-color: #0a0a0a"></div>', 'another value, and one gone')
})

// ── checked in a browser ──

const FILE = 'screens/project/home.dc.html'
const pageOf = (frame) => `<!DOCTYPE html><html><head><link rel="stylesheet" href="ds/tokens.css"></head><body>${frame}</body></html>`
/** A drawing of one plain box, at 2 px a point: what a screenshot can be painted of by hand. */
const boxTree = (fill, width = 200) => node('RCTView', [], { backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: 300, height: 200 }, children: [node('RCTView', ['Card'], { backgroundColor: fill }, { box: { x: 50, y: 50, width, height: 100 } })] })
const boxSide = (root) => {
  const tree = { ...treeOf(root), window: { width: 300, height: 200, scale: 2, fontScale: 1 } }
  return { ...side(root), tree, refs: new Map([...elementPaths(tree)].map(([at, where]) => [at, formatRef({ app: 'mobile', platform: 'ios', state: STATE, path: where })])), frame: { x: 0, y: 0, width: 300, height: 200 } }
}
const boxDrawn = (card) => `<div data-sigma-state="${STATE}" data-sigma-ref="sigma://mobile/ios/${STATE}#RCTView" style="position: relative; width: 300px; height: 200px; background: #ffffff"><div data-sigma-ref="sigma://mobile/ios/${STATE}#RCTView/Card:RCTView" style="${card}"></div></div>`
const shotOf = (color, width = 200) => testPng(600, 400, (x, y) => (x >= 100 && x < 100 + width * 2 && y >= 100 && y < 300 ? color : [255, 255, 255, 255]))

const correct = async (drawn, was, is, shot) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-atomic-'))
  const picture = path.join(dir, 'shot.png')
  writeFileSync(picture, shot)
  mkdirSync(path.join(dir, 'design'), { recursive: true })
  const done = await correctedFrames({
    redraws: [{ id: STATE, kind: 'screen', drawn, file: FILE, was: boxSide(was), is: boxSide(is), shot: STATE, statusBar: null }],
    files: [{ path: FILE, bytes: Buffer.from(pageOf(drawn)) }, { path: 'system/project/tokens.css', bytes: Buffer.from(':root {\n  --WARM: #ff8a65;\n}\n') }, { path: 'screens/project/ds/tokens.css', bytes: Buffer.from(':root {\n  --WARM: #ff8a65;\n}\n') }],
    dir: path.join(dir, 'design'),
    platform: 'ios',
    screenshots: new Map([[STATE, picture]]),
    drawer: () => sigma.artboardDrawer(() => {}),
  })
  assert.equal(existsSync(path.join(dir, 'design', FILE)), false, 'the design folder is not touched')
  return done
}

test('a correction the browser draws as the screenshot shows it is kept, with no model', { skip: needsChromium() }, async () => {
  const drawn = boxDrawn('position: absolute; left: 50px; top: 50px; width: 200px; height: 100px; background-color: #1b17fc')
  const done = await correct(drawn, boxTree(BLUE), boxTree('#ff8a65'), shotOf([255, 138, 101, 255]))
  assert.deepEqual([[...done.patched.values()], done.left], [[drawn.replace('#1b17fc', 'var(--WARM)')], []])
})

test('a correction the screenshot does not show, or whose element is not where the app puts it, goes to a model as its start', { skip: needsChromium() }, async () => {
  const absolute = boxDrawn('position: absolute; left: 50px; top: 50px; width: 200px; height: 100px; background-color: #1b17fc')
  const wrong = await correct(absolute, boxTree(BLUE), boxTree('#ff8a65'), shotOf([0, 128, 0, 255]))
  assert.deepEqual([wrong.patched.size, wrong.seeds.size, wrong.left.map(({ id }) => id)], [0, 1, [STATE]])
  assert.match(wrong.left[0].why, /does not look as the app shows it/)
  // The width is the drawing's own arithmetic: nothing there states the old one in points.
  const computed = boxDrawn('position: absolute; left: 50px; top: 50px; width: calc(100% - 100px); height: 100px; background-color: #1b17fc')
  const moved = await correct(computed, boxTree(BLUE), boxTree(BLUE, 120), shotOf([27, 23, 252, 255], 120))
  assert.match(moved.left[0].why, /is drawn 80 pt from where the app shows it/)
})
