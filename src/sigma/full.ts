// ════════════════════════════════════════════════════════════════════════════
//  sigma · a full capture: every story of an app, only when a person asks for it
// ════════════════════════════════════════════════════════════════════════════
//
//  The owner's rule (2026-12-17): Sigma never captures every story by itself. On an app of a thousand
//  stories a full capture takes an hour per platform, holds the simulators and slows the machine; a
//  gate and a refresh each started one nobody had asked for. So:
//   • `--full` is the one way to a full capture, on each command that can do one: `sigma capture`,
//     `init`, `gate`, `baseline --refresh`, `recapture` and `views --capture`. Without it the command stops before it
//     captures anything, and says how many stories, about how long, and the command to type.
//   • A selection of every story is a full capture too (`reachesEveryStory`): what a token file reaches,
//     for a recapture; the own states of a change to the code of them all, for the gate. One of no more stories than the hub's preview cap (`sigma.preview.max`, 12)
//     is not: the owner set that number as what may be captured at any time.
//   • An `--only` that takes every story selects nothing: it needs `--full` as well, a pattern
//     (`captureStop`) or a list of every state (`namesEvery`: `init`, `views`). `sigma capture` alone
//     takes a list of names as it is (reach.ts `onlyPattern`): it is what the command that selected
//     them hands over, having stopped before if it was every story.
//  Nothing here captures.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appPlatforms } from './config.ts'
import { declaredStates } from './declared.ts'
import { findSigmaDeps } from './deps.ts'
import { ROUTE_STATE_PREFIX } from './drivers/rn/route-states.ts'
import { baselineDirOf } from './gate/baseline.ts'
import { readHub, type HubApp } from './hub.ts'
import { namesEachId, type DeclaredState, type RecaptureSelection, type SelectedState } from './reach.ts'
import { PLATFORMS, type Manifest, type Platform } from './types.ts'

/**
 * Seconds a state takes on a platform no capture of the app timed: measured on a React Native app,
 * 1,086 stories in about an hour.
 */
const SECONDS_PER_STATE = 3.3

/**
 * Whether a selection takes every story of the board on one of its platforms (every state, on the web
 * or where the board holds routes alone), the states gone and those no file is tied to aside; never
 * when they are `max` or fewer.
 */
export function reachesEveryStory(selection: Pick<RecaptureSelection, 'states' | 'gone' | 'unmapped'>, board: { stories: readonly { id: string; platform: Platform }[] }, max: number): boolean {
  const aside = new Set([...selection.gone.map((state) => state.id), ...selection.unmapped])
  const taken = new Set(selection.states.flatMap((state) => state.platforms.map((platform) => `${platform}/${state.id}`)))
  return PLATFORMS.some((platform) => {
    const here = board.stories.filter((story) => story.platform === platform && !aside.has(story.id))
    const stories = here.filter((story) => platform === 'web' || !story.id.startsWith(ROUTE_STATE_PREFIX))
    const every = stories.length === 0 ? here : stories
    return every.length > max && every.every((story) => taken.has(`${platform}/${story.id}`))
  })
}

/** Whether a list of ids is every one of `all`; never when those are `max` or fewer. */
export const namesEvery = (ids: readonly string[], all: readonly string[], max: number): boolean => all.length > max && all.every((id) => ids.includes(id))

/** The changed files that reach every state of a selection. */
const reachingAll = (states: readonly SelectedState[]): string[] => (states[0]?.via ?? []).filter((file) => states.every((state) => state.via.includes(file)))

/**
 * The selection made full: every state of the board, each on the platforms it holds it on, the files
 * that reach it kept; the states gone and those no file is tied to stay out.
 */
export function everyState(selection: RecaptureSelection, board: { stories: readonly { id: string; platform: Platform }[] }): RecaptureSelection {
  const aside = new Set([...selection.gone, ...selection.states].map((state) => state.id).concat(selection.unmapped))
  const rest = [...new Set(board.stories.map((story) => story.id))].filter((id) => !aside.has(id))
  const others = rest.map((id): SelectedState => ({ id, platforms: PLATFORMS.filter((platform) => board.stories.some((story) => story.id === id && story.platform === platform)), via: [] }))
  return { ...selection, states: [...selection.states, ...others].sort((a, b) => (a.id < b.id ? -1 : 1)) }
}

/** A command of Sigma's as a person types it: `node <this file> gate --hub <hub> --full`, each word quoted when the shell needs it. */
export const sigmaCommand = (args: readonly string[]): string =>
  ['node', fileURLToPath(import.meta.url), ...args].map((word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)).join(' ')

/** A time as a person says it: `about a minute`, `about 12 min`, `about 2 h`, `about 1 h 15 min`. */
export function aboutTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes === 1) return 'about a minute'
  if (minutes < 60) return `about ${minutes} min`
  const rounded = Math.round(minutes / 5) * 5
  return `about ${Math.floor(rounded / 60)} h${rounded % 60 === 0 ? '' : ` ${rounded % 60} min`}`
}

/** The time the app's last captures spent on a state of `platform`, in seconds: its capture folder's or its baseline's, the one that holds the most. */
function secondsPerState(app: HubApp, out: string, platform: Platform): number {
  let best = { states: 0, seconds: 0 }
  for (const dir of [app.captureDir, baselineDirOf(out, app.name)]) {
    try {
      const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest
      const held = manifest.platforms[platform]
      const states = manifest.stories.filter((story) => story.platform === platform).length
      if (held !== undefined && states > best.states) best = { states, seconds: held.seconds + held.clipSeconds }
    } catch {
      // No capture there.
    }
  }
  return best.seconds > 0 ? best.seconds / best.states : SECONDS_PER_STATE
}

/** What a capture is asked for, when it is less than every state on every platform: the platforms, the stories or the routes alone, or a number of `screens` (a device view's). */
export type FullScope = { platforms?: readonly Platform[]; source?: 'stories' | 'routes' | 'all'; screens?: number }

/** Whether an app is a web one: its states are pages, on one platform. */
const isWebApp = (app: HubApp): boolean => app.kind === 'web-next' || app.kind === 'web-vite'

/**
 * The states a full capture of `scope` takes, read from the app's code; null when it cannot be read.
 * `install`: Sigma's dependencies are installed to read it when they are not yet, as a capture that
 * goes on needs them; never only to count.
 */
async function statesIn(app: HubApp, hubDir: string, { source = 'all' }: FullScope, install = false): Promise<DeclaredState[] | null> {
  if (!install && !isWebApp(app) && findSigmaDeps() === null) return null
  try {
    return (await declaredStates(app, hubDir)).filter((state) => source === 'all' || isWebApp(app) || state.kind === (source === 'stories' ? 'story' : 'route'))
  } catch {
    return null
  }
}

/** The ids of every state an app's code declares, for a list to be held against before it is captured; none when the code cannot be read. */
export const declaredIds = async (app: HubApp, hubDir: string): Promise<string[]> => ((await statesIn(app, hubDir, {}, true)) ?? []).map((state) => state.id)

/** What a full capture of an app takes, in words: `1086 stories on ios and android, about 2 h`; with no count when its code cannot be read. */
export async function fullSize(app: HubApp, hub: { hub: string; out: string }, scope: FullScope = {}): Promise<string> {
  const platforms: readonly Platform[] = isWebApp(app) ? ['web'] : (scope.platforms ?? appPlatforms(app))
  const on = isWebApp(app) ? '' : ` on ${platforms.join(' and ')}`
  const taking = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}${on}, ${aboutTime(platforms.reduce((sum, platform) => sum + secondsPerState(app, hub.out, platform) * count, 0))}`
  if (scope.screens !== undefined) return taking(scope.screens, 'screen', 'screens')
  const states = await statesIn(app, hub.hub, scope)
  if (states === null) return `every ${isWebApp(app) ? 'page' : 'story'}${on}`
  return states.every((state) => state.kind === 'story') ? taking(states.length, 'story', 'stories') : taking(states.length, 'state', 'states')
}

/** What every stop ends with: who decides a full capture, what it takes, and the command to type. */
export const askForFull = async (app: HubApp, hub: { hub: string; out: string }, command: readonly string[], scope: FullScope = {}): Promise<string> =>
  `Only a person can ask for a full capture: ${await fullSize(app, hub, scope)}. The command:\n  ${sigmaCommand(command)}`

/** Why a change's reach is not enough to capture it: git cannot compare, files no story is known to use, every story reached, the own code of every story changed (gate/steps.ts), or no baseline to start from. */
export type FullWhy = { kind: 'git'; commit: string } | { kind: 'files'; files: string[] } | { kind: 'every'; via: string[] } | { kind: 'own' } | { kind: 'baseline' }

/** Why the states a change reaches need a full capture: it reaches every story; null when it does not. */
export const whyEvery = (selection: RecaptureSelection, board: Manifest, max: number): FullWhy | null => (reachesEveryStory(selection, board, max) ? { kind: 'every', via: reachingAll(selection.states) } : null)

/**
 * What a command that captures a change says when it stops rather than capture the app whole: what it
 * cannot tell, what that leaves (`left`), what to do, and the commands to type: `command` again with
 * `--accept` (the files `accepted` before kept), or with `--full`. `who` made the change (the PR,
 * main); `again` names the command (the gate, the refresh).
 */
export async function fullStop(input: { app: HubApp; hub: { hub: string; out: string }; why: FullWhy; who: string; left: string; again: string; command: readonly string[]; accepted?: readonly string[] }): Promise<string> {
  const { app, hub, why, who, left, again, command } = input
  const ask = await askForFull(app, hub, [...command, '--full'])
  if (why.kind === 'baseline') return `no baseline, so Sigma cannot tell what ${who} changes: ${left}.\n${ask}\nBetter, once, on main: sigma capture --full, sigma build, then sigma baseline. Each PR is then compared with it.`
  if (why.kind === 'git') return `git cannot compare ${who} with the baseline's commit ${why.commit.slice(0, 7)}: ${left}.\nRun git fetch in ${app.root}, then ${again} again.\n${ask}`
  if (why.kind === 'every') return `${who} reaches every story${why.via.length === 0 ? '' : `, through ${why.via.join(', ')}`}: ${left}.\n${ask}`
  if (why.kind === 'own') return `${who} changes the code of every story: ${left}.\n${ask}`
  const one = why.files.length === 1
  return [
    `${who} changes ${why.files.length} ${one ? 'file' : 'files'} that Sigma cannot tie to a story, and that may change what is drawn: ${left}.`,
    `  ${why.files.join(', ')}`,
    `${one ? 'Read it. If it draws nothing' : 'Read each one. For those that draw nothing'}, run ${again} again:`,
    `  ${sigmaCommand([...command, '--accept', [...(input.accepted ?? []), ...(one ? why.files : ['<file>', '<file>'])].join(',')])}`,
    `If ${one ? 'it' : 'one'} may change every story: ${ask[0]?.toLowerCase() ?? ''}${ask.slice(1)}`,
  ].join('\n')
}

/**
 * Why `sigma capture` stops before it starts: it was asked for every story (no `--only`, or one that
 * matches them all) without `--full`. Null when it may run. `args`: the command's own, for the one to type.
 */
export async function captureStop(input: { hub: string; config: string; args: readonly string[]; only: string | null; full: boolean; scope: FullScope }): Promise<string | null> {
  const { only, full, scope } = input
  if (full || (only !== null && namesEachId(only))) return null
  let found: { app: HubApp; hub: { hub: string; out: string } } | null = null
  try {
    const hub = readHub(input.hub)
    const app = hub.apps.find((entry) => entry.captureConfig === path.resolve(input.config))
    if (app !== undefined) found = { app, hub }
  } catch {
    // No sigma block in the hub: the capture still needs --full, its size unknown.
  }
  if (only !== null) {
    // With no state to read, a pattern that takes a name no app has takes any.
    const ids = (found === null ? null : await statesIn(found.app, found.hub.hub, scope, true))?.map((state) => state.id) ?? ['zz9-zz9--zz9']
    const pattern = new RegExp(only)
    if (!ids.every((id) => pattern.test(id))) return null
  }
  const kept = only === null ? [...input.args] : input.args.filter((arg, at) => arg !== '--only' && input.args[at - 1] !== '--only' && !arg.startsWith('--only='))
  const command = ['capture', ...kept, '--full']
  const ask = found === null ? `Only a person can ask for a full capture. The command:\n  ${sigmaCommand(command)}` : await askForFull(found.app, found.hub, command, scope)
  return `${only === null ? 'with no --only, this is a full capture' : `--only ${only} matches every story, so this is a full capture`}: nothing was captured.\nFor some stories: --only <regex>. For what a change reaches: sigma recapture.\n${ask}`
}
