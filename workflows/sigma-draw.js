export const meta = {
  name: 'sigma-draw',
  description: 'Sigma: draw every frame sigma to-draw counts, one agent per file at a time, a few files at once',
  whenToUse: 'Run by the sigma skill after sigma init, with the files `sigma to-draw --by-file --json` counts: each screen and component story drawn from its code and screenshot, checked with sigma compare-artboard.',
  phases: [{ title: 'Draw', detail: 'one agent per file still to draw, a few of its frames each, one after the other' }],
}

// ════════════════════════════════════════════════════════════════════════════
//  sigma-draw — the model pass of `sigma init`, run unattended (spec 2026-12-11 D2)
// ════════════════════════════════════════════════════════════════════════════
//
//  args: { pluginRoot, hub, files, concurrency?, statesPerAgent? }
//    files           the `files` object `sigma to-draw --by-file --json` prints: per app, each
//                    file's path in the app's design folder and the frames a model draws there.
//                    A copy is `sigma twins`'s, a frame with no brief cannot be drawn: neither
//                    is counted. It stays small whatever the canvas's size.
//    concurrency     the files drawn at once, 4 by default, at most 8 (the runtime's cap). Each
//                    agent runs Chromium for its compares.
//    statesPerAgent  the frames one agent draws, 6 by default: a file of more is drawn by agents
//                    in turn, so no agent's context holds a whole component's stories.
//
//  1. Each agent lists its own file's frames (`sigma to-draw --file`) and draws the first few.
//     A frame drawn leaves the list, so the next agent of the file takes the next ones. A frame an
//     agent could not draw (BLOCKED) is left to no other agent of this run.
//  2. Two agents never hold one file at once: a file's agents run one after the other.
//  3. An agent that dies leaves its frames to draw: the next agent of its file, or the next run,
//     takes them. Running it again draws what is still to draw. The skill relaunches with a fresh
//     count, not a cached run.
//
//  Returns { files, frames: [{ app, file, state, status, share, note }], unanswered: [{ app, file, agent }] }.

const USAGE = 'sigma-draw: args must be { pluginRoot, hub, files: the files object sigma to-draw --by-file --json prints }'
// Each name goes into a command an agent runs: a canvas file's path (frames.ts's isFramePath), an
// app's name and a state id are checked here, every value is single-quoted, and a directory with a
// quote or a line break in it is refused.
const FRAME_PATH = /^(screens\/project\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.dc\.html|system\/project\/components\/[A-Za-z0-9_$]+\/preview\.html)$/
const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isDir = (value) => typeof value === 'string' && value !== '' && !/['\n\r]/.test(value)
const isCounts = (value) => isObject(value) && Object.entries(value).every(([file, n]) => FRAME_PATH.test(file) && Number.isInteger(n) && n > 0)
if (!isObject(args) || !isDir(args.pluginRoot) || !isDir(args.hub) || !isObject(args.files) || !Object.entries(args.files).every(([app, counts]) => NAME.test(app) && isCounts(counts))) throw new Error(USAGE)
const quoted = (value) => `'${value}'`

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

// 1. The files, in the order to-draw counted them (screens, then components), app by app.
const files = Object.entries(args.files).flatMap(([app, counts]) => Object.entries(counts).map(([file, frames]) => ({ app, file, frames })))

/** A file's short name: a screen's artboard, or a component's folder and preview. */
const shortName = (file) => {
  const parts = file.split('/')
  return parts.at(-1) === 'preview.html' ? parts.slice(-2).join('/') : parts.at(-1)
}

const header = (entry, count, leave) =>
  [
    `Sigma draw. Plugin root: ${args.pluginRoot}. Hub: ${args.hub}. App: ${entry.app}. Round cap: ${ROUNDS}.`,
    `Read ${args.pluginRoot}/skills/sigma/draw.md first: it is your brief, whole.`,
    `Your file: ${entry.file}, in the app's design folder.`,
    `List its frames still to draw: node ${quoted(`${args.pluginRoot}/tools/sigma/sigma.mjs`)} to-draw --hub ${quoted(args.hub)} --app ${quoted(entry.app)} --file ${quoted(entry.file)} --json`,
    `Draw the first ${count} of them that ${count === 1 ? 'is not a copy' : 'are not copies'} (copyOf), one after the other, each to its own compare.`,
    ...(leave.length === 0 ? [] : [`Leave these: an agent before you could not draw them: ${leave.join(', ')}.`]),
    'Edit only the frames you draw: another agent may draw the others of this file after you, never at the same time.',
    'Return one result per state you drew or tried: its status (DONE, DONE_WITH_CONCERNS or BLOCKED), its last share in percent or null, and a line on what is left.',
  ].join('\n')

// 2. Each file's agents in turn; `concurrency` files at once, taken in order.
phase('Draw')
const drawn = files.map(() => [])
const unanswered = []
let next = 0
let filesDone = 0
const drawFile = async (entry, at) => {
  const agents = Math.ceil(entry.frames / perAgent)
  const blocked = []
  for (let turn = 0; turn < agents; turn += 1) {
    const count = Math.min(perAgent, entry.frames - turn * perAgent)
    const label = `draw ${entry.app} ${shortName(entry.file)}${turn > 0 ? ` (${turn + 1}/${agents})` : ''}`
    const answer = await agent(header(entry, count, blocked), { label, phase: 'Draw', schema: RESULT })
    if (answer === null || !Array.isArray(answer.results)) {
      unanswered.push({ app: entry.app, file: entry.file, agent: label })
      continue
    }
    for (const result of answer.results) {
      // An agent's text: only a state id is passed on to the file's next agent.
      if (result.status === 'BLOCKED' && NAME.test(result.state)) blocked.push(result.state)
      drawn[at].push({ app: entry.app, file: entry.file, state: result.state, status: result.status, share: typeof result.share === 'number' ? result.share : null, note: result.note })
    }
  }
  filesDone += 1
}
const worker = async () => {
  while (next < files.length) {
    const at = next
    next += 1
    await drawFile(files[at], at)
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, () => worker()))

// 3. One line per frame, in the order the files were listed.
const frames = drawn.flat()
const count = (status) => frames.filter((entry) => entry.status === status).length
log(`${filesDone}/${files.length} files: ${count('DONE')} frames drawn, ${count('DONE_WITH_CONCERNS')} with concerns, ${count('BLOCKED')} blocked; ${unanswered.length === 0 ? 'every agent answered' : `${unanswered.length} ${unanswered.length === 1 ? 'agent' : 'agents'} with no answer: run sigma init --status, then the workflow again`}`)
return { files: files.length, frames, unanswered }
