#!/usr/bin/env node
// grimoire · design: a Claude Design canvas kept in git, beside the spec (docs/specs/2026-12-09-seeing-a-change-design.md,
// D2, D3). The folder holds the canvas's own files (canvas.json, the .dc.html artboards), assets/ and design.json.
// Only a session reaches the canvas, with the artifact tools: these commands hold every rule of the round trip.
//
//   node scripts/design.mjs check <folder> [--hub <hub>] [--json]
//       the index and the artboards, design.json, every asset, the copy free of credentials; with --hub, a warning
//       per state the app canvas (else its Sigma catalog) does not hold, and per today copy gone stale. Exit 0 ok, 1 faults.
//   node scripts/design.mjs pack <folder> <out> [--blobs <map.json>] [--live <version>]
//       check, then the copy to publish at <out>/project/, each asset with a blob named /_blob/<id>, and the assets
//       with no blob yet (or changed since its upload) to upload. --blobs { "assets/<file>": "<id>" } records the
//       uploads in design.json first, with each file's sha256.
//       --live: the canvas's version now; refused (exit 3) when it moved past design.json's and git changed too.
//   node scripts/design.mjs record <folder> --slug <slug> --version <version>
//       after a publish: the canvas, its version and each file's hash, in design.json.
//   node scripts/design.mjs today <folder> --hub <hub> --app <app> --state <id> [--as <Name.dc.html>] [--changed <Name.dc.html>]
//       today's artboard of a state, copied from the app canvas `sigma init` wrote (spec 2026-12-10 D7):
//       the artboard as real elements, the app's system installed under ds/<folder>/ with its record, and
//       design.json's source (the artboard and its tree hash). --changed starts the changed artboard as a
//       second copy. No app canvas, or no such state: says so, writes nothing. Creates the folder if new.
//   node scripts/design.mjs unpack <canvas files> <folder> [--version <version>] [--blobs <map.json>] [--theirs]
//       the canvas's files, as read_file gave them, back into the folder: each /_blob/<id> as its file (design.json,
//       else --blobs { "<id>": "assets/<file>" }, else assets/<id>), the new ones listed to download. Writes only
//       what the canvas changed, a file it removed deleted. A file git and the canvas both changed: refused (exit 3),
//       unless --theirs after the owner saw both.
//   node scripts/design.mjs render <folder> <out>
//       each artboard drawn offline into <out>/<path>.png at its frame's size, with grimoire's own runtime
//       as support.js, in the reel's offline Chrome (spec 2026-12-09 D5); <out>/render.json names each one
//       drawn or not, and why (an unknown tag, a script error, a network font, an unmapped blob, …).
//       Exit 0 when every artboard is drawn, 1 when one is not (and only then), 2 when it could not
//       render at all: a usage error, not a design folder, or a crash (its message on stderr).
//   node scripts/design.mjs pair <folder> [--hub <hub>] [--render <dir>]
//       each artboard beside its render and, for a new or changed one, the picture the hub's Sigma
//       capture holds of its state, or why it is missing (D9); and the states the design names, for
//       sigma recapture --preview --states.
//   node scripts/design.mjs match <folder> <out> (--hub <hub> | --shots <dir>) [--render <dir>] [--insets <top>,<bottom>]
//       each new or changed artboard compared with what was built, at one pixel per point: the hub's last
//       Sigma capture of its state, or <shots>/<Name>.png. <out>/match.json holds one verdict each (match,
//       differs, size, not-drawn, not-captured, broken), and <out>/<Name>.match.png shows what differs. --render: the
//       pictures an earlier render drew; without it, they are drawn now. --insets: the rows the device draws,
//       when the capture does not say. Exit 0 when every one matches, 1 when one does not.
// pack, record, today, unpack, render, pair and match print JSON. Exit 2: a usage error, or a crash (an error that
// is not one of the command's refusals), said in one line on stderr. Plain Node and Chrome, no dependencies.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkFolder } from './check.ts'
import { designHash, matchDesign } from './match.ts'
import type { Insets } from './match.ts'
import { pairDesign } from './pair.ts'
import { renderDesign } from './render.ts'
import { DesignError, pack, record, unpack } from './pack.ts'
import { today } from './today.ts'
import { stopOnSignals } from '../reel/held.ts'

// what scripts/done.mjs compares a match.json with
export { designHash }

const USAGE = [
  'usage: node scripts/design.mjs check <folder> [--hub <hub>] [--json]',
  '       node scripts/design.mjs pack <folder> <out> [--blobs <map.json>] [--live <version>]',
  '       node scripts/design.mjs record <folder> --slug <slug> --version <version>',
  '       node scripts/design.mjs today <folder> --hub <hub> --app <app> --state <id> [--as <Name.dc.html>] [--changed <Name.dc.html>]',
  '       node scripts/design.mjs unpack <canvas files> <folder> [--version <version>] [--blobs <map.json>] [--theirs]',
  '       node scripts/design.mjs render <folder> <out>',
  '       node scripts/design.mjs pair <folder> [--hub <hub>] [--render <dir>]',
  '       node scripts/design.mjs match <folder> <out> (--hub <hub> | --shots <dir>) [--render <dir>] [--insets <top>,<bottom>]',
].join('\n')

type Parsed = { positional: string[]; values: Map<string, string>; switches: Set<string> }
const VALUED = new Set(['--hub', '--blobs', '--live', '--slug', '--version', '--app', '--state', '--as', '--changed', '--render', '--shots', '--insets'])
const SWITCHES = new Set(['--json', '--theirs'])

/** The arguments, or a usage error: a flag's value never starts with "-". */
function parseArgs(argv: readonly string[]): Parsed {
  const parsed: Parsed = { positional: [], values: new Map(), switches: new Set() }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    if (VALUED.has(arg)) {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('-')) throw new DesignError(`${arg} needs a value`, 2)
      parsed.values.set(arg, value)
      i++
    } else if (SWITCHES.has(arg)) parsed.switches.add(arg)
    else if (arg.startsWith('-')) throw new DesignError(`unknown option ${arg}`, 2)
    else parsed.positional.push(arg)
  }
  return parsed
}

/** `--insets <top>,<bottom>[,<left>,<right>]`, in points. */
function insetsOf(text: string | undefined): Insets | null {
  if (text === undefined) return null
  const parts = text.split(',').map((part) => (part.trim() === '' ? NaN : Number(part)))
  if ((parts.length !== 2 && parts.length !== 4) || parts.some((part) => !Number.isFinite(part) || part < 0)) throw new DesignError('--insets takes <top>,<bottom>[,<left>,<right>], in points', 2)
  const [top = 0, bottom = 0, left = 0, right = 0] = parts
  return { top, right, bottom, left }
}

const print = (value: unknown): void => { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`) }

/** Run one command; the exit code (a promise for render and match, which drive Chrome). */
export function main(argv: readonly string[]): number | Promise<number> {
  const [command = '', ...rest] = argv
  try {
    const args = parseArgs(rest)
    const [first, second] = args.positional
    const allowed = (count: number, flags: string[]): void => {
      if (args.positional.length !== count) throw new DesignError(`${command} takes ${count} path${count === 1 ? '' : 's'}`, 2)
      for (const flag of [...args.values.keys(), ...args.switches]) if (!flags.includes(flag)) throw new DesignError(`${command} takes no ${flag}`, 2)
    }
    if (command === 'check') {
      allowed(1, ['--hub', '--json'])
      const result = checkFolder(first ?? '', args.values.get('--hub') ?? null)
      if (args.switches.has('--json')) print(result)
      else {
        const lines = [...result.faults.map((fault) => `  ✗ ${fault}`), ...result.warnings.map((warning) => `  ! ${warning}`)]
        const head = result.faults.length === 0 ? 'ok' : `${result.faults.length} fault${result.faults.length === 1 ? '' : 's'}`
        process.stdout.write(`design check ${result.folder}: ${head}${result.warnings.length > 0 ? `, ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}` : ''}\n${lines.map((line) => `${line}\n`).join('')}`)
      }
      return result.faults.length === 0 ? 0 : 1
    }
    if (command === 'pack') {
      allowed(2, ['--blobs', '--live'])
      print(pack(first ?? '', second ?? '', { blobs: args.values.get('--blobs') ?? null, live: args.values.get('--live') ?? null }))
      return 0
    }
    if (command === 'record') {
      allowed(1, ['--slug', '--version'])
      const slug = args.values.get('--slug')
      const version = args.values.get('--version')
      if (slug === undefined || version === undefined) throw new DesignError('record needs --slug and --version', 2)
      print(record(first ?? '', slug, version))
      return 0
    }
    if (command === 'today') {
      allowed(1, ['--hub', '--app', '--state', '--as', '--changed'])
      const [hub, app, state] = ['--hub', '--app', '--state'].map((flag) => args.values.get(flag))
      if (hub === undefined || app === undefined || state === undefined) throw new DesignError('today needs --hub, --app and --state', 2)
      print(today(first ?? '', { hub, app, state, as: args.values.get('--as') ?? null, changed: args.values.get('--changed') ?? null }))
      return 0
    }
    if (command === 'unpack') {
      allowed(2, ['--blobs', '--version', '--theirs'])
      print(unpack(first ?? '', second ?? '', {
        blobs: args.values.get('--blobs') ?? null,
        version: args.values.get('--version') ?? null,
        theirs: args.switches.has('--theirs'),
      }))
      return 0
    }
    if (command === 'render') {
      allowed(2, [])
      return renderDesign(first ?? '', second ?? '', { log: (line) => process.stderr.write(`${line}\n`) }).then((result) => {
        print(result)
        return result.artboards.every((board) => board.png !== null) ? 0 : 1
      }, (error: unknown) => {
        // exit 1 says an artboard is not drawn, and nothing else: a render that could not run at all is 2
        if (error instanceof DesignError && error.code === 1) {
          process.stderr.write(`design render: ${error.message}\n`)
          return 2
        }
        return fail(command, error)
      })
    }
    if (command === 'pair') {
      allowed(1, ['--hub', '--render'])
      print(pairDesign(first ?? '', { hub: args.values.get('--hub') ?? null, render: args.values.get('--render') ?? null }))
      return 0
    }
    if (command === 'match') {
      allowed(2, ['--hub', '--shots', '--render', '--insets'])
      const options = { hub: args.values.get('--hub') ?? null, shots: args.values.get('--shots') ?? null, render: args.values.get('--render') ?? null, insets: insetsOf(args.values.get('--insets')) }
      return matchDesign(first ?? '', second ?? '', { ...options, log: (line) => process.stderr.write(`${line}\n`) }).then((result) => {
        print(result)
        return result.boards.every((board) => board.verdict === 'match') ? 0 : 1
      }, (error: unknown) => {
        // as for render: exit 1 says a screen does not match, and nothing else
        if (error instanceof DesignError && error.code === 1) {
          process.stderr.write(`design match: ${error.message}\n`)
          return 2
        }
        return fail(command, error)
      })
    }
    throw new DesignError(command === '' ? 'no command' : `unknown command ${command}`, 2)
  } catch (error) {
    return fail(command, error)
  }
}

/** A crash's message on one line, with no stack: what a caller that reads the last line of stderr shows. */
const crashLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split('\n').map((line) => line.trim()).filter((line) => line !== '').join(' ') || 'it failed'

/** A DesignError said on stderr (a refusal's details on stdout), as its exit code; any other error is a crash, said in one line, exit 2. */
function fail(command: string, error: unknown): number {
  if (!(error instanceof DesignError)) {
    process.stderr.write(`design${command === '' ? '' : ` ${command}`}: ${crashLine(error)}\n`)
    return 2
  }
  if (error.code === 3) {
    print({ refused: error.message, ...(error.details as Record<string, unknown>) })
    const next = command === 'pack' ? 'Pull first: read_file each canvas file, then unpack.' : 'Show the owner both sides, then run unpack again with --theirs to keep the canvas\'s.'
    process.stderr.write(`design ${command}: ${error.message}. ${next}\n`)
  } else process.stderr.write(`design${command === '' ? '' : ` ${command}`}: ${error.message}\n${error.code === 2 ? `${USAGE}\n` : ''}`)
  return error.code
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnSignals((line) => process.stderr.write(`${line}\n`))
  void Promise.resolve()
    .then(() => main(process.argv.slice(2)))
    .then((code) => {
      process.exitCode = code
    }, (error: unknown) => {
      // never an unhandled rejection: whatever got past a command's own handling is a crash, exit 2
      process.stderr.write(`design: ${crashLine(error)}\n`)
      process.exitCode = 2
    })
}
