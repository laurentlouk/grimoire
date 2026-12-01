// Cost of a loop run (by dispatch kind / tier) and of the baseline's subagents, in effective tokens.
//   GRIMOIRE=<grimoire checkout> SESSION_DIR=<~/.claude/projects/<slug>/<session>> node measure.mjs loop <runId>
//   … node measure.mjs agents <agentId>...      (GRIMOIRE defaults to the checkout this kit sits in)
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
const W = process.env.GRIMOIRE || new URL('../../..', import.meta.url).pathname.replace(/\/$/, '')
const { runBill } = await import(`${W}/scripts/economy/runs.mjs`)
const { readAgent } = await import(`${W}/scripts/economy/transcript.mjs`)
const { price, tierOf } = await import(`${W}/scripts/economy/pricing.mjs`)
const SESSION_DIR = process.env.SESSION_DIR || ''
const [cmd, ...rest] = process.argv.slice(2)
const kindOf = (label) => String(label || '?').split(/[:\s]/)[0]
const fmt = (n) => Math.round(n).toLocaleString('en-US')
if (cmd === 'loop') {
  const bill = runBill(rest[0], { roots: [W] })
  const by = (key) => { const m = new Map(); for (const d of bill.dispatches) { const k = key(d); const v = m.get(k) || { n: 0, eff: 0, out: 0 }; v.n++; v.eff += d.effective; v.out += d.usage?.output || 0; m.set(k, v) } return [...m].sort((a, b) => b[1].eff - a[1].eff) }
  console.log(`workflows ${bill.workflows.join(', ')} · dispatches ${bill.dispatches.length} · effective ${fmt(bill.total.effective)} · output ${fmt(bill.total.usage.output || 0)}`)
  console.log('by kind:'); for (const [k, v] of by((d) => kindOf(d.label))) console.log(`  ${k.padEnd(22)} n=${String(v.n).padStart(3)}  eff=${fmt(v.eff).padStart(12)}  out=${fmt(v.out).padStart(9)}`)
  console.log('by tier:'); for (const [k, v] of by((d) => d.tier)) console.log(`  ${k.padEnd(22)} n=${String(v.n).padStart(3)}  eff=${fmt(v.eff).padStart(12)}`)
  if (rest[1] === '--all') for (const d of bill.dispatches) console.log(`  · ${String(d.label).slice(0, 60).padEnd(60)} ${d.tier.padEnd(7)} ${fmt(d.effective).padStart(11)}`)
} else if (cmd === 'agents') {
  const dir = join(SESSION_DIR, 'subagents')
  let total = 0
  for (const id of rest) {
    const f = readdirSync(dir).find((x) => x.startsWith(`agent-${id}`) && x.endsWith('.jsonl'))
    if (!f) { console.log(`${id}: no transcript`); continue }
    const a = readAgent(join(dir, f), { usageOnly: true })
    const p = price(a.usage, a.model)
    total += p.effective
    console.log(`${id} ${tierOf(a.model)} calls=${a.calls} eff=${fmt(p.effective)} out=${fmt(a.usage.output || 0)} first=${a.firstAt}`)
  }
  console.log(`total eff=${fmt(total)}`)
}
