// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · the stamp, and the paths that make a change a UI change
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma gate` writes `.sigma-green` at the top of each app repo it gated, kept out of git through
//  the repo's own `info/exclude`. Its first line is the committed tree hash (`git rev-parse
//  HEAD^{tree}`), as the hub's other stamp gates write theirs, so a stamp goes stale on any commit.
//  The lines after it say which apps it certifies, where their board was published, and when; for
//  an app whose change put states at risk (steps.ts), what was checked of them and why; and, for each
//  device view the gate took (views-gate.ts), how many screens it checked there and how many changed.
//
//  An app's UI paths are the globs of its `gate.paths` in the hub's sigma block, else the folders its
//  build config lays out (components, routes, stories) and its token files (`uiGlobsOf`): a change
//  that touches them is one to ask about running the gate for (skills/sigma, "Ask first").

export const STAMP_FILE = '.sigma-green'

export type GateStamp = { tree: string; apps: string[]; preview: string | null; at: string | null }

/** The stamp's text: the tree hash, then `apps:`, `preview:` and `at:` lines, a `check:` line for each of `checks`, and a `view:` line for each of `views` (a device view the gate took). */
export const formatStamp = (stamp: GateStamp & { checks?: readonly string[]; views?: readonly string[] }): string =>
  `${stamp.tree}\napps: ${[...stamp.apps].sort().join(', ')}\npreview: ${stamp.preview ?? ''}\nat: ${stamp.at ?? ''}\n${(stamp.checks ?? []).map((check) => `check: ${check}\n`).join('')}${(stamp.views ?? []).map((view) => `view: ${view}\n`).join('')}`

/** A stamp's text read back; null when its first line is no git hash. A bare hash certifies no app. */
export function parseStamp(text: string): GateStamp | null {
  const [first, ...rest] = text.split('\n')
  const tree = (first ?? '').trim()
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(tree)) return null
  const field = (name: string): string | null => {
    const line = rest.find((entry) => entry.startsWith(`${name}:`))
    const value = line === undefined ? '' : line.slice(name.length + 1).trim()
    return value === '' ? null : value
  }
  const apps = field('apps')
  return { tree, apps: apps === null ? [] : apps.split(',').map((app) => app.trim()).filter((app) => app !== ''), preview: field('preview'), at: field('at') }
}

/** A glob as a regular expression on `/`-separated paths: `**` any folders, `*` and `?` within one, a trailing `/` the folder's files. */
export function globPattern(glob: string): RegExp {
  const body = glob.endsWith('/') ? `${glob}**` : glob
  let out = ''
  for (let at = 0; at < body.length; at++) {
    const char = body[at] ?? ''
    if (char === '*' && body[at + 1] === '*') {
      if (body[at + 2] === '/') {
        out += '(?:.*/)?'
        at += 2
      } else {
        out += '.*'
        at += 1
      }
    } else if (char === '*') out += '[^/]*'
    else if (char === '?') out += '[^/]'
    else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`)
}

/** Whether `file` (relative to the app root) matches one of `globs`. */
export const matchesGlobs = (file: string, globs: readonly string[]): boolean => globs.some((glob) => globPattern(glob).test(file))

const stampRecordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const stampStringOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

/**
 * The UI globs of an app: its sigma entry's `gate.paths` when it names them, else the folders its
 * build config lays out (components, routes, stories) and its token files (Tailwind config, theme
 * stylesheets). Sorted, each once.
 */
export function uiGlobsOf(entry: unknown, buildConfig: unknown): string[] {
  const paths = stampRecordOf(stampRecordOf(entry)['gate'])['paths']
  if (Array.isArray(paths) && paths.every((glob) => typeof glob === 'string')) return [...new Set(paths as string[])].sort()
  const build = stampRecordOf(buildConfig)
  const folder = (value: unknown): string[] => {
    const dir = stampStringOf(stampRecordOf(value)['dir'])
    return dir === null ? [] : [`${dir.replace(/\/+$/, '')}/**`]
  }
  const tokens = stampRecordOf(build['tokens'])
  const themeCss = Array.isArray(tokens['themeCss']) ? tokens['themeCss'].filter((file): file is string => typeof file === 'string') : []
  const tailwind = stampStringOf(tokens['tailwindConfig'])
  return [...new Set([...folder(build['components']), ...folder(build['routes']), ...folder(build['stories']), ...(tailwind === null ? [] : [tailwind]), ...themeCss])].sort()
}
