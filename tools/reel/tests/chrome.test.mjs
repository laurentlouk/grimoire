// grimoire · tests for reel's DevTools client (src/reel/chrome.ts) against a fake socket and a fake
// Chrome process: each call has a deadline, and a socket that closes or a Chrome that exits fails
// every call still waiting, at once and naming its method. No Chrome is needed.
//   Run:  node tools/reel/tests/chrome.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { reel, temp } from './support.mjs'

/** A socket and a process that answer nothing unless the test says so. */
function fakeChrome() {
  const sent = []
  const ws = { send: (s) => sent.push(JSON.parse(s)), close: () => {} }
  const proc = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, pid: undefined, kill: () => true })
  return { ws, proc, sent }
}

test('the DevTools client never waits forever: a deadline per call, and a closed socket or an exited Chrome fails every call waiting', async () => {
  const quick = fakeChrome()
  const b = new reel.Browser(quick.ws, quick.proc, temp('profile'), { timeoutMs: 50 })
  await assert.rejects(b.send('Page.navigate', { url: 'about:blank' }), { message: 'Page.navigate: Chrome gave no answer in 50 ms' })
  // an answer in time settles its call
  const version = b.send('Browser.getVersion')
  quick.ws.onmessage({ data: JSON.stringify({ id: quick.sent.at(-1).id, result: { product: 'Chrome/1' } }) })
  assert.deepEqual(await version, { product: 'Chrome/1' })

  // the socket closes: the calls and the event waiting fail at once, long before their deadline
  const closing = fakeChrome()
  const c = new reel.Browser(closing.ws, closing.proc, temp('profile'), { timeoutMs: 60000 })
  const evaluating = c.send('Runtime.evaluate', { expression: '1' })
  const loading = c.waitFor('Page.loadEventFired', 'session-1')
  closing.ws.onclose({ code: 1006 })
  await assert.rejects(evaluating, { message: 'Runtime.evaluate: Chrome closed its DevTools connection' })
  await assert.rejects(loading, { message: 'Page.loadEventFired: Chrome closed its DevTools connection' })
  await assert.rejects(c.send('Page.captureScreenshot'), { message: 'Page.captureScreenshot: Chrome closed its DevTools connection' })

  // Chrome exits: the same, naming how it ended
  const dying = fakeChrome()
  const d = new reel.Browser(dying.ws, dying.proc, temp('profile'), { timeoutMs: 60000 })
  const shot = d.send('Page.captureScreenshot')
  dying.proc.signalCode = 'SIGKILL'
  dying.proc.emit('exit', null, 'SIGKILL')
  await assert.rejects(shot, { message: 'Page.captureScreenshot: Chrome exited (SIGKILL)' })
})
