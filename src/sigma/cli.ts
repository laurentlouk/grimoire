// ════════════════════════════════════════════════════════════════════════════
//  sigma — the project's design board, built from its code
// ════════════════════════════════════════════════════════════════════════════
//
//  node tools/sigma/sigma.mjs compare <reference> <capture> [--explained <file>] [--json]
//      → every difference between two capture folders, by content (stories, images, trees,
//        platforms, catalog). Exit 0 when every difference is explained (or there is none),
//        1 when one is not, 2 on a bad call. --json prints the list, each with its reason.
//
//  Spec: docs/specs/2026-12-04-sigma-design.md.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareCaptures, explanationFor, formatReport, readExplanations } from './compare.ts'

export { compareCaptures, formatReport }

const COMPARE_USAGE = 'usage: sigma compare <reference> <capture> [--explained <file>] [--json]\n'

function compareMain(args: string[]): number {
  const at = args.indexOf('--explained')
  const explainedFile = at >= 0 ? args[at + 1] : undefined
  if (at >= 0 && explainedFile === undefined) {
    process.stderr.write(COMPARE_USAGE)
    return 2
  }
  const json = args.includes('--json')
  const dirs = args.filter((arg, index) => arg !== '--json' && arg !== '--explained' && !(at >= 0 && index === at + 1))
  const [reference, capture] = dirs
  if (dirs.length !== 2 || reference === undefined || capture === undefined) {
    process.stderr.write(COMPARE_USAGE)
    return 2
  }
  try {
    const explanations = explainedFile === undefined ? [] : readExplanations(explainedFile)
    const differences = compareCaptures(resolve(reference), resolve(capture))
    const out = json
      ? `${JSON.stringify(differences.map((difference) => ({ ...difference, explained: explanationFor(difference, explanations) })), null, 2)}\n`
      : formatReport(differences, explanations)
    process.stdout.write(out)
    return differences.some((difference) => explanationFor(difference, explanations) === null) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma compare: ${error instanceof Error ? error.message : String(error)}\n`)
    return 2
  }
}

function main(argv: string[]): number {
  const [command, ...rest] = argv
  if (command === 'compare') return compareMain(rest)
  process.stderr.write(`usage: sigma <command>\n\ncommands:\n  compare   two capture folders compared by content\n`)
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
