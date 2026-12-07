// grimoire graph · tests for the user flows maps (lib/flows.mjs): the product drawn from the user's side.
//   Run:  node tools/graph/tests/flows.test.mjs
//
//  What this locks down:
//    • the shape: every problem named where it is; labels in the user's words; no state out of reach,
//      no dead end, about 20 steps at most
//    • the rules: never, always and after, each broken one with the SHORTEST path from a start that
//      breaks it (checked against a brute force on random maps), in the user's words
//    • the code: a screen the graph never found is an error with the nearest names; a screen in no
//      state and a navigation no step draws are warnings; the steps the code shows are counted
//    • the layout places every state and keeps every route inside the drawing
//    • the draft: one state per screen, one step per navigation, a start, ends where nothing leaves
//    • touched: the states and steps a change reaches through sources, screens and features, each
//      with its path from a start
//    • the CLI on a real Expo app: draft, check (exit 1 on a broken rule), touched
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const F = await import('../lib/flows.mjs')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)

// A CLI's journey: run a command, see a summary or an error.
const MAP = () => ({
  schema: 1, title: 'tallyx: what a user goes through',
  groups: [{ id: 'run', label: 'Running a command', color: 'cyan' }, { id: 'out', label: 'Outcomes', color: 'emerald' }],
  states: [
    { id: 'ready', label: 'A ledger file at hand', start: true, group: 'run' },
    { id: 'summary', label: 'Monthly summary shown', group: 'out', end: true, feature: 'summary', sources: ['src/summary.js:1'] },
    { id: 'usage', label: 'Usage error shown (exit 64)', group: 'out', end: true },
    { id: 'unreadable', label: 'File cannot be read (exit 66)', group: 'out', end: true },
  ],
  steps: [
    { from: 'ready', to: 'summary', label: 'you run `tallyx summary <file> --month 2026-11`', feature: 'summary' },
    { from: 'ready', to: 'usage', label: 'you run it without a month' },
    { from: 'ready', to: 'unreadable', label: 'you run it on a missing file' },
    { from: 'usage', to: 'ready', label: 'you fix the command' },
  ],
})
const NO_CRASH = { id: 'no-crash', says: 'A stack trace is never shown', never: ['crashed'] }

console.log('\n1 · the shape')
{
  const m = { ...MAP(), rules: [NO_CRASH] }
  m.states.push({ id: 'crashed', label: 'A stack trace shown', end: true })
  eq(F.validate(m), { errors: [], warnings: [] }, 'a map that validates; the state only a never rule names may stay out of reach: that is the rule holding')
  m.states.push({ id: 'orphan', label: 'Somewhere', end: true })
  eq(F.validate(m).warnings, ['orphan: no step reaches it from a start'], 'any other state nothing reaches is a warning')
  const bad = { schema: 2, states: [{ id: 'A b', label: '' }, { id: 'x', label: 'X', group: 'nope' }, { id: 'x', label: 'Y' }], steps: [{ from: 'x', to: 'gone', label: 'go', by: 'robot' }], rules: [{ id: 'r', says: 's', never: ['x'], always: 'x' }, { id: 'q', says: 's', after: { state: 'x', requires: [] } }] }
  eq(F.validate(bad).errors, [
    'schema: must be 1', 'title: required',
    'states[0] (A b): id must match /^[a-z0-9][a-z0-9._-]{0,63}$/', 'states[0] (A b): label required: what the user sees, in their words',
    'states[1] (x): group "nope" is not in groups', 'states[2] (x): duplicate id',
    'states: none is a start (start: true): say where the user comes in',
    'steps[0] (x → gone): to "gone" is no state', 'steps[0] (x → gone): by must be user or app',
    'rules[0] (r): give exactly one of never, always, after', 'rules[1] (q): after must be { state, requires: [states] }',
  ], 'every problem named where it is')
  const words = MAP()
  words.states[1].label = 'renderSummary() output'
  words.steps[1].label = 'you pass month_arg empty'
  eq(F.validate(words).warnings, [
    'states[1] (summary): the label says "renderSummary": name what the user sees, not the code',
    'steps[1] (ready → usage): the label says "month_arg": say what the user does or sees, not the code',
  ], 'a label in code words is a warning; a command in backticks is the user\'s own words')
  const dead = MAP()
  delete dead.states[2].end
  dead.steps.pop()
  eq(F.validate(dead).warnings, ['usage: a dead end: no step leaves it, and it is not an end (end: true)'], 'a state with no way out that is no end: a dead end')
  const busy = MAP()
  for (let k = 0; k < 18; k++) busy.steps.push({ from: 'ready', to: 'summary', label: `variant ${k}` })
  eq(F.validate(busy).warnings, ['22 steps: aim for 20 or fewer per map: merge states that behave alike, split the map, or list what you leave out in "hidden"'], 'more than 20 steps: a warning that says how to coarsen')
  eq(F.codeish('you run `tallyx summary <file>` with a 2^53 amount'), null, 'backticks, angle brackets in a command and numbers are the user\'s words')
  eq(['onClick', 'save_draft', 'submit()', 'a => b', 'App.tsx', '{ x }'].map(F.codeish), ['onClick', 'save_draft', 't()', '=>', 'App.tsx', '{'], 'code words are found')
}

console.log('\n2 · the rules, with the shortest path that breaks each')
{
  const m = { ...MAP(), rules: [NO_CRASH] }
  m.states.push({ id: 'crashed', label: 'A stack trace shown', end: true })
  m.steps.push({ from: 'summary', to: 'crashed', label: 'you run it on a month past 2^53 cents' }, { from: 'ready', to: 'crashed', label: 'you run it on amounts past 2^53 cents', when: 'the month holds them' })
  delete m.states[1].end
  m.states[1].end = true
  const [r] = F.checkRules(m)
  eq([r.holds, r.at, r.path, r.text], [false, 'crashed', [5], 'the user reaches crashed: A ledger file at hand → you run it on amounts past 2^53 cents [the month holds them] → A stack trace shown'], 'never: broken, by the one-step path rather than the two-step one, in the user\'s words')
  m.rules.push({ id: 'home', says: 'From anywhere, the user can get back to a ready ledger', always: 'ready' }, { id: 'summary-after', says: 'A summary only once the month is given', after: { state: 'summary', requires: ['usage'] } })
  const [, home, after] = F.checkRules(m)
  eq([home.holds, home.at, home.path], [false, 'summary', [0]], 'always: the nearest state with no way back is named, with its path')
  eq([after.holds, after.path], [false, [0]], 'after: reaching summary without passing usage breaks it')
  m.steps = m.steps.filter((s) => !(s.from === 'ready' && s.to === 'summary'))
  m.steps.push({ from: 'usage', to: 'summary', label: 'you add the month' })
  eq(F.checkRules(m)[2].holds, true, 'after: holds once every way to summary goes through usage')
  const start = MAP()
  start.rules = [{ id: 'r', says: 'never here', never: ['ready'] }]
  eq([F.checkRules(start)[0].path, F.checkRules(start)[0].at], [[], 'ready'], 'a start that breaks a never rule: a path of no step')

  // property: on random maps, a broken never rule's path is a real path from a start to a target, and
  // no shorter one exists (an independent breadth-first distance)
  let seed = 7
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  let bad = 0
  for (let t = 0; t < 300; t++) {
    const n = 2 + rnd(9)
    const states = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: `S${i}`, ...(i === 0 || rnd(5) === 0 ? { start: true } : {}), end: true }))
    const steps = Array.from({ length: rnd(n * 3) }, () => ({ from: `s${rnd(n)}`, to: `s${rnd(n)}`, label: 'go' }))
    const target = `s${rnd(n)}`
    const doc = { schema: 1, title: 't', states, steps, rules: [{ id: 'r', says: 'x', never: [target] }] }
    const got = F.checkRules(doc)[0]
    const dist = new Map(states.filter((s) => s.start).map((s) => [s.id, 0]))
    const q = [...dist.keys()]
    while (q.length) { const s = q.shift(); for (const e of steps) if (e.from === s && !dist.has(e.to)) { dist.set(e.to, dist.get(s) + 1); q.push(e.to) } }
    const want = dist.has(target) ? dist.get(target) : null
    if (want === null) { if (!got.holds) bad++; continue }
    const p = got.path
    const valid = p && p.length === want && (p.length === 0 ? states.find((s) => s.id === target).start : states.find((s) => s.id === steps[p[0]].from).start && steps[p[p.length - 1]].to === target && p.every((k, i) => i === 0 || steps[p[i - 1]].to === steps[k].from))
    if (!valid) bad++
  }
  eq(bad, 0, '300 random maps: every broken path starts at a start, follows the steps, ends at the target, and is as short as a breadth-first search says')
}

console.log('\n3 · against the code: screens and navigation')
{
  const idx = {
    screens: [
      { id: 1, repo: 'app', file: 'app/index.tsx', fileId: 10, line: 1, test: false, paths: ['/'] },
      { id: 2, repo: 'app', file: 'app/cart.tsx', fileId: 11, line: 1, test: false, paths: ['/cart'] },
      { id: 3, repo: 'app', file: 'app/checkout.tsx', fileId: 12, line: 1, test: false, paths: ['/checkout'] },
      { id: 4, repo: 'app', file: 'app/settings/profile.tsx', fileId: 13, line: 1, test: false, paths: ['/settings/profile'] },
    ],
    nav: [{ fileId: 10, line: 4, route: 2 }, { fileId: 11, line: 7, route: 3 }, { fileId: 11, line: 9, route: 1 }],
  }
  const doc = {
    schema: 1, title: 'shop',
    states: [
      { id: 'home', label: 'Home', start: true, screen: '/' },
      { id: 'cart-empty', label: 'An empty cart', screen: '/cart' },
      { id: 'cart-full', label: 'A cart with items', screen: '/cart' },
      { id: 'paid', label: 'Order confirmed', screen: '/checkout', end: true },
      { id: 'lost', label: 'Profile', screen: '/profile', end: true },
    ],
    steps: [
      { from: 'home', to: 'cart-empty', label: 'you open the cart' },
      { from: 'cart-empty', to: 'cart-full', label: 'you add an item' },
      { from: 'cart-full', to: 'paid', label: 'you pay' },
      { from: 'home', to: 'lost', label: 'you open your profile' },
    ],
  }
  const a = F.analyze(doc, idx)
  eq(a.errors, ['lost: screen "/profile" is no screen the graph found (did you mean "/settings/profile"?)'], 'a screen the graph never found: an error with the nearest names')
  eq(a.warnings, ['screen "/settings/profile" (app:app/settings/profile.tsx) is in no state of any map', 'the code goes from "/cart" to "/" (app:app/cart.tsx:9), and no step draws it (cart-empty → home)'], 'a screen in no state, and a navigation no step draws, with where the code does it')
  ok(a.info.includes('2 of 2 steps between two screens seen in the code'), `the steps between screens the code confirms are counted (${a.info.join(' | ')})`)
  const noScreens = F.analyze(MAP(), idx)
  eq([noScreens.errors, noScreens.warnings], [[], []], 'a map that names no screen is not held to the app\'s screens (a CLI)')
}

console.log('\n4 · the layout')
{
  const m = MAP()
  m.states.push({ id: 'crashed', label: 'A stack trace shown', end: true })
  const L = F.layoutFlows(m)
  eq(Object.keys(L.boxes).sort(), ['crashed', 'ready', 'summary', 'unreadable', 'usage'], 'every state has a box, the unreached one too')
  eq([L.boxes.ready.col, L.boxes.summary.col, L.boxes.crashed.col], [0, 1, 2], 'a column per step from the start; what nothing reaches comes last')
  eq(L.routes.map((r) => r.back), [false, false, false, true], 'a step back to an earlier column is an arc below')
  const inside = Object.values(L.boxes).every((b) => b.x + b.w <= L.W && b.y + b.h <= L.H) && L.routes.every((r) => r.lx <= L.W && r.ly <= L.H)
  ok(inside, `every box and label fits in the drawing (${L.W}×${L.H})`)
}

console.log('\n5 · a draft from the screens')
{
  const idx = {
    screens: [
      { id: 2, repo: 'app', file: 'app/cart.tsx', fileId: 11, line: 1, test: false, paths: ['/cart'] },
      { id: 1, repo: 'app', file: 'app/index.tsx', fileId: 10, line: 1, test: false, paths: ['/'] },
      { id: 3, repo: 'app', file: 'app/order/[id].tsx', fileId: 12, line: 1, test: false, paths: ['/order/[id]'] },
      { id: 9, repo: 'app', file: 'app/x.test.tsx', fileId: 19, line: 1, test: true, paths: ['/x'] },
    ],
    nav: [{ fileId: 10, line: 4, route: 2 }, { fileId: 11, line: 7, route: 3 }, { fileId: 11, line: 8, route: 3 }],
  }
  const d = F.draftFlows(idx, { title: 'shop' })
  eq(d.states.map((s) => [s.id, s.label, s.screen, !!s.start, !!s.end]), [['home', 'Home', '/', true, false], ['cart', 'Cart', '/cart', false, false], ['order-id', 'Order › id', '/order/[id]', false, true]], 'one state per screen (tests left out), the root as the start, an end where nothing leaves')
  eq(d.steps.map((s) => [s.from, s.to, s.label, s.sources[0]]), [['home', 'cart', 'you go to cart', 'app:app/index.tsx:4'], ['cart', 'order-id', 'you go to order › id', 'app:app/cart.tsx:7']], 'one step per navigation between two screens, once, at the first site')
  eq(F.validate(d).errors, [], 'the draft validates')
}

console.log('\n6 · what a change touches')
{
  const m = MAP()
  const features = new Map([['summary', [/^src\/summary\.js$/]]])
  const t = F.touchedFlows(m, [{ repo: 'tallyx', path: 'src/summary.js' }], { features, repos: ['tallyx'] })
  eq(t.map((x) => [x.kind, x.id, x.text, x.files]), [
    ['state', 'summary', 'A ledger file at hand → you run `tallyx summary <file> --month 2026-11` → Monthly summary shown', ['tallyx:src/summary.js']],
    ['step', 'ready->summary#you run `tallyx summary <file> --month 2026-11`', 'A ledger file at hand → you run `tallyx summary <file> --month 2026-11` → Monthly summary shown', ['tallyx:src/summary.js']],
  ], 'a source or a feature path the change touches: the state and the step, each with the path from a start')
  eq(F.touchedFlows(m, [{ repo: 'tallyx', path: 'README.md' }], { features, repos: ['tallyx'] }), [], 'a change to no state\'s or step\'s code touches nothing')
}

console.log('\n7 · the plan over a map: the rules as it would leave them, whatever the delta\'s order')
{
  const { flowsDeltaStates, overlayFlows } = await import('../lib/flows-change.mjs')
  const map = { schema: 1, title: 'm', states: [{ id: 'home', label: 'Home', start: true, end: true }], steps: [], rules: [{ id: 'r', says: 'never bad', never: ['bad'] }] }
  const ch = (id, target, after) => ({ id, op: 'add', target, after, why: 'w', origin: 'planned' })
  for (const [name, list] of [['the state first', [ch('s', 'state:bad', { label: 'Bad', end: true }), ch('k', 'step:home->bad', { label: 'go bad' })]], ['the step first', [ch('k', 'step:home->bad', { label: 'go bad' }), ch('s', 'state:bad', { label: 'Bad', end: true })]]]) {
    const current = [{ map: 'm', file: 'm.flows.json', doc: map }]
    const [o] = overlayFlows(current, flowsDeltaStates(list, current))
    eq([o.planned.steps.length, F.checkRules(o.planned)[0].holds, o.marks.states.bad, o.marks.steps], [1, false, 'prop', ['prop']], `${name}: the planned map holds the step, and the rule it breaks is found`)
  }
}

console.log('\n7 · the CLI on an Expo app')
{
  const { findDeps } = await import('../lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-flows-')))
    try {
      const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
      put('package.json', JSON.stringify({ name: 'shop', main: 'expo-router/entry', dependencies: { 'expo-router': '*' } }))
      put('app/_layout.tsx', "import { Stack, Redirect } from 'expo-router'\nimport { useSession } from '../session'\nexport default function Layout() {\n  const { signedIn } = useSession()\n  if (!signedIn) return <Redirect href=\"/sign-in\" />\n  return <Stack />\n}\n")
      put('session.ts', "export function useSession() { return { signedIn: true } }\n")
      put('app/sign-in.tsx', 'export default function SignIn() { return null }\n')
      put('components/BackHome.tsx', "import { Link } from 'expo-router'\nexport function BackHome() {\n  return <Link href=\"/\">Back</Link>\n}\n")
      put('app/index.tsx', "import { Link } from 'expo-router'\nexport default function Home() {\n  return <Link href=\"/cart\">Cart</Link>\n}\n")
      put('app/cart.tsx', "import { router } from 'expo-router'\nexport default function Cart({ total }) {\n  const pay = () => {\n    if (!total) return\n    router.push('/checkout')\n  }\n  return <Button title=\"Pay\" onPress={pay} />\n}\n")
      put('app/checkout.tsx', "import { BackHome } from '../components/BackHome'\nexport default function Checkout() { return <BackHome /> }\n")
      const git = (...a) => spawnSync('git', ['-C', P, ...a], { encoding: 'utf8' })
      git('init', '-q', '-b', 'main'); git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
      const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
      const ix = cli('index')
      ok(ix.status === 0, `the app indexes (${ix.stderr.trim().slice(-200)})`)
      const dr = cli('flows', 'draft')
      const file = path.join(P, 'docs/architecture/app.flows.json')
      ok(dr.status === 0 && dr.stdout.includes('passes'), `draft: written and checked (${dr.stdout.trim().slice(0, 300)})`)
      const doc = JSON.parse(readFileSync(file, 'utf8'))
      eq(doc.states.map((s) => s.screen), ['/', '/cart', '/sign-in', '/checkout'], 'the draft holds the app\'s four screens')
      eq(doc.steps.map((s) => [s.from, s.to, s.label, s.when || '', s.by || 'user']), [
        ['home', 'cart', 'you tap "Cart"', '', 'user'],
        ['home', 'sign-in', 'you go to sign in', '!signedIn', 'app'],
        ['cart', 'checkout', 'you tap "Pay"', 'total', 'user'],
        ['checkout', 'home', 'you tap "Back"', '', 'user'],
      ], 'a step per navigation: a link\'s text, a handler\'s button (`onPress={pay}`), its condition (`if (!total) return`), a layout\'s guard (the app\'s), a link in a component the screen renders')
      ok(/applies to the 3 screens under it/.test(doc.steps[1].note || ''), `a layout's guard says how many screens it guards (${doc.steps[1].note})`)
      ok(/components\/BackHome\.tsx:3$/.test(doc.steps[3].sources[0]) && /component or a function/.test(doc.steps[3].note || ''), `a navigation in a component: its source, and how the screen reaches it (${doc.steps[3].sources[0]})`)
      ok(cli('flows', 'draft').status === 1, 'draft never overwrites without --force')
      doc.states.find((s) => s.id === 'checkout').label = 'Order confirmed'
      doc.rules = [{ id: 'no-pay', says: 'Nobody reaches the order confirmation (a test rule)', never: ['checkout'] }]
      writeFileSync(file, JSON.stringify(doc, null, 2))
      const broke = cli('flows', 'check')
      ok(broke.status === 1 && broke.stdout.includes('error: rule no-pay breaks: "Nobody reaches the order confirmation (a test rule)": the user reaches checkout: Home → you tap "Cart" → Cart → you tap "Pay" [total] → Order confirmed'), `check: a broken rule exits 1 with its path (${broke.stdout.trim().slice(0, 400)})`)
      const tc = cli('flows', 'touched', '--files', 'app/cart.tsx')
      ok(tc.status === 0 && tc.stdout.includes('- state "Cart": walk Home → you tap "Cart" → Cart') && tc.stdout.includes('rule no-pay breaks on the map'), `touched: the state whose screen changed, with its path, and the rule to replay (${tc.stdout.trim().slice(0, 400)})`)
      ok(cli('flows', 'touched', '--base', '--evil').status === 2, 'touched: a ref that git would read as an option is refused')
      delete doc.steps.find((s) => s.to === 'checkout').when
      writeFileSync(file, JSON.stringify(doc, null, 2))
      const bare = cli('flows', 'check')
      ok(bare.stdout.includes('warning: the code goes from "/cart" to "/checkout" only when total (') && bare.stdout.includes('and the step cart → checkout states no condition'), `check: a step the code guards and the map states no condition for (${bare.stdout.trim().slice(0, 500)})`)
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log('\n8 · the CLI on two apps: tabs, groups, the ways in from outside, coverage across maps')
{
  const { findDeps } = await import('../lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-flows2-')))
    try {
      const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
      put('grimoire.config.json', JSON.stringify({ repos: [{ name: 'mobile', path: 'mobile' }, { name: 'web', path: 'web' }, { name: 'api', path: 'api' }] }))
      put('mobile/package.json', JSON.stringify({ name: 'mobile', main: 'expo-router/entry', dependencies: { 'expo-router': '*' } }))
      put('mobile/app/_layout.tsx', "import { Stack } from 'expo-router'\nexport default function Root() {\n  return <Stack><Stack.Screen name=\"(tabs)\" options={{ headerShown: false }} /></Stack>\n}\n")
      put('mobile/app/(tabs)/_layout.tsx', "import { Tabs } from 'expo-router'\nexport default function TabLayout() {\n  return (\n    <Tabs>\n      <Tabs.Screen name=\"index\" options={{ title: 'Home' }} />\n      <Tabs.Screen name=\"cart\" />\n    </Tabs>\n  )\n}\n")
      put('mobile/app/(tabs)/index.tsx', "import { Link } from 'expo-router'\nexport default function Home() {\n  return <Link href={{ pathname: '/(places)/[id]', params: { id: '1' } }}>Place</Link>\n}\n")
      put('mobile/app/(tabs)/cart.tsx', 'export default function Cart() { return null }\n')
      put('mobile/app/(people)/[id].tsx', 'export default function Person() { return null }\n')
      put('mobile/app/(places)/[id].tsx', 'export default function Place() { return null }\n')
      put('mobile/app/+not-found.tsx', "import { Link } from 'expo-router'\nexport default function NotFound() {\n  return <Link href=\"/\">Go home</Link>\n}\n")
      put('mobile/lib/deeplink.ts', "export function rewrite(p: string) {\n  return p.startsWith('/u/') ? `/(people)/${p.slice(3)}` : p\n}\n")
      put('web/package.json', JSON.stringify({ name: 'web', dependencies: { next: '*' } }))
      put('web/app/page.tsx', "import Link from 'next/link'\nexport default function Home() {\n  return <Link href=\"/about\">About</Link>\n}\n")
      put('web/app/about/page.tsx', 'export default function About() { return null }\n')
      put('api/mail.ts', "export const cartLink = (base: string) => fetch(base + '/cart')\n")
      for (const r of ['mobile', 'web', 'api']) {
        const git = (...a) => spawnSync('git', ['-C', path.join(P, r), ...a], { encoding: 'utf8' })
        git('init', '-q', '-b', 'main'); git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
      }
      const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
      const ix = cli('index')
      ok(ix.status === 0, `the apps index (${ix.stderr.trim().slice(-200)})`)
      ok(cli('flows', 'draft', '--out', path.join(P, 'one.flows.json')).status === 1, 'draft: --out with several apps and no --repo is refused')
      const dr = cli('flows', 'draft')
      const read = (f) => JSON.parse(readFileSync(path.join(P, 'docs/architecture', f), 'utf8'))
      ok(dr.status === 0 && dr.stdout.includes('mobile.flows.json') && dr.stdout.includes('web.flows.json'), `draft: one map per app (${dr.stdout.trim().slice(0, 300)})`)
      const m = read('mobile.flows.json'), w = read('web.flows.json')
      eq(m.states.map((s) => [s.id, s.screen || null, s.group || null]), [['outside', null, null], ['home', '/', 'tabs'], ['people-id', 'app/(people)/[id].tsx', 'main'], ['places-id', 'app/(places)/[id].tsx', 'main'], ['cart', '/cart', 'tabs'], ['not-found', '/+not-found', 'main']],
        'every screen a state, grouped by its folder; two screens of one path named by their file; the not-found screen; a state outside the app')
      eq(m.states.filter((s) => s.start).map((s) => s.id), ['outside', 'home'], 'the root and the outside are where the user comes in')
      eq(m.steps.map((s) => [s.from, s.to, s.label, s.when || '']), [
        ['outside', 'people-id', 'you open a link to people › id', "p.startsWith('/u/')"],
        ['outside', 'not-found', 'you open a link the app has no screen for', ''],
        ['home', 'places-id', 'you tap "Place"', ''],
        ['home', 'cart', 'you tap "cart"', ''],
        ['cart', 'home', 'you tap "Home"', ''],
        ['not-found', 'home', 'you tap "Go home"', ''],
      ], "a tab is a tap from the screens beside it; a helper's path naming a group is a way in from outside, and the group picks its screen; another repository's URL is no step")
      eq(w.states.map((s) => s.screen), ['/', '/about'], "the web app's map holds its own screens only")
      const ck = cli('flows', 'check')
      ok(ck.status === 0 && !/web\.flows\.json[^]*mobile:app\//.test(ck.stdout) && !ck.stdout.includes('in no state'), `check: each app's map passes, and no screen of another app is reported (${ck.stdout.trim().slice(0, 300)})`)
      // the cart moved to a map of its own: still covered; the way in dropped: reported
      const cart = { schema: 1, title: 'Cart', states: [{ id: 'cart', label: 'Cart', screen: '/cart', start: true, end: true }], steps: [] }
      writeFileSync(path.join(P, 'docs/architecture/cart.flows.json'), JSON.stringify(cart, null, 2))
      m.states = m.states.filter((s) => s.id !== 'cart')
      m.steps = m.steps.filter((s) => s.from !== 'cart' && s.to !== 'cart' && s.to !== 'people-id')
      writeFileSync(path.join(P, 'docs/architecture/mobile.flows.json'), JSON.stringify(m, null, 2))
      const ck2 = cli('flows', 'check', path.join(P, 'docs/architecture/mobile.flows.json'))
      ok(!ck2.stdout.includes('"/cart" (mobile:app/(tabs)/cart.tsx) is in no state'), `check: a screen another map of the folder draws is covered (${ck2.stdout.trim().slice(0, 300)})`)
      ok(ck2.stdout.includes('warning: the code sends the user to "/[id]" from no screen (mobile:lib/deeplink.ts:2)'), `check: a way in from outside that no step draws (${ck2.stdout.trim().slice(0, 600)})`)
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log('\n9 · the CLI: what is no navigation, and a layout reached through the code is one site')
{
  const { findDeps } = await import('../lib/deps.mjs')
  if (!findDeps()) console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  else {
    const P = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-flows3-')))
    try {
      const put = (p, s) => { mkdirSync(path.dirname(path.join(P, p)), { recursive: true }); writeFileSync(path.join(P, p), s) }
      const screen = (name) => `export default function ${name}() { return null }\n`
      put('package.json', JSON.stringify({ name: 'shop', main: 'expo-router/entry', dependencies: { 'expo-router': '*' } }))
      put('app/_layout.tsx', "import { Stack } from 'expo-router'\nexport default function Root() { return <Stack /> }\n")
      // the tabs' layout listens for a notification's tap, through a hook and a helper shared with other code
      put('app/(tabs)/_layout.tsx', "import { Tabs } from 'expo-router'\nimport { usePush } from '../../hooks/use-push'\nexport default function TabLayout() {\n  usePush()\n  return <Tabs />\n}\n")
      put('hooks/use-push.ts', "import { useEffect } from 'react'\nimport { router } from 'expo-router'\nimport { onTap } from 'push-lib'\nimport { routeFor } from '../utils/route-for'\nexport function usePush() {\n  useEffect(() => {\n    onTap((id: string) => {\n      const r = routeFor('reward', id)\n      if (r) router.push(r)\n    })\n  }, [])\n}\n")
      put('utils/route-for.ts', "export function routeFor(kind: string, id: string) {\n  switch (kind) {\n    case 'liked': return { pathname: '/profile/[id]', params: { id } }\n    case 'reward': return { pathname: '/details', params: { id } }\n  }\n  return null\n}\n")
      put('app/(tabs)/index.tsx', screen('Home'))
      put('app/(tabs)/search.tsx', screen('Search'))
      // the menu renders a badge holding the store's web address: another site's /search, not this app's
      put('app/(tabs)/menu.tsx', "import { Link } from 'expo-router'\nimport { StoreBadge } from '../../components/StoreBadge'\nexport default function Menu() {\n  return <><Link href=\"/admin\">Admin</Link><StoreBadge /></>\n}\n")
      put('components/StoreBadge.tsx', "import { Linking } from 'react-native'\nconst STORE_URL = 'https://store.example.com/search?term=shop'\nexport function StoreBadge() {\n  return <Button title=\"Get the app\" onPress={() => Linking.openURL(STORE_URL)} />\n}\n")
      put('app/details.tsx', screen('Details'))
      put('app/chat/[id].tsx', screen('Chat'))
      // a profile reads where the user is: comparisons, no navigation
      put('app/profile/[id].tsx', "import { useWhere } from '../../hooks/use-where'\nexport default function Profile({ id }) {\n  useWhere(id)\n  return null\n}\n")
      put('hooks/use-where.ts', "import { usePathname } from 'expo-router'\nexport function useWhere(id: string) {\n  const pathname = usePathname()\n  if (pathname === '/details' && id) return 'details'\n  if (pathname === `/chat/${id}`) return 'chat'\n  return pathname.startsWith('/search') ? 'search' : null\n}\n")
      // the admin area's layout renders a gate; the gate sends a visitor who is no admin to the menu
      put('app/admin/_layout.tsx', "import { Stack } from 'expo-router'\nimport { AdminGate } from '../../components/AdminGate'\nexport default function AdminLayout() {\n  return <AdminGate><Stack /></AdminGate>\n}\n")
      put('components/AdminGate.tsx', "import { Redirect } from 'expo-router'\nimport { DENIED_HREF, useIsAdmin } from '../hooks/use-admin-access'\nexport function AdminGate({ children }) {\n  if (!useIsAdmin()) return <Redirect href={DENIED_HREF} />\n  return children\n}\n")
      put('hooks/use-admin-access.ts', "export const DENIED_HREF = '/menu'\nexport function useIsAdmin() { return false }\n")
      put('app/admin/index.tsx', screen('Admin'))
      put('app/admin/users.tsx', screen('Users'))
      put('app/admin/events.tsx', screen('Events'))
      const git = (...a) => spawnSync('git', ['-C', P, ...a], { encoding: 'utf8' })
      git('init', '-q', '-b', 'main'); git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
      const cli = (...a) => spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', path.join(ROOT, 'graph.mjs'), ...a, '--root', P], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
      const ix = cli('index')
      ok(ix.status === 0, `the app indexes (${ix.stderr.trim().slice(-200)})`)
      const dr = cli('flows', 'draft')
      ok(dr.status === 0, `draft: written (${dr.stdout.trim().slice(0, 300)})`)
      const file = path.join(P, 'docs/architecture/app.flows.json')
      const doc = JSON.parse(readFileSync(file, 'utf8'))
      eq(doc.states.map((s) => s.id), ['home', 'menu', 'admin', 'search', 'details', 'chat-id', 'admin-users', 'admin-events', 'profile-id'], 'every screen a state')
      const repo = path.basename(P)
      eq(doc.steps.map((s) => [s.from, s.to, s.label, s.when || '', s.by || 'user', s.sources[0].replace(`${repo}:`, '')]), [
        ['home', 'details', 'you go to details', "kind is 'reward'", 'app', 'utils/route-for.ts:4'],
        ['home', 'profile-id', 'you go to profile › id', "kind is 'liked'", 'app', 'utils/route-for.ts:3'],
        ['menu', 'admin', 'you tap "Admin"', '', 'user', 'app/(tabs)/menu.tsx:4'],
        ['admin', 'menu', 'you go to menu', '', 'user', 'hooks/use-admin-access.ts:1'],
      ], 'one step per navigation: a comparison with where the user is and another site\'s address are none; a gate a layout renders and a helper a layout\'s hook calls are one step each, from the shallowest screen under the layout')
      eq(doc.steps.map((s) => s.note), [
        'code: on routeFor(); in a layout (app/(tabs)/_layout.tsx, through a component or a function it uses): it applies to the 3 screens under it, drawn once',
        'code: on routeFor(); in a layout (app/(tabs)/_layout.tsx, through a component or a function it uses): it applies to the 3 screens under it, drawn once',
        'code: on press of <Link "Admin">',
        'in a layout (app/admin/_layout.tsx, through a component or a function it uses): it applies to the 3 screens under it, drawn once',
      ], 'a step a layout reaches through the code says which layout, and how many screens it guards')
      // the map leaves the gate out: one warning for the layout, never one per screen under it
      doc.steps = doc.steps.filter((s) => !(s.from === 'admin' && s.to === 'menu'))
      for (const s of doc.states) if (s.id === 'admin') s.end = true
      writeFileSync(file, JSON.stringify(doc, null, 2))
      const ck = cli('flows', 'check')
      eq(ck.stdout.split('\n').filter((l) => /^\s*warning: the code /.test(l)).map((l) => l.trim()), [
        `warning: the code goes from the 3 screens under a layout ("/admin" …) to "/menu" (${repo}:hooks/use-admin-access.ts:1), and no step draws it (admin → menu)`,
      ], `check: a gate the layout renders is one site (${ck.stdout.trim().slice(0, 600)})`)
      // the helper the tabs' layout reaches goes to the details under two conditions: two sites, one
      // pair of states; the step drawn without a condition is one warning, as for a screen's own sites
      put('utils/route-for.ts', "export function routeFor(kind: string, id: string) {\n  switch (kind) {\n    case 'liked': return { pathname: '/profile/[id]', params: { id } }\n    case 'reward': return { pathname: '/details', params: { id } }\n    case 'boost': return { pathname: '/details', params: { id, boost: '1' } }\n  }\n  return null\n}\n")
      git('add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'boost')
      ok(cli('index').status === 0, 'the app indexes again')
      for (const s of doc.steps) if (s.from === 'home' && s.to === 'details') delete s.when
      writeFileSync(file, JSON.stringify(doc, null, 2))
      const ck2 = cli('flows', 'check')
      eq(ck2.stdout.split('\n').filter((l) => /^\s*warning: the code /.test(l)).map((l) => l.trim()), [
        `warning: the code goes from the 3 screens under a layout ("/admin" …) to "/menu" (${repo}:hooks/use-admin-access.ts:1), and no step draws it (admin → menu)`,
        `warning: the code goes from the 3 screens under a layout ("/" …) to "/details" only when kind is 'reward' (${repo}:utils/route-for.ts:4), and the step home → details states no condition: say when, in the user's words`,
      ], `check: two guarded sites of one layout into one screen, and a step with no condition: one warning (${ck2.stdout.trim().slice(0, 900)})`)
    } finally { rmSync(P, { recursive: true, force: true }) }
  }
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
