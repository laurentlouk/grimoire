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
//  node tools/sigma/sigma.mjs capture --hub <dir> --app <app root> --config <capture config>
//                                     [--platform ios|android|both] [--resume] [--again] [--only <regex>] [--out <dir>]
//      → every Storybook story of a React Native app captured on the pinned simulator and emulator:
//        Metro started on the app's own config plus Sigma's runtime, the app sent the project's
//        values, each story settled, its tree read, its clip recorded when it moves, all journalled
//        into a capture folder (`<out>/manifest.json`). Exit 0 when done, 1 when the run failed or
//        the app looked stuck, 2 on a bad call.
//
//  Spec: docs/specs/2026-12-04-sigma-design.md.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AssetImageError, assetKeyOf, isAssetCdnUri, parseAssetImageError } from './asset-cdn.ts'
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
import { alignmentReport } from './capture/align.ts'
import { createClipRecording } from './capture/clip.ts'
import { readGitInfo } from './capture/git.ts'
import { TreeTimeoutError, captureAll, levelOf } from './capture/loop.ts'
import { buildManifest, clipReport, repeatedImageRuns } from './capture/manifest.ts'
import { MAX_MOTION_SECONDS, parseMotion } from './capture/motion.ts'
import { loadQuarantine } from './capture/quarantine.ts'
import { SettleTimeoutError, imageHash, settle } from './capture/settle.ts'
import { createFsStore } from './capture/store.ts'
import { parseLeadingFreeze, transcodeClip } from './capture/transcode.ts'
import { compareCaptures, explanationFor, formatReport, readExplanations } from './compare.ts'
import { parseBuildConfig, parseCaptureConfig, readBuildConfig, readCaptureConfig } from './config.ts'
import { findSigmaDeps, loadTypeScript, sigmaCacheDir } from './deps.ts'
import { createHttpControl } from './drivers/rn/control.ts'
import { createAndroidDevice, createIosDevice } from './drivers/rn/devices.ts'
import { findBootedSimulator, findEmulatorForAvd } from './drivers/rn/discover.ts'
import { launchCommands } from './drivers/rn/launch.ts'
import { metroEnv, metroOverrideSource, writeMetroOverride } from './drivers/rn/metro.ts'
import { prepareAndroid, prepareIos } from './drivers/rn/prepare-device.ts'
import { createAndroidRecorder, createIosRecorder } from './drivers/rn/record.ts'
import { CAPTURE_USAGE, createLauncher, parseCaptureArgs, quarantineExclusion, runCapture } from './drivers/rn/run.ts'
import { spawnProcess } from './drivers/rn/spawn.ts'
import { createWsTreeSource, missingHookMessage } from './drivers/rn/tree-source.ts'
import { indexHtml, readCaptureManifest, readTreeOf, storyDataScript, writeCrops, writeSite } from './generator/site.ts'
import { buildStoryIndex } from './generator/story-index.ts'
import { flattenTree } from './inspect.ts'
import { cropRaster, decodePng, encodePng, readPngSize } from './png.ts'
import { loadToolchain, paletteOf, scalesOf } from './toolchain.ts'
import { hasVisibleContent, paintedNodes, storyArea } from './visible-content.ts'

// The command's parts, for the tests (which run this built file) and for a caller that builds in-process.
export {
  alignmentReport,
  areaCandidateOf,
  AssetImageError,
  assetKeyOf,
  buildAssetCatalog,
  buildCatalog,
  buildManifest,
  buildStoryIndex,
  buildTokenInventory,
  captureAll,
  clipReport,
  colorConstantsOf,
  colorId,
  compareCaptures,
  createAndroidDevice,
  createAndroidRecorder,
  createClipRecording,
  createFsStore,
  createHttpControl,
  createIosDevice,
  createIosRecorder,
  createLauncher,
  createWsTreeSource,
  cropFileName,
  cropOf,
  cropPixels,
  cropRaster,
  decodePng,
  encodePng,
  findBootedSimulator,
  findEmulatorForAvd,
  findSigmaDeps,
  flattenTree,
  fontFacesOf,
  formatReport,
  groupsOf,
  hasVisibleContent,
  imageHash,
  indexHtml,
  isAssetCdnUri,
  isRouteFile,
  launchCommands,
  levelOf,
  loadAssetBuilders,
  loadQuarantine,
  loadToolchain,
  loadTypeScript,
  MAX_MOTION_SECONDS,
  metroEnv,
  metroOverrideSource,
  missingHookMessage,
  openProject,
  ownerResolver,
  paintedNodes,
  paletteOf,
  parseAssetImageError,
  parseBuildConfig,
  parseCaptureArgs,
  parseCaptureConfig,
  parseLeadingFreeze,
  parseMotion,
  prepareAndroid,
  prepareIos,
  quarantineExclusion,
  readBuildConfig,
  readCaptureConfig,
  readCaptureManifest,
  readDeclaredTokens,
  readGitInfo,
  readPngSize,
  readTreeOf,
  repeatedImageRuns,
  routePathOf,
  runBuild,
  scalesOf,
  settle,
  SettleTimeoutError,
  sigmaCacheDir,
  spawnProcess,
  storyArea,
  storyDataScript,
  storyId,
  storyNameFromExport,
  tailwindColorsOf,
  textStylesOf,
  texturePathIn,
  textureSizeIn,
  tokensOf,
  transcodeClip,
  TreeTimeoutError,
  unionLiterals,
  writeCrops,
  writeMetroOverride,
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

/** Sigma's React Native runtime, beside this built file: what the generated Metro config resolves the app's hook to. */
const RUNTIME_DIR = fileURLToPath(new URL('./app', import.meta.url))

async function captureMain(args: string[]): Promise<number> {
  let parsed: ReturnType<typeof parseCaptureArgs>
  try {
    parsed = parseCaptureArgs(args)
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n${CAPTURE_USAGE}`)
    return 2
  }
  try {
    const config = readCaptureConfig(parsed.config, resolve(parsed.hub))
    return await runCapture({
      args: parsed,
      config,
      runtimeDir: RUNTIME_DIR,
      cacheDir: sigmaCacheDir(),
      log: (line) => process.stdout.write(`${line}\n`),
      warn: (line) => process.stderr.write(`${line}\n`),
    })
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'compare') return compareMain(rest)
  if (command === 'build') return buildMain(rest)
  if (command === 'capture') return captureMain(rest)
  process.stderr.write(
    `usage: sigma <command>\n\ncommands:\n  build     the board of a capture folder, from the project's code\n  capture   every story of a React Native app, captured on its devices\n  compare   two capture folders compared by content\n`,
  )
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
