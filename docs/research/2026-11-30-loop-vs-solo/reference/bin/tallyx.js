#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseLedger } from '../src/ledger.js'
import { summarize, formatCents } from '../src/summary.js'
const usage = (m) => { process.stderr.write(`usage: tallyx summary <file> --month YYYY-MM [--json] (${m})\n`); process.exit(64) }
const a = process.argv.slice(2)
if (a[0] !== 'summary') usage('command')
let file, month, json = false
for (let i = 1; i < a.length; i++) {
  const x = a[i]
  if (x === '--json') json = true
  else if (x === '--month') { if (i + 1 >= a.length) usage('month'); month = a[++i] }
  else if (x.startsWith('--month=')) month = x.slice(8)
  else if (x.startsWith('-')) usage('flag')
  else if (file === undefined) file = x
  else usage('extra')
}
if (file === undefined || !month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) usage('args')
let text; try { text = readFileSync(file, 'utf8') } catch { process.stderr.write(`error: cannot read ${file}\n`); process.exit(66) }
if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
const { rows, errors } = parseLedger(text)
for (const e of errors) process.stderr.write(`line ${e.line}: ${e.message}\n`)
const s = summarize(rows, { month })
if (json) process.stdout.write(JSON.stringify({ ...s, errors }, null, 2) + '\n')
else {
  const items = [...s.categories.map((c) => [c.category, formatCents(c.totalCents)]), ['total', formatCents(s.totalCents)]]
  const W = Math.max(...items.map((x) => x[0].length)); const A = Math.max(...items.map((x) => x[1].length))
  process.stdout.write(items.map(([n, v]) => n.padEnd(W) + '  ' + v.padStart(A)).join('\n') + '\n')
}
process.exitCode = errors.length ? 2 : 0
