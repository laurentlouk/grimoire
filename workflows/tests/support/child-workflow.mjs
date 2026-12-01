// The engine's stages (workflows/stages/*.js) run through the Workflow runtime's workflow({scriptPath},
// args). The tests drive the engine as an async function body, so they hand it this in the runtime's
// place: it runs the stage the path names (by its file name, from workflows/stages/, the source; or
// from `dir` when given, e.g. workflows/dist/ for the built engine) as a workflow body, with `args`, and
// returns what it returns. A stage dispatches no agent; nesting is one level, as in the runtime.
import { readFileSync, existsSync } from 'node:fs'
import { basename, join } from 'node:path'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
export const STAGES = new URL('../../stages', import.meta.url).pathname.replace(/\/$/, '')
const refuse = (what) => () => { throw new Error(`a stage dispatches no ${what}`) }
const cache = new Map()

export function stageRunner({ dir = STAGES, calls = null } = {}) {
  return async function workflow(ref, args) {
    const path = ref && typeof ref === 'object' ? ref.scriptPath : ref
    if (typeof path !== 'string' || !path) throw new Error('workflow(): a {scriptPath} is required')
    const file = join(dir, basename(path))
    if (!existsSync(file)) throw new Error(`workflow(): cannot read ${path}`)
    if (calls) calls.push({ scriptPath: path, args })
    if (!cache.has(file)) cache.set(file, new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', readFileSync(file, 'utf8').replace(/^export const meta/m, 'const meta')))
    const nested = () => { throw new Error('workflow() inside a child: nesting is one level only') }
    return cache.get(file)(refuse('agent'), refuse('parallel'), refuse('pipeline'), () => {}, () => {}, args, { total: null, spent: () => 0, remaining: () => Infinity }, nested)
  }
}
export const childWorkflow = stageRunner()
