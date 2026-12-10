// reel · video in's drawings (spec 2026-12-09 D11): each prototype variant's measured delta
// (docs/prototypes/<id>/<a|b>.delta.json, `graph changes --json`) drawn as the change review draws a
// design's (tools/graph/lib/review-svg.mjs): the tables it changes, the architecture diagrams and the
// user flows maps with its changes over today's. Today is what the project's checkout holds (the
// prototype's base): its saved diagrams and maps, from graph.architectureDir.
//
// What both deltas hold alike (the same op on the same target, stated the same way) is drawn once, for
// the chapter A and B share; the rest is drawn in each variant's chapter. With no B, nothing is shared.
// Each drawing takes the change review's shapes (facts-out.ts Drawing): its today form, then the change,
// in their light form under <reel>/drawings/, shown as the review's drawings are (drawingScenes). Side
// by side shows A's change beside B's, one html scene each.
//
// The graph's library and the change review's table cards are loaded at run time from beside the
// engine, as the user flows are (flows.ts). A delta that is missing, does not parse or does not
// validate is said, never guessed at; one that cannot be drawn (no library, no diagram) says why.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DRAWING_CSS, lightForm } from './facts-out.ts'
import type { Drawing, DrawingRead, DrawnPicture } from './facts-out.ts'
import { FLOW_GRAPH_LIB } from './flows.ts'
import type { Scene } from './types.ts'

type Json = Record<string, unknown>
type V = 'a' | 'b'
/** A change of a delta, in its own words (tools/graph/lib/data/delta.mjs). */
export type DeltaChange = { id: string; op: string; target: string; after?: Json; before?: Json; why: string; origin: string }
export type DeltaParts = { data: DeltaChange[]; architecture: DeltaChange[]; flows: DeltaChange[] }
/** A variant's delta as read: its changes, or why there are none to draw. `nothing`: the variant built nothing, so no delta is no loss. */
export type InDelta = { file: string; parts: DeltaParts | null; base: string | null; missing: string | null; problems: string[]; left: number; nothing: boolean }
/** A drawing as read, with what it draws (`tables`, `arch:<diagram>`, `flows:<map>`): side by side pairs A's and B's by it. */
export type InRead = DrawingRead & { name: string }

const CHANGE_REVIEW = fileURLToPath(new URL('../../scripts/change-review.mjs', import.meta.url))
const PARTS = ['data', 'architecture', 'flows'] as const
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

type DeltaLib = { validateDelta: (doc: unknown) => string[]; canonical: (x: unknown) => string; parseTarget: (t: string) => { error?: string; kind?: string; storeId?: string; entity?: string } }
type DrawLib = DeltaLib & {
  tablesSvg: (cards: unknown[], opts: { title: string; form?: 'today' }) => string | null
  flowsSvg: (opts: { doc: unknown; marks: unknown; notes: unknown; title: string; focus: boolean; form?: 'today' }) => string | null
  archSvg: (opts: { doc: unknown; marks: unknown; notes: unknown; title: string; form?: 'today' }) => string | null
  overlayArch: (docs: unknown[], items: unknown[]) => { file: string | null; doc: { title?: string }; marks: { components: Record<string, string>; connections: (string | null)[] }; notes: unknown }[]
  currentDiagrams: (project: unknown) => unknown[]
  currentFlows: (project: unknown) => unknown[]
  flowsDeltaStates: (list: unknown[], current: unknown[]) => unknown
  overlayFlows: (current: unknown[], s: unknown) => { doc: { title?: string }; marks: { states: Record<string, string | null>; steps: (string | null)[] }; notes: unknown; map: string }[]
  loadProject: (root: string) => unknown
  tableCards: (kind: string, items: unknown[], unplanned: unknown[], opts: { model: null; parseTarget: unknown; neighbours: boolean }) => { store: string; name: string; isNew: boolean; rows: unknown[] }[]
}

const load = async (file: string): Promise<Json> => (await import(pathToFileURL(file).href)) as Json
async function deltaLib(): Promise<DeltaLib> {
  return (await load(join(FLOW_GRAPH_LIB, 'data', 'delta.mjs'))) as unknown as DeltaLib
}
async function drawLib(): Promise<DrawLib> {
  const [delta, svg, arch, flows, project, review] = await Promise.all([join('data', 'delta.mjs'), 'review-svg.mjs', 'arch-change.mjs', 'flows-change.mjs', 'project.mjs'].map((f) => load(join(FLOW_GRAPH_LIB, f))).concat(load(CHANGE_REVIEW)))
  return { ...delta, ...svg, ...arch, ...flows, loadProject: project!.loadProject, tableCards: review!.tableCards } as unknown as DrawLib
}

/** A variant's measured delta, read from the prototype folder. `built`: the slices it built (a missing delta of a variant that built nothing is no loss). */
export async function readDelta(dir: string, v: V, built: number | null): Promise<InDelta> {
  const file = `${v}.delta.json`
  const at = join(dir, file)
  const none = (missing: string | null, problems: string[] = [], nothing = false): InDelta => ({ file, parts: null, base: null, missing, problems, left: 0, nothing })
  if (!existsSync(at)) return built === 0 ? none(`${v.toUpperCase()} built nothing, so there is nothing to measure`, [], true) : none(`${file} is missing: the prototype skill measures each variant's branch into it (graph changes --json)`)
  let doc: unknown
  try {
    doc = JSON.parse(readFileSync(at, 'utf8'))
  } catch (error) {
    return none(null, [`it is not JSON: ${(error as Error).message}`])
  }
  let errors: string[]
  try {
    errors = (await deltaLib()).validateDelta(doc)
  } catch (error) {
    return none(`the delta library did not load from ${FLOW_GRAPH_LIB}: ${(error as Error).message}`)
  }
  if (errors.length) return none(null, errors)
  const d = doc as Json
  const measured = isObj(d.measured) ? d.measured : null
  // a design's delta validates too: only a measured one says what the branch holds
  if (measured === null) return none(null, [`it is a design's plan (no measured block), not a measure of ${v.toUpperCase()}'s branch: the prototype skill measures it with graph changes --json`])
  const parts = Object.fromEntries(PARTS.map((p) => [p, Array.isArray(d[p]) ? (d[p] as DeltaChange[]) : []])) as DeltaParts
  return { file, parts, base: typeof measured.base === 'string' ? measured.base : null, missing: null, problems: [], left: Array.isArray(measured.left) ? measured.left.length : 0, nothing: false }
}

/** What both deltas hold alike, and what is each one's own: { shared, a, b } (shared empty without both). */
export async function splitDeltas(a: DeltaParts | null, b: DeltaParts | null): Promise<{ shared: DeltaParts; a: DeltaParts | null; b: DeltaParts | null }> {
  const empty = (): DeltaParts => ({ data: [], architecture: [], flows: [] })
  if (!a || !b) return { shared: empty(), a, b }
  const { canonical } = await deltaLib()
  const key = (c: DeltaChange) => canonical({ op: c.op, target: c.target, after: c.after ?? null })
  const shared = empty()
  const ownA = empty()
  const ownB = empty()
  for (const p of PARTS) {
    const inB = new Set(b[p].map(key))
    const inA = new Set(a[p].map(key))
    for (const c of a[p]) (inB.has(key(c)) ? shared[p] : ownA[p]).push(c)
    for (const c of b[p]) if (!inA.has(key(c))) ownB[p].push(c)
  }
  return { shared, a: ownA, b: ownB }
}

/** How many changes a delta's parts hold, in words: "2 data changes, 1 to the architecture". */
export const changesText = (p: DeltaParts): string =>
  [p.data.length ? plural(p.data.length, 'data change') : '', p.architecture.length ? `${p.architecture.length} to the architecture` : '', p.flows.length ? `${p.flows.length} to the user flows` : ''].filter(Boolean).join(', ') || 'no change'

/** A drawing that draws nothing: no state, component or table in it (change-review.mjs drawsNothing). */
const drawsNothing = (svg: string): boolean => !/ data-(?:id|tbl)="/.test(svg)

/**
 * Draws a set of changes as the change review does: the tables, then each diagram and map they change,
 * each its today form then the change (review-svg.mjs `form: 'today'`), in their light form under
 * <out>/drawings/<stem>.<kind>[-n][.today].svg. → { reads, why } (why: nothing could be drawn, and why).
 * `around`: the data changes drawn elsewhere (the shared chapter's); a table these changes touch is
 * drawn whole, with those of them on it, so a variant's card is never a part of its table.
 */
export async function drawDeltas(parts: DeltaParts, { root, out, stem, who, from, around = [] }: { root: string; out: string; stem: string; who: string; from: string; around?: DeltaChange[] }): Promise<{ reads: InRead[]; why: string | null }> {
  if (!parts.data.length && !parts.architecture.length && !parts.flows.length) return { reads: [], why: null }
  let lib: DrawLib
  try {
    lib = await drawLib()
  } catch (error) {
    return { reads: [], why: `the drawing library did not load from ${FLOW_GRAPH_LIB}: ${(error as Error).message}` }
  }
  const reads: InRead[] = []
  const keep = (name: string, svg: string): string => {
    mkdirSync(join(out, 'drawings'), { recursive: true })
    writeFileSync(join(out, 'drawings', name), svg)
    return `drawings/${name}`
  }
  const save = (kind: string, n: number, what: string, change: { title: string; alt: string; svg: string | null }, today: { title: string; alt: string; svg: string | null }) => {
    if (!change.svg) return
    const name = `${stem}.${kind}${n ? `-${n + 1}` : ''}`
    const svgs = { change: lightForm(change.svg), today: today.svg && !drawsNothing(today.svg) ? lightForm(today.svg) : null }
    const todayPic: DrawnPicture | null = svgs.today === null ? null : { title: today.title, alt: today.alt, image: keep(`${name}.today.svg`, svgs.today) }
    const drawing: Drawing = { kind, today: todayPic, change: { title: change.title, alt: change.alt, image: keep(`${name}.svg`, svgs.change) }, empty: todayPic === null }
    reads.push({ text: change.title, detail: change.alt, missing: null, from, drawing, svgs, name: what })
  }
  // state 'measured': no plan to hold it against, so a mark follows its op and a note says it was measured
  const items = (list: DeltaChange[], part: string) => list.map((c) => ({ ...c, part, state: 'measured', detail: [] }))
  // the tables: each one it touches, drawn from the delta alone (a measure carries a table's whole shape)
  if (parts.data.length) {
    const tableOf = (c: DeltaChange): string | null => {
      const t = lib.parseTarget(c.target)
      return t.error ? null : `${t.storeId}\0${String(t.entity).toLowerCase()}`
    }
    const mine = new Set(parts.data.map(tableOf).filter((t) => t !== null))
    const whole = around.filter((c) => mine.has(tableOf(c) as string))
    const all = [...whole, ...parts.data]
    const cards = lib.tableCards('before', items(all, 'data'), [], { model: null, parseTarget: lib.parseTarget, neighbours: false })
    // with no model every card reads as a new table: only one the delta adds whole is
    const added = new Set(all.filter((c) => c.op === 'add').map((c) => lib.parseTarget(c.target)).filter((t) => !t.error && t.kind === 'entity').map((t) => `${t.storeId}\0${String(t.entity).toLowerCase()}`))
    for (const c of cards) c.isNew = added.has(`${c.store}\0${c.name.toLowerCase()}`)
    const which = cards.length === 1 ? 'the table it changes' : `the ${cards.length} tables it changes`
    const title = `${who}: ${which}`
    const was = `${who}: ${which}, today`
    const old = cards.filter((c) => !c.isNew).map((c) => c.name)
    const also = whole.length ? ', drawn whole with what A and B both change' : ''
    save('tables', 0, 'tables', { title, alt: `${cards.map((c) => c.name).join(', ')}: ${plural(parts.data.length, 'change')}${also}`, svg: lib.tablesSvg(cards, { title }) }, { title: was, alt: `${old.join(', ')}, with no change marked`, svg: lib.tablesSvg(cards, { title: was, form: 'today' }) })
  }
  let project: unknown = null
  const projectWhy: string[] = []
  if (parts.architecture.length || parts.flows.length) {
    try {
      project = lib.loadProject(root)
    } catch (error) {
      projectWhy.push(`the project's diagrams could not be read: ${(error as Error).message}`)
    }
  }
  // the architecture: today's diagrams with its changes over them
  if (project && parts.architecture.length) {
    lib.overlayArch(lib.currentDiagrams(project), items(parts.architecture, 'architecture')).forEach((o, n) => {
      const name = o.doc.title || 'Architecture'
      const marks = [...Object.values(o.marks.components), ...o.marks.connections].filter(Boolean).length
      if (!marks) return
      const title = `${who}: ${name}, as it changes`
      const was = `${who}: ${name}, today`
      save('arch', n, `arch:${o.file ?? name}`, { title, alt: `${name}: ${plural(marks, 'element')} changed`, svg: lib.archSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title }) }, { title: was, alt: `${name}, architecture, with no change marked`, svg: lib.archSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title: was, form: 'today' }) })
    })
  }
  // the user flows: today's maps with its changes over them, focused on the change
  if (project && parts.flows.length) {
    const current = lib.currentFlows(project)
    lib.overlayFlows(current, lib.flowsDeltaStates(parts.flows, current)).forEach((o, n) => {
      const marks = [...Object.values(o.marks.states), ...o.marks.steps].filter(Boolean).length
      if (!marks) return
      const name = o.doc.title || o.map
      const title = `${who}: ${name}, as it changes`
      const was = `${who}: ${name}, today`
      save('flows', n, `flows:${o.map}`, { title, alt: `${name}, user flows: ${plural(marks, 'state or step', 'states and steps')} changed`, svg: lib.flowsSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title, focus: true }) }, { title: was, alt: `${name}, user flows, with no change marked`, svg: lib.flowsSvg({ doc: o.doc, marks: o.marks, notes: o.notes, title: was, focus: true, form: 'today' }) })
    })
  }
  return { reads, why: reads.length ? null : projectWhy[0] ?? 'none of its changes is on a table, a saved diagram or a user flows map of the project' }
}

const escSide = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
/** Side by side's own style: two drawings in a row, each on its white card under its caption. */
const SIDE_CSS = `${DRAWING_CSS}.side{flex:1;min-height:0;display:flex;gap:28px}.side .drawing{flex:1;min-width:0}`

/**
 * Side by side: A's change beside B's, one `html` scene (types.ts HtmlScene), each drawing inline as
 * a data: URL. A drawing only one variant has is shown alone, captioned as such; one whose picture is
 * gone says so in words. The narrator writes its `say` only.
 */
export function sideScene(pair: { a: Drawing | null; b: Drawing | null }, svgOf: (image: string) => string | null, { id, persona }: { id: string; persona: string }): Scene {
  const alone = !pair.a || !pair.b
  const half = (v: 'A' | 'B', d: Drawing): string => {
    const svg = svgOf(d.change.image)
    const caption = `${d.change.title}${alone ? ` · only ${v} changes it` : ''}`
    if (svg === null) return `<figure class="drawing none"><figcaption>${escSide(caption)}</figcaption><p>${escSide(`${d.change.image} is gone`)}</p></figure>`
    return `<figure class="drawing"><figcaption>${escSide(caption)}</figcaption><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" alt="${escSide(d.change.alt)}"></figure>`
  }
  const halves = [pair.a ? half('A', pair.a) : '', pair.b ? half('B', pair.b) : ''].join('')
  return { kind: 'html', id, persona, say: '', html: `<div class="side">${halves}</div>`, css: SIDE_CSS }
}

/** A designed artboard of a variant's design folder (<v>.design/, scripts/design.mjs): its file, role, route, the state it stands for, and its markup's hash. */
export type InBoard = { board: string; role: string; route: string | null; state: string | null; hash: string | null }

/**
 * A variant's designed screens: the artboards its design.json lists, in its order. null: no design
 * folder (the intent changes nothing a user sees); a string: why it could not be read. The artboards are
 * listed, never rendered here: a capture's pictures are what video in shows of a screen.
 */
export function readDesign(dir: string, v: V): InBoard[] | string | null {
  const folder = join(dir, `${v}.design`)
  if (!existsSync(folder)) return null
  let side: unknown
  try {
    side = JSON.parse(readFileSync(join(folder, 'design.json'), 'utf8'))
  } catch (error) {
    return `${v}.design/design.json could not be read: ${(error as Error).message}`
  }
  const boards = isObj(side) && isObj(side.boards) ? side.boards : null
  if (boards === null) return `${v}.design/design.json lists no artboard`
  return Object.entries(boards).map(([board, meta]) => {
    const m = isObj(meta) ? meta : {}
    let hash: string | null = null
    try {
      hash = createHash('sha256').update(readFileSync(join(folder, board))).digest('hex').slice(0, 16)
    } catch {}
    const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
    return { board, role: str(m.role) ?? 'unknown', route: str(m.route), state: str(m.state), hash }
  })
}

/** What video in draws of a set of changes: the drawings as read (facts-out.ts DrawingRead), why none, and the changes in words. */
export type InDrawn = { reads: InRead[]; why: string | null; changes: string }
/** Each variant's measured delta and designed screens, and what is drawn of them (spec 2026-12-09 D11). */
export type InMeasured = { deltas: { a: InDelta; b: InDelta | null }; drawn: { shared: InDrawn | null; a: InDrawn | null; b: InDrawn | null }; designs: { a: InBoard[] | string | null; b: InBoard[] | string | null } }

/**
 * Reads both variants' deltas and designs, and draws them into <out>/drawings/ (emptied before, with
 * the review's drawings). `built`: each variant's slices built (null: not recorded); `b` undefined: there is no B.
 */
export async function measureIn(dir: string, { root, out, built }: { root: string; out: string; built: { a: number | null; b: number | null | undefined } }): Promise<InMeasured> {
  const deltaA = await readDelta(dir, 'a', built.a)
  const deltaB = built.b === undefined ? null : await readDelta(dir, 'b', built.b)
  const split = await splitDeltas(deltaA.parts, deltaB?.parts ?? null)
  const draw = async (parts: DeltaParts | null, stem: string, who: string, from: string, around: DeltaChange[] = []): Promise<InDrawn | null> => (parts === null ? null : { ...(await drawDeltas(parts, { root, out, stem, who, from, around })), changes: changesText(parts) })
  const both = deltaA.parts !== null && deltaB?.parts != null
  return {
    deltas: { a: deltaA, b: deltaB },
    drawn: {
      shared: both && changesText(split.shared) !== 'no change' ? await draw(split.shared, 'shared', 'A and B', 'a.delta.json, b.delta.json') : null,
      // a table the shared chapter drew is drawn whole in each variant's own
      a: await draw(split.a, 'a', 'A', 'a.delta.json', split.shared.data),
      b: await draw(split.b, 'b', 'B', 'b.delta.json', split.shared.data),
    },
    designs: { a: readDesign(dir, 'a'), b: built.b === undefined ? null : readDesign(dir, 'b') },
  }
}
