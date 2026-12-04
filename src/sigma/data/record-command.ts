// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · `sigma record`: one scenario of one source, recorded with the owner's yes
// ════════════════════════════════════════════════════════════════════════════
//
//  sigma record --hub <dir> --app <name> --source <id> --scenario <name> [--from <url>]
//               [--accept-findings] [--port <n>] [--seconds <n>]
//
//  It runs only when the hub's sigma block records the owner's consent for that source (written by
//  `sigma setup` from an explicit yes), and only from a local or dev backend (record.ts). It prints
//  where its proxy listens, records until Ctrl-C (or `--seconds`), then applies the source's redact
//  rules, scans what is left for personal data, and writes `<store>/<scenario>/findings.json`. The
//  answers are written (`answers.json`, replacing the scenario's previous recording) only when the
//  scan is clean or the owner passed `--accept-findings`.
//  Exit 0 when written, 1 when nothing was written, 2 on a bad call or a refusal.

import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { ANSWERS_FILE, type AnswersFile } from './answers.ts'
import { readAppData, storeDirOf } from './data-config.ts'
import { redactAnswers, scanForPersonalData } from './pii.ts'
import { recordedFrom, recordingRefusal, startRecordingProxy } from './record.ts'

export const RECORD_USAGE = 'usage: sigma record --hub <dir> --app <name> --source <id> --scenario <name> [--from <url>] [--accept-findings] [--port <n>] [--seconds <n>]\n'

/** A refusal before anything is recorded: the command exits 2. */
class RecordRefusal extends Error {}

const SCENARIO_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

const countOf = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** Runs `sigma record` with `argv`; resolves to its exit code. */
export async function runRecordCommand(argv: string[], io: { out: (text: string) => void; err: (text: string) => void }): Promise<number> {
  try {
    return await record(argv, io)
  } catch (error) {
    io.err(`sigma record: ${error instanceof Error ? error.message : String(error)}\n${error instanceof RecordRefusal && error.message.startsWith('--') ? RECORD_USAGE : ''}`)
    return error instanceof RecordRefusal ? 2 : 1
  }
}

async function record(argv: string[], io: { out: (text: string) => void; err: (text: string) => void }): Promise<number> {
  let values: Record<string, string | boolean | undefined>
  try {
    values = parseArgs({
      args: argv,
      options: {
        hub: { type: 'string' },
        app: { type: 'string' },
        source: { type: 'string' },
        scenario: { type: 'string' },
        from: { type: 'string' },
        'accept-findings': { type: 'boolean', default: false },
        port: { type: 'string' },
        seconds: { type: 'string' },
      },
    }).values
  } catch (error) {
    throw new RecordRefusal(`--${error instanceof Error ? error.message : String(error)}`)
  }
  const text = (key: string): string | undefined => (typeof values[key] === 'string' ? values[key] : undefined)
  const hub = text('hub')
  const app = text('app')
  const id = text('source')
  const scenario = text('scenario')
  for (const [flag, value] of [['--hub', hub], ['--app', app], ['--source', id], ['--scenario', scenario]] as const) if (value === undefined) throw new RecordRefusal(`${flag} is required`)
  if (hub === undefined || app === undefined || id === undefined || scenario === undefined) return 2
  if (!SCENARIO_NAME.test(scenario)) throw new RecordRefusal(`--scenario must be a name of letters, digits, - and _ (${scenario})`)
  const whole = (flag: string): number | null => {
    const value = text(flag)
    if (value === undefined) return null
    if (!/^\d+$/.test(value)) throw new RecordRefusal(`--${flag} must be a whole number`)
    return Number(value)
  }
  const port = whole('port')
  const seconds = whole('seconds')

  let data
  try {
    data = readAppData(hub, app)
  } catch (error) {
    throw new RecordRefusal(error instanceof Error ? error.message : String(error))
  }
  const entry = data[id]
  if (entry === undefined) throw new RecordRefusal(`${app} has no data source ${id} in the hub's sigma block (its sources: ${Object.keys(data).join(', ') || 'none'})`)
  if (!entry.consent) throw new RecordRefusal(`${app}'s data source ${id} has no recorded consent: run sigma setup and answer yes to recording it (sigma.apps[].data.${id}.consent)`)
  const from = text('from') ?? entry.from
  if (from === null) throw new RecordRefusal("name the backend to record from with --from (or the source's from in the hub's sigma block)")
  const refusal = recordingRefusal(from, entry.devHosts)
  if (refusal !== null) throw new RecordRefusal(refusal)

  const storeDir = storeDirOf(hub, entry)
  const scenarioDir = path.join(storeDir, scenario)
  const shown = (file: string): string => path.relative(hub, file) || '.'
  const proxy = await startRecordingProxy({ from, kind: entry.kind, port: port ?? 0 })
  // Ctrl-C ends the recording: its handler is in place before the line that says so is printed, so a
  // Ctrl-C sent as soon as it is read never meets the default handler, which would kill the run unsaved.
  const stopped = new Promise<void>((resolve) => {
    const done = (): void => {
      process.off('SIGINT', done)
      process.off('SIGTERM', done)
      if (timer !== null) clearTimeout(timer)
      resolve()
    }
    const timer = seconds === null ? null : setTimeout(done, seconds * 1000)
    process.on('SIGINT', done)
    process.on('SIGTERM', done)
  })
  io.out(`sigma record: recording ${id} (${entry.kind}) from ${recordedFrom(from)} into ${shown(scenarioDir)}\n`)
  io.out(`Point the app's ${entry.seam ?? 'data source'} at ${proxy.origin} and open the pages of scenario ${scenario}; Ctrl-C ends the recording.\n`)
  io.out(`proxy: ${proxy.origin}\n`)
  await stopped
  const { answers, skipped } = proxy.recorded()
  await proxy.close()
  for (const line of skipped) io.out(`not recorded: ${line}\n`)
  if (answers.length === 0) {
    io.err('sigma record: nothing was recorded: no request reached the proxy\n')
    return 1
  }

  const redacted = redactAnswers(answers, entry.redact)
  const findings = scanForPersonalData(redacted)
  const accepted = values['accept-findings'] === true
  mkdirSync(scenarioDir, { recursive: true })
  const findingsFile = path.join(scenarioDir, 'findings.json')
  writeFileSync(findingsFile, `${JSON.stringify({ findings, accepted: findings.length > 0 && accepted }, null, 2)}\n`)
  if (findings.length > 0 && !accepted) {
    io.err(
      [
        `sigma record: ${countOf(answers.length, 'answer', 'answers')} recorded, with ${countOf(findings.length, 'finding', 'findings')} of personal data (${shown(findingsFile)}):`,
        ...findings.map((finding) => `  ${finding.where} ${finding.path}: ${finding.kind} in ${finding.answer}`),
        "Nothing else was written. Add redact rules to the source in the hub's sigma block, or record again with --accept-findings.",
        '',
      ].join('\n'),
    )
    return 1
  }
  const file: AnswersFile = { recorded: { from: recordedFrom(from), at: new Date().toISOString() }, answers: redacted }
  const answersFile = path.join(scenarioDir, ANSWERS_FILE)
  writeFileSync(answersFile, `${JSON.stringify(file, null, 2)}\n`)
  const scan = findings.length === 0 ? 'no personal data found' : `${countOf(findings.length, 'finding', 'findings')} of personal data accepted: findings.json beside it`
  io.out(`wrote ${countOf(redacted.length, 'answer', 'answers')} to ${shown(answersFile)} (${scan})\n`)
  return 0
}
