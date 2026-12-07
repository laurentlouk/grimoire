// A stand-in language server for tools/graph/tests/lsp.test.mjs. It answers a definition only from
// what it was started with, so each answer says the check started it as Claude Code starts a server:
//   - the target, `file:line` relative to its working directory: initializationOptions.target, or the
//     client's answer to workspace/configuration for the section `fake.answer` (its `target`);
//   - nothing when rootUri is not its working directory, or when initializationOptions.needEnv names a
//     variable whose value is not that directory;
//   - initializationOptions.busy: that many ContentModified errors first, as a server still loading;
//   - initializationOptions.crash: 'initialize' or 'definition' exits there.
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

let buf = Buffer.alloc(0), init = null, busy = 0, configured = null, asked = 0
const send = (m) => { const s = JSON.stringify({ jsonrpc: '2.0', ...m }); process.stdout.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`) }
const pending = new Map()

function target() {
  const o = init.initializationOptions || {}
  if (fileURLToPath(init.rootUri) !== process.cwd()) return null
  if (o.needEnv && process.env[o.needEnv] !== process.cwd()) return null
  return o.target || configured?.target || null
}

async function handle(msg) {
  if (msg.id != null && !msg.method) { pending.get(msg.id)?.(msg.result); pending.delete(msg.id); return }
  if (msg.method === 'initialize') {
    init = msg.params
    busy = init.initializationOptions?.busy || 0
    if (init.initializationOptions?.crash === 'initialize') process.exit(3)
    return send({ id: msg.id, result: { capabilities: { definitionProvider: true } } })
  }
  if (msg.method === 'initialized') {
    if (init.capabilities?.workspace?.configuration) {
      const id = `cfg-${++asked}`
      configured = new Promise((r) => pending.set(id, (res) => r(res?.[0] ?? null)))
      send({ id, method: 'workspace/configuration', params: { items: [{ section: 'fake.answer' }] } })
      configured = await configured
    }
    return
  }
  if (msg.method === 'textDocument/definition') {
    if (init.initializationOptions?.crash === 'definition') process.exit(4)
    if (busy > 0) { busy--; return send({ id: msg.id, error: { code: -32801, message: 'content modified' } }) }
    if (configured instanceof Promise) configured = await configured
    const t = target()
    if (!t) return send({ id: msg.id, result: [] })
    const [file, line] = t.split(':')
    return send({ id: msg.id, result: [{ uri: pathToFileURL(path.join(process.cwd(), file)).href, range: { start: { line: Number(line) - 1, character: 0 }, end: { line: Number(line) - 1, character: 1 } } }] })
  }
  if (msg.method === 'shutdown') return send({ id: msg.id, result: null })
  if (msg.method === 'exit') process.exit(0)
  if (msg.id != null) send({ id: msg.id, result: null })
}

process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d])
  for (;;) {
    const h = buf.indexOf('\r\n\r\n')
    if (h < 0) return
    const len = Number(/Content-Length:\s*(\d+)/i.exec(buf.subarray(0, h).toString())[1])
    if (buf.length < h + 4 + len) return
    const msg = JSON.parse(buf.subarray(h + 4, h + 4 + len).toString())
    buf = buf.subarray(h + 4 + len)
    handle(msg)
  }
})
