// grimoire · tests for the web app's dev server, as the web driver starts and stops it: a free port
// or the config's, ready once it answers, stopped with its children, refused in production.
//   Run:  node tools/sigma/tests/web-server.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import path from 'node:path'
import { FIXTURES, sigma } from './support.mjs'

const WEB_APP = path.join(FIXTURES, 'web-app')
const SERVER = { command: 'node server.mjs', port: null, env: {}, readyPath: '/terms', readyTimeoutMs: 20000 }

const isListening = (port) =>
  new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(true))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)))
  })

test('startDevServer starts the app on a free port, waits until it answers, and stops it', async () => {
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: SERVER, log: () => undefined })
  const port = Number(new URL(server.origin).port)
  assert.equal(server.origin, `http://localhost:${port}`)
  assert.equal((await fetch(`${server.origin}/terms`)).status, 200)
  await server.stop()
  assert.equal(await isListening(port), false)
})

test('startDevServer puts the port in the command and in PORT', async () => {
  const port = await sigma.freePort()
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command: 'PORT={port} node server.mjs', port, env: { PORT: '1' } }, log: () => undefined })
  try {
    assert.equal(server.origin, `http://localhost:${port}`)
    assert.equal((await fetch(`${server.origin}/en/about`)).status, 200)
  } finally {
    await server.stop()
  }
})

test('startDevServer names the output of a server that exits before it answers', async () => {
  await assert.rejects(sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command: 'echo no such script >&2; exit 3' }, log: () => undefined }), {
    message: /^the dev server \(echo no such script >&2; exit 3\) exited \(code 3\) before it answered: no such script$/,
  })
})

test('startDevServer refuses a port already taken, and a production NODE_ENV', async () => {
  const taken = createServer()
  await new Promise((resolve) => taken.listen(0, '127.0.0.1', resolve))
  const { port } = taken.address()
  try {
    await assert.rejects(sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, port }, log: () => undefined }), { message: `port ${port} is already in use: stop what listens there, or set server.port to null for a free one` })
  } finally {
    taken.close()
  }
  await assert.rejects(sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, env: { NODE_ENV: 'production' } }, log: () => undefined }), {
    message: 'NODE_ENV is production: a production build minifies component names, so Sigma captures the development server only',
  })
})
