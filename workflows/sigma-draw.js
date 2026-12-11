export const meta = {
  name: 'sigma-draw',
  description: 'Sigma: draw every frame sigma to-draw lists, one agent per file at a time, a few files at once',
  whenToUse: 'Run by the sigma skill after sigma init, with the frames `sigma to-draw --json` prints: each screen and component story drawn from its code and screenshot, checked with sigma compare-artboard.',
  phases: [{ title: 'Draw', detail: 'one agent per file still to draw, its frames one after the other' }],
}

// ════════════════════════════════════════════════════════════════════════════
//  sigma-draw — the model pass of `sigma init`, run unattended (spec 2026-12-11 D2)
// ════════════════════════════════════════════════════════════════════════════
//
//  args: { pluginRoot, hub, frames, concurrency?, statesPerAgent? }
//    frames          the JSON array `sigma to-draw --json` prints. A copy (`copyOf`) is no agent's:
//                    `sigma twins` writes it. A frame with no brief cannot be drawn.
//    concurrency     the files drawn at once, 4 by default, at most 8 (the runtime's cap). Each
//                    agent runs Chromium for its compares.
//    statesPerAgent  the frames one agent draws, 6 by default: a file of more is drawn by agents
//                    in turn, so no agent's context holds a whole component's stories.
//
//  1. Frames are grouped by file, in the order to-draw lists them (screens, then components).
//  2. Two agents never hold one file at once: a file's agents run one after the other.
//  3. Each agent reads the plugin's skills/sigma/draw.md, its brief, then draws its frames in turn.
//  4. Running it again draws what is still to draw: to-draw lists only that. The skill relaunches
//     with a fresh list, not a cached run.
//
//  Returns { files, frames: [{ app, state, artboard, status, share, note }], skipped }.

const USAGE = 'sigma-draw: args must be { pluginRoot, hub, frames: the JSON array sigma to-draw --json prints }'
if (args === null || typeof args !== 'object' || typeof args.pluginRoot !== 'string' || typeof args.hub !== 'string' || !Array.isArray(args.frames)) throw new Error(USAGE)

const ROUNDS = 4
const concurrency = Math.max(1, Math.min(8, Number.isInteger(args.concurrency) ? args.concurrency : 4))
const perAgent = Math.max(1, Number.isInteger(args.statesPerAgent) ? args.statesPerAgent : 6)

const RESULT = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          state: { type: 'string' },
          status: { type: 'string', enum: ['DONE', 'DONE_WITH_CONCERNS', 'BLOCKED'] },
          share: { type: ['number', 'null'] },
          note: { type: 'string' },
        },
        required: ['state', 'status', 'note'],
      },
    },
  },
  required: ['results'],
}

// 1. The frames an agent draws, by file; the others, skipped with why.
const skipped = []
const files = []
const byFile = new Map()
for (const entry of args.frames) {
  if (typeof entry.copyOf === 'string') {
    skipped.push({ app: entry.app, state: entry.state, why: `a copy of its component's drawing in ${entry.copyOf}: sigma twins writes it` })
    continue
  }
  if (typeof entry.brief !== 'string') {
    skipped.push({ app: entry.app, state: entry.state, why: 'no brief: run sigma init again, or capture the state' })
    continue
  }
  const key = `${entry.app}\n${entry.artboard}`
  if (!byFile.has(key)) {
    const file = { app: entry.app, artboard: entry.artboard, frames: [] }
    byFile.set(key, file)
    files.push(file)
  }
  byFile.get(key).frames.push(entry)
}

/** A file's short name: a screen's artboard, or a component's folder and preview. */
const shortName = (artboard) => {
  const parts = artboard.split('/')
  return parts.at(-1) === 'preview.html' ? parts.slice(-2).join('/') : parts.at(-1)
}

const header = (file, chunk) =>
  [
    `Sigma draw. Plugin root: ${args.pluginRoot}. Hub: ${args.hub}. App: ${file.app}. Round cap: ${ROUNDS}.`,
    `Read ${args.pluginRoot}/skills/sigma/draw.md first: it is your brief, whole. Then draw each state below, one after the other, each to its own compare.`,
    `Your file: ${file.artboard}`,
    'Edit only the frames named here: another agent may draw the others of this file after you, never at the same time.',
    ...chunk.map((entry, at) => `${at + 1}. ${entry.state} (${entry.kind}): brief ${entry.brief}`),
    'Return one result per state: its status (DONE, DONE_WITH_CONCERNS or BLOCKED), its last share in percent or null, and a line on what is left.',
  ].join('\n')

// 2. Each file's agents in turn; `concurrency` files at once, taken in order.
phase('Draw')
const results = new Map()
let next = 0
let filesDone = 0
const drawFile = async (file) => {
  const chunks = []
  for (let at = 0; at < file.frames.length; at += perAgent) chunks.push(file.frames.slice(at, at + perAgent))
  for (const [at, chunk] of chunks.entries()) {
    const label = `draw ${file.app} ${shortName(file.artboard)}${chunks.length > 1 && at > 0 ? ` (${at + 1}/${chunks.length})` : ''}`
    const answer = await agent(header(file, chunk), { label, phase: 'Draw', schema: RESULT })
    const answered = new Map((answer?.results ?? []).map((result) => [result.state, result]))
    for (const entry of chunk) {
      const result = answered.get(entry.state)
      results.set(`${entry.app}\n${entry.state}`, result === undefined ? { status: 'NO_ANSWER', share: null, note: 'the agent returned nothing: run the workflow again' } : { status: result.status, share: typeof result.share === 'number' ? result.share : null, note: result.note })
    }
  }
  filesDone += 1
}
const worker = async () => {
  while (next < files.length) {
    const file = files[next]
    next += 1
    await drawFile(file)
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, () => worker()))

// 3. One line per frame, in the order the files were listed.
const frames = files.flatMap((file) => file.frames.map((entry) => ({ app: entry.app, state: entry.state, artboard: entry.artboard, ...results.get(`${entry.app}\n${entry.state}`) })))
const count = (status) => frames.filter((entry) => entry.status === status).length
log(`${filesDone}/${files.length} files: ${count('DONE')} frames drawn, ${count('DONE_WITH_CONCERNS')} with concerns, ${count('BLOCKED')} blocked, ${count('NO_ANSWER')} with no answer`)
return { files: files.length, frames, skipped }
