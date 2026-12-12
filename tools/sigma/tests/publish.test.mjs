// grimoire · tests for publishing an app's canvas (spec 2026-12-11 D4): `sigma publish` plans the
// Design System and the screens canvas, the files to send in calls of at most 255 paths, the index
// last, only what changed since the publish `published.json` records; `sigma publish --record`
// records a publish. The session sends with the Claude Design tools: no network here.
//   Run:  node tools/sigma/tests/publish.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, hubOver } from './gate-support.mjs'

const cli = (...args) => {
  const result = spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const write = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

const CANVAS = { v: 3, title: 'mobile screens', launch: { view: 'canvas' }, pages: [], boards: { 'home.dc.html': { x: 0, y: 0, w: 390, h: 844 } }, order: ['home.dc.html'], notes: {}, designSystems: [{ title: 'mobile components', namespace: 'mobile', artifact: null, version: null, copiedAt: '2026-12-11T10:00:00.000Z' }] }

/** A hub whose app's design folder holds a small system and a canvas of one screen, as `sigma init` writes them. */
function publishHub() {
  const { hub, dir } = hubOver(appRepo())
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  write(path.join(design, 'sigma.json'), `${JSON.stringify({ version: 1, app: 'mobile', platform: 'ios', commit: 'c0ffee', at: '2026-12-11T10:00:00.000Z', system: 'system/project', screens: 'screens/project', pages: [], states: [], uncaptured: [] })}\n`)
  write(path.join(design, 'system/project/design-system.json'), `${JSON.stringify({ v: 3, layout: 'files', title: 'mobile components', namespace: 'Mobile', editing: 'code' })}\n`)
  write(path.join(design, 'system/project/README.md'), '# mobile components\n')
  write(path.join(design, 'system/project/tokens.json'), '{}\n')
  write(path.join(design, 'system/project/assets/cdn/a.webp'), 'a picture')
  write(path.join(design, 'screens/project/canvas.json'), `${JSON.stringify(CANVAS)}\n`)
  write(path.join(design, 'screens/project/home.dc.html'), '<!doctype html>\n')
  write(path.join(design, 'screens/project/ds/mobile/tokens.json'), '{}\n')
  const file = (relative) => path.join(design, relative)
  return { hub, dir, design, file, staged: path.join(dir, 'publish', 'screens', 'canvas.json') }
}

const entry = (file, as) => ({ as, path: file(as.replace(/^project\//, '')), sha256: sha(file(as.replace(/^project\//, ''))) })

test('sigma publish plans each document: every file the first time, in calls, the index last', { skip: NEEDS_DEPS }, () => {
  const { hub, file, staged } = publishHub()
  const system = (as) => entry((relative) => file(`system/project/${relative}`), as)
  const screens = (as) => entry((relative) => file(`screens/project/${relative}`), as)
  const [status, stdout, stderr] = cli('publish', '--hub', hub, '--json')
  assert.deepEqual([status, stderr], [0, ''])
  assert.deepEqual(JSON.parse(stdout), [
    {
      name: 'mobile',
      docs: [
        { doc: 'system', type: 'Design System', title: 'mobile components', slug: null, url: null, version: null, batches: [[system('project/README.md'), system('project/assets/cdn/a.webp'), system('project/tokens.json'), system('project/design-system.json')]], remove: [], unchanged: 0 },
        { doc: 'screens', type: 'Design', title: 'mobile screens', slug: null, url: null, version: null, batches: [[screens('project/ds/mobile/tokens.json'), screens('project/home.dc.html'), { as: 'project/canvas.json', path: staged, sha256: sha(staged) }]], remove: [], unchanged: 0 },
      ],
    },
  ])
  assert.deepEqual(cli('publish', '--hub', hub), [
    0,
    'mobile system (Design System "mobile components"): to create: 4 files in 1 call, the index last\nmobile screens (Design "mobile screens"): to create: 3 files in 1 call, the index last\n',
    '',
  ])
})

test('a dot file is no part of a document: the Finder’s .DS_Store in the design folder is never sent', { skip: NEEDS_DEPS }, () => {
  const { hub, file } = publishHub()
  const plan = cli('publish', '--hub', hub, '--json')
  for (const at of ['.DS_Store', 'system/.DS_Store', 'system/project/.DS_Store', 'system/project/assets/.DS_Store', 'screens/project/.DS_Store']) write(file(at), 'finder')
  assert.deepEqual(cli('publish', '--hub', hub, '--json'), plan)
})

test('a component no captured story draws is left out of the Design System sent: its card would hold no drawing', { skip: NEEDS_DEPS }, () => {
  const { hub, design, file } = publishHub()
  const record = JSON.parse(readFileSync(file('sigma.json'), 'utf8'))
  const states = [{ id: 'pill--on', kind: 'component', component: 'Pill', variant: 'On', source: 'components/pill.tsx:1', treeHash: 'a' }]
  write(file('sigma.json'), `${JSON.stringify({ ...record, states })}\n`)
  for (const name of ['Pill', 'Glow']) {
    write(path.join(design, 'system/project/components', name, 'README.md'), `# ${name}\n`)
    write(path.join(design, 'system/project/components', name, 'preview.html'), '<!doctype html>\n')
  }
  // The cover is the system's face, no component: it is always sent.
  write(path.join(design, 'system/project/components/Cover/preview.html'), '<!-- @dsCard height=288 -->\n')
  const [systemDoc] = JSON.parse(cli('publish', '--hub', hub, '--json')[1])[0].docs
  assert.deepEqual(systemDoc.batches.flat().map((sent) => sent.as), ['project/README.md', 'project/assets/cdn/a.webp', 'project/components/Cover/preview.html', 'project/components/Pill/README.md', 'project/components/Pill/preview.html', 'project/tokens.json', 'project/design-system.json'])
  assert.equal(systemDoc.undrawn, 1)
  assert.equal(cli('publish', '--hub', hub)[1].split('\n')[0], 'mobile system (Design System "mobile components"): to create: 7 files in 1 call, the index last; 1 component with no captured story left out')

  // One sent before is listed to remove.
  const files = { 'project/components/Glow/README.md': 'a', 'project/components/Glow/preview.html': 'b' }
  write(file('published.json'), `${JSON.stringify({ version: 1, system: { slug: 'sys-1', url: 'https://claude.ai/artifact/SYS1', version: 'v1', at: '2026-12-11T10:00:00.000Z', files } })}\n`)
  assert.deepEqual(JSON.parse(cli('publish', '--hub', hub, '--json')[1])[0].docs[0].remove, Object.keys(files))
})

test('sigma publish --record keeps what was sent; the next plan lists only what changed, and the canvas names the published system', { skip: NEEDS_DEPS }, () => {
  const { hub, design, file, staged } = publishHub()
  const plan = path.join(hub, 'plan.json')
  writeFileSync(plan, cli('publish', '--hub', hub, '--json')[1])
  assert.deepEqual(cli('publish', '--hub', hub, '--app', 'mobile', '--record', '--doc', 'system', '--slug', 'sys-1', '--url', 'https://claude.ai/artifact/SYS1', '--version', 'v1', '--plan', plan), [0, 'mobile system: recorded https://claude.ai/artifact/SYS1 at version v1, 4 files\n', ''])
  const published = JSON.parse(readFileSync(path.join(design, 'published.json'), 'utf8'))
  assert.match(published.system.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  assert.deepEqual(published, {
    version: 1,
    system: {
      slug: 'sys-1',
      url: 'https://claude.ai/artifact/SYS1',
      version: 'v1',
      at: published.system.at,
      files: Object.fromEntries(['README.md', 'assets/cdn/a.webp', 'design-system.json', 'tokens.json'].map((relative) => [`project/${relative}`, sha(file(`system/project/${relative}`))])),
    },
  })

  // The system changed one file and lost one; the canvas installs the system as published.
  write(file('system/project/README.md'), '# mobile components, drawn\n')
  rmSync(file('system/project/assets/cdn/a.webp'))
  const [, stdout] = cli('publish', '--hub', hub, '--json')
  const [systemDoc, screensDoc] = JSON.parse(stdout)[0].docs
  assert.deepEqual(systemDoc, {
    doc: 'system',
    type: 'Design System',
    title: 'mobile components',
    slug: 'sys-1',
    url: 'https://claude.ai/artifact/SYS1',
    version: 'v1',
    batches: [[entry((relative) => file(`system/project/${relative}`), 'project/README.md')]],
    remove: ['project/assets/cdn/a.webp'],
    unchanged: 2,
  })
  assert.deepEqual(JSON.parse(readFileSync(staged, 'utf8')), { ...CANVAS, designSystems: [{ ...CANVAS.designSystems[0], artifact: 'https://claude.ai/artifact/SYS1', version: 'v1' }] })
  assert.deepEqual(screensDoc.batches.at(-1).at(-1), { as: 'project/canvas.json', path: staged, sha256: sha(staged) })
  assert.equal(readFileSync(file('screens/project/canvas.json'), 'utf8'), `${JSON.stringify(CANVAS)}\n`)
  assert.equal(cli('publish', '--hub', hub)[1].split('\n')[0], 'mobile system (Design System "mobile components") at https://claude.ai/artifact/SYS1: 1 file changed in 1 call, 1 removed, 2 unchanged')

  // Recorded again: nothing left to send for the system.
  writeFileSync(plan, stdout)
  assert.equal(cli('publish', '--hub', hub, '--app', 'mobile', '--record', '--doc', 'system', '--slug', 'sys-1', '--url', 'https://claude.ai/artifact/SYS1', '--version', 'v2', '--plan', plan)[0], 0)
  assert.equal(cli('publish', '--hub', hub)[1].split('\n')[0], 'mobile system (Design System "mobile components") at https://claude.ai/artifact/SYS1: current')
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(design, 'published.json'), 'utf8')).system.files), ['project/README.md', 'project/design-system.json', 'project/tokens.json'])
})

test('sigma publish --record with no plan adopts a document that exists: everything is still to send to it', { skip: NEEDS_DEPS }, () => {
  const { hub } = publishHub()
  assert.deepEqual(cli('publish', '--hub', hub, '--app', 'mobile', '--record', '--doc', 'screens', '--slug', 'scr-1', '--url', 'https://claude.ai/artifact/SCR1', '--version', 'v9'), [0, 'mobile screens: recorded https://claude.ai/artifact/SCR1 at version v9, 0 files\n', ''])
  assert.equal(cli('publish', '--hub', hub)[1].split('\n')[1], 'mobile screens (Design "mobile screens") at https://claude.ai/artifact/SCR1: 3 files changed in 1 call')
})

test('sigma publish splits a document into calls of at most 255 paths and 15 MiB, and refuses one past its cap', { skip: NEEDS_DEPS }, () => {
  const files = Array.from({ length: 600 }, (_, at) => ({ as: `project/f${String(at).padStart(3, '0')}.txt`, path: `/x/f${at}`, sha256: `${at}`, bytes: 10 }))
  const index = { as: 'project/canvas.json', path: '/x/canvas.json', sha256: 'i', bytes: 10 }
  const batches = sigma.publishBatches(files, index)
  assert.deepEqual(batches.map((batch) => batch.length), [255, 255, 91])
  assert.deepEqual(batches.at(-1).at(-1), { as: 'project/canvas.json', path: '/x/canvas.json', sha256: 'i' })
  const big = [{ as: 'project/a.ttf', path: '/x/a', sha256: 'a', bytes: 9 * 1024 * 1024 }, { as: 'project/b.ttf', path: '/x/b', sha256: 'b', bytes: 9 * 1024 * 1024 }]
  assert.deepEqual(sigma.publishBatches(big, index).map((batch) => batch.map((file) => file.as)), [['project/a.ttf'], ['project/b.ttf', 'project/canvas.json']])

  const { hub, file } = publishHub()
  for (let at = 0; at < 512; at += 1) write(file(`screens/project/b${at}.dc.html`), '<!doctype html>\n')
  const [, stdout] = cli('publish', '--hub', hub, '--json')
  assert.deepEqual(JSON.parse(stdout)[0].docs[1].refused, 'its 515 files are past the 512 a Design canvas holds')
  assert.deepEqual(JSON.parse(stdout)[0].docs[1].batches, [])
  assert.deepEqual(cli('publish', '--hub', hub, '--record', '--doc', 'nope', '--app', 'mobile', '--slug', 'a', '--url', 'b', '--version', 'c')[0], 2)
  assert.equal(existsSync(path.join(hub, 'sigma', 'design', 'mobile', 'published.json')), false)
})

test('a canvas rewrite and sigma init carry published.json through', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(sigma.withPublished('/nowhere', [{ path: 'sigma.json', bytes: Buffer.from('{}') }]), [{ path: 'sigma.json', bytes: Buffer.from('{}') }])
  const { design } = publishHub()
  write(path.join(design, 'published.json'), '{"version":1}\n')
  assert.deepEqual(sigma.withPublished(design, [{ path: 'sigma.json', bytes: Buffer.from('{}') }]), [{ path: 'sigma.json', bytes: Buffer.from('{}') }, { path: 'published.json', bytes: Buffer.from('{"version":1}\n') }])
})
