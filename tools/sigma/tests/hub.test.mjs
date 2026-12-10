// grimoire · tests for reading a hub's `sigma` block: every app with its root, build config and
// capture folder, as the multi-app board, the MCP tools and recapture read it.
//   Run:  node tools/sigma/tests/hub.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const writeJson = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

test('the sigma block resolves each app: its root through the repos list, its configs from the hub, its capture folder from its capture config or the block out', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  writeJson(path.join(hub, 'grimoire.config.json'), {
    repos: [
      { name: 'mobile', path: 'repositories/mobile' },
      { name: 'site', path: '../elsewhere/site' },
    ],
    sigma: {
      apps: [
        { name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: 'sigma/mobile/capture.json', exclude: [] },
        { name: 'site', repo: 'site', kind: 'web-next', build: 'sigma/site/build.json', capture: null, exclude: ['src/story'] },
        { name: 'hub', repo: '.', kind: 'web-vite', build: 'sigma/hub/build.json', capture: 'sigma/hub/capture.json', exclude: [] },
      ],
      out: 'sigma/captures',
      publish: { target: 'local' },
    },
  })
  writeJson(path.join(hub, 'sigma', 'mobile', 'capture.json'), { outDir: 'captures/phone' })
  writeJson(path.join(hub, 'sigma', 'hub', 'capture.json'), { platform: 'web' })
  assert.deepEqual(sigma.readHub(hub), {
    hub,
    out: path.join(hub, 'sigma', 'captures'),
    // No design folder in the block: sigma init writes in the default (spec D3).
    design: path.join(hub, 'sigma', 'design'),
    apps: [
      { name: 'mobile', kind: 'react-native', root: path.join(hub, 'repositories', 'mobile'), buildConfig: path.join(hub, 'sigma', 'mobile', 'build.json'), captureConfig: path.join(hub, 'sigma', 'mobile', 'capture.json'), captureDir: path.join(hub, 'captures', 'phone'), exclude: [] },
      { name: 'site', kind: 'web-next', root: path.resolve(hub, '..', 'elsewhere', 'site'), buildConfig: path.join(hub, 'sigma', 'site', 'build.json'), captureConfig: null, captureDir: path.join(hub, 'sigma', 'captures', 'site'), exclude: ['src/story'] },
      { name: 'hub', kind: 'web-vite', root: hub, buildConfig: path.join(hub, 'sigma', 'hub', 'build.json'), captureConfig: path.join(hub, 'sigma', 'hub', 'capture.json'), captureDir: path.join(hub, 'sigma', 'captures', 'hub'), exclude: [] },
    ],
    publish: { target: 'local' },
    title: path.basename(hub),
    // No preview settings in the block: the defaults (spec D12).
    preview: { max: 12, platform: 'ios' },
  })
})

test("the board of all apps is titled by the block's title, else by the hub's folder", () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  const app = { name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'b.json', capture: null, exclude: [] }
  const titleOf = (title) => {
    writeJson(path.join(hub, 'grimoire.config.json'), { sigma: { apps: [app], out: 'o', ...(title === undefined ? {} : { title }) } })
    return sigma.readHub(hub).title
  }
  assert.deepEqual([titleOf('Acme'), titleOf(undefined), titleOf('')], ['Acme', path.basename(hub), path.basename(hub)])
})

test('the publish target is read from the block: local when it names none, a Vercel project or an S3 bucket, else refused', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  const app = { name: 'a', repo: '.', kind: 'web-next', build: 'b.json', capture: null, exclude: [] }
  const publishOf = (publish) => {
    writeJson(path.join(hub, 'grimoire.config.json'), { sigma: { apps: [app], out: 'o', ...(publish === undefined ? {} : { publish }) } })
    return sigma.readHub(hub).publish
  }
  assert.deepEqual(publishOf(undefined), { target: 'local' })
  assert.deepEqual(publishOf({ target: 'vercel', project: 'board' }), { target: 'vercel', project: 'board' })
  assert.deepEqual(publishOf({ target: 's3', bucket: 'boards', region: 'eu-west-1' }), { target: 's3', bucket: 'boards', region: 'eu-west-1' })
  assert.throws(() => publishOf({ target: 'vercel' }), { message: `the sigma block of ${hub}/grimoire.config.json is not valid: publish must be { "target": "local" }, { "target": "vercel", "project": … } or { "target": "s3", "bucket": …, "region": … }` })
})

test("the design folder is the block's, from the hub; sigma/design when it names none; anything but a folder is refused", () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  const app = { name: 'a', repo: '.', kind: 'react-native', build: 'b.json', capture: null, exclude: [] }
  const designOf = (design) => {
    writeJson(path.join(hub, 'grimoire.config.json'), { sigma: { apps: [app], out: 'o', ...(design === undefined ? {} : { design }) } })
    return sigma.readHub(hub).design
  }
  assert.deepEqual([designOf(undefined), designOf('docs/design')], [path.join(hub, 'sigma', 'design'), path.join(hub, 'docs', 'design')])
  for (const design of ['', 7]) assert.throws(() => designOf(design), { message: `the sigma block of ${hub}/grimoire.config.json is not valid: design must be a folder of the hub, as a string` })
})

test('a hub without a sigma block, or with a block that lists no apps, is refused with what to run', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  writeJson(path.join(hub, 'grimoire.config.json'), { repos: [] })
  assert.throws(() => sigma.readHub(hub), { message: `${hub} has no sigma block in grimoire.config.json: run sigma setup --hub ${hub} first` })
  writeJson(path.join(hub, 'grimoire.config.json'), { sigma: { apps: [{ name: 'x' }], out: 'o' } })
  assert.throws(() => sigma.readHub(hub), { message: `the sigma block of ${hub}/grimoire.config.json is not valid: apps[0] needs a name, repo, kind and build` })
})

test('one app of the hub is picked by name; an unknown name lists the ones there are', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-hub-'))
  writeJson(path.join(hub, 'grimoire.config.json'), { sigma: { apps: [{ name: 'a', repo: '.', kind: 'web-next', build: 'b.json', capture: null, exclude: [] }], out: 'o', publish: { target: 'local' } } })
  const read = sigma.readHub(hub)
  assert.equal(sigma.hubApp(read, 'a').name, 'a')
  assert.throws(() => sigma.hubApp(read, 'b'), { message: 'no app b in the sigma block (it lists: a)' })
})
