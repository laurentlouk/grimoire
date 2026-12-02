// The engine's stages run through the Workflow runtime's workflow({scriptPath}, args). The tests drive
// the engine as an async function body, so they hand it this in the runtime's place: it runs the stage
// the path names, by its file name, as a workflow body, with `args`, and returns what it returns. A
// stage dispatches no agent; nesting is one level, as in the runtime.
// Where a stage is read from: `dir` when given (e.g. workflows/dist/ for the built engine); else its
// JavaScript source in workflows/stages/ when it has one; else its build in workflows/dist/, for a stage
// written in TypeScript (src/targets.json), which must be its sources' current build: a stale one
// throws, naming `npm run build`, so a test never passes on code the sources no longer hold.
import { readFileSync, existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { loadTargets, checkTarget } from '../../../scripts/build-ts.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
export const STAGES = new URL('../../stages', import.meta.url).pathname.replace(/\/$/, '')
export const DIST = new URL('../../dist', import.meta.url).pathname.replace(/\/$/, '')
const refuse = (what) => () => { throw new Error(`a stage dispatches no ${what}`) }
const cache = new Map()
const checked = new Set()

/** The file a stage named `name` runs from, when no `dir` is given. */
export function stageFile(name) {
  if (existsSync(join(STAGES, name))) return join(STAGES, name)
  const target = loadTargets().targets.find((t) => t.out === `workflows/dist/${name}`)
  if (!target) return join(STAGES, name) // neither: reported as unreadable, as the runtime would
  if (!checked.has(name)) {
    const problems = checkTarget(target).filter((p) => !p.startsWith('.gitattributes'))
    if (problems.length) throw new Error(`the stage ${name} is built from src/${target.entry}, and its build is not current: ${problems.join(' · ')}`)
    checked.add(name)
  }
  return join(DIST, name)
}

export function stageRunner({ dir = null, calls = null } = {}) {
  return async function workflow(ref, args) {
    const path = ref && typeof ref === 'object' ? ref.scriptPath : ref
    if (typeof path !== 'string' || !path) throw new Error('workflow(): a {scriptPath} is required')
    const file = dir ? join(dir, basename(path)) : stageFile(basename(path))
    if (!existsSync(file)) throw new Error(`workflow(): cannot read ${path}`)
    if (calls) calls.push({ scriptPath: path, args })
    if (!cache.has(file)) cache.set(file, new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', readFileSync(file, 'utf8').replace(/^export const meta/m, 'const meta')))
    const nested = () => { throw new Error('workflow() inside a child: nesting is one level only') }
    return cache.get(file)(refuse('agent'), refuse('parallel'), refuse('pipeline'), () => {}, () => {}, args, { total: null, spent: () => 0, remaining: () => Infinity }, nested)
  }
}
export const childWorkflow = stageRunner()
