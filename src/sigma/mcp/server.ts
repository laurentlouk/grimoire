#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  sigma · MCP server (stdio, newline-delimited JSON-RPC 2.0, no SDK)
// ════════════════════════════════════════════════════════════════════════════
//
//  Declared in the plugin's .mcp.json as server `sigma`, beside the graph's, so its tools reach
//  agents as mcp__plugin_grimoire_sigma__*. The hub it serves is $GRIMOIRE_PROJECT_DIR, else
//  $CLAUDE_PROJECT_DIR, else the cwd. Tools: mcp/tools.ts. Spec: docs/specs/2026-12-04-sigma-design.md, D11.

import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { callTool, TOOLS, type ToolSpec } from './tools.ts'

const SERVER_VERSION = '0.1.0'

const hubDir = (): string => process.env['GRIMOIRE_PROJECT_DIR'] || process.env['CLAUDE_PROJECT_DIR'] || process.cwd()

/** Audit log (.harness/mcp-policy.json: auditLog): one JSON line per tool call, which tool and how it ended, never its arguments. Never fails a call. */
function audit(tool: string, ok: boolean, ms: number): void {
  try {
    const dir = path.join(hubDir(), '.grimoire', 'sigma')
    mkdirSync(dir, { recursive: true })
    appendFileSync(path.join(dir, 'calls.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), tool, ok, ms })}\n`)
  } catch {
    // An unwritable hub only loses the log line.
  }
}

const send = (message: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
}

const inputSchema = (tool: ToolSpec): Record<string, unknown> => ({ type: 'object', properties: tool.params, ...(tool.required ? { required: tool.required } : {}), additionalProperties: false })

type Request = { id?: string | number | null; method?: string; params?: Record<string, unknown> }

function handle(message: Request): void {
  const { id, method } = message
  const params = message.params ?? {}
  switch (method) {
    case 'initialize':
      return send({
        id,
        result: {
          protocolVersion: typeof params['protocolVersion'] === 'string' ? params['protocolVersion'] : '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'grimoire-sigma', version: SERVER_VERSION },
          instructions:
            'Sigma, the design board built from the code. A reference copied from the board (sigma://<app>/<platform>/<state>#<element path>) resolves with sigma_resolve to the component and its file:line: read the code there, then edit it. After an edit, sigma_states says which captured states the change reaches (what `sigma recapture` captures again).',
        },
      })
    case 'ping':
      return send({ id, result: {} })
    case 'tools/list':
      return send({ id, result: { tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: inputSchema(tool) })) } })
    case 'tools/call': {
      const name = typeof params['name'] === 'string' ? params['name'] : ''
      const args = typeof params['arguments'] === 'object' && params['arguments'] !== null ? (params['arguments'] as Record<string, unknown>) : {}
      const started = Date.now()
      try {
        const answer = callTool(hubDir(), name, args)
        const content: Record<string, unknown>[] = [{ type: 'text', text: answer.text }]
        if (answer.image) content.push({ type: 'image', data: answer.image.data, mimeType: answer.image.mimeType })
        audit(name, true, Date.now() - started)
        return send({ id, result: { content } })
      } catch (error) {
        audit(name, false, Date.now() - started)
        return send({ id, result: { content: [{ type: 'text', text: `sigma error: ${error instanceof Error ? error.message : String(error)}` }], isError: true } })
      }
    }
    default:
      if (id !== undefined && id !== null) send({ id, error: { code: -32601, message: `method not found: ${String(method)}` } })
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === '') return
  let message: Request
  try {
    message = JSON.parse(line) as Request
  } catch {
    send({ id: null, error: { code: -32700, message: 'parse error' } })
    return
  }
  try {
    handle(message)
  } catch (error) {
    process.stderr.write(`[sigma] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  }
})
