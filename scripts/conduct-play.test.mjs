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
  // projects played at random, from a fixed seed: pieces are built, fail, are lost, split, split again another
  // way, added, put before one another, put aside, planned another way and left out; in one repository or two
  let seed = 20261229
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 12) % n }, pick = (l) => l[rnd(l.length)]
  const wrong = [], models = modelsOf(undefined), did = {}
  const count = (k) => { did[k] = (did[k] ?? 0) + 1 }
  process.env.GRIMOIRE_HEAVY_DIR = HEAVY
  const ROUNDS = 26, STEPS = 200
  for (let round = 0; round < ROUNDS && !wrong.length; round++) {
    const mode = pick(['factory', 'factory', 'checkpoint']), repo = () => (rnd(3) ? 'api' : 'web')
    const first = Array.from({ length: 4 }, (_, i) => { const r = repo(); return { id: `T${i}`, title: `piece ${i}`, repo: r, files: [`t${i}.ts`], blockedBy: i && rnd(3) ? [`T${rnd(i)}`] : [] } })
    const q = shop(first); q.init('--mode', mode)
    const at = { root: q.root, config: CONFIG, models, runs: join(q.root, '.grimoire/runs') }
    process.env.GRIMOIRE_GH = join(q.root, 'gh')
    const put = (name, v) => { const f = join(q.root, name); writeFileSync(f, JSON.stringify(v)); return f }
    const add = (list) => commands.add(at, [], { tasks: put('a.json', list) })
    // what the run was told, kept apart from what it kept
    const told = new Map(), rows = new Map(), before = new Map() // rows: part → those left when it came; `<issue> / <title of a part>` → 1 · piece → what was put before it
    let num = 0
    for (let step = 0; ; step++) {
      const s = q.state(), n = next(s, models), all = Object.values(s.tasks), over = (t) => t.state === 'landed' || t.state === 'dropped'
      const say = (what) => wrong.push(`round ${round}, step ${step}: ${what}`)
      const rests = (a, b) => { const seen = new Set(), todo = [...a.blockedBy]; while (todo.length) { const id = todo.pop(); if (id === b.id) return true; if (!seen.has(id)) { seen.add(id); todo.push(...s.tasks[id].blockedBy) } } return false }
      for (const key of told.keys()) if (!all.some((t) => `${t.issue} / ${t.title}` === key)) say(`a part is gone: ${key}`)
      const twice = all.filter((t) => t.issue && t.state !== 'dropped').map((t) => `${t.issue} / ${t.title.toLowerCase()}`).find((x, i, l) => l.indexOf(x) !== i)
      if (twice) say(`a part is there twice: ${twice}`)
      for (const [id, row] of rows) for (const z of row) if (n.start.some((x) => x.task === id) && !over(s.tasks[z])) say(`${id} starts before ${z}, which was in the row before it`)
      if (n.finished) { if (!all.every((t) => over(t) || t.state === 'reported')) say('finished with work left'); break }
      if (n.stuck) say(`stuck: ${all.map((t) => `${t.id}:${t.state}[${t.blockedBy}]`).join(' ')}`)
      if (step > STEPS) say('it never ends')
      for (const x of n.start) {
        const t = s.tasks[x.task]
        if (t.final && all.some((o) => !o.final && !over(o) && o.repo === t.repo)) say(`${t.id} starts with work left`)
        const early = t.final ? null : t.blockedBy.map((b) => s.tasks[b].issue ?? b).filter((b) => b !== (t.issue ?? t.id)).flatMap((b) => all.filter((o) => (o.issue ?? o.id) === b)).find((o) => !over(o) && !rests(o, t))
        if (early) say(`${t.id} starts before ${early.id}`)
        for (const z of before.get(t.id) ?? []) if (!over(s.tasks[z])) say(`${t.id} starts before ${z}, which was put before it`)
        if (t.issue && s.tasks[t.issue].state !== 'landed') say(`${t.id} starts before its issue's first part landed`)
      }
      if (wrong.length) break
      // the owner and the conductor settle what waits for them
      const ask = n.ask[0]
      if (ask?.kind === 'approve') { count('yes'); commands.approve(at, [ask.target], {}); continue }
      if (ask?.kind === 'stopped') { if (rnd(3)) { count('taken up again'); commands.retry(at, [ask.task], { note: 'go on' }) } else if (all.some((o) => !o.final && !over(o) && o.blockedBy.includes(ask.task)) && !s.tasks[ask.task].issue) commands.retry(at, [ask.task], { note: 'go on' }); else { count('left out'); commands.drop(at, [ask.task], { reason: 'not now' }) } continue }
      if (n.settle.length) { const id = n.settle[0].task; if (rnd(2)) { count('settled: built'); commands.retry(at, [id], { note: 'still needed' }) } else { count('settled: dropped'); commands.drop(at, [id], { reason: 'built already' }) } continue }
      if (n.replan.length) { const id = n.replan[0].task, t = s.tasks[id], z = { id: `R${++num}`, title: `first ${num}`, repo: t.repo, files: [`r${num}.ts`], blockedBy: [...t.blockedBy] }; count('planned another way'); commands.replan(at, [id], { file: put('p.json', { decision: 'REVISE', reason: 'smaller', tasks: [z, { id, title: t.title, repo: t.repo, files: t.files, blockedBy: [...t.blockedBy, z.id], note: 'after it' }] }) }); before.set(id, [...(before.get(id) ?? []), z.id]); continue }
      if (n.land.length) { const x = n.land[0], k = Number(x.pr.split('/').at(-1)); q.merged(k, x.task); commands.land(at, [x.task], {}); continue }
      if (!n.start.length) { say(`nothing to do: ${JSON.stringify([n.ask, n.waiting])}`); break }

      const x = pick(n.start), t = s.tasks[x.task], k = ++num
      if (!t.final && rnd(12) === 0) { count('put aside'); commands.hold(at, [t.id], { reason: 'held by sam' }); continue }
      commands.start(at, [t.id], { worker: `w${k}`, via: 'agent' })
      if (!t.final && rnd(6) === 0) { count('failed'); commands.fail(at, [t.id], { reason: 'red', ...(rnd(2) ? { lost: true } : {}) }); continue }
      const report = (parts) => { q.pr(k, t.id); commands.report(at, [t.id], { file: put('r.json', { ...REPORT(t.id, k, { ...t, policy: 'strict' }), ...(t.final ? { branch: s.targets[t.repo].branch } : {}), ...(parts ? { parts } : {}), ...(gone.length ? { notNeeded: gone } : {}) }) }) }
      const issue = t.issue ?? t.id, mine = all.filter((o) => o.issue === issue && o.id !== t.id && o.state === 'waiting' && rests(o, t))
      const others = all.filter((o) => (o.issue ?? o.id) === issue), gone = !t.final && mine.length && rnd(3) === 0 ? [pick(mine).id] : []
      if (gone.length) count('not needed')
      // new ones, and any that is there: itself, one that is merged, one left out, one still to come, in other letters
      const fresh = Array.from({ length: rnd(3) }, (_, i) => ({ title: `part ${k}.${i}`, files: [`p${k}-${i}.ts`] })), again = others.filter(() => rnd(3) === 0).map((o) => ({ title: o.title.toUpperCase(), files: rnd(2) ? o.files : ['other.ts'] }))
      const renamed = others.filter((o) => o.issue && rnd(6) === 0).map((o) => ({ title: `${o.title} renamed ${k}`, files: o.files }))
      const parts = !t.final && k < 40 && rnd(3) === 0 ? [...again, ...fresh, ...renamed] : null
      if (parts) { count('split'); if (mine.length) count('split again'); if (again.length) count('listed again'); if (renamed.length) count('renamed'); for (const y of [...fresh, ...renamed]) told.set(`${issue} / ${y.title}`, 1) }
      report(parts)
      if (parts) { const now = q.state().tasks; for (const o of Object.values(now)) if (o.issue === issue && !s.tasks[o.id]) rows.set(o.id, others.filter((z) => !over(z) && z.id !== t.id && !(z.held && !z.aside)).map((z) => z.id)) }
      if (!t.final && rnd(6) === 0) { count('sent back'); commands.fail(at, [t.id], { reason: 'not yet' }); continue }
      const now = q.state(), left = Object.values(now.tasks).filter((o) => !o.final && o.state === 'waiting'), root = left.filter((y) => y.issue && now.tasks[y.issue].state === 'landed')
      const open = (r) => { const f = now.tasks[`${r}:final`]; return !f || f.state === 'waiting' }
      if (!t.final && k < 30 && rnd(4) === 0 && open(t.repo)) { count('added'); add([{ id: `A${k}`, title: `added ${k}`, repo: t.repo, files: [`a${k}.ts`], blockedBy: [pick(Object.values(now.tasks).filter((o) => !o.final && o.state !== 'dropped')).id] }]) }
      else if (root.length && rnd(3) === 0) { // a part turns out to need something first, itself built on the issue
        const o = pick(root); count('put before a part')
        add([{ id: `Z${k}`, title: `needed ${k}`, repo: o.repo, files: [`z${k}.ts`], blockedBy: [o.issue] }, { id: o.id, title: o.title, repo: o.repo, files: o.files, blockedBy: [...o.blockedBy, `Z${k}`] }])
        before.set(o.id, [...(before.get(o.id) ?? []), `Z${k}`])
      }
    }
  }
  eq(wrong.slice(0, 3), [], `it is never stuck, never early, and no part is ever lost, changed or built twice (${Object.entries(did).map(([k, v]) => `${v} ${k}`).join(', ')})`)
  eq(['yes', 'taken up again', 'left out', 'planned another way', 'put aside', 'failed', 'split', 'split again', 'sent back', 'added', 'put before a part', 'not needed', 'settled: built', 'settled: dropped', 'listed again', 'renamed'].filter((k) => !(did[k] > 2)), [], 'and each of those really happened')
}

finish()
