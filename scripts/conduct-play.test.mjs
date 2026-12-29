// grimoire · scripts/conduct.mjs, played: whole projects at random, from a fixed seed. The other two files
// check what it does with a case; this one checks what must hold whatever happens: a run is never stuck,
// nothing starts before what it needs, and it never ends with a piece left.
//   Run:  node scripts/conduct-play.test.mjs
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commands, modelsOf, next } from './conduct.mjs'
import { CONFIG, HEAVY, REPORT, eq, finish, shop } from './conduct-support.mjs'

console.log('whatever happens to an issue in parts')
{
  // projects played at random, from a fixed seed: pieces are built, fail, are split, split again, added, left out
  let seed = 20261229
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 12) % n }, pick = (l) => l[rnd(l.length)]
  const wrong = [], models = modelsOf(undefined)
  process.env.GRIMOIRE_HEAVY_DIR = HEAVY
  let steps = 0, splits = 0, firsts = 0
  for (let round = 0; round < 24; round++) {
    const first = Array.from({ length: 4 }, (_, i) => ({ id: `T${i}`, title: `piece ${i}`, repo: 'api', files: [`t${i}.ts`], blockedBy: i && rnd(3) ? [`T${rnd(i)}`] : [] }))
    const q = shop(first); q.init('--mode', 'factory')
    const at = { root: q.root, config: CONFIG, models, runs: join(q.root, '.grimoire/runs') }
    process.env.GRIMOIRE_GH = join(q.root, 'gh')
    const put = (name, v) => { const f = join(q.root, name); writeFileSync(f, JSON.stringify(v)); return f }
    let num = 0
    for (let step = 0; step < 160; step++, steps++) {
      const s = q.state(), n = next(s, models), all = Object.values(s.tasks), over = (t) => t.state === 'landed' || t.state === 'dropped'
      const built = (a, b) => { const seen = new Set(), todo = [...a.blockedBy]; while (todo.length) { const id = todo.pop(); if (id === b.id) return true; if (!seen.has(id)) { seen.add(id); todo.push(...s.tasks[id].blockedBy) } } return false }
      const say = (what) => wrong.push(`round ${round}, step ${step}: ${what}`)
      if (n.finished) { if (!all.every(over)) say('finished with work left'); break }
      if (n.stuck) { say(`stuck: ${all.map((t) => `${t.id}:${t.state}[${t.blockedBy}]`).join(' ')}`); break }
      if (step === 159) say('it never ends')
      for (const x of n.start) {
        const t = s.tasks[x.task]
        if (t.final && all.some((o) => !o.final && !over(o))) say(`${t.id} starts with work left`)
        const early = t.final || t.issue ? null : t.blockedBy.map((b) => s.tasks[b].issue ?? b).flatMap((b) => all.filter((o) => (o.issue ?? o.id) === b)).find((o) => !over(o) && !built(o, t))
        if (early) say(`${t.id} starts before ${early.id}`)
      }
      if (!n.start.length) { say(`nothing to start: ${JSON.stringify([n.ask, n.waiting])}`); break }
      const x = pick(n.start), t = s.tasks[x.task], w = `w${++num}`
      const fail = (reason) => { commands.fail(at, [t.id], { reason, lost: true }); if (q.state().tasks[t.id].state === 'stopped') commands.retry(at, [t.id], { note: 'again' }) }
      commands.start(at, [t.id], { worker: w, via: 'agent' })
      if (!t.final && rnd(6) === 0) { fail('red'); continue }
      const parts = !t.final && num < 40 && rnd(3) === 0 ? Array.from({ length: rnd(4) }, (_, i) => ({ title: `part ${num}.${i}`, files: [`p${num}-${i}.ts`] })) : null
      if (parts?.length) splits++
      q.pr(num, t.id)
      const report = () => commands.report(at, [t.id], { file: put('r.json', { ...REPORT(t.id, num, { ...t, policy: 'strict' }), ...(parts ? { parts } : {}) }) })
      report()
      if (!t.final && rnd(5) === 0) { fail('not yet'); continue }
      q.merged(num, t.id); commands.land(at, [t.id], {})
      const now = q.state(), left = Object.values(now.tasks).filter((o) => !o.final && o.state === 'waiting')
      if (!t.final && num < 30 && rnd(4) === 0) commands.add(at, [], { tasks: put('a.json', [{ id: `A${num}`, title: `added ${num}`, repo: 'api', files: [`a${num}.ts`], blockedBy: [pick(Object.values(now.tasks).filter((o) => !o.final && o.state !== 'dropped')).id] }]) })
      else if (left.some((o) => o.issue) && rnd(4) === 0) { // a part turns out to need something first, itself built on the issue
        firsts++
        const o = pick(left.filter((y) => y.issue)), z = { id: `Z${num}`, title: `needed ${num}`, repo: 'api', files: [`z${num}.ts`], blockedBy: [o.issue] }
        if (now.tasks[o.issue]?.state === 'landed') commands.add(at, [], { tasks: put('a.json', [z, { id: o.id, title: o.title, repo: 'api', files: o.files, blockedBy: [...o.blockedBy, z.id] }]) })
      }
      else if (left.length && rnd(8) === 0) { const o = pick(left); if (!left.some((y) => y.blockedBy.includes(o.id))) commands.drop(at, [o.id], { reason: 'not now' }) }
    }
  }
  eq(wrong.slice(0, 3), [], `it is never stuck, never early and never cut short (${steps} steps, ${splits} splits, ${firsts} pieces put before a part)`)
}

finish()
