// ════════════════════════════════════════════════════════════════════════════
//  sigma · setup · a discovery turned into the hub's files, only after its questions are answered
// ════════════════════════════════════════════════════════════════════════════
//
//  Setup asks, then writes in the hub only (spec D9), never in an app repo, and never over a file:
//    • the `sigma` block of grimoire.config.json, through scripts/config-merge.mjs: an absent block
//      is added; an existing one only grows (a new app appended, an exclusion added), its other
//      keys and entries kept as the owner wrote them;
//    • per app, `sigma/<name>/build.json` (what `sigma build` reads) and, for a React Native app
//      with Storybook or a web app, `sigma/<name>/capture.json` (what `sigma capture` reads), drafted from the
//      discovery. What discovery cannot know gets a safe default and a line in the file's `$todo`.
//      A file already there is compared with the draft and reported, never rewritten.
//  Re-running setup is the update (spec D6): it rediscovers, reports what is new or gone against
//  the block, asks only what is new (an app, a creative-development candidate not decided yet:
//  `creative` records each decision, include or exclude, and `exclude` lists the excluded ones),
//  and recovers an existing app's answers from its capture config, so a draft differs from the
//  file only where the project did.
//
//  Without answers (and without --yes) setup returns its questions and writes nothing: the skill
//  asks the owner, then calls setup again with `--answers`.
//  The design folder (`design`, where `sigma init` writes each app's Design System and screens) is
//  kept in git: setup stops, before it asks or writes anything, when git ignores it, naming the rule.

import { metroOverrideHonoured } from '../drivers/rn/metro.ts'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { dataBlockProblems, dataSourceId, isDataSource, noSeamAdvice, redirectSeamOf, type SigmaDataEntry } from '../data/data-config.ts'
import { recordingRefusal } from '../data/record.ts'
import { DEFAULT_DESIGN } from '../hub.ts'
import { GRIMOIRE_ROOT, readHubConfig } from './discover.ts'
import { byCodePoint } from '../types.ts'
import type { DataSource, DiscoveredApp, FileOutcome, LaterItem, PublishTarget, SetupAnswers, SetupQuestion, SetupReport, SigmaAppEntry, SigmaBlock, SigmaDiscovery } from './types.ts'

/** A refusal of the call or its answers: the command exits 2. */
export class SetupAnswerError extends Error {}

const DEFAULT_OUT = 'sigma/captures'
const STORYBOOK_CONTROL_PORT = 7007
const PUBLISH_TARGETS = ['local', 'vercel', 's3']

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

type CreativeDecision = 'include' | 'exclude'

/** An app setup can draft for: there, and an app. */
const isDraftable = (app: DiscoveredApp): boolean => app.present && app.kind !== 'none'
/** A React Native app with Storybook is captured on devices today; a React Native app without one comes later. */
const capturesOnDevices = (app: DiscoveredApp): boolean => app.kind === 'react-native' && app.storybook !== null
/** A web app is captured by the web driver, in Chromium. */
const isWeb = (app: DiscoveredApp): boolean => app.kind === 'web-next' || app.kind === 'web-vite'
/** An app setup drafts a capture config for. */
const capturable = (app: DiscoveredApp): boolean => capturesOnDevices(app) || isWeb(app)

// ── the hub's current block ──

/** The hub's `sigma` block as written (entries kept whole, unknown keys included), or null when there is none. */
type ExistingBlock = { raw: Record<string, unknown>; apps: (SigmaAppEntry & Record<string, unknown>)[] }

function existingBlockOf(value: unknown): ExistingBlock | null {
  if (value === undefined || value === null) return null
  const problems: string[] = []
  if (!isRecord(value)) throw new Error('the sigma block of grimoire.config.json must be an object')
  const apps = Array.isArray(value['apps']) ? value['apps'] : []
  if (!Array.isArray(value['apps'])) problems.push('apps must be a list')
  apps.forEach((entry: unknown, index: number) => {
    if (!isRecord(entry)) return problems.push(`apps[${index}] must be an object`)
    for (const key of ['name', 'repo', 'kind', 'build']) if (typeof entry[key] !== 'string') problems.push(`apps[${index}].${key} must be a string`)
    if (entry['capture'] !== null && typeof entry['capture'] !== 'string') problems.push(`apps[${index}].capture must be a string or null`)
    if (!isStringList(entry['exclude'])) problems.push(`apps[${index}].exclude must be a list of strings`)
    const creative = entry['creative']
    if (creative !== undefined && !isRecord(creative)) problems.push(`apps[${index}].creative must be an object of folder to include or exclude`)
    if (isRecord(creative)) for (const [folder, decision] of Object.entries(creative)) if (decision !== 'include' && decision !== 'exclude') problems.push(`apps[${index}].creative.${folder} must be include or exclude`)
    if (entry['data'] !== undefined) problems.push(...dataBlockProblems(entry['data'], `apps[${index}].data`))
    return undefined
  })
  if (problems.length > 0) throw new Error(`the sigma block of grimoire.config.json is not valid:\n  ${problems.join('\n  ')}`)
  return { raw: value, apps: apps as (SigmaAppEntry & Record<string, unknown>)[] }
}

// ── questions ──

const PUBLISH_PROMPT = 'Where is the board published: local (no account), vercel or s3? Creating the hosting project is an account action, done later with your go-ahead.'

const question = (id: string, kind: SetupQuestion['kind'], prompt: string, rest: Partial<SetupQuestion> = {}): SetupQuestion => ({
  id,
  kind,
  prompt,
  options: [],
  default: null,
  app: null,
  when: null,
  ...rest,
})

/**
 * The creative-development decisions an app's entry holds, folder to `include` or `exclude`: its
 * `creative` map, and its `exclude` list (a block written before kept candidates were recorded holds
 * only that). Every candidate decided either way is never asked again.
 */
function creativeDecisionsOf(entry: Record<string, unknown> | undefined): Map<string, CreativeDecision> {
  const decided = new Map<string, CreativeDecision>()
  const map = entry?.['creative']
  if (isRecord(map)) for (const [folder, decision] of Object.entries(map)) if (decision === 'include' || decision === 'exclude') decided.set(folder, decision)
  for (const folder of isStringList(entry?.['exclude']) ? entry['exclude'] : []) decided.set(folder, 'exclude')
  return decided
}

/** The questions for this run: the apps, the publish target when the hub has no block, then per app what is new. */
export function setupQuestions(discovery: SigmaDiscovery, scope: readonly DiscoveredApp[], existing: ExistingBlock | null, only: string | null): SetupQuestion[] {
  const questions: SetupQuestion[] = []
  const names = scope.map((app) => app.name)
  if (only === null) questions.push(question('apps', 'multi', 'Which apps does the board cover?', { options: names, default: names }))
  if (existing === null) {
    questions.push(
      question('publish', 'choice', PUBLISH_PROMPT, { options: PUBLISH_TARGETS, default: 'local' }),
      question('publish.project', 'text', 'The Vercel project the board is published to.', { when: { id: 'publish', equals: 'vercel' } }),
      question('publish.bucket', 'text', 'The S3 bucket the board is published to.', { when: { id: 'publish', equals: 's3' } }),
      question('publish.region', 'text', "The S3 bucket's region.", { when: { id: 'publish', equals: 's3' } }),
    )
  }
  for (const app of scope) {
    const entry = existing?.apps.find((candidate) => candidate.name === app.name)
    const { name } = app
    if (entry === undefined && capturesOnDevices(app)) {
      const devices = discovery.devices
      questions.push(
        question(`devices.${name}.ios`, 'text', `The iOS simulator ${name} is captured on.`, { options: devices?.ios ?? [], default: devices?.defaults.ios ?? null, app: name }),
        question(`devices.${name}.android`, 'text', `The Android virtual device (AVD) ${name} is captured on.`, { options: devices?.android ?? [], default: devices?.defaults.android ?? null, app: name }),
      )
      if (app.native?.bundleId == null) questions.push(question(`app.${name}.bundleId`, 'text', `${name}'s iOS bundle identifier (its app config names none).`, { app: name }))
      if (app.native?.scheme == null) questions.push(question(`app.${name}.scheme`, 'text', `${name}'s deep-link scheme (its app config names none).`, { app: name }))
      questions.push(
        question(`assets.${name}`, 'text', `${name}'s asset CDN, as \`<bucket> <region> <host>\` (sigma assets lists the bucket, a capture waits for the host's images), or empty for none.`, {
          default: '',
          app: name,
        }),
      )
    }
    const decided = creativeDecisionsOf(entry)
    for (const candidate of app.creative.filter((creative) => !decided.has(creative.folder))) {
      const reached = candidate.routes.length > 0 ? `; reached by ${candidate.routes.join(', ')}` : ''
      questions.push(
        question(
          `creative.${name}.${candidate.folder}`,
          'choice',
          `Does the board include ${candidate.folder} of ${name}? It is creative development (${candidate.signals.join(', ')}${reached}), which can pollute the board.`,
          { options: ['exclude', 'include'], default: 'exclude', app: name },
        ),
      )
    }
    for (const { id, source, seam } of askedSources(app, entry)) {
      const consent = `data.${name}.${id}.consent`
      const when = { id: consent, equals: 'yes' }
      questions.push(
        question(
          consent,
          'choice',
          `May Sigma record ${name}'s ${source.kind} source (${seam}) from a local or dev backend you name, and replay it at each capture by pointing ${seam} at its own fixture server? Nothing is recorded or redirected without a yes; recordings are scanned for personal data before they are written.`,
          { options: ['no', 'yes'], default: 'no', app: name },
        ),
        question(`data.${name}.${id}.from`, 'text', `The local or dev backend ${name}'s ${id} is recorded from (an address; a production host is refused), or empty to name it when recording.`, { default: '', app: name, when }),
        question(`data.${name}.${id}.store`, 'text', `Where ${name}'s ${id} recordings are stored, from the hub. They can hold personal data: a folder git ignores keeps them out of commits.`, {
          default: defaultStoreOf(name, id),
          app: name,
          when,
        }),
        question(`data.${name}.${id}.include`, 'choice', `Do captures replay ${name}'s ${id}, capturing the pages that reach it in each data scenario?`, { options: ['yes', 'no'], default: 'yes', app: name, when }),
      )
    }
  }
  return questions
}

/** Where a source's recordings are stored unless the owner says otherwise. */
const defaultStoreOf = (app: string, id: string): string => `sigma/${app}/data/${id}`

/**
 * The data sources setup asks about for `app` (spec D7): a web app's sources that carry its data
 * and have a seam Sigma can point at its fixture server, and that the block has no decision for yet.
 * A React Native app's are listed for later: its screens are captured from Storybook today.
 */
function askedSources(app: DiscoveredApp, entry: Record<string, unknown> | undefined): { id: string; source: DataSource; seam: string }[] {
  if (!isWeb(app)) return []
  const decided = isRecord(entry?.['data']) ? entry['data'] : {}
  return app.dataSources.flatMap((source) => {
    const seam = redirectSeamOf(source)
    const id = dataSourceId(source)
    return isDataSource(source) && seam !== null && decided[id] === undefined ? [{ id, source, seam }] : []
  })
}

/**
 * What setup lists for later: each data source it does not ask about (spec D7): a web app's source
 * with no seam, with what it would need; a React Native app's sources, captured from Storybook today.
 * A web app's source with a seam is asked about instead, and once decided is in the block. Then each
 * app whose capture is a later slice.
 */
export function laterItems(scope: readonly DiscoveredApp[]): LaterItem[] {
  return scope.flatMap((app): LaterItem[] => [
    ...app.dataSources
      .filter((source) => !isWeb(app) || !isDataSource(source) || redirectSeamOf(source) === null)
      .map((source): LaterItem => {
        const via = `${source.kind} ${source.client === null ? 'endpoint' : `via ${source.client}`}`
        const seam = isWeb(app) && isDataSource(source) ? noSeamAdvice(source) : source.seam.length === 0 ? 'no seam' : `seam ${source.seam.join(' ')}`
        return { app: app.name, topic: 'data', what: `${via}, ${seam}` }
      }),
    ...(capturable(app)
      ? []
      : [
          {
            app: app.name,
            topic: 'capture' as const,
            what: 'a React Native app without Storybook is captured from its routes, a later slice: only its build config is drafted now',
          },
        ]),
  ])
}

// ── answers ──

type Values = Map<string, string | string[] | null>

const ASSETS_ANSWER = /^\S+\s+\S+\s+\S+$/

/** The value of every question that applies, from the answers (and, with `yes`, the defaults); every problem named at once. */
export function resolveAnswers(questions: readonly SetupQuestion[], answers: SetupAnswers, yes: boolean, scopeNames: readonly string[]): Values {
  const problems: string[] = []
  const byId = new Map(questions.map((asked) => [asked.id, asked]))
  for (const id of Object.keys(answers)) if (!byId.has(id)) problems.push(`${id} is not a question`)
  const valid = new Map<string, string | string[]>()
  for (const asked of questions) {
    const given = answers[asked.id]
    if (given === undefined) continue
    if (asked.kind === 'multi') {
      if (!isStringList(given)) {
        problems.push(`${asked.id} must be a list of strings`)
        continue
      }
      const unknown = given.filter((item) => !asked.options.includes(item))
      for (const item of unknown) problems.push(`${asked.id}: ${item} is not one of ${asked.options.join(', ')}`)
      if (given.length === 0) problems.push(`${asked.id}: choose at least one`)
      valid.set(asked.id, given.filter((item) => asked.options.includes(item)))
    } else if (typeof given !== 'string') problems.push(`${asked.id} must be a string`)
    else if (asked.kind === 'choice' && !asked.options.includes(given)) problems.push(`${asked.id}: ${given} is not one of ${asked.options.join(', ')}`)
    else if (asked.id.startsWith('assets.') && given.trim() !== '' && !ASSETS_ANSWER.test(given.trim())) problems.push(`${asked.id} must be \`<bucket> <region> <host>\` or empty`)
    else if (/^data\..+\.from$/.test(asked.id) && given.trim() !== '' && recordingRefusal(given.trim(), []) !== null) problems.push(`${asked.id}: ${recordingRefusal(given.trim(), []) ?? ''}`)
    else if (/^data\..+\.store$/.test(asked.id) && given.trim() === '') problems.push(`${asked.id} must name a folder`)
    else valid.set(asked.id, given)
  }
  const effective = (asked: SetupQuestion | undefined): string | string[] | null | undefined => (asked === undefined ? undefined : (valid.get(asked.id) ?? (yes ? asked.default : undefined)))
  const appsValue = byId.has('apps') ? effective(byId.get('apps')) : scopeNames
  const selected = new Set(Array.isArray(appsValue) ? appsValue : [])
  const values: Values = new Map()
  for (const asked of questions) {
    if (asked.app !== null && !selected.has(asked.app)) continue
    if (asked.when !== null && effective(byId.get(asked.when.id)) !== asked.when.equals) continue
    const value = valid.get(asked.id)
    if (value !== undefined) values.set(asked.id, value)
    else if (answers[asked.id] !== undefined) continue // refused above
    else if (yes && !(asked.default === null && asked.id.startsWith('publish.'))) values.set(asked.id, asked.default)
    else problems.push(`${asked.id} has no answer`)
  }
  if (problems.length > 0) throw new SetupAnswerError(`the answers are not complete:\n  ${problems.join('\n  ')}`)
  if (!values.has('apps')) values.set('apps', [...selected])
  return values
}

// ── one app's answers ──

type AssetsAnswer = { bucket: string; region: string; host: string }
type AppAnswers = { ios: string | null; android: string | null; bundleId: string | null; scheme: string | null; assets: AssetsAnswer | null }

const parseAssetsAnswer = (value: string | null | undefined): AssetsAnswer | null => {
  const [bucket, region, host] = (value ?? '').trim().split(/\s+/)
  return bucket && region && host ? { bucket, region, host } : null
}

/** An existing app's answers, read back from its capture config: what setup does not ask again. */
function recoveredAnswers(hub: string, entry: SigmaAppEntry | undefined): Partial<AppAnswers> {
  if (entry === undefined || entry.capture === null) return {}
  let value: unknown
  try {
    value = JSON.parse(readFileSync(path.join(hub, entry.capture), 'utf8'))
  } catch {
    return {}
  }
  if (!isRecord(value)) return {}
  const text = (record: unknown, key: string): string | undefined => (isRecord(record) && typeof record[key] === 'string' ? (record[key] as string) : undefined)
  const assets = value['assets']
  return {
    ...(text(value['devices'], 'ios') === undefined ? {} : { ios: text(value['devices'], 'ios') }),
    ...(text(value['devices'], 'android') === undefined ? {} : { android: text(value['devices'], 'android') }),
    ...(text(value['app'], 'bundleId') === undefined ? {} : { bundleId: text(value['app'], 'bundleId') }),
    ...(text(value['app'], 'scheme') === undefined ? {} : { scheme: text(value['app'], 'scheme') }),
    assets: isRecord(assets) && typeof assets['bucket'] === 'string' && typeof assets['region'] === 'string' && typeof assets['host'] === 'string' ? { bucket: assets['bucket'], region: assets['region'], host: assets['host'] } : null,
  }
}

function appAnswersOf(app: DiscoveredApp, values: Values, recovered: Partial<AppAnswers>): AppAnswers {
  const asked = (id: string): string | null | undefined => {
    const value = values.get(id)
    return Array.isArray(value) ? undefined : value
  }
  const pick = (id: string, fallback: string | null | undefined): string | null => {
    const value = asked(id)
    return value !== undefined ? value : (fallback ?? null)
  }
  const assetsValue = asked(`assets.${app.name}`)
  return {
    ios: pick(`devices.${app.name}.ios`, recovered.ios),
    android: pick(`devices.${app.name}.android`, recovered.android),
    bundleId: app.native?.bundleId ?? pick(`app.${app.name}.bundleId`, recovered.bundleId),
    scheme: app.native?.scheme ?? pick(`app.${app.name}.scheme`, recovered.scheme),
    assets: assetsValue !== undefined ? parseAssetsAnswer(assetsValue) : (recovered.assets ?? null),
  }
}

// ── the drafts ──

const titleOf = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`
const TODO = 'TODO'

/** The build config of `app`, valid for `readBuildConfig`; its `$todo` names what discovery could not know. */
export function draftBuildConfig(app: DiscoveredApp, assets: AssetsAnswer | null, snapshot: string, exclude: readonly string[] = []): Record<string, unknown> {
  const todo: string[] = []
  const components = app.components ?? { dir: 'components', levels: [] }
  if (app.components === null) todo.push('components: no components folder was found; components.dir names one the app does not have')
  if (app.routes === null) todo.push('routes: no file router was found; routes.dir names a folder the app does not have')
  if (app.storybook === null) todo.push('stories: the app has no Storybook; stories.dir and site.storiesDir name a folder it does not have')
  if (app.importAlias === null) todo.push('importAlias: tsconfig names no path alias; @/ is a guess')
  const tokens = app.tokens ?? { tailwindConfig: null, themeCss: [], textStyles: [], constantsDir: null, appConfig: null, rootLayout: null, assetsDir: null, nativewind: false, rem: 16 }
  if (tokens.textStyles.length > 1) {
    todo.push(`tokens.textStyles: ${tokens.textStyles.length} candidates (${tokens.textStyles.map((style) => `${style.file}#${style.export}`).join(', ')}); the first is taken`)
  }
  if (tokens.assetsDir === null) todo.push('tokens.assetsDir: no assets folder was found; it names one the app does not have')
  if (assets !== null) {
    todo.push("assets.builders: the app's asset address builders cannot be discovered; write a module beside this file that exports assetBuilders and name it here, or keep null")
    todo.push('site.assetFolders: the order and headings of the asset folders on the board; empty shows them by name')
  }
  const title = titleOf(app.native?.name ?? app.name)
  return {
    $comment: `${app.name}'s layout for grimoire's sigma build, drafted by sigma setup from what sigma discover found. Paths are relative to the app root, except the asset files, relative to this file.`,
    ...(todo.length > 0 ? { $todo: todo } : {}),
    skipAtRoot: app.nonCodeDirs,
    components,
    routes: { dir: app.routes?.dir ?? 'app' },
    stories: { dir: app.storybook?.configDir ?? '.storybook', screensTitle: 'Screens' },
    importAlias: app.importAlias ?? '@/',
    tokens: {
      textStyles: tokens.textStyles[0] ?? null,
      appConfig: tokens.appConfig,
      rootLayout: tokens.rootLayout,
      tailwindConfig: tokens.tailwindConfig,
      constantsDir: tokens.constantsDir,
      assetsDir: tokens.assetsDir ?? 'assets',
      rem: tokens.rem,
      ...(isWeb(app) ? { themeCss: tokens.themeCss } : {}),
    },
    ...(isWeb(app) ? { exclude: [...exclude].sort() } : {}),
    assets: assets === null ? null : { snapshot, builders: null },
    site: { title: `${title} · Sigma`, sampleText: title, storiesDir: app.storybook?.storiesDir ?? '.storybook/stories', assetFolders: [] },
  }
}

/** The capture config of a React Native app with Storybook, valid for `readCaptureConfig`; its `$todo` names what discovery could not know. */
export function draftCaptureConfig(app: DiscoveredApp, answers: AppAnswers, outDir: string, snapshot: string): Record<string, unknown> {
  const todo: string[] = []
  if (answers.ios === null) todo.push('devices.ios: no simulator was chosen; name one (sigma discover lists them)')
  if (answers.android === null) todo.push('devices.android: no Android virtual device was chosen; name one (sigma discover lists them)')
  if (answers.bundleId === null) todo.push('app.bundleId: the app config names no iOS bundle identifier')
  if (answers.scheme === null) todo.push('app.scheme: the app config names no deep-link scheme')
  const storybookEnv = app.native?.storybookEnv ?? []
  if (storybookEnv.length === 0) todo.push('metro.env: no env var switching Storybook on was found in the code; name the one metro.config reads')
  const port = app.native?.controlPort ?? null
  if (port === null) todo.push(`controlUrl: metro.config names no Storybook websockets port; ${STORYBOOK_CONTROL_PORT} is Storybook's default`)
  const { assets } = answers
  // The routes no story renders, opened from the app's own root (spec D3): the board's gaps.
  const gaps = (app.routes?.routes ?? []).filter((route) => !(app.routes?.withStory ?? []).includes(route))
  const dynamic = gaps.filter((route) => /\[[^\]]+\]/.test(route))
  if (dynamic.length > 0) todo.push(`routes.scenarios: ${dynamic.join(' ')} ${dynamic.length === 1 ? 'has a dynamic segment' : 'have dynamic segments'}; a scenario that opens ${dynamic.length === 1 ? 'it' : 'one'} gives its value (params)`)
  todo.push("routes.project: a route that needs a session, or anything else set before it opens, needs the hub's project module (its prepare(values)) and a scenario whose prepare names it; none is drafted")
  const drafted = gaps.filter((route) => !dynamic.includes(route))
  return {
    $comment: `${app.name}'s capture config for grimoire's sigma capture, drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.`,
    ...(todo.length > 0 ? { $todo: todo } : {}),
    devices: { ios: answers.ios ?? TODO, android: answers.android ?? TODO },
    app: { bundleId: answers.bundleId ?? TODO, scheme: answers.scheme ?? TODO },
    metro: { env: Object.fromEntries(storybookEnv.map((name) => [name, 'true'])) },
    controlUrl: `http://localhost:${port ?? STORYBOOK_CONTROL_PORT}`,
    settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
    treeTimeoutMs: 10000,
    restartEvery: 100,
    quarantineFile: null,
    outDir,
    channel: {
      assetHosts: assets === null ? [] : [assets.host],
      screenTitles: ['Screens/'],
      edgeToEdgeTitles: app.components?.levels.includes('templates') ? ['Templates/'] : [],
    },
    assets: assets === null ? null : { ...assets, snapshot },
    routes: {
      $comment: "The app's own routes, captured without Storybook (sigma capture --source routes): each scenario opens the routes it names by deep link, its data replayed. Drafted: the routes no story renders.",
      metro: { env: Object.fromEntries(storybookEnv.map((name) => [name, 'false'])) },
      project: null,
      scenarios: drafted.length === 0 ? [] : [{ name: 'default', pages: drafted.map((route) => ({ route, params: {} })), prepare: null }],
    },
  }
}

/** The routes' locale segment, when one is named like one (`[lng]`, `[locale]`, `[lang]`). */
const LOCALE_SEGMENT = /^\[(lng|locale|lang|language)\]$/

/** The capture config of a web app, valid for `readWebCaptureConfig`; its `$todo` names what discovery could not know. */
export function draftWebCaptureConfig(app: DiscoveredApp, hasDevScript: boolean, exclude: readonly string[], outDir: string): Record<string, unknown> {
  const todo: string[] = []
  const framework = app.kind === 'web-vite' ? 'vite' : 'next dev'
  // Vite reads no PORT: its own flag says where to listen, and fails rather than take another.
  const port = app.kind === 'web-vite' ? '--port {port} --strictPort' : null
  const command = hasDevScript ? `npm run dev${port === null ? '' : ` -- ${port}`}` : `npx ${framework}${port === null ? '' : ` ${port}`}`
  if (!hasDevScript) todo.push(`server.command: the app's package.json has no dev script; \`npx ${framework}\` is the framework's own`)
  if (app.routes === null) todo.push('routes: no file router was found; a capture lists no page until there is one')
  if (app.routes?.clientRouter !== undefined) todo.push(`paths: ${app.routes.clientRouter} draws paths from code, and no file names them: list each one to capture, like '/about'`)
  const segment = app.routes?.dynamicSegments.find((candidate) => LOCALE_SEGMENT.test(candidate)) ?? null
  if (segment !== null) todo.push(`locales.values: the values of ${segment} each page is captured in; 'en' is a guess`)
  return {
    $comment: `${app.name}'s capture config for grimoire's sigma capture (the web driver), drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.`,
    ...(todo.length > 0 ? { $todo: todo } : {}),
    platform: 'web',
    server: { command, port: null, env: {}, readyPath: '/', readyTimeoutMs: 180000 },
    viewports: [
      { width: 390, height: 844, scale: 2 },
      { width: 1440, height: 900, scale: 1 },
    ],
    locales: segment === null ? null : { segment, values: ['en'] },
    ...(app.routes?.clientRouter === undefined ? {} : { paths: [] }),
    exclude: [...exclude].sort(),
    network: { allow: [], ignore: [] },
    settle: { intervalMs: 200, timeoutMs: 20000, identical: 3 },
    outDir,
  }
}

/** Whether the app's package.json has a `dev` script. */
const hasDevScript = (root: string): boolean => {
  try {
    const value: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    const scripts = isRecord(value) ? value['scripts'] : undefined
    return isRecord(scripts) && typeof scripts['dev'] === 'string'
  } catch {
    return false
  }
}

// ── files ──

/** `value` without its `$` comments, at any depth. */
const withoutDollarKeys = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(withoutDollarKeys)
    : isRecord(value)
      ? Object.fromEntries(Object.entries(value).filter(([key]) => !key.startsWith('$')).map(([key, inner]) => [key, withoutDollarKeys(inner)]))
      : value

/** The dotted paths where `current` and `proposed` differ; a list differs whole. */
export function jsonDifferences(current: unknown, proposed: unknown, at = ''): string[] {
  if (isRecord(current) && isRecord(proposed)) {
    const keys = [...new Set([...Object.keys(current), ...Object.keys(proposed)])]
    return keys.flatMap((key) => jsonDifferences(current[key], proposed[key], at === '' ? key : `${at}.${key}`))
  }
  return JSON.stringify(current) === JSON.stringify(proposed) ? [] : [at === '' ? '(the whole file)' : at]
}

/** Writes `value` at `file` (relative to the hub) when nothing is there; otherwise compares it, ignoring `$` comments. */
function writeOrCompare(hub: string, file: string, value: Record<string, unknown>): FileOutcome {
  const absolute = path.join(hub, file)
  if (!existsSync(absolute)) {
    mkdirSync(path.dirname(absolute), { recursive: true })
    writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' })
    return { file, outcome: 'written', differences: [] }
  }
  let current: unknown
  try {
    current = JSON.parse(readFileSync(absolute, 'utf8'))
  } catch {
    return { file, outcome: 'would-change', differences: ['(the file is not JSON)'] }
  }
  const differences = jsonDifferences(withoutDollarKeys(current), withoutDollarKeys(value))
  return { file, outcome: differences.length === 0 ? 'same' : 'would-change', differences }
}

/** The hook's lines, as tools/sigma/app/CONTRACT.md shows them under "The hook". */
export function hookLinesOf(contract: string): string {
  const section = contract.slice(contract.indexOf('## The hook'))
  const block = /```tsx\n([\s\S]*?)\n```/.exec(section)?.[1]
  if (block === undefined) throw new Error("tools/sigma/app/CONTRACT.md shows no hook under '## The hook'")
  return block
}

// ── grimoire.config.json ──

/** Merges `block` into the hub's grimoire.config.json through config-merge: added when absent, only `sigma.apps` approved when it grows. */
function mergeBlock(hub: string, block: SigmaBlock, approveApps: boolean): NonNullable<SetupReport['config']> {
  const file = path.join(hub, 'grimoire.config.json')
  const scratch = mkdtempSync(path.join(tmpdir(), 'sigma-setup-'))
  try {
    const proposed = path.join(scratch, 'proposed.json')
    writeFileSync(proposed, `${JSON.stringify({ sigma: block }, null, 2)}\n`)
    const args = [path.join(GRIMOIRE_ROOT, 'scripts', 'config-merge.mjs'), '--current', file, '--proposed', proposed, '--write', '--json', ...(approveApps ? ['--approve', 'sigma.apps'] : [])]
    let out: string
    try {
      out = execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      const stderr = isRecord(error) && typeof error['stderr'] === 'string' ? error['stderr'].trim() : String(error)
      throw new Error(`config-merge could not merge the sigma block: ${stderr}`)
    }
    const merged = JSON.parse(out) as { added: { path: string }[]; changed: { path: string; approved: boolean }[]; written: string | null }
    return {
      file,
      added: merged.added.map((item) => item.path),
      changed: merged.changed.filter((item) => item.approved).map((item) => item.path),
      notApplied: merged.changed.filter((item) => !item.approved).map((item) => item.path),
      written: merged.written !== null,
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

// ── the design folder ──

/**
 * Why git would not track the hub's design folder: the ignoring rule, as `file:line:pattern`, or null
 * when git tracks it or the hub is not in a git repository.
 */
export function designIgnoredBy(hub: string, design: string): string | null {
  try {
    const out = execFileSync('git', ['check-ignore', '-v', '--no-index', `${design.replace(/\/+$/, '')}/`], { cwd: hub, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const rule = out.split('\t')[0]?.trim() ?? ''
    return rule === '' ? 'a rule git does not name' : rule
  } catch {
    // Exit 1: not ignored. Exit 128: not a repository, nothing to keep it out of.
    return null
  }
}

// ── the run ──

export type SetupOptions = {
  hub: string
  discovery: SigmaDiscovery
  /** `--app`: set up this app only. */
  only: string | null
  /** null: no answers given. */
  answers: SetupAnswers | null
  /** `--yes`: every question left unanswered takes its default. */
  yes: boolean
}

export function runSetup({ hub, discovery, only, answers, yes }: SetupOptions): SetupReport {
  const existing = existingBlockOf(readHubConfig(hub)['sigma'])
  // A block written before the design folder existed keeps its shape: the hub reads the default.
  const design = existing === null ? DEFAULT_DESIGN : typeof existing.raw['design'] === 'string' ? existing.raw['design'] : null
  const ignoredBy = designIgnoredBy(hub, design ?? DEFAULT_DESIGN)
  if (ignoredBy !== null) {
    throw new Error(`git ignores the design folder ${design ?? DEFAULT_DESIGN}/ (${ignoredBy}): sigma init writes each app's design files there, for git to keep. Remove the rule, or name a tracked folder as the sigma block's "design".`)
  }
  const draftable = discovery.apps.filter(isDraftable)
  if (only !== null && !draftable.some((app) => app.name === only)) {
    throw new SetupAnswerError(`no app ${only} in the hub (its apps: ${draftable.map((app) => app.name).join(', ') || 'none'})`)
  }
  const scope = only === null ? draftable : draftable.filter((app) => app.name === only)
  const questions = setupQuestions(discovery, scope, existing, only)
  const entryOf = (name: string): (SigmaAppEntry & Record<string, unknown>) | undefined => existing?.apps.find((entry) => entry.name === name)
  const appRoot = (app: DiscoveredApp): string => path.resolve(hub, app.repo)
  const changes: SetupReport['changes'] = {
    newApps: scope.filter((app) => entryOf(app.name) === undefined).map((app) => app.name),
    goneApps: (existing?.apps ?? []).filter((entry) => !draftable.some((app) => app.name === entry.name)).map((entry) => entry.name),
    openCandidates: scope.flatMap((app) => {
      const decided = creativeDecisionsOf(entryOf(app.name))
      return app.creative.filter((candidate) => !decided.has(candidate.folder)).map((candidate) => ({ app: app.name, folder: candidate.folder }))
    }),
    goneExclusions: draftable.flatMap((app) => (entryOf(app.name)?.exclude ?? []).filter((folder) => !existsSync(path.join(appRoot(app), folder))).map((folder) => ({ app: app.name, folder }))),
  }
  const hookApps = scope.filter(capturesOnDevices)
  const hooks = hookApps.map((app) => {
    const hook = app.storybook?.sigmaHook ?? null
    return { app: app.name, preview: app.storybook?.preview ?? null, present: hook?.present === true, file: hook?.file ?? null, missing: hook?.missing ?? [], expo: metroOverrideHonoured(appRoot(app)) }
  })
  const hookLines = hooks.some((hook) => !hook.present) ? hookLinesOf(readFileSync(path.join(GRIMOIRE_ROOT, 'tools', 'sigma', 'app', 'CONTRACT.md'), 'utf8')) : null
  const base = { questions, later: laterItems(scope), changes, hooks, hookLines }
  if (answers === null && !yes) return { ...base, dryRun: true, files: [], block: null, config: null }

  const values = resolveAnswers(questions, answers ?? {}, yes, scope.map((app) => app.name))
  const chosen = values.get('apps')
  const selected = scope.filter((app) => Array.isArray(chosen) && chosen.includes(app.name))
  const out = existing !== null && typeof existing.raw['out'] === 'string' ? existing.raw['out'] : DEFAULT_OUT
  const files: FileOutcome[] = []
  const entries: Record<string, unknown>[] = (existing?.apps ?? []).map((entry) => ({ ...entry }))
  for (const app of selected) {
    const entry = entryOf(app.name)
    // This run's creative decisions, both ways: a kept candidate is recorded as much as an excluded one, so neither is asked again.
    const decidedNow = new Map(
      app.creative.flatMap((candidate): [string, CreativeDecision][] => {
        const value = values.get(`creative.${app.name}.${candidate.folder}`)
        return value === 'include' || value === 'exclude' ? [[candidate.folder, value]] : []
      }),
    )
    const excludedNow = [...decidedNow].filter(([, decision]) => decision === 'exclude').map(([folder]) => folder)
    const creative = new Map([...creativeDecisionsOf(entry), ...decidedNow])
    const creativeKey = creative.size === 0 ? {} : { creative: Object.fromEntries([...creative].sort(([a], [b]) => byCodePoint(a, b))) }
    const build = entry?.build ?? `sigma/${app.name}/build.json`
    const capture = entry === undefined ? (capturable(app) ? `sigma/${app.name}/capture.json` : null) : entry.capture
    const snapshot = path.posix.join(path.posix.dirname(capture ?? build), 'assets.json')
    const exclude = [...new Set([...(entry?.exclude ?? []), ...excludedNow])]
    if (isWeb(app)) {
      files.push(writeOrCompare(hub, build, draftBuildConfig(app, null, path.posix.relative(path.posix.dirname(build), snapshot), exclude)))
      if (capture !== null) files.push(writeOrCompare(hub, capture, draftWebCaptureConfig(app, hasDevScript(appRoot(app)), exclude, `${out}/${app.name}`)))
    } else {
      const answersOf = appAnswersOf(app, values, recoveredAnswers(hub, entry))
      files.push(writeOrCompare(hub, build, draftBuildConfig(app, capture === null ? null : answersOf.assets, path.posix.relative(path.posix.dirname(build), snapshot))))
      if (capture !== null) files.push(writeOrCompare(hub, capture, draftCaptureConfig(app, answersOf, `${out}/${app.name}`, snapshot)))
    }
    const decided = dataDecisionsOf(app, entry, values)
    const data = Object.keys(decided).length === 0 ? {} : { data: { ...(isRecord(entry?.['data']) ? entry['data'] : {}), ...decided } }
    if (entry === undefined) {
      // The repo is the name grimoire.config.json gives it (an app's name is its repo's), or `.` for the hub itself.
      entries.push({ name: app.name, repo: app.repo === '.' ? '.' : app.name, kind: app.kind, build, capture, exclude: [...excludedNow].sort(), ...creativeKey, ...data })
    } else {
      const at = entries.findIndex((candidate) => candidate['name'] === app.name)
      const added = excludedNow.filter((folder) => !entry.exclude.includes(folder))
      if (at >= 0 && (decidedNow.size > 0 || Object.keys(decided).length > 0)) entries[at] = { ...entry, exclude: [...entry.exclude, ...added.sort()], ...creativeKey, ...data }
    }
  }
  const existingPublish = existing?.raw['publish']
  const publish: PublishTarget = isRecord(existingPublish) ? (existingPublish as PublishTarget) : publishOf(values)
  const block = { apps: entries, out, ...(design === null ? {} : { design }), publish } as SigmaBlock
  const config = mergeBlock(hub, block, existing !== null)
  return { ...base, dryRun: false, files, block, config }
}

/** The decisions this run's answers make about `app`'s data sources: a yes with its backend, store and choice, or a no (recorded, so it is not asked again). */
function dataDecisionsOf(app: DiscoveredApp, entry: Record<string, unknown> | undefined, values: Values): Record<string, SigmaDataEntry> {
  const text = (id: string): string | null => {
    const value = values.get(id)
    return typeof value === 'string' ? value.trim() : null
  }
  return Object.fromEntries(
    askedSources(app, entry).flatMap(({ id, source, seam }) => {
      const at = `data.${app.name}.${id}`
      const consent = text(`${at}.consent`)
      if (consent === null) return []
      const yes = consent === 'yes'
      const from = yes ? text(`${at}.from`) : null
      const decision: SigmaDataEntry = {
        kind: source.kind,
        seam,
        consent: yes,
        from: from === '' ? null : from,
        store: (yes ? text(`${at}.store`) : null) ?? defaultStoreOf(app.name, id),
        include: yes && text(`${at}.include`) === 'yes',
        devHosts: [],
        redact: [],
      }
      return [[id, decision]]
    }),
  )
}

function publishOf(values: Values): PublishTarget {
  const text = (id: string): string => {
    const value = values.get(id)
    return typeof value === 'string' ? value : ''
  }
  const target = text('publish')
  if (target === 'vercel') return { target, project: text('publish.project') }
  if (target === 's3') return { target, bucket: text('publish.bucket'), region: text('publish.region') }
  return { target: 'local' }
}

// ── the text ──

const formatQuestion = (asked: SetupQuestion): string[] => {
  const qualifiers = [asked.kind, ...(asked.when === null ? [] : [`when ${asked.when.id} is ${asked.when.equals}`]), ...(asked.app === null ? [] : [`for ${asked.app}`])]
  const shown = Array.isArray(asked.default) ? asked.default.join(', ') : asked.default
  const defaultText = shown === null ? 'no default' : `default: ${shown === '' ? '(empty)' : shown}`
  return [`${asked.id} (${qualifiers.join(', ')}): ${asked.prompt}`, `  ${asked.options.length > 0 ? `options: ${asked.options.join(', ')}; ` : ''}${defaultText}`]
}

/** The report, for a reader: what was written or would be asked, what comes later, the hooks. */
export function formatSetupReport(report: SetupReport): string {
  const sections: string[] = []
  if (report.dryRun) {
    sections.push("sigma setup: nothing written. Answer these with --answers '<json>' (an object keyed by id), or take every default with --yes.")
    if (report.questions.length > 0) sections.push(report.questions.flatMap(formatQuestion).join('\n'))
  } else {
    sections.push(
      report.files
        .map((file) =>
          file.outcome === 'written'
            ? `wrote ${file.file}`
            : file.outcome === 'same'
              ? `kept ${file.file}: the same as the draft`
              : `would change ${file.file}: ${file.differences.join(', ')} (not written: edit it by hand, or delete it and re-run setup)`,
        )
        .join('\n'),
    )
    const { config } = report
    if (config !== null) {
      const parts = [...(config.added.length > 0 ? [`added ${config.added.join(', ')}`] : []), ...(config.changed.length > 0 ? [`changed ${config.changed.join(', ')}`] : []), ...(config.notApplied.length > 0 ? [`left ${config.notApplied.join(', ')}`] : [])]
      sections.push(`${config.file}: ${config.written ? parts.join('; ') : 'already holds this sigma block'}`)
    }
  }
  const { changes } = report
  const changeLines = [
    ...(changes.newApps.length > 0 && !report.dryRun ? [`new apps: ${changes.newApps.join(', ')}`] : []),
    ...(changes.goneApps.length > 0 ? [`gone apps (kept in the block): ${changes.goneApps.join(', ')}`] : []),
    ...changes.goneExclusions.map((gone) => `gone: ${gone.app} excludes ${gone.folder}, which no longer exists`),
  ]
  if (changeLines.length > 0) sections.push(changeLines.join('\n'))
  if (report.later.length > 0) {
    sections.push(["Later, not asked now (a React Native app's data comes with its screens from routes; a source with no seam stays out until the app exposes one, spec D7):", ...report.later.map((item) => `  ${item.app}: ${item.topic}: ${item.what}`)].join('\n'))
  }
  for (const hook of report.hooks) {
    if (!hook.expo.honoured) sections.push(`${hook.app}: ${hook.expo.reason ?? ''}.`)
    if (hook.present) sections.push(`${hook.app}: Sigma's hook is in ${hook.file === hook.preview ? hook.preview : `${hook.file ?? ''}, which ${hook.preview ?? ''} imports`}.`)
    else {
      sections.push(
        [
          `${hook.app}: Sigma's hook is not complete (tools/sigma/app/CONTRACT.md, setup never edits an app). Missing:`,
          ...hook.missing.map((line) => `  - ${line}`),
          'The hook, in .storybook/preview or in a module it imports:',
          '',
          report.hookLines ?? '',
        ].join('\n'),
      )
    }
  }
  return `${sections.join('\n\n')}\n`
}
