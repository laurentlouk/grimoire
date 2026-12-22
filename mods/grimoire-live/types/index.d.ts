// grimoire-live · the values the mod keeps for the session, and the snapshot it draws them from.
// The snapshot is what `node <grimoire>/scripts/live.mjs --root <project>` prints (version 1):
// ids, counts, verdicts and models, never a ticket's text.

export type LiveTask = {
  task: string
  title: string | null
  step: string | null
  agent: string | null
  model: string | null
  round: number | null
  since: string | null
}

export type LiveEvent = { at: string | null; kind: string; task: string | null; text: string }

export type LiveRun = {
  id: string
  status: string
  haltReason: string | null
  startedAt: string | null
  updatedAt: string | null
  isStale: boolean
  tasks: { total: number; done: number; active: number; failed: number; blocked: number; queued: number }
  active: LiveTask[]
  recent: LiveEvent[]
  cost: { effective: number | null; maxCost: number | null; output: number | null; maxOutput: number | null; isCovered: boolean }
}

export type LiveBriefing = {
  line: string
  urgent: number | null
  ready: number | null
  isStale: boolean
  isPartial: boolean
  page: string | null
}

export type LiveWatch = {
  mode: string
  flags: { agent: string; reason: string; at: string | null }[]
}

// A change review (change-review.mjs): what a plan changes before it runs ('before'), or what drifted
// from it once it ran ('recap'), and the planned changes still to acknowledge.
export type LiveReview = {
  id: string
  // the project root the review lives in (the session's, or its main checkout's): what an acknowledgement runs against
  root?: string
  kind: 'before' | 'recap'
  title: string
  at: string
  delta: string | null
  counts: { changes: number; 'planned-built'?: number; pending?: number; 'built-differently'?: number; unacked?: number; drift?: number }
  drift: { kind: string; text: string }[]
  toAck: { id: string; part: string; op: string; target: string; state: string; why: string }[]
  rules: { id: string; holds: boolean; says: string }[]
  acked: { by: string; at: string } | null
  md: string
  // the review's own page (before.html or recap.html), when it was written
  page?: string | null
  // its diagrams, standalone SVG files beside it: the user flows map, the tables and the architecture, with the plan or the result over them
  diagrams?: { kind: 'flows' | 'tables' | 'arch'; title: string; alt: string; file: string }[]
  // what each kind of drift means and what to do (recap)
  explain?: Record<string, string>
}

// How a diagram is shown in the pane: zoomed in by `zoom` (1: all of it), around (cx, cy), each a share of
// the drawing's width and height (hooks/view.ts)
export type DiagramView = { zoom: number; cx: number; cy: number }

export type LiveChanges = { open: number; latest: LiveReview | null }

export type LiveSnapshot = {
  version: number
  at: string
  root: string
  run: LiveRun | null
  briefing: LiveBriefing | null
  watch: LiveWatch | null
  // absent from a grimoire older than the change reviews
  changes?: LiveChanges | null
  errors: number
}

declare module 'claude-code' {
  interface PluginState {
    'grimoire-live': {
      snapshot: Shaped<LiveSnapshot | null>
      // why there is no snapshot (no grimoire in this project, no node, a script error), or null
      problem: string | null
      // the change review the pane last opened itself for (`<id>/<kind>`), so it opens once per review
      reviewShown: string | null
      // what the last acknowledgement said, shown in the pane until the next one
      reviewNote: string | null
      // how each of the review's diagrams is shown (view.ts DiagramView), by its file: zoomed in, around
      // which point; a diagram not in it shows whole
      diagramViews: Shaped<Record<string, DiagramView>>
    }
  }
}
