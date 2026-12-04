// ════════════════════════════════════════════════════════════════════════════
//  sigma — the project's design board, built from its code
// ════════════════════════════════════════════════════════════════════════════
//
//  node tools/sigma/sigma.mjs compare <reference> <capture> [--explained <file>] [--json]
//      → every difference between two capture folders, by content (stories, images, trees,
//        platforms, catalog). Exit 0 when every difference is explained (or there is none),
//        1 when one is not, 2 on a bad call. --json prints the list, each with its reason.
//
//  node tools/sigma/sigma.mjs build <capture> --app <app root> --config <build config>
//      → the board of a capture folder: <capture>/site/ (open index.html from disk), the catalog
//        at <capture>/site/data/catalog.json. The config lays the project out (config.ts). Exit 0
//        when built, 1 when the build failed, 2 on a bad call.
//
//  Spec: docs/specs/2026-12-04-sigma-design.md.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetKeyOf, isAssetCdnUri } from './asset-cdn.ts'
import { runBuild } from './build.ts'
import { loadAssetBuilders, unionLiterals } from './catalog/asset-builders.ts'
import { buildAssetCatalog } from './catalog/assets.ts'
import { buildCatalog } from './catalog/build-catalog.ts'
import { cropFileName, cropOf, cropPixels } from './catalog/crop.ts'
import { colorConstantsOf, fontFacesOf, readDeclaredTokens, tailwindColorsOf, textStylesOf } from './catalog/declared-tokens.ts'
import { openProject } from './catalog/project.ts'
import { areaCandidateOf, groupsOf, isRouteFile, routePathOf } from './catalog/routes.ts'
import { storyId, storyNameFromExport } from './catalog/story-id.ts'
import { texturePathIn, textureSizeIn } from './catalog/texture-size.ts'
import { buildTokenInventory, colorId, ownerResolver } from './catalog/token-inventory.ts'
import { tokensOf } from './catalog/tokens.ts'
import { compareCaptures, explanationFor, formatReport, readExplanations } from './compare.ts'
import { parseBuildConfig, readBuildConfig } from './config.ts'
import { findSigmaDeps, loadTypeScript, sigmaCacheDir } from './deps.ts'
import { indexHtml, readCaptureManifest, readTreeOf, storyDataScript, writeCrops, writeSite } from './generator/site.ts'
import { buildStoryIndex } from './generator/story-index.ts'
import { flattenTree } from './inspect.ts'
import { cropRaster, decodePng, encodePng, readPngSize } from './png.ts'
import { loadToolchain, paletteOf, scalesOf } from './toolchain.ts'
import { hasVisibleContent, paintedNodes, storyArea } from './visible-content.ts'

// The command's parts, for the tests (which run this built file) and for a caller that builds in-process.
export {
  areaCandidateOf,
  assetKeyOf,
  buildAssetCatalog,
  buildCatalog,
  buildStoryIndex,
  buildTokenInventory,
  colorConstantsOf,
  colorId,
  compareCaptures,
  cropFileName,
  cropOf,
  cropPixels,
  cropRaster,
  decodePng,
  encodePng,
  findSigmaDeps,
  flattenTree,
  fontFacesOf,
  formatReport,
  groupsOf,
  hasVisibleContent,
  indexHtml,
  isAssetCdnUri,
  isRouteFile,
  loadAssetBuilders,
  loadToolchain,
  loadTypeScript,
  openProject,
  ownerResolver,
  paintedNodes,
  paletteOf,
  parseBuildConfig,
  readBuildConfig,
  readCaptureManifest,
  readDeclaredTokens,
  readPngSize,
  readTreeOf,
  routePathOf,
  runBuild,
  scalesOf,
  sigmaCacheDir,
  storyArea,
  storyDataScript,
  storyId,
  storyNameFromExport,
  tailwindColorsOf,
  textStylesOf,
  texturePathIn,
  textureSizeIn,
  tokensOf,
  unionLiterals,
  writeCrops,
  writeSite,
}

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

const BUILD_USAGE = 'usage: sigma build <capture> --app <app root> --config <build config>\n'

async function buildMain(args: string[]): Promise<number> {
  const valueOf = (flag: string): string | undefined => {
    const at = args.indexOf(flag)
    return at >= 0 ? args[at + 1] : undefined
  }
  const app = valueOf('--app')
  const configFile = valueOf('--config')
  const dirs = args.filter((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--app' && args[index - 1] !== '--config')
  const [capture] = dirs
  if (dirs.length !== 1 || capture === undefined || app === undefined || configFile === undefined || app.startsWith('--') || configFile.startsWith('--')) {
    process.stderr.write(BUILD_USAGE)
    return 2
  }
  try {
    const config = readBuildConfig(configFile)
    const result = await runBuild({ captureDir: capture, appRoot: app, config, log: (line) => process.stderr.write(`sigma build: ${line}\n`) })
    const { crops } = result
    process.stdout.write(`crops: ${crops.written} written, ${crops.existing} already there, ${(crops.bytes / 1e6).toFixed(1)} MB\n${result.index}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`sigma build: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'compare') return compareMain(rest)
  if (command === 'build') return buildMain(rest)
  process.stderr.write(`usage: sigma <command>\n\ncommands:\n  build     the board of a capture folder, from the project's code\n  compare   two capture folders compared by content\n`)
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
