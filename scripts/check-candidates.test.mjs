// grimoire · tests for scripts/check-candidates.mjs: the finding classes that keep coming back.
//   Run:  node scripts/check-candidates.test.mjs
import { findingClasses, checkCandidates, checkCandidatesText, MIN_RUNS, MIN_FINDINGS } from './check-candidates.mjs'

let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }

const review = (task, persona, classes, extra = {}) => ({ type: 'review', task, stage: 'quality', persona, verdict: 'PASS', round: 0, classes, ...extra })
const cls = (c, severity = 'minor', check = 'lint') => ({ class: c, severity, check })
const run = (runId, events) => ({ runId, events: [{ type: 'route', task: 't1', repo: 'cli' }, { type: 'route', task: 't2', repo: 'cli' }, ...events] })

// 1. one class in two runs is a candidate; its repos, lenses and check come from the events
{
  const runs = [
    run('r1', [review('t1', 'Adversarial QA & Integrity', [cls('unsafe-integer-sum', 'major', 'test')])]),
    run('r2', [review('t2', 'Security Engineer', [cls('unsafe-integer-sum', 'minor', 'test')])]),
  ]
  eq(findingClasses(runs), [{ class: 'unsafe-integer-sum', check: 'test', findings: 2, runs: 2, gating: 1, lenses: ['Adversarial QA & Integrity', 'Security Engineer'], repos: ['cli'], checks: { test: 2 }, runIds: ['r1', 'r2'], candidate: true }],
    'a class in two runs: one candidate, both lenses, the repo from the route event, one gating occurrence')
}

// 2. the same finding again in a later round, or from a second lens on the same task, is one occurrence
{
  const runs = [run('r1', [
    review('t1', 'Adversarial QA & Integrity', [cls('swallowed-error', 'major')]),
    review('t1', 'Adversarial QA & Integrity', [cls('swallowed-error', 'minor')], { round: 1 }),
    review('t1', 'Reliability & Release SRE', [cls('swallowed-error', 'minor')]),
  ])]
  const [c] = findingClasses(runs)
  eq([c.findings, c.runs, c.gating, c.candidate], [1, 1, 1, false], 'three reports on one task: one finding, gating once, not a candidate (one run, one finding)')
}

// 3. three findings in one run make a candidate; fewer do not
{
  const three = [run('r1', ['t1', 't2', 't3'].map((t) => review(t, 'Adversarial QA & Integrity', [cls('unescaped-terminal-output')])))]
  const two = [run('r1', ['t1', 't2'].map((t) => review(t, 'Adversarial QA & Integrity', [cls('unescaped-terminal-output')])))]
  eq([checkCandidates(three).length, checkCandidates(two).length, MIN_RUNS, MIN_FINDINGS], [1, 0, 2, 3], 'three findings in one run: a candidate; two: not yet')
}

// 4. a class most reviewers say only judgement can catch is never a candidate; a tie goes to the real check
{
  const runs = [
    run('r1', [review('t1', 'Spec Hawk', [cls('missing-requirement', 'major', 'none')]), review('t2', 'Spec Hawk', [cls('naming', 'nit', 'none')])]),
    run('r2', [review('t1', 'Spec Hawk', [cls('missing-requirement', 'major', 'none')]), review('t2', 'Spec Hawk', [cls('naming', 'nit', 'lint')])]),
  ]
  const by = Object.fromEntries(findingClasses(runs).map((c) => [c.class, [c.check, c.candidate]]))
  eq(by, { naming: ['lint', true], 'missing-requirement': ['none', false] }, 'none twice: no candidate; lint once against none once: lint, a candidate')
}

// 5. discarded rounds and events without classes are ignored; class names are normalised
{
  const runs = [
    run('r1', [review('t1', 'Adversarial QA & Integrity', [cls('Workaround Comment')], { discarded: true }), { type: 'review', task: 't1', persona: 'x', verdict: 'PASS' }]),
    run('r2', [review('t1', 'Adversarial QA & Integrity', [cls('  Workaround   Comment!! ', 'major', 'lint'), cls('', 'major'), { severity: 'major' }])]),
  ]
  eq(findingClasses(runs).map((c) => [c.class, c.runs, c.findings]), [['workaround-comment', 1, 1]], 'a discarded round never counts; an empty class is dropped; the name is kebab-cased')
}

// 6. a terminal slot's repo comes from its id; an unknown check kind counts as none
{
  const runs = [run('r1', [review('cli:final', 'Security Engineer', [cls('unescaped-terminal-output', 'major', 'regex')], { stage: 'terminal' })])]
  eq(findingClasses(runs).map((c) => [c.repos, c.checks]), [[['cli'], { none: 1 }]], 'cli:final is the cli repo; a check outside the list is none')
}

// 7. the summary text: candidates first, then the count; nothing at all prints nothing
{
  const runs = [
    run('r1', [review('t1', 'Adversarial QA & Integrity', [cls('unsafe-integer-sum', 'major', 'test'), cls('naming', 'nit', 'none')])]),
    run('r2', [review('t1', 'Adversarial QA & Integrity', [cls('unsafe-integer-sum', 'minor', 'test')])]),
  ]
  eq(checkCandidatesText(findingClasses(runs)), [
    '  check candidate: unsafe-integer-sum → test · 2 finding(s) in 2 run(s), 1 gating · lenses Adversarial QA & Integrity · cli',
    '  finding classes: 2 seen, 1 recurring with a check named (≥ 2 runs or ≥ 3 findings)',
  ], 'one candidate line, then the totals')
  eq(checkCandidatesText(findingClasses([run('r1', [])])), [], 'no classes: no lines')
}

// 8. property: however events are shuffled and repeated within a task, the counts do not change
{
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const names = ['a-class', 'b-class', 'c-class']
  let failures = 0
  for (let k = 0; k < 200; k++) {
    const events = []
    for (let i = 0; i < 12; i++) events.push(review(`t${1 + Math.floor(rnd() * 4)}`, ['P', 'Q'][Math.floor(rnd() * 2)], [cls(names[Math.floor(rnd() * 3)], rnd() < 0.3 ? 'major' : 'minor', 'test')], { round: Math.floor(rnd() * 3) }))
    const counts = (evs) => JSON.stringify(findingClasses([run('r1', evs)]).map(({ checks, ...c }) => c)) // `checks` tallies reports, not occurrences
    const once = counts(events)
    const doubled = counts([...events].reverse().concat(events))
    // occurrences are per (task, class): at most the number of distinct tasks, at least one
    const sane = findingClasses([run('r1', events)]).every((c) => c.findings >= 1 && c.findings <= 4 && c.gating <= c.findings)
    if (once !== doubled || !sane) failures++
  }
  eq(failures, 0, 'property (seed 7, 200 cases): order and repetition within a run never change a class\'s counts; occurrences stay within the tasks')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
