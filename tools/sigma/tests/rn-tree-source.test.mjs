// grimoire · tests for asking the app over the control server's websocket
//   Run:  node tools/sigma/tests/rn-tree-source.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { AssetImageError, createWsTreeSource } = sigma

const TREE = {
  storyId: 's--a',
  platform: 'android',
  window: { width: 412, height: 915, scale: 2.625, fontScale: 1 },
  root: {
    type: 'View',
    testID: 'sigma-root',
    className: null,
    style: {},
    text: null,
    owners: [],
    box: { x: 0, y: 0, width: 412, height: 800 },
    children: [],
  },
}

class FakeSocket {
  static last
  sent = []
  closed = false
  onopen = null
  onmessage = null
  onerror = null
  url
  constructor(url) {
    this.url = url
    FakeSocket.last = this
  }
  send(data) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  receive(message) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
}

const ISSUES = {
  network: ['GET https://api.example.com/x'],
  remoteImages: [],
  threw: null,
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('createWsTreeSource', () => {
  it('asks the app for the tree and resolves with the answer to its own request', async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'android',
      WebSocketImpl: FakeSocket,
      timeoutMs: 1000,
      newRequestId: () => 'req-1',
    })

    const pending = source.collect('s--a')
    const socket = FakeSocket.last
    assert.equal(socket.url, 'ws://localhost:7007')
    socket.onopen?.()
    await flush()
    assert.deepEqual(socket.sent.map((m) => JSON.parse(m)), [
      {
        type: 'sigma/collect',
        args: [{ requestId: 'req-1', storyId: 's--a', platform: 'android' }],
        from: 'sigma-runner',
      },
    ])

    // Another request's answer and unrelated channel traffic are ignored.
    socket.receive({
      type: 'sigma/tree',
      args: [
        {
          requestId: 'other',
          treeJson: JSON.stringify({ ...TREE, storyId: 'x' }),
          issues: ISSUES,
        },
      ],
    })
    socket.receive({ type: 'ping', args: [] })
    socket.receive({
      type: 'sigma/tree',
      args: [
        { requestId: 'req-1', treeJson: JSON.stringify(TREE), issues: ISSUES },
      ],
    })

    assert.deepEqual(await pending, { tree: TREE, issues: ISSUES })
    assert.equal(socket.closed, true)
  })

  it('resolves without a tree when the story threw', async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'android',
      WebSocketImpl: FakeSocket,
      timeoutMs: 1000,
      newRequestId: () => 'req-4',
    })
    const pending = source.collect('s--a')
    const socket = FakeSocket.last
    socket.onopen?.()
    const threw = { network: [], remoteImages: [], threw: 'boom' }
    socket.receive({
      type: 'sigma/tree',
      args: [{ requestId: 'req-4', treeJson: null, issues: threw }],
    })

    assert.deepEqual(await pending, { tree: null, issues: threw })
  })

  it('rejects with an AssetImageError when the app says an asset image did not load', async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'ios',
      WebSocketImpl: FakeSocket,
      timeoutMs: 1000,
      newRequestId: () => 'req-9',
    })
    const pending = source.collect('s--a')
    const socket = FakeSocket.last
    socket.onopen?.()
    socket.receive({
      type: 'sigma/tree',
      args: [
        {
          requestId: 'req-9',
          error:
            'asset image did not load: https://asset.example.com/levels/lvl-1.png (HTTP 403)',
        },
      ],
    })

    await assert.rejects(pending, (error) => { assert.deepEqual(error, new AssetImageError('https://asset.example.com/levels/lvl-1.png', 'HTTP 403')); return true })
  })

  it("rejects with the app's error", async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'android',
      WebSocketImpl: FakeSocket,
      timeoutMs: 1000,
      newRequestId: () => 'req-2',
    })
    const pending = source.collect('s--a')
    const socket = FakeSocket.last
    socket.onopen?.()
    socket.receive({
      type: 'sigma/tree',
      args: [{ requestId: 'req-2', error: 'no root fiber' }],
    })

    await assert.rejects(pending, { message: 'App could not collect the tree: no root fiber' })
    assert.equal(socket.closed, true)
  })

  it('times out when no app answers', async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'android',
      WebSocketImpl: FakeSocket,
      timeoutMs: 20,
      newRequestId: () => 'req-3',
    })
    const pending = source.collect('s--a')
    FakeSocket.last.onopen?.()

    await assert.rejects(pending, { message: "No tree for 's--a' within 20 ms: is the app open on Storybook?" })
    assert.equal(FakeSocket.last.closed, true)
  })

  it("asks only for the story's designCanvas parameters, and resolves with them", async () => {
    const source = createWsTreeSource({
      url: 'ws://localhost:7007',
      platform: 'ios',
      WebSocketImpl: FakeSocket,
      timeoutMs: 1000,
      newRequestId: () => 'req-5',
    })
    const pending = source.parameters('s--a')
    const socket = FakeSocket.last
    socket.onopen?.()
    await flush()
    assert.deepEqual(socket.sent.map((m) => JSON.parse(m)), [
      {
        type: 'sigma/collect',
        args: [
          {
            requestId: 'req-5',
            storyId: 's--a',
            platform: 'ios',
            paramsOnly: true,
          },
        ],
        from: 'sigma-runner',
      },
    ])
    socket.receive({
      type: 'sigma/tree',
      args: [
        {
          requestId: 'req-5',
          treeJson: null,
          issues: { network: [], remoteImages: [], threw: null },
          designCanvas: { skip: 'motion' },
        },
      ],
    })

    assert.deepEqual(await pending, { skip: 'motion' })
    assert.equal(socket.closed, true)
  })

  describe('motion', () => {
    const source = () =>
      createWsTreeSource({
        url: 'ws://localhost:7007',
        platform: 'android',
        WebSocketImpl: FakeSocket,
        timeoutMs: 20,
        newRequestId: () => 'req-6',
      })

    it("asks the app to turn the story's motion on, and resolves when it says it has", async () => {
      const pending = source().motion('s--a', true)
      const socket = FakeSocket.last
      socket.onopen?.()
      await flush()
      assert.deepEqual(socket.sent.map((m) => JSON.parse(m)), [
        {
          type: 'sigma/motion',
          args: [
            { requestId: 'req-6', storyId: 's--a', platform: 'android', on: true },
          ],
          from: 'sigma-runner',
        },
      ])
      socket.receive({
        type: 'sigma/motion-done',
        args: [{ requestId: 'other' }],
      })
      socket.receive({
        type: 'sigma/motion-done',
        args: [{ requestId: 'req-6' }],
      })

      assert.equal(await pending, undefined)
      assert.equal(socket.closed, true)
    })

    it("rejects with the app's error", async () => {
      const pending = source().motion('s--a', false)
      const socket = FakeSocket.last
      socket.onopen?.()
      socket.receive({
        type: 'sigma/motion-done',
        args: [{ requestId: 'req-6', error: 'wrong story on screen' }],
      })

      await assert.rejects(pending, { message: 'App could not switch motion off: wrong story on screen' })
    })

    it('times out when no app answers', async () => {
      const pending = source().motion('s--a', true)
      FakeSocket.last.onopen?.()

      await assert.rejects(pending, { message: "No answer to motion on for 's--a' within 20 ms: is the app open on Storybook?" })
      assert.equal(FakeSocket.last.closed, true)
    })
  })
})
