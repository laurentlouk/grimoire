// The finding classes that keep coming back, as candidates for a deterministic check in the project.
//
// Every reviewer names its findings' class (the kind of defect, the same name whenever the same
// mistake recurs) and the cheapest check that would have stopped it before review: a lint rule, a
// type, a test, an API that makes it impossible, or none (briefs/review.md). The loop journals them
// on each review event (`classes`). A class found in several runs, or many times, is a correction
// the harness keeps paying a reviewer for: crystallize turns it into that check, instead of one more
// line of prose for the next agent to read (skills/crystallize/SKILL.md).
//
// One occurrence is one (run, task, class): the same finding raised again in a later round, or by a
// second lens on the same task, is the same mistake. A discarded round never counted.

export const MIN_RUNS = 2
export const MIN_FINDINGS = 3
const GATING = new Set(['blocker', 'major'])
const KINDS = ['lint', 'type', 'test', 'api', 'none']

const cleanClass = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)

// runs: [{ runId, events }] (scripts/render-logs.mjs loadRuns). → every class seen, candidates first:
// [{ class, check, findings, runs, gating, lenses, repos, checks, runIds, candidate }]
export function findingClasses(runs, { minRuns = MIN_RUNS, minFindings = MIN_FINDINGS } = {}) {
  const by = new Map()
  for (const run of runs || []) {
    const ev = Array.isArray(run && run.events) ? run.events : []
    const taskRepo = {}
    for (const e of ev) if (e && e.task != null && e.repo != null && ['route', 'dispatch', 'settle'].includes(e.type)) taskRepo[e.task] = e.repo
    for (const e of ev) {
      if (!e || e.type !== 'review' || e.discarded === true || !Array.isArray(e.classes)) continue
      const repo = e.repo ?? taskRepo[e.task] ?? (/^(.+):final$/.exec(String(e.task ?? '')) || [])[1] ?? null
      for (const f of e.classes) {
        const name = cleanClass(f && f.class)
        if (!name) continue
        if (!by.has(name)) by.set(name, { at: new Map(), runIds: new Set(), lenses: new Set(), repos: new Set(), checks: Object.fromEntries(KINDS.map((k) => [k, 0])) })
        const c = by.get(name)
        c.checks[KINDS.includes(f.check) ? f.check : 'none']++
        if (e.persona) c.lenses.add(String(e.persona))
        if (repo) c.repos.add(String(repo))
        c.runIds.add(String(run.runId))
        const key = `${run.runId}|${e.task}`
        c.at.set(key, c.at.get(key) === true || GATING.has(f.severity))
      }
    }
  }
  const out = []
  for (const [name, c] of by) {
    // the real check most reviewers named, unless more of them said none
    const best = KINDS.filter((k) => k !== 'none').sort((a, b) => c.checks[b] - c.checks[a])[0]
    const check = c.checks[best] > 0 && c.checks[best] >= c.checks.none ? best : 'none'
    const findings = c.at.size
    out.push({
      class: name,
      check,
      findings,
      runs: c.runIds.size,
      gating: [...c.at.values()].filter(Boolean).length,
      lenses: [...c.lenses].sort(),
      repos: [...c.repos].sort(),
      checks: Object.fromEntries(Object.entries(c.checks).filter(([, n]) => n > 0)),
      runIds: [...c.runIds].sort(),
      candidate: check !== 'none' && (c.runIds.size >= minRuns || findings >= minFindings),
    })
  }
  return out.sort((a, b) => Number(b.candidate) - Number(a.candidate) || b.runs - a.runs || b.findings - a.findings || (a.class < b.class ? -1 : 1))
}

export const checkCandidates = (runs, opts) => findingClasses(runs, opts).filter((c) => c.candidate)

// The summary's lines: the candidates, then how many classes were seen at all.
export function checkCandidatesText(classes) {
  if (!classes.length) return []
  const cands = classes.filter((c) => c.candidate)
  const line = (c) => `  check candidate: ${c.class} → ${c.check} · ${c.findings} finding(s) in ${c.runs} run(s)${c.gating ? `, ${c.gating} gating` : ''} · lenses ${c.lenses.join(', ') || '?'}${c.repos.length ? ` · ${c.repos.join(', ')}` : ''}`
  return [
    ...cands.slice(0, 10).map(line),
    ...(cands.length > 10 ? [`  …and ${cands.length - 10} more check candidates (summary --json)`] : []),
    `  finding classes: ${classes.length} seen, ${cands.length} recurring with a check named (≥ ${MIN_RUNS} runs or ≥ ${MIN_FINDINGS} findings)`,
  ]
}
