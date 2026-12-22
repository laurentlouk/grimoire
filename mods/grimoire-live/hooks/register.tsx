// grimoire-live · a live view of grimoire beside the chat, drawn from one snapshot that
// grimoire's own `scripts/live.mjs` prints (the mod reads and decides nothing else):
//
//   - a pane, "grimoire run": the build loop's run as it goes (tasks, who works on what, the
//     latest decisions, the cost against its cap), opened by /grimoire-run (a toast says when a
//     run starts; the mod never opens a pane unasked);
//   - the status line: the running run, its progress and its cost;
//   - a card on graph_diff's row: its risk and what it reaches, at a glance;
//   - a toast when a run halts or ends, nears its cost cap, goes quiet, or the stuck watch flags
//     an agent;
//   - a pane, "grimoire changes": a change review (scripts/change-review.mjs), what a plan is about
//     to change in the data model, the architecture and the user flows before it runs, or what
//     drifted from it once it ran, with a button to acknowledge each planned change or the whole
//     review. Its diagrams are drawn the pane's width, zoom in and pan, and open the review's page on
//     the tab that draws their whole model. It is the one pane the mod opens unasked: once per new
//     review, so what changed is read and acknowledged, not missed. /grimoire-changes opens it any time.
//
// It draws nothing above the prompt: that band is left to the engine and to other mods (grimoire-voice
// says there whether it listens or speaks).
//
// Where it finds the script: grimoire's SessionStart hook writes the plugin's root into
// `<project>/.grimoire/live/plugin-root` (in a linked worktree, the main checkout's is read too).
// It is followed only when it names an installed grimoire outside the project. Without it
// (grimoire not installed, never run here) the mod draws nothing but the pane's one line saying why.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { LiveReview, LiveSnapshot } from '../types'
import type { DiagramMove } from './view'
import { ago, canMove, changesSummary, costShare, costText, diffSummary, driftMarkdown, FIT, isChangesTool, isDiffTool, isReviewSvg, reviewKey, reviewLine, reviewTitle, reviewToOpen, statusLine, STATE_WORD, stepView, TAB_OF, transitions, zoomedSvg, ZOOMS } from './view'

const PANE = 'grimoire-run'
const REVIEW = 'grimoire-changes'
const EVERY_MS = 5000
const snapshot = atom({ plugin: 'grimoire-live', key: 'snapshot' } as const, null, { shape: 'snapshot-1' })
const problem = atom({ plugin: 'grimoire-live', key: 'problem' } as const, null)
const reviewShown = atom({ plugin: 'grimoire-live', key: 'reviewShown' } as const, null)
const reviewNote = atom({ plugin: 'grimoire-live', key: 'reviewNote' } as const, null)
const diagramViews = atom({ plugin: 'grimoire-live', key: 'diagramViews' } as const, {}, { shape: 'views-1' })
// the plugin root the last poll found: the acknowledge buttons run its change-review.mjs
let pluginRoot: string | null = null

// what the last poll read, its time left out (a reload starts these over; the snapshot itself is
// kept in $.state, so a reload compares with what was drawn)
let lastKey = ''
// the poll in flight: a second caller waits for it rather than starting another
let inflight: Promise<void> | null = null
let lastStatus: string | undefined
let lastProblem: string | null | undefined
let tick: { cancel: () => void } | null = null
// per working directory: the main checkout's root when it is a linked git worktree, else null
const mainOf = new Map<string, string | null>()

// a write redraws the pane: only when the reason changes
async function setProblem($: EngineInterface, why: string | null) {
  if (why === lastProblem) return
  lastProblem = why
  await update($, problem, () => why)
}

function setStatus($: EngineInterface, text: string | undefined) {
  if (text === lastStatus) return
  lastStatus = text
  $.ui.status(text)
}

// The snapshot stopped coming (no pointer, the script failed): nothing stale stays on screen.
async function lost($: EngineInterface, why: string) {
  setStatus($, undefined)
  if (lastKey) { lastKey = ''; await update($, snapshot, () => null) }
  await setProblem($, why)
}

const trimSlash = (p: string) => p.replace(/\/+$/, '')
const isUnder = (p: string, dir: string) => { const d = trimSlash(dir); return p === d || p.startsWith(`${d}/`) }

// A linked worktree keeps grimoire's state in its main checkout: git says where that is.
async function mainCheckout($: EngineInterface, cwd: string): Promise<string | null> {
  if (mainOf.has(cwd)) return mainOf.get(cwd) ?? null
  let main: string | null = null
  try {
    const r = await $.process.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, timeoutMs: 5000 })
    const dir = r.exitCode === 0 ? String(r.stdout).trim() : ''
    if (dir.endsWith('/.git')) { const m = dir.slice(0, -'/.git'.length); if (m && m !== trimSlash(cwd)) main = m }
  } catch {}
  mainOf.set(cwd, main)
  return main
}

// The pointer grimoire's SessionStart hook writes, trusted only when it names an installed grimoire:
// an absolute path outside the project (a repository could ship a pointer to a script of its own),
// holding a plugin.json named grimoire and scripts/live.mjs.
async function grimoireRoot($: EngineInterface, cwd: string): Promise<{ root: string } | { why: string }> {
  const main = await mainCheckout($, cwd)
  let raw: string | null = null
  for (const dir of [cwd, main]) {
    if (!dir || raw) continue
    try { raw = (String(await $.fs.read(`${trimSlash(dir)}/.grimoire/live/plugin-root`)).split('\n')[0] ?? '').trim() || null } catch {}
  }
  if (!raw) return { why: 'grimoire has not run in this project yet (its session hook writes .grimoire/live/plugin-root)' }
  const root = trimSlash(raw)
  const ok = root.startsWith('/') && !/(^|\/)\.\.?(\/|$)/.test(root) && !isUnder(root, cwd) && !(main && isUnder(root, main))
  if (ok) {
    try {
      const manifest = JSON.parse(String(await $.fs.read(`${root}/.claude-plugin/plugin.json`)))
      await $.fs.stat(`${root}/scripts/live.mjs`)
      if (manifest?.name === 'grimoire') return { root }
    } catch {}
  }
  return { why: '.grimoire/live/plugin-root does not name an installed grimoire: not followed' }
}

function poll($: EngineInterface): Promise<void> {
  if (!inflight) inflight = pollOnce($).finally(() => { inflight = null })
  return inflight
}

async function pollOnce($: EngineInterface) {
  try {
    const cwd: string = await $.session.cwd()
    const found = await grimoireRoot($, cwd)
    if ('why' in found) return await lost($, found.why)
    pluginRoot = found.root
    const ran = await $.process.run(['node', `${found.root}/scripts/live.mjs`, '--root', cwd], { timeoutMs: 15000 })
    if (ran.exitCode !== 0) return await lost($, `scripts/live.mjs exited ${ran.exitCode}`)
    const snap = JSON.parse(String(ran.stdout).trim()) as LiveSnapshot
    if (!snap || snap.version !== 1) return await lost($, 'scripts/live.mjs printed a snapshot this mod does not read (update grimoire-live)')
    await setProblem($, null)
    // its time changes on every call: the rest decides whether anything is to be drawn again
    const key = JSON.stringify({ ...snap, at: null })
    if (key === lastKey) return
    lastKey = key
    // what was drawn before (kept through a reload); a session's first snapshot is the baseline,
    // never toasted
    const before = await read($, snapshot)
    await update($, snapshot, () => snap)
    setStatus($, statusLine(snap))
    if (before) for (const line of transitions(before, snap)) $.ui.toast(line)
    // a new change review opens its pane, once
    const review = reviewToOpen(before, snap, await read($, reviewShown), Date.parse(snap.at) || Date.now())
    if (review) {
      await update($, reviewShown, () => reviewKey(review))
      await update($, reviewNote, () => null)
      await $.ui.open({ id: REVIEW, title: 'grimoire changes' })
      $.ui.toast(`${reviewTitle(review)}: ${review.toAck.length} change(s) to acknowledge`)
    }
  } catch (err) {
    // the module may be going (a reload, the session's end): what is left to say is said if it can be
    await lost($, `the live snapshot could not be read: ${String((err as Error)?.message ?? err).slice(0, 160)}`).catch(() => {})
  }
}

// The review's page in the browser, on one of its tabs when asked (a diagram's Open button: the tab that
// draws its whole model, zoomable). grimoire's own script opens it (change-review.mjs open, which reaches
// the tab through a page of one line beside the review, since macOS's opener drops a file: URL's anchor).
// A grimoire older than that command (its usage, exit 2) gets the page itself, through the system's
// opener (open on macOS, xdg-open elsewhere): the mod runs where the files are, and the desktop app
// draws a file: link as plain text (it follows https: only).
async function openPage($: EngineInterface, r: LiveReview, tab: string | null) {
  if (pluginRoot) {
    try {
      const cwd: string = await $.session.cwd()
      const ran = await $.process.run(['node', `${pluginRoot}/scripts/change-review.mjs`, 'open', '--root', r.root || cwd, '--id', r.id, '--kind', r.kind, ...(tab ? ['--tab', tab] : [])], { timeoutMs: 15000 })
      const said = String(ran.exitCode === 0 ? ran.stdout : ran.stderr).trim().split('\n')[0] ?? ''
      if (ran.exitCode === 0) { await update($, reviewNote, () => said || 'opened'); return }
      if (ran.exitCode !== 2) { await update($, reviewNote, () => `not opened: ${said || `exit ${ran.exitCode}`}`); return }
    } catch {}
  }
  const page = r.page
  if (!page) { await update($, reviewNote, () => 'not opened: the review has no page'); return }
  for (const opener of ['open', 'xdg-open']) {
    try { const ran = await $.process.run([opener, page], { timeoutMs: 10000 }); if (ran.exitCode === 0) { await update($, reviewNote, () => `opened ${page}`); return } } catch {}
  }
  await update($, reviewNote, () => `not opened: open ${page} in a browser`)
}

// A diagram's zoom or pan, kept for the diagrams of the review on show alone; a diagram back to all of it
// leaves the list
async function moveDiagram($: EngineInterface, file: string, move: DiagramMove) {
  const shown = new Set(((await read($, snapshot))?.changes?.latest?.diagrams ?? []).map((d) => d.file))
  await update($, diagramViews, (all) => {
    const next = stepView(all[file] ?? FIT, move)
    const kept = Object.fromEntries(Object.entries(all).filter(([f]) => f !== file && shown.has(f)))
    return next.zoom === 1 ? kept : { ...kept, [file]: next }
  })
}

// A review's diagram, read when the pane draws: the SVG text, or null (gone, unreadable, too large for
// an Svg). Only a standalone SVG a change review wrote is read (view.ts isReviewSvg).
async function readSvg($: EngineInterface, file: string): Promise<string | null> {
  if (!isReviewSvg(file)) return null
  try { const t = String(await $.fs.read(file)); return t.startsWith('<svg') && t.length <= 131072 ? t : null } catch { return null }
}

// An acknowledgement runs grimoire's own script (it writes the delta and the review's ack.json); the
// pane says what it answered, then shows the review as the next poll reads it.
async function acknowledge($: EngineInterface, id: string, change: string | null, reviewRoot: string | null) {
  const root = pluginRoot
  if (!root) { await update($, reviewNote, () => 'grimoire was not found: nothing written'); return }
  const cwd: string = await $.session.cwd()
  await update($, reviewNote, () => (change ? `acknowledging ${change}…` : 'acknowledging the review…'))
  try {
    // the review's own root (a worktree's session may list its main checkout's), and the change as
    // --change=<id>: an id that looks like a flag stays a value
    const r = await $.process.run(['node', `${root}/scripts/change-review.mjs`, 'ack', '--root', reviewRoot || cwd, '--id', id, ...(change ? [`--change=${change}`] : ['--all'])], { timeoutMs: 30000 })
    const said = String(r.exitCode === 0 ? r.stdout : r.stderr).trim().split('\n')[0] ?? ''
    await update($, reviewNote, () => (r.exitCode === 0 ? said : `not written: ${said || `exit ${r.exitCode}`}`))
  } catch (err) {
    await update($, reviewNote, () => `not written: ${String((err as Error)?.message ?? err).slice(0, 160)}`)
  }
  lastKey = '' // draw the review as it is now, even if nothing else moved
  await poll($)
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'grimoire-run', description: 'Show the grimoire build loop\'s run in a pane, live' })
    await $.command.register({ name: 'grimoire-changes', description: 'Show the latest grimoire change review: what a plan changes, what drifted, what to acknowledge' })
    tick?.cancel()
    tick = $.clock.every(EVERY_MS, () => { void poll($) })
    void poll($)
    return next(e)
  })

  on('command.run', { command: 'grimoire-run' }, async ($) => {
    await poll($)
    const snap = await read($, snapshot)
    await $.ui.open({ id: PANE, title: snap?.run ? `grimoire run ${snap.run.id}` : 'grimoire run' })
    return { text: snap?.run ? `grimoire run ${snap.run.id}: ${snap.run.status}.` : 'No grimoire run in the last 6 hours.' }
  })

  // ── the pane ──
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Progress } = $.ui.resolve(e)
    const snap = await read($, snapshot)
    const why = await read($, problem)
    const run = snap?.run ?? null
    const now = Date.parse(snap?.at ?? '') || 0
    if (!run) {
      return (
        <Box flexDirection="column">
          <Text dimColor>{why ?? 'No grimoire run in the last 6 hours.'}</Text>
          {snap?.briefing ? <Text wrap="truncate">{snap.briefing.line}</Text> : null}
        </Box>
      )
    }
    const t = run.tasks
    const share = costShare(run)
    const head = `${run.status}${run.haltReason ? ` (${run.haltReason})` : ''} · started ${ago(run.startedAt, now)} ago · last event ${ago(run.updatedAt, now)} ago`
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text wrap="truncate">{`${run.id} · ${t.done}/${t.total} · ${run.status}`}</Text>
          <Progress label="tasks done" value={t.done} max={Math.max(1, t.total)} />
        </Box>
      )
    }
    const room = Math.max(4, (e.viewport?.rows ?? 30) - 12)
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold wrap="truncate">{`Run ${run.id}`}</Text>
          <Text dimColor wrap="truncate">{head}</Text>
          {run.isStale ? <Text color="warning">No event for 15 minutes or more.</Text> : null}
          {why ? <Text color="warning" wrap="truncate">{why}</Text> : null}
        </Box>
        <Box flexDirection="column">
          <Progress label="tasks done" value={t.done} max={Math.max(1, t.total)} valueText={`${t.done} of ${t.total}`} />
          <Text dimColor wrap="truncate">{`${t.active} active · ${t.queued} queued · ${t.blocked} blocked · ${t.failed} failed`}</Text>
          {share === null
            ? <Text dimColor wrap="truncate">{costText(run)}</Text>
            : <Progress label="cost against its cap" value={Math.min(1, share)} valueText={costText(run)} color={share >= 0.8 ? 'warning' : undefined} />}
        </Box>
        <Box flexDirection="column">
          <Text bold>Working now</Text>
          {run.active.length === 0 ? <Text dimColor>Nothing in flight.</Text> : null}
          {run.active.slice(0, 8).map((a) => (
            <Box flexDirection="column">
              <Text wrap="truncate">{`${a.task} · ${a.step ?? '?'} · ${a.agent ?? '?'} on ${a.model ?? '?'}${a.round ? ` · round ${a.round}` : ''} · ${ago(a.since, now)}`}</Text>
              {a.title ? <Text dimColor wrap="truncate">{`  ${a.title}`}</Text> : null}
            </Box>
          ))}
        </Box>
        <Box flexDirection="column">
          <Text bold>Latest decisions</Text>
          {run.recent.length === 0 ? <Text dimColor>None yet.</Text> : null}
          {run.recent.slice(0, room).map((r) => (
            <Text wrap="truncate">{`${ago(r.at, now).padStart(3)}  ${r.text}`}</Text>
          ))}
        </Box>
        {snap?.watch && snap.watch.flags.length ? (
          <Box flexDirection="column">
            <Text bold color="warning">{`Stuck watch (${snap.watch.mode})`}</Text>
            {snap.watch.flags.map((f) => <Text wrap="truncate">{`${f.agent}: ${f.reason}`}</Text>)}
          </Box>
        ) : null}
      </Box>
    )
  })

  on('command.run', { command: 'grimoire-changes' }, async ($) => {
    await poll($)
    const snap = await read($, snapshot)
    await $.ui.open({ id: REVIEW, title: 'grimoire changes' })
    const r = snap?.changes?.latest ?? null
    return { text: r ? `${reviewTitle(r)}: ${reviewLine(r)}.` : 'No grimoire change review yet: orchestrate and implement write one before and after each run.' }
  })

  // ── the change review pane ──
  on('ui.render', { component: 'Pane', requestId: REVIEW }, async ($, e) => {
    const el = $.ui.resolve(e) as Record<string, any>
    const { Box, Text, Button, Markdown } = el
    // a surface without the element shows an Svg's alt; a diagram that could not be read is described in words
    const Svg = el.Svg ?? null
    // the terminal draws an Svg as its alt (the engine's own fallback): nothing there to zoom
    const zooms = Svg !== null && e.surface !== 'terminal'
    const snap = await read($, snapshot)
    const note = await read($, reviewNote)
    const r = snap?.changes?.latest ?? null
    if (!r) return <Text dimColor>{(await read($, problem)) ?? 'No change review yet: orchestrate and implement write one before and after each run.'}</Text>
    const open = snap?.changes?.open ?? 0
    if (e.props.placement === 'widget') return <Text wrap="truncate">{`${reviewTitle(r)} · ${r.toAck.length} to acknowledge`}</Text>
    const done = !!r.acked && r.toAck.length === 0
    // its diagrams: read now, drawn as SVG where the surface has the element, as each one's view shows it
    // (a picture the pane's width; zoomed in, the part that shows across it)
    const views = await read($, diagramViews)
    const drawn = await Promise.all((r.diagrams ?? []).slice(0, 4).map(async (d) => {
      const view = views[d.file] ?? FIT
      const svg = Svg ? await readSvg($, d.file) : null
      return { ...d, view, svg: svg === null ? null : zoomedSvg(svg, view) ?? svg }
    }))
    const failed = !!note && /^not (written|opened)/.test(note)
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold wrap="truncate">{reviewTitle(r)}</Text>
          <Text dimColor wrap="truncate">{`${r.at.slice(0, 16).replace('T', ' ')}${r.delta ? ` · ${r.delta}` : ' · no delta'}${open > 1 ? ` · ${open} reviews open` : ''}`}</Text>
          <Text wrap="truncate">{reviewLine(r)}</Text>
          {note ? <Text color={failed ? 'error' : 'success'} wrap="truncate">{note}</Text> : null}
          {done ? <Text color="success">{`Acknowledged by ${r.acked!.by}.`}</Text> : null}
        </Box>
        {r.kind === 'recap' ? (
          <Box flexDirection="column">
            <Text bold color={r.drift.length ? 'warning' : 'success'}>{r.drift.length ? `Drift from the plan (${r.drift.length})` : 'No drift: built as planned'}</Text>
            {r.drift.length ? <Markdown key="drift" text={driftMarkdown(r)} /> : null}
          </Box>
        ) : null}
        {drawn.map((d, i) => {
          const zoomed = d.view.zoom > 1
          const can = canMove(d.view)
          const tabOf = TAB_OF[d.kind]
          return (
            <Box flexDirection="column">
              <Text bold wrap="truncate">{d.title}</Text>
              <Box flexWrap="wrap" columnGap={1}>
                {d.svg && zooms && d.view.zoom < ZOOMS[ZOOMS.length - 1]! ? <Button key={`zoom-in-${i}`} label="Zoom in" onPress={() => moveDiagram($, d.file, 'in')} /> : null}
                {d.svg && zooms && zoomed ? <Button key={`zoom-out-${i}`} label="Zoom out" onPress={() => moveDiagram($, d.file, 'out')} /> : null}
                {d.svg && zooms && zoomed ? <Button key={`fit-${i}`} label="Fit" onPress={() => moveDiagram($, d.file, 'fit')} /> : null}
                {d.svg && zooms && can.left ? <Button key={`pan-left-${i}`} label="←" onPress={() => moveDiagram($, d.file, 'left')} /> : null}
                {d.svg && zooms && can.right ? <Button key={`pan-right-${i}`} label="→" onPress={() => moveDiagram($, d.file, 'right')} /> : null}
                {d.svg && zooms && can.up ? <Button key={`pan-up-${i}`} label="↑" onPress={() => moveDiagram($, d.file, 'up')} /> : null}
                {d.svg && zooms && can.down ? <Button key={`pan-down-${i}`} label="↓" onPress={() => moveDiagram($, d.file, 'down')} /> : null}
                {tabOf && r.page ? <Button key={`open-${i}`} label={tabOf.label} onPress={() => openPage($, r, tabOf.tab)} /> : null}
                {zoomed ? <Text dimColor>{`×${d.view.zoom}`}</Text> : null}
              </Box>
              {d.svg && Svg ? <Svg key={`svg-${d.kind}-${i}`} source={d.svg} alt={d.alt} /> : <Text dimColor maxLines={3}>{d.alt}</Text>}
            </Box>
          )
        })}
        {r.toAck.length ? (
          <Box flexDirection="column">
            <Text bold>{r.kind === 'before' ? 'What the plan changes' : 'Planned changes to acknowledge'}</Text>
            {r.toAck.map((c) => (
              <Box flexDirection="column">
                <Box>
                  <Text wrap="truncate">{`${c.part === 'data' ? 'data' : c.part === 'architecture' ? 'arch' : 'flows'} · ${c.op} ${c.target} · ${STATE_WORD[c.state] ?? c.state} `}</Text>
                  <Button key={`ack-${c.id}`} label="Acknowledge" onPress={() => acknowledge($, r.id, c.id, r.root ?? null)} />
                </Box>
                <Text dimColor maxLines={2}>{`  ${c.id}: ${c.why}`}</Text>
              </Box>
            ))}
          </Box>
        ) : null}
        {r.rules.length ? (
          <Box flexDirection="column">
            <Text bold>User flows rules</Text>
            {r.rules.map((x) => <Text color={x.holds ? undefined : 'error'} wrap="truncate">{`${x.holds ? '✓' : '✗'} ${x.id}: ${x.says}`}</Text>)}
          </Box>
        ) : null}
        <Box>
          {!done ? <Button key="ack-all" label={r.toAck.length ? 'Acknowledge all' : 'Acknowledge the review'} onPress={() => acknowledge($, r.id, null, r.root ?? null)} /> : null}
          {r.page ? <Button key="open-page" label={r.kind === 'before' ? 'Open the plan page' : 'Open the drift page'} onPress={() => openPage($, r, null)} /> : null}
          <Text dimColor wrap="truncate">{` ${r.page ?? r.md}`}</Text>
        </Box>
      </Box>
    )
  })

  // ── graph_changes' row: the plan against the code, while the agent works ──
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const p = e.props
    if (!isChangesTool(String(p.tool)) || p.isRunning || p.isErrored || p.isExpanded) return next(e)
    const s = changesSummary(p.output)
    if (!s) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)
    const drift = s.pending + s.differently + (s.unplanned ?? 0)
    const color = s.differently || s.unplanned ? 'warning' : 'success'
    const frame = e.surface === 'terminal' ? {} : { borderStyle: 'round', borderColor: color, paddingX: 1 }
    return (
      <Box flexDirection="column" {...frame}>
        {row}
        <Box flexDirection="column">
          <Text color={color} bold>{drift ? `Against the plan: ${s.built} built as planned · ${s.pending} pending · ${s.differently} built differently${s.unplanned === null ? '' : ` · ${s.unplanned} not in the plan`}` : `Built as planned: ${s.built}`}</Text>
          <Text dimColor wrap="truncate">{s.parts.map((x) => `${x.part} ${x.built}✓ ${x.pending}◌ ${x.differently}≠${x.unplanned === null ? '' : ` ${x.unplanned}✦`}`).join(' · ')}{s.unacked ? ` · ${s.unacked} to acknowledge` : ''}</Text>
        </Box>
      </Box>
    )
  })

  // ── graph_diff's row: its risk, and what it reaches ──
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const p = e.props
    if (!isDiffTool(String(p.tool)) || p.isRunning || p.isErrored || p.isExpanded) return next(e)
    const s = diffSummary(p.output)
    if (!s) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)
    const color = s.risk === 'high' ? 'error' : s.risk === 'medium' ? 'warning' : 'success'
    const counts = [
      s.changed !== null ? `${s.changed} file(s) changed` : null,
      s.reach !== null ? `${s.reach} file(s) reach it` : null,
      s.tests !== null ? `${s.tests} test file(s) to run` : null,
    ].filter(Boolean).join(' · ')
    // a card on surfaces that draw one; a plain line under the row on the terminal
    const frame = e.surface === 'terminal' ? {} : { borderStyle: 'round', borderColor: color, paddingX: 1 }
    return (
      <Box flexDirection="column" {...frame}>
        {row}
        <Box flexDirection="column">
          <Text color={color} bold>{`Risk ${s.risk}`}</Text>
          {counts ? <Text dimColor wrap="truncate">{counts}</Text> : null}
          {s.reasons ? <Text dimColor maxLines={2}>{s.reasons}</Text> : null}
        </Box>
      </Box>
    )
  })
}
