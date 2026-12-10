// grimoire · tests for Sigma's MCP server (tools/sigma/mcp.mjs): spawned over stdio as Claude Code
// starts it, it answers initialize, lists its tools, and resolves a copied reference to the code.
//   Run:  node tools/sigma/tests/mcp.test.mjs
// Each test builds a small hub in a temp dir: the fixture app, captured once, its board built.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIXTURE_APP, NEEDS_DEPS, fixtureConfig, sigma, story, testPng } from './support.mjs'
import { init, initApp, initCapture, initHub, renderValsOf } from './canvas-support.mjs'

const MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mcp.mjs')

/** A stdio JSON-RPC client of the server, with GRIMOIRE_PROJECT_DIR set to `hub`. */
function startServer(hub) {
  const child = spawn(process.execPath, ['--no-warnings', MCP], { env: { ...process.env, GRIMOIRE_PROJECT_DIR: hub }, stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting = new Map()
  let buffer = ''
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
      const message = JSON.parse(buffer.slice(0, at))
      buffer = buffer.slice(at + 1)
      waiting.get(message.id)?.(message)
    }
  })
  let next = 0
  const rpc = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++next
      waiting.set(id, resolve)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result
  return { rpc, call, stop: () => child.kill() }
}

const PILL = { x: 1, y: 1, width: 2, height: 1 }
/** An image's hash, as a capture names it: the first 16 hex of its sha256. */
const PILL_HASH = '0123456789abcdef'

/** The fixture app captured on iOS: one story, a root with a testID, the Pill inside it, its label. */
function writeHub() {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-mcp-'))
  const json = (file, value) => {
    mkdirSync(path.dirname(path.join(hub, file)), { recursive: true })
    writeFileSync(path.join(hub, file), JSON.stringify(value))
  }
  json('grimoire.config.json', {
    repos: [{ name: 'mobile', path: FIXTURE_APP }],
    sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: null, exclude: [] }], out: 'sigma/captures', publish: { target: 'local' } },
  })
  json('sigma/mobile/build.json', fixtureConfig())
  const dir = path.join(hub, 'sigma', 'captures', 'mobile')
  const pill = story('atoms-pill--time', 'Atoms/Pill', 'Time', 'ios', { status: 'captured', hash: PILL_HASH })
  pill.image = { hash: PILL_HASH, width: 8, height: 8 }
  const counts = { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json('sigma/captures/mobile/manifest.json', { version: 1, commit: 'c0ffee', treeHash: 'tree1', dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories: [pill], timing: { runSeconds: 95.5, metroSeconds: 61.2, prepareSeconds: 8.4 } })
  const leaf = (over) => ({ type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: null, children: [], ...over })
  json(`sigma/captures/mobile/${pill.tree}`, {
    storyId: pill.id,
    platform: 'ios',
    window: { width: 4, height: 4, scale: 2, fontScale: 1 },
    root: leaf({
      testID: 'story-root',
      box: { x: 0, y: 0, width: 4, height: 4 },
      children: [
        leaf({
          owners: ['Pill'],
          className: 'rounded-full px-2',
          style: { paddingHorizontal: 8, borderRadius: 999, backgroundColor: '#ff0000' },
          box: PILL,
          children: [leaf({ type: 'RCTText', owners: ['Pill', 'Text'], text: 'Time', style: { color: '#ffffff', fontSize: 12 }, box: { x: 1, y: 1, width: 1, height: 1 } })],
        }),
      ],
    }),
  })
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  // Red where the Pill is (pixels 2..6 by 2..4), blue elsewhere: its crop is all red.
  writeFileSync(path.join(dir, 'images', `${PILL_HASH}.png`), testPng(8, 8, (x, y) => (x >= 2 && x < 6 && y >= 2 && y < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255])))
  return hub
}

describe('the sigma MCP server', { skip: NEEDS_DEPS }, () => {
  let hub
  let server
  before(async () => {
    hub = writeHub()
    await sigma.runHubBuild({ hub })
    server = startServer(hub)
  })
  after(() => server?.stop())

  test('initialize names the server, and tools/list lists its four tools with their inputs', async () => {
    const init = await server.rpc('initialize', { protocolVersion: '2025-06-18' })
    assert.deepEqual([init.result.serverInfo.name, init.result.protocolVersion, init.result.capabilities], ['grimoire-sigma', '2025-06-18', { tools: {} }])
    const { tools } = (await server.rpc('tools/list')).result
    assert.deepEqual(
      tools.map((tool) => [tool.name, Object.keys(tool.inputSchema.properties), tool.inputSchema.required ?? []]),
      [
        ['sigma_resolve', ['ref', 'crop'], ['ref']],
        ['sigma_find', ['query', 'app', 'limit'], ['query']],
        ['sigma_states', ['files', 'app'], ['files']],
        ['sigma_status', [], []],
      ],
    )
  })

  test('sigma_resolve turns a copied reference into the component, its file:line, the owners chain, the computed style, the box and a crop', async () => {
    const ref = 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView  Pill · components/atoms/pill/pill.tsx:14 · RCTView 2×1 pt'
    const result = await server.call('sigma_resolve', { ref })
    assert.equal(result.isError, undefined, result.content[0].text)
    const answer = JSON.parse(result.content[0].text)
    const cropFile = answer.crop.file
    assert.deepEqual(answer, {
      ref: 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView',
      app: 'mobile',
      platform: 'ios',
      state: { id: 'atoms-pill--time', title: 'Atoms/Pill', name: 'Time' },
      component: { name: 'Pill', at: 'components/atoms/pill/pill.tsx:14', catalogId: 'components/atoms/pill/pill.tsx#Pill' },
      owners: [{ name: 'Pill', at: 'components/atoms/pill/pill.tsx:14' }],
      element: {
        path: '@story-root/Pill:RCTView',
        type: 'RCTView',
        testID: null,
        text: null,
        className: 'rounded-full px-2',
        box: PILL,
        unit: 'pt',
        style: { paddingHorizontal: 8, borderRadius: 999, backgroundColor: '#ff0000' },
        children: ['Text:RCTText "Time"'],
      },
      // No sigma init yet: no canvas draws it, and the answer says why.
      canvas: null,
      canvasNote: 'no app canvas yet: sigma init writes it',
      crop: { file: cropFile, pixels: { left: 2, top: 2, width: 4, height: 2 } },
    })
    assert.equal(result.content[1].type, 'image')
    assert.equal(result.content[1].mimeType, 'image/png')
    const crop = sigma.decodePng(Buffer.from(result.content[1].data, 'base64'))
    assert.deepEqual([crop.width, crop.height, [...crop.rgba.slice(0, 4)]], [4, 2, [255, 0, 0, 255]])
    assert.deepEqual(readFileSync(cropFile), Buffer.from(result.content[1].data, 'base64'))
  })

  test('sigma_resolve without a crop answers the text alone; an owner the app does not declare is in the chain with no place', async () => {
    const result = await server.call('sigma_resolve', { ref: 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView/Text:RCTText', crop: false })
    assert.equal(result.content.length, 1)
    const answer = JSON.parse(result.content[0].text)
    assert.deepEqual(answer.owners, [
      { name: 'Pill', at: 'components/atoms/pill/pill.tsx:14' },
      { name: 'Text', at: 'components/atoms/text/text.tsx:8' },
    ])
    assert.deepEqual(answer.component, { name: 'Text', at: 'components/atoms/text/text.tsx:8', catalogId: 'components/atoms/text/text.tsx#Text' })
    assert.equal(answer.crop, null)
  })

  test('sigma_resolve says why a reference resolves to nothing', async () => {
    const cases = [
      ['not a ref', 'a Sigma reference starts with sigma://: not a ref'],
      ['sigma://tablet/ios/atoms-pill--time#@story-root', 'no app tablet in the sigma block (it lists: mobile)'],
      ['sigma://mobile/android/atoms-pill--time#@story-root', 'mobile has no capture of atoms-pill--time on android'],
      ['sigma://mobile/ios/atoms-pill--time#@story-root/Nope:RCTView', 'no element @story-root/Nope:RCTView in atoms-pill--time on ios: the screen changed since it was copied? sigma_find finds it again'],
    ]
    for (const [ref, message] of cases) {
      const result = await server.call('sigma_resolve', { ref })
      assert.deepEqual({ isError: result.isError, text: result.content[0].text }, { isError: true, text: `sigma error: ${message}` }, ref)
    }
  })

  test('sigma_find finds components by name and elements by text, testID or owner, each with its reference', async () => {
    const result = await server.call('sigma_find', { query: 'pill' })
    assert.deepEqual(JSON.parse(result.content[0].text), {
      components: [{ app: 'mobile', key: 'mobile:components/atoms/pill/pill.tsx#Pill', name: 'Pill', file: 'components/atoms/pill/pill.tsx', states: ['atoms-pill--time', 'atoms-pill--xp'] }],
      elements: [{ ref: 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView', summary: 'Pill · RCTView 2×1 pt', matched: 'owner' }],
      truncated: false,
    })
    const text = JSON.parse((await server.call('sigma_find', { query: 'time', limit: 1 })).content[0].text)
    assert.deepEqual(text.elements, [{ ref: 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView/Text:RCTText', summary: 'Text · RCTText 1×1 pt "Time"', matched: 'text' }])
    const root = JSON.parse((await server.call('sigma_find', { query: 'story-root', app: 'mobile' })).content[0].text)
    assert.deepEqual(root.elements, [{ ref: 'sigma://mobile/ios/atoms-pill--time#@story-root', summary: 'RCTView 4×4 pt', matched: 'testID' }])
  })

  test('sigma_states lists the states whose imports reach the given files: the recapture set', async () => {
    const result = await server.call('sigma_states', { files: ['components/atoms/text/text.tsx', path.join(FIXTURE_APP, 'utils', 'cn.ts')] })
    const answer = JSON.parse(result.content[0].text)
    assert.deepEqual(Object.keys(answer), ['mobile'])
    assert.deepEqual(answer.mobile.states.find((state) => state.id === 'atoms-pill--time'), { id: 'atoms-pill--time', platforms: ['ios'], via: ['components/atoms/text/text.tsx'] })
  })

  test('sigma_status says what the hub has: each app, its capture, its board, and the board of all apps', async () => {
    const answer = JSON.parse((await server.call('sigma_status', {})).content[0].text)
    const out = path.join(hub, 'sigma', 'captures')
    assert.deepEqual(answer, {
      hub,
      board: path.join(out, 'index.html'),
      apps: [
        {
          name: 'mobile',
          kind: 'react-native',
          root: FIXTURE_APP,
          // Where the last run spent its time: in all, Metro's start, the devices' preparation, and the states themselves.
          capture: {
            dir: path.join(out, 'mobile'),
            commit: 'c0ffee',
            dirty: false,
            platforms: { ios: { device: 'iPhone 18 Pro', captured: 1, failed: 0, quarantined: 0, seconds: 1 } },
            timing: { runSeconds: 95.5, metroSeconds: 61.2, prepareSeconds: 8.4 },
          },
          site: path.join(out, 'mobile', 'site', 'index.html'),
          recapture: null,
        },
      ],
    })
  })

  test('every tool call is logged in the hub, which tool and how it ended, never its arguments', () => {
    const lines = readFileSync(path.join(hub, '.grimoire', 'sigma', 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    assert.ok(lines.length >= 8)
    assert.deepEqual(Object.keys(lines[0]), ['ts', 'tool', 'ok', 'ms'])
    assert.ok(lines.some((line) => line.tool === 'sigma_resolve' && line.ok === false))
  })
})

/** Every `sigma://` reference an artboard or preview carries: its elements' attributes and the boxes its script's values draw. */
const refsIn = (html) => {
  const unescape = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const attributes = [...html.matchAll(/ data-sigma-ref="([^"]*)"/g)].map((match) => unescape(match[1]))
  const values = [...renderValsOf(html).matchAll(/"r":"((?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`))
  return { attributes, values }
}

test('a reference copied from a canvas element resolves to the component that draws it and its file:line, and names where the canvas draws it', { skip: NEEDS_DEPS }, async () => {
  const app = initApp()
  const { hub, dir } = initHub(app)
  await init(hub, initCapture(dir, app, []))
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  const home = 'sigma://mobile/ios/screens-home--default#'
  const artboard = readFileSync(path.join(design, 'screens', 'project', 'screens-home--default.dc.html'), 'utf8')
  // The screen is to draw: its frame carries no reference yet, and its brief carries every element's, for the model to keep.
  assert.deepEqual(refsIn(artboard), { attributes: [], values: [] })
  const flat = (entry) => [entry, ...entry.children.flatMap(flat)]
  const briefRefs = flat(JSON.parse(readFileSync(path.join(dir, 'draw', 'screens-home--default.brief.json'), 'utf8')).tree).map((entry) => entry.ref)
  assert.deepEqual(briefRefs, [`${home}Home:RCTView`, `${home}Home:RCTView/Feed:RCTView`, `${home}Home:RCTView/Feed:RCTView/RCTImageView`, `${home}Home:RCTView/RCTSwitch`, `${home}Home:RCTView/Pill:RCTView`, `${home}Home:RCTView/Pill:RCTView/Text:RCTText`])
  // A component's preview in the Design System carries its story's references.
  const preview = readFileSync(path.join(design, 'system', 'project', 'components', 'Pill', 'preview.html'), 'utf8')
  assert.deepEqual([...new Set([...preview.matchAll(/ data-sigma-ref="([^"]*)"/g), ...preview.matchAll(/"r":"([^"]*)"/g)].map((match) => match[1]))].sort(), ['sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView', 'sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView/Text:RCTText'])
  // The bundle a design mounts with no frame names no state.
  assert.equal(readFileSync(path.join(design, 'system', 'project', 'components', 'bundle.js'), 'utf8').includes('sigma://'), false)

  const server = startServer(hub)
  try {
    const resolve = async (ref) => {
      const result = await server.call('sigma_resolve', { ref, crop: false })
      assert.equal(result.isError, undefined, result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    const canvas = { folder: design, file: 'screens/project/screens-home--default.dc.html' }
    const text = await resolve(`${home}Home:RCTView/Pill:RCTView/Text:RCTText`)
    assert.deepEqual([text.component, text.element.text, text.canvas], [{ name: 'Text', at: 'components/atoms/text/text.tsx:8', catalogId: null }, 'home 12', canvas])
    const pill = await resolve(`${home}Home:RCTView/Pill:RCTView`)
    assert.deepEqual([pill.component, pill.element.type, pill.canvas], [{ name: 'Pill', at: 'components/atoms/pill/pill.tsx:14', catalogId: null }, 'RCTView', canvas])
    // Every reference the brief gives the model resolves to an element of the captured tree.
    for (const ref of briefRefs) assert.equal((await resolve(ref)).element.path, ref.slice(home.length))
    // A component's story resolves to the system's preview of that component.
    const story = await resolve('sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView')
    assert.deepEqual([story.component.name, story.canvas, story.canvasNote], ['Pill', { folder: design, file: 'system/project/components/Pill/preview.html', component: 'Pill', variant: 'Time' }, null])

    // The canvas is extra: a sigma.json of another platform, or one that cannot be read, gives none, and says why.
    const sidecar = path.join(design, 'sigma.json')
    const kept = readFileSync(sidecar, 'utf8')
    writeFileSync(sidecar, JSON.stringify({ ...JSON.parse(kept), platform: 'android' }))
    const other = await resolve(`${home}Home:RCTView/Pill:RCTView`)
    assert.deepEqual([other.component.name, other.canvas, other.canvasNote], ['Pill', null, 'the canvas is drawn from android'])
    writeFileSync(sidecar, '{ not json')
    const corrupt = await resolve(`${home}Home:RCTView/Pill:RCTView`)
    assert.deepEqual([corrupt.component.name, corrupt.canvas], ['Pill', null])
    assert.match(corrupt.canvasNote, /^sigma\.json could not be read: /)
    // A sigma.json that lacks the state, or names no artboard or no component for it, gives none too.
    const states = JSON.parse(kept).states
    const withStates = (edit) => writeFileSync(sidecar, JSON.stringify({ ...JSON.parse(kept), states: edit(states.map((state) => ({ ...state }))) }))
    const noteOf = async (ref) => {
      const answer = await resolve(ref)
      return [answer.canvas, answer.canvasNote]
    }
    withStates((all) => all.filter((state) => state.id !== 'screens-home--default'))
    assert.deepEqual(await noteOf(`${home}Home:RCTView/Pill:RCTView`), [null, 'the canvas does not hold screens-home--default: run sigma init again'])
    withStates((all) => all.map((state) => (state.id === 'screens-home--default' ? { ...state, artboard: '' } : state)))
    assert.deepEqual(await noteOf(`${home}Home:RCTView/Pill:RCTView`), [null, 'the canvas names no artboard for screens-home--default'])
    withStates((all) => all.map((state) => (state.id === 'atoms-pill--time' ? { ...state, component: 7 } : state)))
    assert.deepEqual(await noteOf('sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView'), [null, 'the canvas names no component for atoms-pill--time'])
  } finally {
    server.stop()
  }
})

test('the MCP server on a hub with no sigma block says so on every tool', { skip: NEEDS_DEPS }, async () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-mcp-'))
  writeFileSync(path.join(hub, 'grimoire.config.json'), '{}')
  const server = startServer(hub)
  try {
    const result = await server.call('sigma_status', {})
    assert.deepEqual({ isError: result.isError, text: result.content[0].text }, { isError: true, text: `sigma error: ${hub} has no sigma block in grimoire.config.json: run sigma setup --hub ${hub} first` })
    const unknown = await server.rpc('tools/call', { name: 'sigma_nope', arguments: {} })
    assert.equal(unknown.result.content[0].text, 'sigma error: no tool sigma_nope')
  } finally {
    server.stop()
  }
})

test('the tools trust no path a manifest names: a tree outside the capture folder, an image hash that is not hex, a file that is not JSON, all refused without showing what they hold', { skip: NEEDS_DEPS }, async () => {
  const hub = writeHub()
  await sigma.runHubBuild({ hub })
  const dir = path.join(hub, 'sigma', 'captures', 'mobile')
  const manifestFile = path.join(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const withStory = (over) => writeFileSync(manifestFile, JSON.stringify({ ...manifest, stories: [{ ...manifest.stories[0], ...over }] }))
  writeFileSync(path.join(hub, 'secret.txt'), 'top secret words')
  const server = startServer(hub)
  const ref = 'sigma://mobile/ios/atoms-pill--time#@story-root/Pill:RCTView'
  const errorOf = async (name, args) => {
    const result = await server.call(name, args)
    assert.equal(result.isError, true, result.content[0].text)
    assert.doesNotMatch(result.content[0].text, /top secret/)
    return result.content[0].text
  }
  try {
    withStory({ tree: '../../../secret.txt' })
    assert.equal(await errorOf('sigma_resolve', { ref }), "sigma error: mobile's manifest names a file outside its capture folder: ../../../secret.txt")
    assert.equal(await errorOf('sigma_find', { query: 'pill' }), "sigma error: mobile's manifest names a file outside its capture folder: ../../../secret.txt")
    withStory({ tree: path.join(hub, 'secret.txt') })
    assert.equal(await errorOf('sigma_resolve', { ref }), `sigma error: mobile's manifest names a file outside its capture folder: ${path.join(hub, 'secret.txt')}`)
    // A tree that is not JSON: named, never shown.
    writeFileSync(path.join(dir, 'trees', 'ios', 'bad.json'), 'top secret words')
    withStory({ tree: 'trees/ios/bad.json' })
    assert.equal(await errorOf('sigma_resolve', { ref }), `sigma error: ${path.join(dir, 'trees', 'ios', 'bad.json')} is not valid JSON`)
    // An image hash that would lead out of the images folder, or anywhere but a content address.
    for (const hash of ['../../../secret', 'ABCDEF0123456789/..', '']) {
      withStory({ image: { ...manifest.stories[0].image, hash } })
      assert.equal(await errorOf('sigma_resolve', { ref }), `sigma error: mobile's manifest names an image hash that is not hex: ${hash}`)
    }
    // Without the crop, the image is never read.
    assert.equal((await server.call('sigma_resolve', { ref, crop: false })).isError, undefined)
  } finally {
    server.stop()
  }
})
