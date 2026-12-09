// grimoire graph · tests for lib/review-svg.mjs: a change drawn as pictures (spec 2026-12-09 D1, D6),
// pure functions, no browser.
//   Run:  node tools/graph/tests/review-svg.test.mjs
//
//  What this locks down:
//    • the tables: laid out as the Data tab lays them out, the touched tables and one hop of foreign
//      key neighbours in gray, a foreign key line between two drawn tables and none to a table left out
//    • each mark has its colour and its shape: green and a solid border for new, amber and a dot for
//      changed, red and a strike-through for removed
//    • the flow's focus: each changed state and step, one step either side, the rest as "+N states"
//    • the architecture: the delta's changes over the saved diagram, focused the same way; a line's
//      label never covers a box
//    • over 128 KB a drawing drops its neighbours first, then names what it left out
//    • the today form carries no change mark, and leaves out what the change adds
import { MAX_SVG, MARK_FORM, tablesSvg, flowsSvg, archSvg, overlayArch } from '../lib/review-svg.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${JSON.stringify(got)})`}`)
const all = (svg, re) => [...svg.matchAll(re)].map((m) => m[1])
// the group of one drawn element, from its opening tag to the next element of the same kind
const groupOf = (svg, attr, id) => { const i = svg.indexOf(`${attr}="${id}"`); if (i < 0) return ''; const j = svg.indexOf(`${attr}="`, i + 1); return svg.slice(svg.lastIndexOf('<g', i), j < 0 ? undefined : j) }
const standalone = (svg) => typeof svg === 'string' && svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && svg.endsWith('</svg>') && svg.length <= MAX_SVG && !/<script|href=|url\((?!#)/i.test(svg)

const col = (name, type, extra = {}) => ({ name, type, ...extra })
const orders = { store: 'app:db', name: 'orders', rows: [col('id', 'INTEGER', { pk: true }), col('buyer_id', 'INTEGER'), col('note', 'TEXT', { mark: 'add', note: 'd-note: add' })], rels: [{ columns: ['buyer_id'], to: 'buyers', toColumns: ['id'] }] }
const buyers = { store: 'app:db', name: 'buyers', neighbour: true, rows: [col('id', 'INTEGER', { pk: true })], more: 3, rels: [] }
const refunds = { store: 'app:db', name: 'refunds', neighbour: true, rows: [col('id', 'INTEGER', { pk: true }), col('order_id', 'INTEGER')], rels: [{ columns: ['order_id'], to: 'orders', toColumns: ['id'] }, { columns: ['id'], to: 'ledger', toColumns: ['id'] }] }

console.log('\n1 · the tables: the touched ones, one hop of neighbours in gray, the foreign key lines')
{
  const svg = tablesSvg([orders, buyers, refunds], { title: 'The table this plan changes' })
  ok(standalone(svg), 'a standalone SVG under the limit')
  eq(all(svg, /<g class="([^"]+)" data-tbl="/g), ['tbl t-chg', 'tbl nb', 'tbl nb'], 'the changed table, then its two neighbours drawn gray')
  eq(all(svg, /data-tbl="([^"]+)"/g), ['orders', 'buyers', 'refunds'], 'every card named')
  eq(all(svg, /<path class="fk[^"]*" data-fk="([^"]+)"/g), ['orders>buyers', 'refunds>orders'], 'a foreign key line between drawn tables, none to a table left out')
  ok((svg.match(/marker-start="url\(#many\)" marker-end="url\(#one\)"/g) || []).length === 2, 'each line ends as the Data tab ends it: many at the referencing side, one at the referenced')
  ok(/\+ 3 more/.test(groupOf(svg, 'data-tbl', 'buyers')), 'a neighbour shows its keys and counts the rest')
  ok(/neighbour/.test(groupOf(svg, 'data-tbl', 'buyers')) && /gray: a neighbour/.test(svg), 'a neighbour says what it is, and the legend says what gray means')
  const xy = all(svg, /<rect class="card" x="(\d+)" y="(\d+)"/g)
  ok(new Set(all(svg, /<rect class="card" (x="\d+" y="\d+")/g)).size === 3 && xy.length === 3, 'each card placed apart (the ERD layout)')
}

console.log('\n2 · each mark has its colour and its shape')
{
  eq(Object.fromEntries(Object.entries(MARK_FORM).map(([m, f]) => [m, `${f.tone}/${f.shape}`])), {
    add: 'new/solid', prop: 'new/solid', built: 'new/solid', pend: 'new/ghost', chg: 'changed/dot', diff: 'changed/dot', unpl: 'unplanned/dot', rm: 'removed/strike', gone: 'removed/strike',
  }, 'every mark: new, changed or removed, with its shape')
  const cards = [
    { store: 'app:db', name: 'orders', rows: [col('id', 'INTEGER', { pk: true }), col('note', 'TEXT', { mark: 'add' }), col('total', 'BIGINT', { mark: 'chg' }), col('legacy', 'TEXT', { mark: 'rm' })], rels: [] },
    { store: 'app:db', name: 'refunds', isNew: true, rows: [col('id', 'INTEGER', { mark: 'add' })], rels: [] },
    { store: 'app:db', name: 'archive', rows: [col('id', 'INTEGER', { mark: 'rm' })], rels: [] },
  ]
  const svg = tablesSvg(cards)
  eq(all(svg, /<g class="([^"]+)" data-tbl="/g), ['tbl t-chg', 'tbl t-new', 'tbl t-rm'], 'a changed table, a new one, a removed one')
  const row = (m) => { const i = svg.indexOf(`<g class="row-${m}"`); return svg.slice(i, svg.indexOf('</g>', i)) }
  ok(/class="bar"/.test(row('add')) && !/class="dot"|class="strike"/.test(row('add')), 'a new column: its bar, no dot, no strike')
  ok(/<circle class="dot"/.test(row('chg')), 'a changed column: a dot')
  ok(/<line class="strike"/.test(row('rm')), 'a removed column: struck through')
  ok(/<circle class="dot"/.test(groupOf(svg, 'data-tbl', 'orders')) && /<line class="strike"/.test(groupOf(svg, 'data-tbl', 'archive')), 'a changed table has a dot on its header, a removed one its name struck')
  const css = /<style>([\s\S]*?)<\/style>/.exec(svg)[1]
  ok(/\.t-new \.card\{[^}]*stroke:var\(--ok\)/.test(css) && !/\.t-new \.card\{[^}]*dasharray/.test(css), 'new: green, a solid border')
  ok(/\.t-chg \.card\{[^}]*stroke:var\(--warn\)/.test(css) && /\.t-rm \.card\{[^}]*stroke:var\(--err\)/.test(css), 'changed: amber; removed: red')
  ok(/\.row-add \.bar[^{]*\{fill:var\(--ok\)/.test(css) && /\.row-chg \.bar[^{]*\{fill:var\(--warn\)/.test(css) && /\.row-rm \.bar[^{]*\{fill:var\(--err\)/.test(css), 'and the same colours on the columns')
  const fl = flowsSvg({ doc: { title: 'shop', states: [{ id: 'a', label: 'A', start: true }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }], steps: [{ from: 'a', to: 'b', label: 'go' }, { from: 'a', to: 'c', label: 'leave' }] }, marks: { states: { a: 'chg', b: 'prop', c: 'rm' }, steps: [null, null] } })
  ok(/<circle class="dot"/.test(groupOf(fl, 'data-id', 'a')) && /<line class="strike"/.test(groupOf(fl, 'data-id', 'c')) && !/class="dot"|class="strike"/.test(groupOf(fl, 'data-id', 'b')), 'a state: a dot when changed, struck when removed, its border alone when new')
  const fcss = /<style>([\s\S]*?)<\/style>/.exec(fl)[1]
  ok(/\.m-prop \.box[^{]*\{stroke:var\(--ok\)/.test(fcss) && /\.m-rm \.box[^{]*\{stroke:var\(--err\)/.test(fcss) && /\.m-chg \.box[^{]*\{stroke:var\(--warn\)/.test(fcss), 'the states: green, amber, red')
}

console.log('\n3 · the flow: each change, one step either side, the rest counted')
{
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  const doc = { title: 'shop', states: ids.map((id, i) => ({ id, label: id.toUpperCase(), ...(i === 0 ? { start: true } : {}), ...(i === 5 ? { end: true } : {}) })), steps: ids.slice(1).map((id, i) => ({ from: ids[i], to: id, label: `${ids[i]} to ${id}` })) }
  const svg = flowsSvg({ doc, marks: { states: { d: 'chg' }, steps: doc.steps.map(() => null) }, notes: { 'state:d': 'f-d: change' }, title: 'shop', focus: true })
  ok(standalone(svg), 'a standalone SVG')
  eq(all(svg, /data-id="([^"]+)"/g), ['c', 'd', 'e'], 'the changed state and one step either side')
  eq(all(svg, /<path class="conn[^"]*" data-step="(\d+)"/g), ['2', '3'], 'the steps between the states drawn, keeping their index')
  ok(/>\+3 states</.test(svg) && /left out: A, B, F/.test(svg), 'the rest of the map is a "+3 states" mark naming them')
  eq(all(svg, /<g class="([^"]*)" data-id="/g), ['nb', 'm-chg', 'nb'], 'the states around the change in gray')
  const step = flowsSvg({ doc, marks: { states: {}, steps: [null, 'prop', null, null, null] }, focus: true })
  eq(all(step, /data-id="([^"]+)"/g), ['a', 'b', 'c', 'd'], 'a changed step keeps its two states and one step either side of them')
  ok(/>\+2 states</.test(step), 'and counts the two left out')
  const whole = flowsSvg({ doc, marks: { states: { d: 'chg' }, steps: doc.steps.map(() => null) } })
  eq(all(whole, /data-id="([^"]+)"/g), ids, 'without the focus, the whole map')
}

console.log('\n4 · the architecture: the delta over the diagram, the change and one hop around it')
{
  const doc = { title: 'system', components: ['developer', 'skills', 'reel', 'knowledge', 'page', 'index'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), type: 'cli' })),
    connections: [{ from: 'developer', to: 'skills', label: 'asks' }, { from: 'skills', to: 'reel', label: 'render' }, { from: 'skills', to: 'knowledge', label: 'read' }, { from: 'reel', to: 'knowledge', label: 'notes' }, { from: 'page', to: 'index', label: 'reads' }] }
  const items = [
    { id: 'A1', op: 'add', target: 'component:board', after: { label: 'Design board', type: 'cli' }, state: 'pending', why: 'the board ships' },
    { id: 'A2', op: 'add', target: 'connection:skills->board', after: { label: 'states' }, state: 'pending', why: 'skills capture' },
    { id: 'A3', op: 'add', target: 'connection:reel->board', after: { label: 'recapture' }, state: 'pending', why: 'videos capture' },
    { id: 'A4', op: 'remove', target: 'connection:reel->knowledge', state: 'pending', why: 'no longer read' },
  ]
  const ov = overlayArch([{ file: 'docs/architecture/system.architecture.json', doc }], items)
  eq(ov.map((o) => [o.file, o.marks.components, o.marks.connections]), [['docs/architecture/system.architecture.json', { board: 'prop' }, [null, null, null, 'rm', null, 'prop', 'prop']]], 'the proposed component and lines added and marked, the line to remove marked')
  const svg = archSvg({ ...ov[0], title: 'system: the plan over it' })
  ok(standalone(svg), 'a standalone SVG')
  eq(all(svg, /data-id="([^"]+)"/g), ['developer', 'skills', 'reel', 'knowledge', 'board'], 'the changed components and one hop around them')
  eq(all(svg, /<g class="([^"]*)" data-id="/g), ['nb', 'nb', 'nb', 'nb', 'm-prop'], 'the new component green, the rest gray')
  eq(all(svg, /<path class="conn([^"]*)" data-conn="/g), ['', '', '', ' m-rm', ' m-prop', ' m-prop'], 'the lines among them: two new, one to remove')
  ok(/>\+2 components</.test(svg) && /left out: Page, Index/.test(svg), 'the rest counted and named')
  ok(/<line class="strike"/.test(svg), 'the line to remove struck through')
  eq(overlayArch([{ file: 'x', doc }], []), [], 'no architecture change: nothing to draw')
  const none = overlayArch([], items.slice(0, 1))
  eq(none.map((o) => [o.file, o.doc.components.map((c) => c.id)]), [[null, ['board']]], 'no saved diagram: the proposed component drawn alone')
  // three boxes in a row, 184 wide, 296 apart, 36 to 100 high: the line from the first to the third
  // crosses the middle box, and its label never covers that box's name
  const row = { components: [{ id: 'a', label: 'Alpha', col: 0, row: 0 }, { id: 'b', label: 'Beta', col: 1, row: 0 }, { id: 'c', label: 'Gamma', col: 2, row: 0 }], connections: [{ from: 'a', to: 'b', label: 'x' }, { from: 'b', to: 'c', label: 'y' }, { from: 'a', to: 'c', label: 'long way round' }] }
  const across = archSvg({ doc: row, focus: false })
  eq(all(across, /<g class="lab"><rect x="[^"]+" y="([^"]+)"/g), ['56', '56', '102'], 'a label the middle box would hide is moved below it (the box ends at 100); the others stay on their line')
}

console.log('\n5 · over 128 KB: the neighbours go first, and the drawing says what it left out')
{
  const near = Array.from({ length: 420 }, (_, i) => ({ store: 'app:db', name: `neighbour_table_with_a_long_name_${String(i).padStart(3, '0')}`, neighbour: true, rows: [col('id', 'INTEGER', { pk: true }), col('orders_id', 'INTEGER')], rels: [{ columns: ['orders_id'], to: 'orders', toColumns: ['id'] }] }))
  const full = tablesSvg([orders, ...near], { title: 't' })
  ok(standalone(full), 'still a drawing under the limit')
  eq(all(full, /data-tbl="([^"]+)"/g), ['orders'], 'the touched table kept, every neighbour dropped')
  ok(/Left out to stay under 128 KB: 420 neighbour tables \(neighbour_table_with_a_long_name_000, neighbour_table_with_a_long_name_001, /.test(full), 'and it names what it left out')
  const comps = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, label: `Neighbour component ${i}`, type: 'cli' }))
  const doc = { title: 'big', components: [{ id: 'hub', label: 'Hub', type: 'cli' }, ...comps], connections: comps.map((c) => ({ from: 'hub', to: c.id, label: 'calls it with a label' })) }
  const svg = archSvg({ doc, marks: { components: { hub: 'chg' }, connections: doc.connections.map(() => null) }, title: 'big' })
  ok(standalone(svg), 'the architecture too')
  eq(all(svg, /data-id="([^"]+)"/g), ['hub'], 'only the change kept')
  ok(/Left out to stay under 128 KB: the 300 components one step around the change/.test(svg) && />\+300 components</.test(svg), 'and it says so')
}

console.log('\n6 · today: no change mark, and nothing the change adds')
{
  const t = tablesSvg([orders, buyers, refunds, { store: 'app:db', name: 'payouts', isNew: true, rows: [col('id', 'INTEGER', { mark: 'add' })], rels: [] }], { form: 'today' })
  ok(standalone(t), 'a standalone SVG')
  eq(all(t, /data-tbl="([^"]+)"/g), ['orders', 'buyers', 'refunds'], 'a new table is not there today')
  ok(!/class="row-|class="dot"|class="strike"|t-new|t-chg|t-rm/.test(t.replace(/<style>[\s\S]*?<\/style>/, '')) && !/>note</.test(t), 'no mark, and the column to add is not there')
  const lines = tablesSvg([{ ...orders, rels: [{ columns: ['buyer_id'], to: 'buyers', toColumns: ['id'], mark: 'rm' }, { columns: ['note'], to: 'buyers', toColumns: ['id'], mark: 'add' }] }, buyers], { form: 'today' })
  eq([all(lines, /data-fk="([^"]+)"/g), /class="fk m-/.test(lines)], [['orders>buyers'], false], 'a line to remove is there today, unmarked; a line the change adds is not')
  const doc = { title: 'shop', states: [{ id: 'a', label: 'A', start: true }, { id: 'b', label: 'B' }, { id: 'n', label: 'New' }], steps: [{ from: 'a', to: 'b', label: 'go' }, { from: 'b', to: 'n', label: 'on' }] }
  const f = flowsSvg({ doc, marks: { states: { n: 'prop', b: 'chg' }, steps: [null, 'prop'] }, form: 'today', focus: true })
  eq(all(f, /data-id="([^"]+)"/g), ['a', 'b'], 'the flow today: the state the change adds is not there')
  ok(!/class="m-|class="nb"|class="dot"|class="strike"/.test(f.replace(/<style>[\s\S]*?<\/style>/, '')), 'no mark, nothing gray')
  const ov = overlayArch([{ file: 'x', doc: { title: 's', components: [{ id: 'a', label: 'A' }], connections: [] } }], [{ id: 'A1', op: 'add', target: 'component:b', after: { label: 'B' }, state: 'pending', why: 'w' }, { id: 'A2', op: 'add', target: 'connection:a->b', after: { label: 'l' }, state: 'pending', why: 'w' }])
  const a = archSvg({ ...ov[0], form: 'today' })
  eq(all(a, /data-id="([^"]+)"/g), ['a'], 'the architecture today: no proposed component')
  ok(!/class="m-|class="dot"|class="strike"/.test(a.replace(/<style>[\s\S]*?<\/style>/, '')), 'and no mark')
}

console.log('\n7 · text is escaped')
{
  const svg = tablesSvg([{ store: 'a<b', name: 'x&y', rows: [col('"q"', '<t>')], rels: [] }], { title: '<script>' })
  ok(standalone(svg) && svg.includes('&lt;script&gt;') && svg.includes('x&amp;y') && svg.includes('&quot;q&quot;'), 'names, types and titles escaped')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
