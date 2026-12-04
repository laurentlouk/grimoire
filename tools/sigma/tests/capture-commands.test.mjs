// grimoire · tests for `sigma assets` (the bucket listed through a stand-in `aws` CLI) and
// `sigma align` (a capture folder's boxes against its screenshots), run as a user runs them.
//   Run:  node tools/sigma/tests/capture-commands.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SIGMA, testPng } from './support.mjs'

const temp = (prefix) => mkdtempSync(path.join(tmpdir(), prefix))

const sigmaRun = (args, env = process.env) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8', env })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

const CAPTURE_CONFIG = {
  devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
  app: { bundleId: 'com.example.app', scheme: 'example' },
  metro: { env: {} },
  controlUrl: 'http://localhost:7007',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: null,
  outDir: 'captures',
  channel: { assetHosts: [], screenTitles: [], edgeToEdgeTitles: [] },
  assets: { bucket: 'example-assets', region: 'eu-west-1', host: 'asset.example.com', snapshot: 'sigma/assets.json' },
}

/**
 * A stand-in `aws` on PATH: it logs each call, lists two objects, and writes a 12x34 PNG's first
 * bytes for a ranged get-object. `fail` makes it exit 255 as an unsigned CLI does.
 */
const fakeAws = ({ fail = false } = {}) => {
  const bin = temp('sigma-aws-bin-')
  const log = path.join(bin, 'calls.log')
  const header = path.join(bin, 'header.bin')
  writeFileSync(header, testPng(12, 34, () => [0, 0, 0, 255]).subarray(0, 32))
  writeFileSync(
    path.join(bin, 'aws'),
    `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n')
if (${fail}) { process.stderr.write('Unable to locate credentials'); process.exit(255) }
if (args[1] === 'list-objects-v2') {
  process.stdout.write(JSON.stringify({ Contents: [
    { Key: 'levels/lvl-1.png', Size: 4200, LastModified: '2025-07-04T20:57:23+00:00', ETag: '"aaa"' },
    { Key: 'levels/', Size: 0, LastModified: '2025-07-04T20:57:00+00:00', ETag: '"ccc"' },
  ] }))
} else {
  fs.copyFileSync(${JSON.stringify(header)}, args[args.length - 1])
  process.stdout.write('{}')
}
`,
  )
  chmodSync(path.join(bin, 'aws'), 0o755)
  return { env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, calls: () => readFileSync(log, 'utf8').trim().split('\n') }
}

const hubWith = (config) => {
  const hub = temp('sigma-hub-')
  writeFileSync(path.join(hub, 'capture.json'), JSON.stringify(config))
  return hub
}

describe('sigma assets', () => {
  it("lists the config's bucket read-only and writes the snapshot under the hub", () => {
    const hub = hubWith(CAPTURE_CONFIG)
    const aws = fakeAws()
    const result = sigmaRun(['assets', '--hub', hub, '--config', path.join(hub, 'capture.json')], aws.env)
    const snapshotFile = path.join(hub, 'sigma', 'assets.json')
    const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'))
    const calls = aws.calls()
    // The header lands in a scratch file of the run's own: its name is the run's, its folder fresh.
    const headerFile = calls[1]?.split(' ').at(-1) ?? ''
    assert.match(headerFile, /sigma-assets-[^/]+\/header-0$/)
    assert.deepEqual(
      { result, calls, snapshot: { ...snapshot, listedAt: typeof snapshot.listedAt } },
      {
        result: { status: 0, stdout: `1 assets in 1 folders of s3://example-assets -> ${snapshotFile}\n`, stderr: '' },
        calls: [
          's3api list-objects-v2 --bucket example-assets --region eu-west-1 --output json',
          `s3api get-object --bucket example-assets --region eu-west-1 --key levels/lvl-1.png --range bytes=0-31 ${headerFile}`,
        ],
        snapshot: {
          version: 1,
          bucket: 'example-assets',
          region: 'eu-west-1',
          host: 'asset.example.com',
          listedAt: 'string',
          objects: [{ key: 'levels/lvl-1.png', folder: 'levels', size: 4200, lastModified: '2025-07-04T20:57:23.000Z', etag: 'aaa', width: 12, height: 34 }],
        },
      },
    )
  })

  it('says the aws CLI needs signing in when the listing fails', () => {
    const hub = hubWith(CAPTURE_CONFIG)
    const result = sigmaRun(['assets', '--hub', hub, '--config', path.join(hub, 'capture.json')], fakeAws({ fail: true }).env)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /^sigma assets: could not list s3:\/\/example-assets: Command failed: aws s3api list-objects-v2 [^\n]*\n(.|\n)*It needs the aws CLI signed in with read access to the bucket\.\n$/)
  })

  it('refuses a config that names no bucket, before calling aws', () => {
    const hub = hubWith({ ...CAPTURE_CONFIG, assets: null })
    const config = path.join(hub, 'capture.json')
    assert.deepEqual(sigmaRun(['assets', '--hub', hub, '--config', config]), {
      status: 1,
      stdout: '',
      stderr: `sigma assets: ${config} names no asset bucket (its \`assets\` is null)\n`,
    })
  })

  it('prints its usage and exits 2 on a bad call', () => {
    assert.deepEqual(sigmaRun(['assets', '--hub', '/hub']), { status: 2, stdout: '', stderr: 'usage: sigma assets --hub <dir> --config <capture config>\n' })
  })
})

const RED = [200, 30, 30, 255]
const WHITE = [255, 255, 255, 255]

/** A capture folder with one iOS story: a red box drawn at (4..13, 6..15) pixels, measured one pixel to the left at scale 1. */
const alignCapture = () => {
  const dir = temp('sigma-align-')
  const png = testPng(30, 30, (x, y) => (x >= 4 && x <= 13 && y >= 6 && y <= 15 ? RED : WHITE))
  mkdirSync(path.join(dir, 'images'))
  mkdirSync(path.join(dir, 'trees', 'ios'), { recursive: true })
  writeFileSync(path.join(dir, 'images', 'aaa.png'), png)
  const node = (testID, style, box, children = []) => ({ type: 'View', testID, className: null, style, text: null, owners: [], box, children })
  writeFileSync(
    path.join(dir, 'trees', 'ios', 'atoms-box--red.json'),
    JSON.stringify({
      storyId: 'atoms-box--red',
      platform: 'ios',
      window: { width: 30, height: 30, scale: 1, fontScale: 1 },
      root: node('sigma-root', {}, { x: 0, y: 0, width: 30, height: 30 }, [node('red', { backgroundColor: '#c81e1e' }, { x: 3, y: 6, width: 10, height: 10 })]),
    }),
  )
  const entry = (id, platform) => ({
    id,
    title: 'Atoms/Box',
    name: 'Red',
    level: 'atoms',
    platform,
    status: 'captured',
    durationMs: 1,
    image: { hash: 'aaa', width: 30, height: 30 },
    tree: `trees/${platform}/${id}.json`,
    failure: null,
    clip: null,
    quarantine: null,
  })
  writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ version: 1, commit: 'c', treeHash: 't', dirty: false, platforms: {}, stories: [entry('atoms-box--red', 'ios'), entry('atoms-box--red', 'android')] }),
  )
  return dir
}

describe('sigma align', () => {
  it("prints each matching story's located elements, the ones off by more than 2 pixels, and the worst offset", () => {
    assert.deepEqual(sigmaRun(['align', alignCapture(), 'ios', '^atoms-']), {
      status: 0,
      stdout: [
        'ios atoms-box--red: 1 elements located, max offset 1px (30x30px, scale 1)',
        'worst offset over all: 1px',
        '',
      ].join('\n'),
      stderr: '',
    })
  })

  it('prints only the worst offset when no story matches', () => {
    assert.deepEqual(sigmaRun(['align', alignCapture(), 'ios', '^molecules-']), { status: 0, stdout: 'worst offset over all: 0px\n', stderr: '' })
  })

  it('prints its usage and exits 2 on a bad platform', () => {
    assert.deepEqual(sigmaRun(['align', alignCapture(), 'web', '.']), { status: 2, stdout: '', stderr: 'usage: sigma align <capture> <ios|android> <story id regex>\n' })
  })
})
