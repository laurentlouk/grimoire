// grimoire · tests for the web app's dev server, as the web driver starts and stops it: a free port
// or the config's, ready once it answers, stopped with its children, refused in production.
//   Run:  node tools/sigma/tests/web-server.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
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

/** Whether a process is alive. */
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const waitFor = async (check, ms = 10000) => {
  const until = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

test('startDevServer starts the app on a free port, waits until it answers, and stops it', async () => {
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: SERVER, log: () => undefined })
  const port = Number(new URL(server.origin).port)
  assert.equal(server.origin, `http://localhost:${port}`)
  assert.equal((await fetch(`${server.origin}/terms`)).status, 200)
  await server.stop()
  assert.equal(await isListening(port), false)
})

// The shell stays the group's leader when it cannot exec the command (`npm run dev`, or here a
// command then `:`). It dies at the SIGTERM at once, while the server it started is still closing:
// stop() resolves only once the whole group is gone, so the port is free when it does.
test('startDevServer stops the whole process group: a server behind a shell, slow to close, no longer listens once stop resolves', async () => {
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command: 'node server.mjs; :', env: { FIXTURE_CLOSE_MS: '400' } }, log: () => undefined })
  const port = Number(new URL(server.origin).port)
  assert.equal((await fetch(`${server.origin}/terms`)).status, 200)
  await server.stop()
  assert.equal(await isListening(port), false, 'the server the shell started still listens after stop()')
})

// The shell exits only once the test says so, after the server answered: a shell that exits on a timer
// can beat the first poll that sees the server, and the start then fails as "exited before it answered".
test('startDevServer stops what the shell left behind, even once the shell itself has exited', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-server-'))
  const go = path.join(dir, 'go'), shellPid = path.join(dir, 'shell')
  const command = `echo $$ > '${shellPid}'; node server.mjs & until [ -e '${go}' ]; do sleep 0.05; done; exit 0`
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command }, log: () => undefined })
  const port = Number(new URL(server.origin).port)
  assert.equal((await fetch(`${server.origin}/terms`)).status, 200)
  const shell = Number(readFileSync(shellPid, 'utf8').trim())
  writeFileSync(go, '')
  await waitFor(() => !alive(shell)) // the shell has exited; the server it started still runs
  assert.equal(await isListening(port), true, 'the server outlives its shell')
  await server.stop()
  assert.equal(await isListening(port), false, 'stop() leaves no server listening once its shell has exited')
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

test('startDevServer stops a server that is still starting when its signal aborts, children included, and rejects', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-server-'))
  const pids = path.join(dir, 'pids')
  // A shell that starts a child (a CSS watcher, say) and never answers its ready path.
  const command = `node -e "setInterval(() => {}, 1000)" & echo $! > ${pids}; node -e "setInterval(() => {}, 1000)"`
  const controller = new AbortController()
  const starting = sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command }, log: () => undefined, signal: controller.signal })
  await waitFor(() => existsSync(pids) && readFileSync(pids, 'utf8').trim() !== '')
  const child = Number(readFileSync(pids, 'utf8').trim())
  assert.equal(alive(child), true)
  controller.abort()
  await assert.rejects(starting, { message: `the dev server (${command}) was stopped while it started` })
  await waitFor(() => !alive(child))
})

test('startDevServer refuses to start when its signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(sigma.startDevServer({ appRoot: WEB_APP, server: SERVER, log: () => undefined, signal: controller.signal }), { message: 'the dev server (node server.mjs) was stopped before it started' })
})
