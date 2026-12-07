// grimoire · tests for the web app's dev server, as the web driver starts and stops it: a free port
// or the config's, ready once it answers, stopped with its children, refused in production.
//   Run:  node tools/sigma/tests/web-server.test.mjs
import { spawn } from 'node:child_process'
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

/**
 * Whether a process is alive: a zombie (exited, never collected: in a container whose first process
 * is node, nothing collects an orphan) is not. Its state is read from /proc on Linux.
 */
const alive = (pid) => {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  if (process.platform !== 'linux') return true
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    return !/^[ZX]/.test(stat.slice(stat.lastIndexOf(')') + 1).trim())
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

// Once the shell has exited and its group is empty, the group's id is free for the system to give
// again: stop() signals nothing then. process.kill is watched while it runs.
test('startDevServer\'s stop() sends no signal once the shell has exited and its group is empty', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-server-'))
  const go = path.join(dir, 'go'), pids = path.join(dir, 'pids')
  const command = `echo $$ > '${pids}'; node server.mjs & echo $! >> '${pids}'; until [ -e '${go}' ]; do sleep 0.05; done; kill $!; wait; exit 0`
  const server = await sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command }, log: () => undefined })
  assert.equal((await fetch(`${server.origin}/terms`)).status, 200)
  const [shell, served] = readFileSync(pids, 'utf8').trim().split('\n').map(Number)
  writeFileSync(go, '')
  // Gone, not only exited: the shell is node's own child, its exit seen once node collects it, and the
  // server is collected by the shell's `wait` (a zombie still keeps the group's id)
  const gone = (pid) => {
    try {
      process.kill(pid, 0)
      return false
    } catch {
      return true
    }
  }
  await waitFor(() => gone(shell) && gone(served)) // the shell stopped its server, then exited
  const sent = []
  const kill = process.kill
  process.kill = (pid, signal) => {
    if (pid < 0 && signal !== 0) sent.push(signal)
    return kill.call(process, pid, signal)
  }
  try {
    await server.stop()
  } finally {
    process.kill = kill
  }
  assert.deepEqual(sent, [], 'stop() signalled a group that no longer exists')
})

// A shell that puts its server in the background and exits before it answers: the start fails, and
// what the shell left running is stopped first.
test('startDevServer stops what a shell that exits before it answers left running', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-web-server-'))
  const pids = path.join(dir, 'pids')
  const command = `node -e "setInterval(() => {}, 1000)" & echo $! > '${pids}'; exit 3`
  let child = 0
  try {
    await assert.rejects(sigma.startDevServer({ appRoot: WEB_APP, server: { ...SERVER, command }, log: () => undefined }), { message: /^the dev server \(.*\) exited \(code 3\) before it answered/ })
    child = Number(readFileSync(pids, 'utf8').trim())
    await waitFor(() => !alive(child), 3000)
  } finally {
    if (child && alive(child)) process.kill(child, 'SIGKILL')
  }
})

// stop() waits until no member of the group still runs: a member that exited but is never collected
// (a zombie, in a container whose first process collects nothing) no longer keeps it waiting.
test('processRows reads /proc stat lines and ps lines, and hasLivingMember counts no zombie', () => {
  const proc = ['4242 (node (worker) a) S 1 4242 4242 0 -1 4194560', '4250 (sh) Z 4242 4242 4242 0 -1 4227084', '1 (init) S 0 1 1 0 -1 4194560'].join('\n')
  assert.deepEqual(sigma.processRows(proc, 'proc'), [{ pgid: 4242, state: 'S' }, { pgid: 4242, state: 'Z' }, { pgid: 1, state: 'S' }])
  assert.deepEqual(sigma.processRows(' 4242 Z+  \n4242 Ss\n    1 Ss\n\n', 'ps'), [{ pgid: 4242, state: 'Z+' }, { pgid: 4242, state: 'Ss' }, { pgid: 1, state: 'Ss' }])
  assert.equal(sigma.hasLivingMember([{ pgid: 4242, state: 'Z' }, { pgid: 4242, state: 'Z+' }, { pgid: 7, state: 'S' }], 4242), false, 'zombies only')
  assert.equal(sigma.hasLivingMember([{ pgid: 4242, state: 'Z' }, { pgid: 4242, state: 'R+' }], 4242), true, 'one running')
  assert.equal(sigma.hasLivingMember([], 4242), false, 'none')
})

test('processTable shows a living process group, and no longer once it is gone', async () => {
  const child = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
  const exited = new Promise((resolve) => child.once('exit', resolve))
  try {
    const table = await sigma.processTable()
    assert.ok(table !== null, 'the process table can be read here')
    assert.equal(sigma.hasLivingMember(table, child.pid), true)
  } finally {
    child.kill('SIGKILL')
  }
  await exited
  assert.equal(sigma.hasLivingMember(await sigma.processTable(), child.pid), false)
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
