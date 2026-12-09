#!/usr/bin/env node
// grimoire · design: a Claude Design canvas kept in git, beside the spec (docs/specs/2026-12-09-seeing-a-change-design.md,
// D2, D3). The folder holds the canvas's own files (canvas.json, the .dc.html artboards), assets/ and design.json.
// Only a session reaches the canvas, with the artifact tools: these commands hold every rule of the round trip.
//
//   node scripts/design.mjs check <folder> [--hub <hub>] [--json]
//       the index and the artboards, design.json, every asset, the copy free of credentials; with --hub, a warning
//       per state the app's Sigma catalog does not hold. Exit 0 ok, 1 faults.
//   node scripts/design.mjs pack <folder> <out> [--blobs <map.json>] [--live <version>]
//       check, then the copy to publish at <out>/project/, each asset with a blob named /_blob/<id>, and the assets
//       with no blob yet to upload. --blobs { "assets/<file>": "<id>" } records the uploads in design.json first.
//       --live: the canvas's version now; refused (exit 3) when it moved past design.json's and git changed too.
//   node scripts/design.mjs record <folder> --slug <slug> --version <version>
//       after a publish: the canvas, its version and each file's hash, in design.json.
//   node scripts/design.mjs unpack <canvas files> <folder> [--version <version>] [--blobs <map.json>] [--theirs] [--prune]
//       the canvas's files, as read_file gave them, back into the folder: each /_blob/<id> as its file (design.json,
//       else --blobs { "<id>": "assets/<file>" }, else assets/<id>), the new ones listed to download. Writes only
//       what the canvas changed. Git and the canvas both changed: refused (exit 3), unless --theirs after the owner
//       saw both. --prune deletes a file the canvas removed.
// pack, record and unpack print JSON. Exit 2: a usage error. Plain Node, no dependencies.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkFolder } from './check.ts'
import { DesignError, pack, record, unpack } from './pack.ts'

const USAGE = [
  'usage: node scripts/design.mjs check <folder> [--hub <hub>] [--json]',
  '       node scripts/design.mjs pack <folder> <out> [--blobs <map.json>] [--live <version>]',
  '       node scripts/design.mjs record <folder> --slug <slug> --version <version>',
  '       node scripts/design.mjs unpack <canvas files> <folder> [--version <version>] [--blobs <map.json>] [--theirs] [--prune]',
].join('\n')

type Parsed = { positional: string[]; values: Map<string, string>; switches: Set<string> }
const VALUED = new Set(['--hub', '--blobs', '--live', '--slug', '--version'])
const SWITCHES = new Set(['--json', '--theirs', '--prune'])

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

const print = (value: unknown): void => { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`) }

/** Run one command; the exit code. */
export function main(argv: readonly string[]): number {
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
    if (command === 'unpack') {
      allowed(2, ['--blobs', '--version', '--theirs', '--prune'])
      print(unpack(first ?? '', second ?? '', {
        blobs: args.values.get('--blobs') ?? null,
        version: args.values.get('--version') ?? null,
        theirs: args.switches.has('--theirs'),
        prune: args.switches.has('--prune'),
      }))
      return 0
    }
    throw new DesignError(command === '' ? 'no command' : `unknown command ${command}`, 2)
  } catch (error) {
    if (!(error instanceof DesignError)) throw error
    if (error.code === 3) {
      print({ refused: error.message, ...(error.details as Record<string, unknown>) })
      const next = command === 'pack' ? 'Pull first: read_file each canvas file, then unpack.' : 'Show the owner both sides, then run unpack again with --theirs to keep the canvas\'s.'
      process.stderr.write(`design ${command}: ${error.message}. ${next}\n`)
    } else process.stderr.write(`design${command === '' ? '' : ` ${command}`}: ${error.message}\n${error.code === 2 ? `${USAGE}\n` : ''}`)
    return error.code
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
