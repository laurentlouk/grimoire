// ════════════════════════════════════════════════════════════════════════════
//  sigma — the project's design board, built from its code
// ════════════════════════════════════════════════════════════════════════════
//
//  node tools/sigma/sigma.mjs compare <reference> <capture> [--explained <file>] [--json]
//      → every difference between two capture folders, by content (stories, images, trees,
//        platforms, catalog). Exit 0 when every difference is explained (or there is none),
//        1 when one is not, 2 on a bad call. --json prints the list, each with its reason.
//
//  node tools/sigma/sigma.mjs build <capture> --app <app root> --config <build config> [--name <app name>]
//      → the board of a capture folder: <capture>/site/ (open index.html from disk: the design
//        system, the assets, each state's inspect view), the catalog at
//        <capture>/site/data/catalog.json. The config lays the project out (config.ts); the name
//        (default: the config's folder) starts every element reference (refs.ts). Exit 0 when
//        built, 1 when the build failed, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs build --hub <dir>
//      → every captured app of the hub's sigma block built as above, then the board of them all,
//        <out>/index.html (one tab per app) and <out>/board.json (components keyed by app and file).
//
//  node tools/sigma/sigma.mjs capture --hub <dir> --app <app root> --config <capture config>
//                                     (--only <regex> | --full) [--platform ios|android|both] [--resume] [--again] [--out <dir>]
//      → the Storybook stories of a React Native app that `--only` matches captured on the pinned
//        simulator and emulator; every story with `--full`, which only a person asks for (full.ts):
//        with neither, it stops, saying how many stories, about how long, and the command. Metro started on the app's own config plus Sigma's runtime, the app sent the project's
//        values, each story settled, its tree read, its clip recorded when it moves, all journalled
//        into a capture folder (`<out>/manifest.json`). Exit 0 when done, 1 when it stopped for want
//        of --full, the run failed or the app looked stuck, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs assets --hub <dir> --config <capture config>
//      → the asset bucket the capture config names, listed read-only with the user's own `aws` CLI
//        into the snapshot `sigma build` reads. Exit 0 when written, 1 when the listing failed, 2 on
//        a bad call.
//
//  node tools/sigma/sigma.mjs align <capture> <ios|android> <story id regex>
//      → how far each measured box is from where its background colour shows in the screenshot.
//
//  node tools/sigma/sigma.mjs discover --hub <dir> [--json] [--no-devices]
//      → every app of the hub (the repos its grimoire.config.json lists, and the hub itself when it
//        is one): its kind, Storybook and Sigma's hook, routes, components, tokens, data sources and
//        creative-development candidates, plus the simulators and AVDs a capture can pin (listed,
//        never booted; --no-devices skips them). Writes nothing. Exit 0, 1 when the hub cannot be
//        read, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs setup --hub <dir> [--app <name>] [--yes] [--answers <json|file>] [--json] [--no-devices]
//      → the discovery turned into the hub's files: the `sigma` block of grimoire.config.json
//        (through scripts/config-merge.mjs, only ever growing) and each app's sigma/<name>/build.json
//        and, for a React Native app with Storybook, capture.json. Without --answers or --yes it
//        prints its questions and writes nothing. It never writes over a file (an existing one is
//        compared with the draft), never edits an app (a missing Sigma hook is shown with the lines
//        to add), and re-run it is the update. Exit 0, 1 when it failed, 2 on a bad call or answers.
//
//  node tools/sigma/sigma.mjs record --hub <dir> --app <name> --source <id> --scenario <name> [--from <url>] [--accept-findings]
//      → one scenario of one data source recorded through a proxy, from a local or dev backend only,
//        and only when the hub's sigma block records the owner's consent; personal data is scanned
//        for (after the source's redact rules) and blocks the write until accepted. Exit 0 when
//        written, 1 when nothing was, 2 on a bad call or a refusal.
//
//  node tools/sigma/sigma.mjs recapture --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--full] [--dry-run]
//      → per app of the sigma block: the files changed since the ref (default HEAD: uncommitted),
//        the states their imports reach, captured again alone (`capture --only`), each before and
//        after recorded in <capture>/recaptures/latest.json, and the boards rebuilt. A changed
//        file that reaches no state yet may still change what renders (package.json, a config):
//        it is warned about on stderr, and the states not captured again keep their old capture.
//        A change that reaches every story stops it, unless a person asked for them all: `--full`.
//        Exit 0, 1 when a capture or the run failed, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]
//      → after setup, per app on main with a clean tree (a web app needs Chromium): one full capture
//        under the gate's lock, which only a person asks for (`--full`), then the app's Design System and screens canvas written as Claude Design files
//        in <design>/<app>/ (system/, screens/, sigma.json; the sigma block's `design`, default
//        sigma/design), whole or not at all, and the size report: the files and bytes written against
//        the pictures no longer kept, which are deleted. Each frame (a screen's artboard, a
//        component story's preview) is written "to draw", unless a model drew it from the same
//        tree, with a brief for the model pass in <capture>/draw/<state>/; the screenshots the
//        briefs name are kept until --cleanup. --dry-run prints the plan and writes nothing. Exit 0
//        when written, 1 when an app was skipped or the run failed, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs init --hub <dir> [--app <name>] --cleanup [--force]
//      → after the model pass: the screenshots kept for it (draw/pictures.json), the briefs and the
//        overlays deleted. While a frame is still to draw it deletes nothing and names the frames,
//        exit 1, unless --force. Exit 0, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs init --hub <dir> [--app <name>] --status [--json]
//      → where each app stands in init's chain (capture and write, update, draw, twins, views,
//        publish, clean), from the files alone, and its next step: init, update, draw, twins, views,
//        publish, cleanup or done.
//        Writes nothing. Exit 0, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs update --hub <dir> [--app <name>] [--accept <file>[,<file>…]] [--resume] [--dry-run] [--lock-wait <seconds>]
//      → after init, on main with a clean tree: each canvas brought to the app's code, atomically.
//        The states the code changed since what the canvas stands for are captured alone, and each
//        drawing whose colour, text, image or place changed is corrected in place and checked against
//        its screenshot; only a drawing no correction fits is left to the model pass. Every other file
//        stays as it was, to the byte. It never captures an app whole: a changed file that no state is
//        tied to stops it, named, until --accept says it changes no drawing; so does a change every
//        story shows. --dry-run prints the
//        states and writes nothing. Exit 0, 1 when an app was skipped, stopped or failed, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs to-draw --hub <dir> [--app <name> [--file <artboard>]] [--by-file] [--json]
//      → each state whose frame is still to draw, screens and components, with its artboard and
//        its brief. A screen story that is also a component's story is listed once, in the
//        component's preview; once a model drew it there, its screen is listed as a copy
//        (`copyOf`), for `sigma twins`. `--file` lists one file's, by its path in the app's
//        design folder. `--by-file` counts, per app and file, the frames a model draws there,
//        then the copies and the frames with no brief: what the draw workflow takes.
//        Exit 0, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs publish --hub <dir> [--app <name>] [--json]
//      → per app, its Design System and its screens canvas: the document recorded in
//        published.json, and the files to send to it (changed since), in calls of at most 255
//        paths and 15 MiB, the index last, the screens' index staged naming the published system.
//        Exit 0, 1 when an app was skipped or a document refused, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs publish --hub <dir> --app <name> --record --doc system|screens --slug <slug> --url <url> --version <id> [--plan <file>]
//      → the document's publish recorded in published.json: with the plan the session sent, the
//        hash of each file it listed. Exit 0, 1 when it fails, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs twins --hub <dir> [--app <name>] [--json]
//      → each screen story's drawing copied from its component's preview into its screen's frame
//        still to draw, its links rewritten. Exit 0, 1 when an app was skipped, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs compare-artboard --hub <dir> --app <name> --state <id> [--insets <top>,<bottom>] [--json]
//      → the state's frame drawn offline in Chromium at the device's scale, against its screenshot
//        (a component's cut to its story's box), the status bar and home indicator left out: the
//        share of differing pixels against the target, every text of the tree looked for in place,
//        the regions in points, and an overlay in the brief's folder. Exit 0 when it passes (drawn,
//        under the target, every text in place, no region past the limit), 1 when it fails or
//        cannot compare, 2 on a bad call.
//
//  node tools/sigma/sigma.mjs states --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>]
//      → recapture's selection alone, as JSON: per app, the changed files, the states they reach, the
//        files that reach none, and (`mayRender`) those of them that may still change what renders.
//
//  Spec: docs/specs/2026-12-04-sigma-design.md.

import { execFile, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AssetImageError, assetKeyOf, isAssetCdnUri, parseAssetImageError } from './asset-cdn.ts'
import { runBuild, runHubBuild } from './build.ts'
import { loadAssetBuilders, unionLiterals } from './catalog/asset-builders.ts'
import { buildAssetCatalog } from './catalog/assets.ts'
import { buildCatalog } from './catalog/build-catalog.ts'
import { colorConstantsOf, fontFacesOf, readDeclaredTokens, tailwindColorsOf, textStylesOf } from './catalog/declared-tokens.ts'
import { openProject } from './catalog/project.ts'
import { areaCandidateOf, groupsOf, isRouteFile, routePathOf } from './catalog/routes.ts'
import { storyId, storyNameFromExport } from './catalog/story-id.ts'
import { bundledImagesIn, resetCodeLoadedImages, texturePathIn, textureSizeIn } from './catalog/texture-size.ts'
import { buildTokenInventory, colorId, ownerResolver } from './catalog/token-inventory.ts'
import { tokensOf } from './catalog/tokens.ts'
import { buildWebCatalog } from './catalog/web-catalog.ts'
import { evaluateCssLength, fluidTokens, loadWebToolchain, parseThemeTokens } from './catalog/web-theme.ts'
import { alignmentLines, alignmentReport } from './capture/align.ts'
import { createAwsBucket, listAssetSnapshot } from './capture/asset-snapshot.ts'
import { createClipRecording } from './capture/clip.ts'
import { readGitInfo } from './capture/git.ts'
import { StateFailedError, TreeTimeoutError, captureAll, levelOf, resumePlan } from './capture/loop.ts'
import { buildManifest, clipReport, failedStates, repeatedImageRuns } from './capture/manifest.ts'
import { MAX_MOTION_SECONDS, parseMotion } from './capture/motion.ts'
import { loadQuarantine } from './capture/quarantine.ts'
import { SettleTimeoutError, imageHash, settle } from './capture/settle.ts'
import { createFsStore } from './capture/store.ts'
import { parseLeadingFreeze, transcodeClip } from './capture/transcode.ts'
import { compareCaptures, explanationFor, formatReport, readExplanations } from './compare.ts'
import { isWebCaptureConfig, parseBuildConfig, parseCaptureConfig, parseWebCaptureConfig, readBuildConfig, readCaptureConfig, readWebCaptureConfig, type SigmaCaptureConfig } from './config.ts'
import { browserConsentText, findSigmaDeps, installChromium, installedChromium, loadPlaywright, loadTypeScript, sigmaBrowsersDir, sigmaCacheDir } from './deps.ts'
import { createHttpControl } from './drivers/rn/control.ts'
import { createAndroidDevice, createIosDevice } from './drivers/rn/devices.ts'
import { findBootedSimulator, findEmulatorForAvd } from './drivers/rn/discover.ts'
import { deepLinkCommand, launchCommands, reverseCommands } from './drivers/rn/launch.ts'
import { freePort, metroEnv, metroOverrideHonoured, metroOverrideSource, runModuleSource, startMetro, writeMetroOverride } from './drivers/rn/metro.ts'
import { prepareAndroid, prepareIos } from './drivers/rn/prepare-device.ts'
import { createAndroidRecorder, createIosRecorder } from './drivers/rn/record.ts'
import { CAPTURE_USAGE, capturedOn, commandRunner, createLauncher, parseCaptureArgs, quarantineExclusion, removeLeftScratch, runCapture, scratchFile } from './drivers/rn/run.ts'
import { createInterrupt } from './drivers/rn/interrupt.ts'
import { startRouteChannel } from './drivers/rn/route-channel.ts'
import { createRouteSession } from './drivers/rn/route-session.ts'
import { runRouteCapture } from './drivers/rn/route-run.ts'
import { defaultExportName, planRouteStates, routeStateId } from './drivers/rn/route-states.ts'
import { spawnProcess } from './drivers/rn/spawn.ts'
import { WEB_CSS_PROPERTIES, webCollectorScript } from './drivers/web/collector.ts'
import { parseCssGradients, webTreeNode } from './drivers/web/tree.ts'
import { planWebStates } from './drivers/web/states.ts'
import { hasLivingMember, processRows, processTable, startDevServer } from './drivers/web/server.ts'
import { parseWebCaptureArgs, runWebCapture, WEB_CAPTURE_USAGE } from './drivers/web/run.ts'
import { parseCssColor } from './css-color.ts'
import { createWsTreeSource, missingHookMessage } from './drivers/rn/tree-source.ts'
import { litDisplayOf, treesInView, viewCaptureOf, viewTargetOf } from './drivers/rn/view.ts'
import { boardHtml, boardIndex, writeBoard } from './generator/board.ts'
import { indexHtml, readCaptureManifest, readTreeOf, storyDataScript, writeSite } from './generator/site.ts'
import { buildStoryIndex } from './generator/story-index.ts'
import { aboutTime, captureStop, everyState, fullSize, reachesEveryStory, sigmaCommand } from './full.ts'
import { flattenTree } from './inspect.ts'
import { componentNamesOf, devicesOf, discoverApp, discoverHub, discoverPages, formatDiscovery, listDeviceInventory, parseAvds, parseSimctlDevices, readHubConfig, withPaths } from './setup/discover.ts'
import { designIgnoredBy, draftBuildConfig, draftCaptureConfig, draftWebCaptureConfig, formatSetupReport, hookLinesOf, jsonDifferences, laterItems, resolveAnswers, runSetup, SetupAnswerError, setupQuestions } from './setup/setup.ts'
import type { SetupAnswers } from './setup/types.ts'
import { cropRaster, decodePng, encodePng, readPngSize } from './png.ts'
import { elementPaths, formatRef, parseRef, resolveElementPath } from './refs.ts'
import { findDeclarations } from './sources.ts'
import { buildImportGraph, dependentsOf, namesEachId, narrowToPlatform, onlyPattern, previewSelection, recaptureSelection, renderingUnreached } from './reach.ts'
import { PLATFORMS, type Platform, type RunTiming } from './types.ts'
import { hubApp, readHub } from './hub.ts'
import { formatInitCleanup, formatInitReport, framesToDraw, runInit, runInitCleanup } from './canvas/init.ts'
import { ARTBOARD_REGION_LIMIT, ARTBOARD_ROUNDS, ARTBOARD_TARGET, checkDrawing, checkedTreeOf, checkTexts, compareArtboard, diffArtboard, expectedTextsOf, formatArtboardCompare, artboardDrawer, parseInsets, playwrightRender, type ArtboardDrawer, type ArtboardRender } from './canvas/artboard-compare.ts'
import { EXCERPT_LINES, REDACTED_LINE, excerptOf, readBrief } from './canvas/brief.ts'
import { safeAreaInsetsOf } from './canvas/insets.ts'
import { TO_DRAW_MARK, frameOf, frameToDraw, isFramePath, toDrawFrame } from './canvas/frames.ts'
import { formatTwins, runTwins, twinsOf } from './canvas/twins.ts'
import { formatToDrawByFile, toDrawByFile, toDrawOf, toDrawOfFile } from './canvas/to-draw.ts'
import { formatInitStatus, initStatusOf } from './canvas/status.ts'
import { PUBLISH_DOCS, formatPublishPlan, planPublish, publishBatches, readPublished, recordPublish, withPublished, type PublishDoc, type PublishPlanApp } from './canvas/publish.ts'
import { namespaceOf, treeHashOf, writeCanvas } from './canvas/writer.ts'
import { codeImprovements, renderedLookOf, styledBoxOf } from './canvas/improve.ts'
import { CANVAS_LIMITS } from './canvas/types.ts'
import { capturesWeb, changedFiles, runRecapture } from './recapture.ts'
import { loadToolchain, paletteOf, scalesOf } from './toolchain.ts'
import { hasVisibleContent, paintedNodes, storyArea } from './visible-content.ts'
import { loadAnswerSet, readAnswersFile, storedRequestKey } from './data/answers.ts'
import { selectScenario, startFixtureServer, takeMisses } from './data/fixture-server.ts'
import { canonicalJson, requestKey } from './data/keys.ts'
import { appDataForCapture, dataSourceId, isDataSource, noSeamAdvice, parseDataBlock, readAppData, redirectSeamOf } from './data/data-config.ts'
import { redactAnswers, scanForPersonalData } from './data/pii.ts'
import { recordedFrom, recordingRefusal, startRecordingProxy } from './data/record.ts'
import { runRecordCommand } from './data/record-command.ts'
import { gateLockDir, lockHolderText, takeGateLock } from './gate/lock.ts'
import { atRisk, choiceText, stepsOf, treeChanges } from './gate/steps.ts'
import { clearFolderLock, folderLockOf, procStatStart, procStatState, processAlive, processStartOf, takeFolderLock } from './gate/run-lock.ts'
import { checkSelected, runGate, type GateReport } from './gate/gate.ts'
import { publishBoard, urlSlug, type Exec, type ExecResult } from './gate/publish.ts'
import { changesSince, excludeLocally, mergeBase, repoState, textAt } from './gate/repo.ts'
import { selectAgainstBaseline } from './gate/against.ts'
import { declaredStates } from './declared.ts'
import type { GhRunner } from './gate/others.ts'
import { baselineDirOf, readBaseline, readNotChecked, recordBaseline, restoreBaseline, runBaseline } from './gate/baseline.ts'
import { runBaselineRefresh, type RefreshReport } from './gate/refresh.ts'
import { clearOtherPictures, featureOf, useFeaturePictures } from './capture/pictures.ts'
import { runCanvasPr, type CanvasPrReport } from './canvas/pr.ts'
import type { HubCommit } from './canvas/commit.ts'
import { capturedAt, viewStateOf } from './views.ts'
import { captureView, formatViews, viewsOf, viewWorkOf, writeViews } from './canvas/views.ts'
import { redrawnParts, rewriteCanvas, rewriteLine } from './canvas/rewrite.ts'
import { correctedFrames } from './canvas/atomic.ts'
import { healTokens, patchFrame, tokensOfCss } from './canvas/patch.ts'
import { marksFirstRead, sameTreeHash } from './canvas/tree-hash.ts'
import { decodeKeptTree, encodeKeptTree, keptCapture, keptIndexIn, keptTreeFile } from './canvas/trees.ts'
import { formatUpdate, onlyVersionChanged, runUpdate } from './canvas/update.ts'
import { showingFiles } from './reach-names.ts'
import { heldOnView, viewBasesOf, writeViewBases } from './canvas/view-folder.ts'
import { GH_PR_LIST, listOpenPrs, othersFor, reachOfFiles, sharedWarning, sharedWithOthers } from './gate/others.ts'
import { STAMP_FILE, formatStamp, globPattern, matchesGlobs, parseStamp, uiGlobsOf } from './gate/stamp.ts'

// The command's parts, for the tests (which run this built file) and for a caller that builds in-process.
export {
  alignmentLines,
  alignmentReport,
  areaCandidateOf,
  boardHtml,
  boardIndex,
  AssetImageError,
  assetKeyOf,
  buildAssetCatalog,
  buildCatalog,
  buildImportGraph,
  buildManifest,
  buildStoryIndex,
  buildTokenInventory,
  changedFiles,
  buildWebCatalog,
  captureAll,
  capturesWeb,
  clipReport,
  colorConstantsOf,
  colorId,
  commandRunner,
  componentNamesOf,
  compareCaptures,
  createAndroidDevice,
  createAndroidRecorder,
  createAwsBucket,
  createClipRecording,
  createFsStore,
  createHttpControl,
  createIosDevice,
  createIosRecorder,
  createLauncher,
  createInterrupt,
  createRouteSession,
  createWsTreeSource,
  cropRaster,
  defaultExportName,
  decodePng,
  deepLinkCommand,
  dependentsOf,
  devicesOf,
  discoverApp,
  discoverHub,
  discoverPages,
  withPaths,
  draftBuildConfig,
  draftCaptureConfig,
  draftWebCaptureConfig,
  elementPaths,
  encodePng,
  evaluateCssLength,
  failedStates,
  findBootedSimulator,
  findDeclarations,
  findEmulatorForAvd,
  findSigmaDeps,
  flattenTree,
  fluidTokens,
  fontFacesOf,
  formatDiscovery,
  formatRef,
  formatReport,
  formatSetupReport,
  freePort,
  groupsOf,
  hasLivingMember,
  hasVisibleContent,
  hookLinesOf,
  hubApp,
  imageHash,
  indexHtml,
  isAssetCdnUri,
  installedChromium,
  isWebCaptureConfig,
  isRouteFile,
  jsonDifferences,
  laterItems,
  launchCommands,
  levelOf,
  listAssetSnapshot,
  listDeviceInventory,
  loadAssetBuilders,
  loadPlaywright,
  loadQuarantine,
  loadToolchain,
  loadWebToolchain,
  loadTypeScript,
  MAX_MOTION_SECONDS,
  metroEnv,
  metroOverrideHonoured,
  metroOverrideSource,
  missingHookMessage,
  narrowToPlatform,
  capturedOn,
  openProject,
  onlyPattern,
  ownerResolver,
  paintedNodes,
  paletteOf,
  parseAssetImageError,
  parseAvds,
  parseCssColor,
  parseCssGradients,
  parseBuildConfig,
  parseCaptureArgs,
  parseCaptureConfig,
  parseLeadingFreeze,
  parseMotion,
  parseRef,
  parseSimctlDevices,
  parseThemeTokens,
  parseWebCaptureArgs,
  parseWebCaptureConfig,
  planRouteStates,
  planWebStates,
  previewSelection,
  processRows,
  processTable,
  prepareAndroid,
  prepareIos,
  quarantineExclusion,
  readBuildConfig,
  readCaptureConfig,
  readCaptureManifest,
  readDeclaredTokens,
  readGitInfo,
  readHub,
  readHubConfig,
  readPngSize,
  readTreeOf,
  readWebCaptureConfig,
  recaptureSelection,
  removeLeftScratch,
  renderingUnreached,
  repeatedImageRuns,
  resumePlan,
  resolveAnswers,
  resolveElementPath,
  reverseCommands,
  routePathOf,
  routeStateId,
  runModuleSource,
  runBuild,
  runHubBuild,
  runRecapture,
  runSetup,
  runWebCapture,
  scalesOf,
  scratchFile,
  settle,
  SettleTimeoutError,
  SetupAnswerError,
  setupQuestions,
  sigmaBrowsersDir,
  sigmaCacheDir,
  spawnProcess,
  startDevServer,
  startMetro,
  startRouteChannel,
  StateFailedError,
  storyArea,
  storyDataScript,
  storyId,
  storyNameFromExport,
  tailwindColorsOf,
  textStylesOf,
  bundledImagesIn,
  resetCodeLoadedImages,
  texturePathIn,
  textureSizeIn,
  tokensOf,
  transcodeClip,
  TreeTimeoutError,
  unionLiterals,
  WEB_CSS_PROPERTIES,
  webCollectorScript,
  webTreeNode,
  writeBoard,
  writeMetroOverride,
  writeSite,
}

// Replayed data (spec D7): the fixture server, recording, the personal-data scan, the data config.
export {
  appDataForCapture,
  canonicalJson,
  dataSourceId,
  isDataSource,
  loadAnswerSet,
  noSeamAdvice,
  parseDataBlock,
  readAnswersFile,
  readAppData,
  recordedFrom,
  recordingRefusal,
  redactAnswers,
  redirectSeamOf,
  requestKey,
  scanForPersonalData,
  selectScenario,
  startFixtureServer,
  startRecordingProxy,
  storedRequestKey,
  takeMisses,
}

// The gate (spec D12): the machine lock, the stamp, the baseline, other open PRs, the publish.
export { changesSince, checkSelected, declaredStates, excludeLocally, mergeBase, publishBoard, repoState, runGate, selectAgainstBaseline, textAt, urlSlug }
// What changed first, then what the AI picks (spec 2026-12-17-sigma-own-first).
export { atRisk, choiceText, readNotChecked, stepsOf, treeChanges }
export { baselineDirOf, readBaseline, recordBaseline, restoreBaseline, runBaseline, runBaselineRefresh }
export { GH_PR_LIST, listOpenPrs, othersFor, reachOfFiles, sharedWarning, sharedWithOthers }
// Sigma writes the canvas (spec 2026-12-10): the app's Design System and screens as Claude Design files.
export { CANVAS_LIMITS, designIgnoredBy, formatInitReport, namespaceOf, runInit, treeHashOf, writeCanvas }
// The code-improvement report (spec D9): what the Design System flags.
export { codeImprovements, renderedLookOf, styledBoxOf }
// A model draws every frame (issue #283): its brief, the frames still to draw, the compare.
export { ARTBOARD_REGION_LIMIT, ARTBOARD_ROUNDS, ARTBOARD_TARGET, EXCERPT_LINES, REDACTED_LINE, checkDrawing, checkedTreeOf, checkTexts, compareArtboard, diffArtboard, excerptOf, expectedTextsOf, formatArtboardCompare, formatInitCleanup, frameOf, frameToDraw, framesToDraw, TO_DRAW_MARK, toDrawFrame, parseInsets, playwrightRender, readBrief, runInitCleanup, safeAreaInsetsOf, toDrawOf }
export { formatTwins, runTwins, twinsOf }
export { formatInitStatus, initStatusOf }
export { formatPublishPlan, planPublish, publishBatches, readPublished, recordPublish, withPublished }
export { clearOtherPictures, featureOf, runCanvasPr, useFeaturePictures }
// The device views (spec 2026-12-12): each screen also captured and drawn at the sizes the project names.
export { capturedAt, captureView, formatViews, heldOnView, litDisplayOf, rewriteCanvas, treesInView, viewBasesOf, viewCaptureOf, viewsOf, viewStateOf, viewTargetOf, viewWorkOf, writeViewBases, writeViews }
// An update is atomic (spec 2026-12-12-sigma-atomic-update): the trees kept, a drawing corrected, a change reached by name.
export { artboardDrawer, correctedFrames, decodeKeptTree, encodeKeptTree, formatUpdate, healTokens, keptCapture, keptIndexIn, keptTreeFile, marksFirstRead, onlyVersionChanged, patchFrame, runUpdate, sameTreeHash, showingFiles, tokensOfCss }
// A full capture, only when a person asks for it (owner, 2026-12-17).
export { aboutTime, captureStop, everyState, fullSize, namesEachId, reachesEveryStory, sigmaCommand }
export { STAMP_FILE, formatStamp, gateLockDir, globPattern, lockHolderText, matchesGlobs, parseStamp, processAlive, processStartOf, takeGateLock, uiGlobsOf }
export { clearFolderLock, folderLockOf, procStatStart, procStatState, takeFolderLock }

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

const BUILD_USAGE = 'usage: sigma build <capture> --app <app root> --config <build config> [--name <app name>]\n       sigma build --hub <dir>\n'

async function buildMain(args: string[]): Promise<number> {
  const valueOf = (flag: string): string | undefined => {
    const at = args.indexOf(flag)
    return at >= 0 ? args[at + 1] : undefined
  }
  const log = (line: string): void => {
    process.stderr.write(`sigma build: ${line}\n`)
  }
  const hub = valueOf('--hub')
  if (args.includes('--hub')) {
    if (args.length !== 2 || hub === undefined || hub.startsWith('--')) {
      process.stderr.write(BUILD_USAGE)
      return 2
    }
    try {
      // At each build, the other open PRs of each app's repo badge what they reach (spec D12).
      const result = await runHubBuild({ hub, log, others: { gh: realGh, now: () => new Date() } })
      for (const app of result.apps) process.stdout.write('missing' in app ? `${app.name}: not captured yet (no ${app.missing})\n` : `${app.name}: ${app.index}\n`)
      process.stdout.write(`${result.board}\n`)
      return 0
    } catch (error) {
      process.stderr.write(`sigma build: ${error instanceof Error ? error.message : String(error)}\n`)
      return 1
    }
  }
  const app = valueOf('--app')
  const configFile = valueOf('--config')
  const name = valueOf('--name')
  const takesValue = new Set(['--app', '--config', '--name'])
  const dirs = args.filter((arg, index) => !arg.startsWith('--') && !takesValue.has(args[index - 1] ?? ''))
  const [capture] = dirs
  if (dirs.length !== 1 || capture === undefined || app === undefined || configFile === undefined || app.startsWith('--') || configFile.startsWith('--') || (args.includes('--name') && (name === undefined || name.startsWith('--')))) {
    process.stderr.write(BUILD_USAGE)
    return 2
  }
  try {
    const config = readBuildConfig(configFile)
    // An app's name defaults to its build config's folder, as setup lays the hub out (sigma/<name>/build.json).
    const result = await runBuild({ captureDir: capture, appRoot: app, config, name: name ?? basename(dirname(resolve(configFile))), log })
    process.stdout.write(`${result.index}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`sigma build: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

/** Sigma's React Native runtime, beside this built file: what the generated Metro config resolves the app's hook to. */
const RUNTIME_DIR = fileURLToPath(new URL('./app', import.meta.url))

/** `sigma capture` stopped before it started (full.ts): why, on stderr. */
const refusedCapture = (stop: string): number => {
  process.stderr.write(`sigma capture: ${stop}\n`)
  return 1
}

/** `sigma capture` on a web capture config (it says `"platform": "web"`): every page of the app in Chromium. */
async function webCaptureMain(args: string[], configFile: string, hub: string): Promise<number> {
  let parsed: ReturnType<typeof parseWebCaptureArgs>
  try {
    parsed = parseWebCaptureArgs(args)
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n${WEB_CAPTURE_USAGE}`)
    return 2
  }
  try {
    const stop = await captureStop({ hub: resolve(hub), config: configFile, args, only: parsed.only, full: parsed.full, scope: {} })
    if (stop !== null) return refusedCapture(stop)
    const config = readWebCaptureConfig(configFile, resolve(hub))
    // The owner's data decisions: the hub's sigma block entry whose capture config this is.
    const found = appDataForCapture(resolve(hub), configFile)
    const data = found === null ? null : { hub: resolve(hub), entries: found.data }
    return await runWebCapture({ args: parsed, config, data, log: (line) => process.stdout.write(`${line}\n`), warn: (line) => process.stderr.write(`${line}\n`) })
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

/** The JSON at `file`, or undefined when it cannot be read: the readers name the problem. */
const peekJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

async function captureMain(args: string[]): Promise<number> {
  const configAt = args.indexOf('--config')
  const hubAt = args.indexOf('--hub')
  const configFile = configAt >= 0 ? args[configAt + 1] : undefined
  const hub = hubAt >= 0 ? args[hubAt + 1] : undefined
  if (configFile !== undefined && hub !== undefined && isWebCaptureConfig(peekJson(configFile))) return webCaptureMain(args, configFile, hub)
  let parsed: ReturnType<typeof parseCaptureArgs>
  try {
    parsed = parseCaptureArgs(args)
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n${CAPTURE_USAGE}`)
    return 2
  }
  try {
    // A full capture is refused first, whatever else is wrong; a config that cannot be read is said after.
    let readable: SigmaCaptureConfig | null = null
    try {
      readable = readCaptureConfig(parsed.config, resolve(parsed.hub))
    } catch {
      readable = null
    }
    // The platforms the config pins a device for: an app pinned to one is captured on that one alone. A device view brings its own.
    const platforms = readable === null || parsed.view !== undefined ? parsed.platforms : capturedOn(parsed.platforms, readable.devices)
    const stop = await captureStop({ hub: resolve(parsed.hub), config: parsed.config, args, only: parsed.only, full: parsed.full, scope: { platforms, source: parsed.source } })
    if (stop !== null) return refusedCapture(stop)
    const pinned = readable ?? readCaptureConfig(parsed.config, resolve(parsed.hub))
    // A device view is captured as the config says but on its device, into its own folder; its screen
    // is checked before anything starts (drivers/rn/view.ts).
    const viewed = parsed.view === undefined ? null : viewCaptureOf(pinned, parsed.view)
    const onView = viewed === null ? null : await viewTargetOf(viewed.view, commandRunner(resolve(parsed.app)))
    const config = viewed?.config ?? pinned
    const common = {
      onView,
      args: { ...parsed, platforms },
      config,
      runtimeDir: RUNTIME_DIR,
      cacheDir: sigmaCacheDir(),
      log: (line: string) => process.stdout.write(`${line}\n`),
      warn: (line: string) => process.stderr.write(`${line}\n`),
    }
    // Stories first (Storybook's Metro), then the app's own routes (its normal root): one capture folder.
    let earlier: RunTiming | null = null
    const stories = parsed.source === 'routes' ? 0 : await runCapture({ ...common, onTiming: (timing) => (earlier = timing) })
    if (parsed.source === 'stories' || (parsed.source === 'all' && config.routes === undefined)) return stories
    const found = appDataForCapture(resolve(parsed.hub), parsed.config)
    const routes = await runRouteCapture({ ...common, earlier, data: found === null ? null : { hub: resolve(parsed.hub), entries: found.data } })
    return Math.max(stories, routes)
  } catch (error) {
    process.stderr.write(`sigma capture: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const ASSETS_USAGE = 'usage: sigma assets --hub <dir> --config <capture config>\n'

async function assetsMain(args: string[]): Promise<number> {
  const valueOf = (flag: string): string | undefined => {
    const at = args.indexOf(flag)
    return at >= 0 ? args[at + 1] : undefined
  }
  const hub = valueOf('--hub')
  const configFile = valueOf('--config')
  if (args.length !== 4 || hub === undefined || configFile === undefined || hub.startsWith('--') || configFile.startsWith('--')) {
    process.stderr.write(ASSETS_USAGE)
    return 2
  }
  let bucketName = ''
  const scratch = mkdtempSync(join(tmpdir(), 'sigma-assets-'))
  try {
    const { assets } = readCaptureConfig(configFile, resolve(hub))
    if (assets === null) throw new Error(`${configFile} names no asset bucket (its \`assets\` is null)`)
    bucketName = assets.bucket
    let headers = 0
    const bucket = createAwsBucket({
      name: assets.bucket,
      region: assets.region,
      exec: (awsArgs) =>
        new Promise((done, fail) => {
          execFile('aws', awsArgs, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => (error ? fail(error) : done(stdout)))
        }),
      tempFile: () => join(scratch, `header-${headers++}`),
      readOutFile: async (file) => readFileSync(file),
    })
    const snapshot = await listAssetSnapshot({ bucket, name: assets.bucket, region: assets.region, host: assets.host, now: () => new Date() })
    mkdirSync(dirname(assets.snapshot), { recursive: true })
    writeFileSync(assets.snapshot, `${JSON.stringify(snapshot, null, 2)}\n`)
    const folders = new Set(snapshot.objects.map((object) => object.folder))
    process.stdout.write(`${snapshot.objects.length} assets in ${folders.size} folders of s3://${assets.bucket} -> ${assets.snapshot}\n`)
    return 0
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    process.stderr.write(
      bucketName === ''
        ? `sigma assets: ${reason}\n`
        : `sigma assets: could not list s3://${bucketName}: ${reason}\nIt needs the aws CLI signed in with read access to the bucket.\n`,
    )
    return 1
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const ALIGN_USAGE = 'usage: sigma align <capture> <ios|android> <story id regex>\n'

function alignMain(args: string[]): number {
  const [capture, platform, pattern] = args
  if (args.length !== 3 || capture === undefined || pattern === undefined || (platform !== 'ios' && platform !== 'android')) {
    process.stderr.write(ALIGN_USAGE)
    return 2
  }
  try {
    process.stdout.write(`${alignmentLines(resolve(capture), platform, new RegExp(pattern)).join('\n')}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`sigma align: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const DISCOVER_USAGE = 'usage: sigma discover --hub <dir> [--json] [--no-devices]\n'

function discoverMain(args: string[]): number {
  const at = args.indexOf('--hub')
  const hub = at >= 0 ? args[at + 1] : undefined
  const flags = args.filter((_arg, index) => index !== at && index !== at + 1)
  if (hub === undefined || hub.startsWith('--') || flags.some((flag) => flag !== '--json' && flag !== '--no-devices')) {
    process.stderr.write(DISCOVER_USAGE)
    return 2
  }
  try {
    const discovery = discoverHub(resolve(hub), { inventory: flags.includes('--no-devices') ? null : listDeviceInventory() })
    process.stdout.write(flags.includes('--json') ? `${JSON.stringify(discovery, null, 2)}\n` : formatDiscovery(discovery))
    return 0
  } catch (error) {
    process.stderr.write(`sigma discover: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const SETUP_USAGE = 'usage: sigma setup --hub <dir> [--app <name>] [--yes] [--answers <json|file>] [--json] [--no-devices]\n'

/** `--answers`: inline JSON (it starts with `{`), else a file holding it; an object of strings and lists of strings. */
function readAnswers(value: string): SetupAnswers {
  let parsed: unknown
  try {
    parsed = JSON.parse(value.trimStart().startsWith('{') ? value : readFileSync(value, 'utf8'))
  } catch {
    throw new SetupAnswerError('--answers is neither JSON nor a readable file')
  }
  const fits = (item: unknown): boolean => typeof item === 'string' || (Array.isArray(item) && item.every((inner) => typeof inner === 'string'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !Object.values(parsed).every(fits)) {
    throw new SetupAnswerError('--answers must be a JSON object of strings and lists of strings, keyed by question id')
  }
  return parsed as SetupAnswers
}

function setupMain(args: string[]): number {
  const takesValue = new Set(['--hub', '--app', '--answers'])
  const flags = new Set(['--yes', '--json', '--no-devices'])
  const given = new Map<string, string>()
  const switches = new Set<string>()
  for (let at = 0; at < args.length; at++) {
    const arg = args[at] ?? ''
    const value = args[at + 1]
    if (takesValue.has(arg) && value !== undefined && !value.startsWith('--')) {
      given.set(arg, value)
      at++
    } else if (flags.has(arg)) switches.add(arg)
    else {
      process.stderr.write(SETUP_USAGE)
      return 2
    }
  }
  const hub = given.get('--hub')
  if (hub === undefined) {
    process.stderr.write(SETUP_USAGE)
    return 2
  }
  try {
    const answersArg = given.get('--answers')
    const answers = answersArg === undefined ? null : readAnswers(answersArg)
    const root = resolve(hub)
    const discovery = discoverHub(root, { inventory: switches.has('--no-devices') ? null : listDeviceInventory() })
    const report = runSetup({ hub: root, discovery, only: given.get('--app') ?? null, answers, yes: switches.has('--yes') })
    process.stdout.write(switches.has('--json') ? `${JSON.stringify(report, null, 2)}\n` : formatSetupReport(report))
    return 0
  } catch (error) {
    process.stderr.write(`sigma setup: ${error instanceof Error ? error.message : String(error)}\n`)
    return error instanceof SetupAnswerError ? 2 : 1
  }
}

const INSTALL_BROWSER_USAGE = 'usage: sigma install-browser [--yes]\n'

async function installBrowserMain(args: string[]): Promise<number> {
  if (args.some((arg) => arg !== '--yes')) {
    process.stderr.write(INSTALL_BROWSER_USAGE)
    return 2
  }
  try {
    const playwright = await loadPlaywright({ log: (line) => process.stderr.write(`sigma: ${line}\n`) })
    const installed = installedChromium(playwright)
    if (installed !== null) {
      process.stdout.write(`Chromium is installed: ${installed}\n`)
      return 0
    }
    if (!args.includes('--yes')) {
      process.stdout.write(`Chromium is not installed. Capturing a web app needs it: ${browserConsentText()}\nRun again with --yes to download it.\n`)
      return 1
    }
    installChromium((line) => process.stderr.write(`sigma: ${line}\n`))
    process.stdout.write(`Chromium is installed: ${installedChromium(playwright) ?? playwright.chromium.executablePath()}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`sigma install-browser: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const RECAPTURE_USAGE = 'usage: sigma recapture --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>] | --full] [--baseline <hub>] [--dry-run]\n'
const STATES_USAGE = 'usage: sigma states --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>]] [--baseline <hub>]\n'

/** `sigma recapture`, and `sigma states`: its selection alone, printed as JSON. `--preview`: what shows the change first, capped, on one platform (spec D12). */
async function recaptureMain(args: string[], statesOnly: boolean): Promise<number> {
  const usage = statesOnly ? STATES_USAGE : RECAPTURE_USAGE
  const takesValue = new Set(['--hub', '--app', '--since', '--files', '--platform', '--states', '--baseline'])
  const given = new Map<string, string>()
  let dryRun = statesOnly
  let preview = false
  let full = false
  for (let at = 0; at < args.length; at++) {
    const arg = args[at] ?? ''
    const value = args[at + 1]
    if (takesValue.has(arg) && value !== undefined && !value.startsWith('--')) {
      given.set(arg, value)
      at++
    } else if (arg === '--dry-run' && !statesOnly) dryRun = true
    else if (arg === '--preview') preview = true
    else if (arg === '--full' && !statesOnly) full = true
    else {
      process.stderr.write(usage)
      return 2
    }
  }
  const hub = given.get('--hub')
  const platform = given.get('--platform')
  if (hub === undefined || (platform !== undefined && !PLATFORMS.includes(platform as Platform)) || (given.has('--states') && !preview) || (full && preview)) {
    process.stderr.write(usage)
    return 2
  }
  const list = (value: string | undefined): string[] | null => (value === undefined ? null : value.split(',').map((entry) => entry.trim()).filter((entry) => entry !== ''))
  try {
    const report = await runRecapture({
      hub,
      app: given.get('--app') ?? null,
      since: given.get('--since') ?? 'HEAD',
      files: list(given.get('--files')),
      dryRun,
      preview: preview ? { named: list(given.get('--states')) ?? [] } : null,
      full,
      platform: (platform as Platform | undefined) ?? null,
      baseline: given.get('--baseline') ?? null,
      // The capture runs as its own command, its output shown as it goes.
      capture: captureCommand,
      now: () => new Date(),
      others: { gh: realGh, now: () => new Date() },
      drawer: correcting('recapture'),
      log: (line) => process.stderr.write(`sigma recapture: ${line}\n`),
    })
    if (statesOnly) {
      const out = Object.fromEntries(
        report.apps.map((app) => [
          app.name,
          app.selection === null ? { changed: app.changed, skipped: app.skipped ?? null } : { changed: app.changed, ...(app.preview === undefined ? {} : { preview: app.preview }), ...app.selection, ...(app.mayRender === undefined ? {} : { mayRender: app.mayRender }) },
        ]),
      )
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
      return 0
    }
    for (const app of report.apps) {
      const reached = app.selection === null ? `skipped: ${app.skipped ?? ''}` : `${app.changed.length} changed files reach ${app.selection.states.length} states`
      const outcome = app.captured ? `, captured again, recorded in ${app.record ?? ''}` : app.exit !== undefined ? `, the capture failed (exit ${app.exit}): nothing recorded` : ''
      process.stdout.write(`${app.name}: ${reached}${outcome}\n`)
      for (const state of app.selection?.states ?? []) process.stdout.write(`  ${state.id} [${state.platforms.join(', ')}] via ${state.via.join(', ')}\n`)
      const left = (app.selection as { left?: { id: string }[] } | null)?.left ?? []
      if (app.stopped !== undefined) process.stderr.write(`sigma recapture: ${app.name}: ${app.stopped}\n`)
      if (left.length > 0) process.stdout.write(`  reached, not shown (checked at the gate): ${left.map((state) => state.id).join(', ')}\n`)
    }
    if (report.board !== null) process.stdout.write(`${report.board}\n`)
    return report.apps.some((app) => (app.stopped !== undefined && !dryRun) || (app.exit !== undefined && app.exit !== 0)) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma ${statesOnly ? 'states' : 'recapture'}: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

/** Runs a program, its output kept; `missing` when it is not installed. Never through a shell. */
const runProgram = (file: string, args: string[], cwd: string | undefined): Promise<ExecResult> =>
  new Promise((done) => {
    let stdout = ''
    let stderr = ''
    const child = spawn(file, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.on('error', (error: NodeJS.ErrnoException) => done({ code: null, stdout, stderr: error.message, missing: error.code === 'ENOENT' }))
    child.on('close', (code) => done({ code, stdout, stderr }))
  })

/** The user's own gh (SIGMA_GH names another, a test's fake). */
const realGh: GhRunner = async (args, cwd) => {
  const result = await runProgram(process.env['SIGMA_GH'] ?? 'gh', args, cwd)
  return { ...result, missing: result.missing === true }
}
const realExec: Exec = (file, args, options) => runProgram(file, args, options.cwd)

/** `sigma capture` run as its own command, its output shown as it goes. */
const captureCommand = (captureArgs: string[]): Promise<number> =>
  new Promise((done) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), ...captureArgs], { stdio: 'inherit' }).on('close', (code) => done(code ?? 1))
  })

/** The browser each changed drawing is corrected in (canvas/atomic.ts), opened only when one is. */
const correcting = (command: string) => (): ArtboardDrawer => artboardDrawer((line) => process.stderr.write(`sigma ${command}: ${line}\n`))

const GATE_USAGE = 'usage: sigma gate --hub <dir> [--app <name>] [--lock-wait <seconds>] [--allow-failed <id>]... [--accept <file>[,<file>…]] [--check <state>[,<state>…]|none --why <text> | --full]\n'

/** `sigma gate`: the PR's board captured, published and stamped (spec D12). */
async function gateMain(args: string[]): Promise<number> {
  const given = new Map<string, string>()
  const allowFailed: string[] = []
  const accept: string[] = []
  let full = false
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at] ?? ''
    if (flag === '--full') {
      full = true
      at -= 1
      continue
    }
    const value = args[at + 1]
    if (!['--hub', '--app', '--lock-wait', '--allow-failed', '--accept', '--check', '--why'].includes(flag) || value === undefined || value.startsWith('--')) {
      process.stderr.write(GATE_USAGE)
      return 2
    }
    if (flag === '--allow-failed') allowFailed.push(value)
    else if (flag === '--accept') accept.push(...value.split(',').map((file) => file.trim()))
    else given.set(flag, value)
  }
  const hub = given.get('--hub')
  const lockWait = Number(given.get('--lock-wait') ?? '0')
  // The AI's choice among the states at risk (gate/steps.ts), and why: one never goes without the other.
  const picked = given.get('--check')
  const why = given.get('--why')?.replace(/\s+/g, ' ').trim()
  const states = picked === undefined || picked === 'none' ? [] : picked.split(',').map((id) => id.trim())
  if ((picked === undefined) !== (why === undefined) || why === '' || states.includes('') || (full && picked !== undefined)) {
    process.stderr.write(GATE_USAGE)
    return 2
  }
  if (hub === undefined || accept.includes('') || !Number.isFinite(lockWait) || lockWait < 0) {
    process.stderr.write(GATE_USAGE)
    return 2
  }
  let report: GateReport
  try {
    report = await runGate({
      hub,
      app: given.get('--app') ?? null,
      lockWait,
      lockDir: gateLockDir(process.env),
      pid: process.pid,
      allowFailed,
      accept,
      full,
      check: why === undefined ? null : { states, why },
      capture: captureCommand,
      gh: realGh,
      exec: realExec,
      now: () => new Date(),
      log: (line) => process.stderr.write(`sigma gate: ${line}\n`),
    })
  } catch (error) {
    process.stderr.write(`sigma gate: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
  for (const note of report.notes) process.stderr.write(`sigma gate: note: ${note}\n`)
  for (const warning of report.warnings) process.stderr.write(warning)
  if (report.status !== 'stamped') {
    process.stderr.write(`sigma gate: ${report.message}\n`)
    return 1
  }
  for (const app of report.apps) process.stdout.write(`${app.name}: ${app.mode === 'recapture' ? 'what the PR changed captured again, against the baseline' : 'captured whole'}\n`)
  for (const stamp of report.stamps) process.stdout.write(`stamped ${stamp.file} (tree ${stamp.tree})\n`)
  process.stdout.write(`preview: ${report.preview ?? ''}\n`)
  return 0
}

const BASELINE_USAGE = 'usage: sigma baseline --hub <dir> [--app <name>] [--ref <branch>] [--refresh [--lock-wait <seconds>] [--accept <file>[,<file>…]] [--check <state>[,<state>…] | --full]]\n'

/** What `sigma baseline --refresh` says of one app. */
const refreshLine = (app: RefreshReport['apps'][number], ref: string): string => {
  if ('skipped' in app) return `${app.name}: skipped: ${app.skipped}`
  if ('failed' in app) return app.failed
  if ('current' in app) return `${app.name}: baseline already at ${ref}'s ${app.commit.slice(0, 7)}: nothing to refresh`
  const what =
    app.mode === 'whole'
      ? 'captured whole'
      : app.captured.length === 0 && app.gone.length === 0
        ? 'nothing to capture again'
        : [app.captured.length > 0 ? `${app.captured.length} ${app.captured.length === 1 ? 'state' : 'states'} captured again` : '', app.gone.length > 0 ? `${app.gone.length} removed` : ''].filter((part) => part !== '').join(', ')
  return `${app.name}: baseline refreshed from ${app.from.slice(0, 7)} to ${app.to.slice(0, 7)} in ${app.refreshed}: ${what}`
}

/** `sigma baseline`: main's board recorded as each app's baseline; with `--refresh`, each baseline brought up to main's HEAD. */
async function baselineMain(args: string[]): Promise<number> {
  const given = new Map<string, string>()
  let refresh = false
  let full = false
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at] ?? ''
    if (flag === '--refresh' || flag === '--full') {
      if (flag === '--refresh') refresh = true
      else full = true
      at -= 1
      continue
    }
    const value = args[at + 1]
    if (!['--hub', '--app', '--ref', '--lock-wait', '--accept', '--check'].includes(flag) || value === undefined || value.startsWith('--')) {
      process.stderr.write(BASELINE_USAGE)
      return 2
    }
    given.set(flag, value)
  }
  const hub = given.get('--hub')
  const lockWait = Number(given.get('--lock-wait') ?? '0')
  const accept = given.get('--accept')?.split(',').map((file) => file.trim()) ?? []
  const check = given.get('--check')?.split(',').map((id) => id.trim()) ?? []
  if (hub === undefined || (check.length > 0 && (!refresh || full)) || check.includes('') || (given.has('--lock-wait') && !refresh) || (given.has('--accept') && !refresh) || (full && !refresh) || accept.includes('') || !Number.isFinite(lockWait) || lockWait < 0) {
    process.stderr.write(BASELINE_USAGE)
    return 2
  }
  const ref = given.get('--ref') ?? 'main'
  try {
    if (refresh) {
      const report = await runBaselineRefresh({
        hub,
        app: given.get('--app') ?? null,
        ref,
        lockWait,
        lockDir: gateLockDir(process.env),
        pid: process.pid,
        accept,
        full,
        check,
        capture: captureCommand,
        now: () => new Date(),
        drawer: correcting('baseline'),
        log: (line) => process.stderr.write(`sigma baseline: ${line}\n`),
      })
      for (const note of report.notes) process.stderr.write(`sigma baseline: note: ${note}\n`)
      for (const app of report.apps) process.stdout.write(`${refreshLine(app, ref)}\n`)
      for (const app of report.canvas) {
        const what = 'skipped' in app ? `skipped: ${app.skipped}` : app.changed.length === 0 && app.written.length + app.removed.length === 0 ? `as ${ref} draws it: nothing to rewrite` : `drawn again from ${ref}: ${app.changed.length === 0 ? 'no state changed' : `changed: ${app.changed.join(', ')}`}; ${rewriteLine(app)}`
        process.stdout.write(`${app.name}: canvas: ${what}\n`)
      }
      for (const app of report.pictures) process.stdout.write(`${app.name}: pictures deleted, of branches not checked out: ${app.deleted.join(', ')}\n`)
      const committed = hubCommitLine(report.commit, hub)
      if (committed !== '') process.stdout.write(committed)
      if (report.status !== 'done') {
        process.stderr.write(`sigma baseline: ${report.message}\n`)
        return 1
      }
      return report.apps.some((app) => 'skipped' in app) || (report.commit !== null && 'refused' in report.commit) ? 1 : 0
    }
    const report = await runBaseline({ hub, app: given.get('--app') ?? null, ref, now: () => new Date() })
    for (const app of report.apps) process.stdout.write('recorded' in app ? `${app.name}: baseline recorded in ${app.recorded}\n` : `${app.name}: skipped: ${app.skipped}\n`)
    return report.apps.some((app) => 'skipped' in app) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma baseline: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

/** What a hub commit of the canvas says: made, or why not; nothing when there was none to make. */
const hubCommitLine = (commit: HubCommit | null, hub: string): string => {
  if (commit === null) return ''
  if ('committed' in commit) return `committed ${commit.committed.slice(0, 7)} in ${hub}: ${commit.message}\n`
  return `not committed: ${'refused' in commit ? commit.refused : commit.uncommitted}\n`
}

const CANVAS_USAGE = 'usage: sigma canvas --hub <dir> --pr <branch or commit> [--app <name>] [--write [--commit]]\n'

/** `n screen(s) and m component(s)`, the parts that are not zero. */
const countedStates = (changed: { kind: string }[]): string =>
  [
    ['screen', changed.filter((state) => state.kind === 'screen').length],
    ['component', changed.filter((state) => state.kind === 'component').length],
  ]
    .filter(([, count]) => count !== 0)
    .map(([kind, count]) => `${count} ${kind}${count === 1 ? '' : 's'}`)
    .join(' and ')

/** What `sigma canvas --pr` prints: a line per app, the files written, and the commit. */
export function formatCanvasPr(report: CanvasPrReport, hub: string, design: string): string {
  const lines: string[] = []
  for (const app of report.apps) {
    if ('skipped' in app) lines.push(`${app.name}: skipped: ${app.skipped}`)
    else if ('ungated' in app) lines.push(`${app.name}: ${app.ungated}`)
    else {
      const what = app.changed.length === 0 ? 'the canvas does not change' : `the canvas changes on ${countedStates(app.changed)}: ${app.changed.map((state) => state.id).join(', ')}`
      lines.push(`${app.name}: ${report.ref} at ${app.head.slice(0, 7)}, as the gate captured it: ${what}`)
      if (app.wrote && app.written.length + app.removed.length > 0) lines.push(`${app.name}: wrote ${app.written.length} files and removed ${app.removed.length} in ${relative(hub, join(design, app.name)).split(sep).join('/')}/${redrawnParts(app).map((part) => `; ${part}`).join('')}`)
    }
  }
  return `${lines.map((line) => `${line}\n`).join('')}${hubCommitLine(report.commit, hub)}`
}

/** `sigma canvas --pr`: how many states the PR's gate capture changes on each app's canvas; with --write (and --commit), written (and committed in the hub). */
async function canvasMain(args: string[]): Promise<number> {
  const given = new Map<string, string>()
  const switches = new Set<string>()
  for (let at = 0; at < args.length; at++) {
    const flag = args[at] ?? ''
    if (flag === '--write' || flag === '--commit') {
      switches.add(flag)
      continue
    }
    const value = args[at + 1]
    if (!['--hub', '--app', '--pr'].includes(flag) || value === undefined || value.startsWith('--')) {
      process.stderr.write(CANVAS_USAGE)
      return 2
    }
    given.set(flag, value)
    at += 1
  }
  const hub = given.get('--hub')
  const ref = given.get('--pr')
  if (hub === undefined || ref === undefined || (switches.has('--commit') && !switches.has('--write'))) {
    process.stderr.write(CANVAS_USAGE)
    return 2
  }
  try {
    const report = await runCanvasPr({ hub, app: given.get('--app') ?? null, ref, write: switches.has('--write'), commit: switches.has('--commit'), drawer: correcting('canvas') })
    if (report.status === 'refused') {
      process.stderr.write(`sigma canvas: ${report.message}\n`)
      return 1
    }
    const read = readHub(hub)
    process.stdout.write(formatCanvasPr(report, read.hub, read.design))
    const measured = report.apps.every((app) => 'head' in app)
    return measured && !(report.commit !== null && 'refused' in report.commit) ? 0 : 1
  } catch (error) {
    process.stderr.write(`sigma canvas: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const INIT_USAGE = 'usage: sigma init --hub <dir> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--dry-run] [--lock-wait <seconds>]\n       sigma init --hub <dir> [--app <name>] --cleanup [--force]\n       sigma init --hub <dir> [--app <name>] --status [--json]\n'

/** `sigma init`: each app captured whole once, its Design System and screens written as Claude Design files. */
async function initMain(args: string[]): Promise<number> {
  const given = new Map<string, string>()
  const switches = new Set<string>()
  // `--only a,b --only c`: the states, in order, each once.
  const only: string[] = []
  for (let at = 0; at < args.length; at++) {
    const flag = args[at] ?? ''
    if (flag === '--resume' || flag === '--dry-run' || flag === '--full' || flag === '--cleanup' || flag === '--force' || flag === '--status' || flag === '--json') {
      switches.add(flag)
      continue
    }
    const value = args[at + 1]
    if (!['--hub', '--app', '--lock-wait', '--only', '--platform'].includes(flag) || value === undefined || value.startsWith('--') || (flag === '--platform' && value !== 'ios' && value !== 'android')) {
      process.stderr.write(INIT_USAGE)
      return 2
    }
    if (flag === '--only') {
      const ids = value.split(',').map((id) => id.trim())
      if (ids.some((id) => id === '')) {
        process.stderr.write(INIT_USAGE)
        return 2
      }
      for (const id of ids) if (!only.includes(id)) only.push(id)
    } else given.set(flag, value)
    at += 1
  }
  const hub = given.get('--hub')
  const lockWait = Number(given.get('--lock-wait') ?? '0')
  if (hub === undefined || !Number.isFinite(lockWait) || lockWait < 0) {
    process.stderr.write(INIT_USAGE)
    return 2
  }
  if ((switches.has('--full') && only.length > 0) || (switches.has('--force') && !switches.has('--cleanup')) || (switches.has('--json') && !switches.has('--status'))) {
    process.stderr.write(INIT_USAGE)
    return 2
  }
  if (switches.has('--status')) {
    if ([...switches].some((flag) => flag !== '--status' && flag !== '--json') || given.has('--lock-wait') || given.has('--platform') || only.length > 0) {
      process.stderr.write(INIT_USAGE)
      return 2
    }
    try {
      const apps = initStatusOf({ hub, app: given.get('--app') ?? null })
      process.stdout.write(switches.has('--json') ? `${JSON.stringify(apps, null, 2)}\n` : formatInitStatus(apps))
      return 0
    } catch (error) {
      process.stderr.write(`sigma init: ${error instanceof Error ? error.message : String(error)}\n`)
      return 1
    }
  }
  if (switches.has('--cleanup')) {
    if ([...switches].some((flag) => flag !== '--cleanup' && flag !== '--force') || given.has('--lock-wait') || given.has('--platform') || only.length > 0) {
      process.stderr.write(INIT_USAGE)
      return 2
    }
    try {
      const apps = runInitCleanup({ hub, app: given.get('--app') ?? null, force: switches.has('--force') })
      process.stdout.write(formatInitCleanup(apps))
      return apps.some((app) => 'refused' in app && app.refused) ? 1 : 0
    } catch (error) {
      process.stderr.write(`sigma init: ${error instanceof Error ? error.message : String(error)}\n`)
      return 1
    }
  }
  try {
    const report = await runInit({
      hub,
      app: given.get('--app') ?? null,
      resume: switches.has('--resume'),
      dryRun: switches.has('--dry-run'),
      only: only.length === 0 ? null : only,
      full: switches.has('--full'),
      platform: given.get('--platform') === 'ios' ? 'ios' : given.get('--platform') === 'android' ? 'android' : null,
      lockWait,
      lockDir: gateLockDir(process.env),
      pid: process.pid,
      capture: captureCommand,
      now: () => new Date(),
      drawer: correcting('init'),
      log: (line) => process.stderr.write(`sigma init: ${line}\n`),
    })
    process.stdout.write(formatInitReport(report))
    if (report.status === 'blocked' || report.status === 'failed') {
      process.stderr.write(`sigma init: ${report.message}\n`)
      return 1
    }
    return report.apps.some((app) => 'skipped' in app) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma init: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

/** Flags of one command: `--name value` pairs and bare switches; null on anything else. */
function commandFlags(args: readonly string[], valued: readonly string[], bare: readonly string[]): { given: Map<string, string>; switches: Set<string> } | null {
  const given = new Map<string, string>()
  const switches = new Set<string>()
  for (let at = 0; at < args.length; at++) {
    const flag = args[at] ?? ''
    if (bare.includes(flag)) {
      switches.add(flag)
      continue
    }
    const value = args[at + 1]
    if (!valued.includes(flag) || value === undefined || value.startsWith('--')) return null
    given.set(flag, value)
    at += 1
  }
  return { given, switches }
}

const UPDATE_USAGE = 'usage: sigma update --hub <dir> [--app <name>] [--accept <file>[,<file>…]] [--resume] [--dry-run] [--lock-wait <seconds>]\n'

/** `sigma update`: each canvas brought to its app's code on main, only where it changed (spec 2026-12-12-sigma-atomic-update). */
async function updateMain(args: string[]): Promise<number> {
  const flags = commandFlags(args, ['--hub', '--app', '--accept', '--lock-wait'], ['--resume', '--dry-run'])
  const hub = flags?.given.get('--hub')
  const accept = flags?.given.get('--accept')?.split(',').map((file) => file.trim()) ?? []
  const lockWait = Number(flags?.given.get('--lock-wait') ?? '0')
  if (flags === null || hub === undefined || accept.includes('') || !Number.isFinite(lockWait) || lockWait < 0) {
    process.stderr.write(UPDATE_USAGE)
    return 2
  }
  try {
    const report = await runUpdate({
      hub,
      app: flags.given.get('--app') ?? null,
      dryRun: flags.switches.has('--dry-run'),
      resume: flags.switches.has('--resume'),
      accept,
      lockWait,
      lockDir: gateLockDir(process.env),
      pid: process.pid,
      capture: captureCommand,
      now: () => new Date(),
      drawer: correcting('update'),
      log: (line) => process.stderr.write(`sigma update: ${line}\n`),
    })
    for (const note of report.notes) process.stderr.write(`sigma update: note: ${note}\n`)
    process.stdout.write(formatUpdate(report, resolve(hub)))
    if (report.status === 'blocked') process.stderr.write(`sigma update: ${report.message}\n`)
    return report.status !== 'done' || report.apps.some((app) => 'skipped' in app || 'stopped' in app || 'every' in app || 'failed' in app) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma update: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const TO_DRAW_USAGE = 'usage: sigma to-draw --hub <dir> [--app <name> [--file <artboard>]] [--by-file] [--json]\n'

/** `sigma to-draw`: the frames a model still has to draw, each with its brief; or, `--by-file`, their count per file. */
function toDrawMain(args: string[]): number {
  const flags = commandFlags(args, ['--hub', '--app', '--file'], ['--json', '--by-file'])
  const hub = flags?.given.get('--hub')
  const app = flags?.given.get('--app') ?? null
  const file = flags?.given.get('--file') ?? null
  if (flags === null || hub === undefined || (file !== null && (app === null || flags.switches.has('--by-file') || !isFramePath(file)))) {
    process.stderr.write(TO_DRAW_USAGE)
    return 2
  }
  try {
    if (flags.switches.has('--by-file')) {
      const byFile = toDrawByFile(hub, app)
      if (flags.switches.has('--json')) process.stdout.write(`${JSON.stringify(byFile, null, 2)}\n`)
      else process.stdout.write(formatToDrawByFile(byFile))
      return 0
    }
    const list = file === null ? toDrawOf(hub, app) : toDrawOfFile(hub, app ?? '', file)
    if (flags.switches.has('--json')) process.stdout.write(`${JSON.stringify(list, null, 2)}\n`)
    else if (list.length === 0) process.stdout.write('every frame is drawn: none to draw\n')
    else for (const entry of list) process.stdout.write(`${entry.app}/${entry.state} (${entry.kind}): ${entry.artboard}, ${entry.copyOf !== undefined ? `a copy of its component's drawing in ${entry.copyOf}: run sigma twins` : entry.brief === null ? 'no brief: run sigma init again, or capture the state' : `brief ${entry.brief}`}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`sigma to-draw: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const TWINS_USAGE = 'usage: sigma twins --hub <dir> [--app <name>] [--json]\n'

/** `sigma twins`: each screen story's drawing copied from its component's preview into its screen. */
function twinsMain(args: string[]): number {
  const flags = commandFlags(args, ['--hub', '--app'], ['--json'])
  const hub = flags?.given.get('--hub')
  if (flags === null || hub === undefined) {
    process.stderr.write(TWINS_USAGE)
    return 2
  }
  try {
    const apps = runTwins({ hub, app: flags.given.get('--app') ?? null })
    process.stdout.write(flags.switches.has('--json') ? `${JSON.stringify(apps, null, 2)}\n` : formatTwins(apps))
    return apps.some((app) => 'skipped' in app) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma twins: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const VIEWS_USAGE = 'usage: sigma views --hub <dir> [--app <name>] [--json]\n       sigma views --hub <dir> [--app <name>] --capture <view> [--only <state>[,<state>…] | --full] [--lock-wait <seconds>]\n       sigma views --hub <dir> [--app <name>] --write\n'

/** `sigma views`: the app's screens at its device views: what is left, one view captured, or the captured ones written into the canvas. */
async function viewsMain(args: string[]): Promise<number> {
  const flags = commandFlags(args, ['--hub', '--app', '--capture', '--only', '--lock-wait'], ['--write', '--json', '--full'])
  const hub = flags?.given.get('--hub')
  const app = flags?.given.get('--app') ?? null
  const view = flags?.given.get('--capture')
  const only = flags?.given.get('--only')?.split(',').map((id) => id.trim()) ?? null
  const full = flags?.switches.has('--full') === true
  const lockWait = Number(flags?.given.get('--lock-wait') ?? '0')
  const acts = [view !== undefined, flags?.switches.has('--write') === true, flags?.switches.has('--json') === true].filter(Boolean).length
  if (flags === null || hub === undefined || acts > 1 || (view === undefined && (only !== null || full || flags.given.has('--lock-wait'))) || (full && only !== null) || only?.includes('') === true || !Number.isFinite(lockWait) || lockWait < 0) {
    process.stderr.write(VIEWS_USAGE)
    return 2
  }
  try {
    if (view !== undefined) {
      const report = await captureView({ hub, app, view, only, full, lockWait, lockDir: gateLockDir(process.env), pid: process.pid, capture: captureCommand, now: () => new Date(), log: (line) => process.stderr.write(`sigma views: ${line}\n`) })
      if (report.captured.length + report.failed.length > 0) process.stdout.write(`${view}: ${report.captured.length} captured, ${report.failed.length} failed\n`)
      for (const { state, why } of report.failed) process.stdout.write(`  failed: ${state}: ${why}\n`)
      if (report.message !== '') (report.status === 'done' ? process.stdout : process.stderr).write(report.status === 'done' ? `${report.message}\n` : `sigma views: ${report.message}\n`)
      return report.status === 'done' ? 0 : 1
    }
    if (flags.switches.has('--write')) {
      const apps = await writeViews({ hub, app, fetch: (url, init) => fetch(url, init), drawer: correcting('views') })
      if (apps.length === 0) process.stdout.write(formatViews([]))
      for (const { app: name, rewrite, takenOut } of apps) {
        if (takenOut.length > 0) process.stdout.write(`${name}: taken out of the canvas, the capture config naming them no more: ${takenOut.join(', ')}\n`)
        if ('skipped' in rewrite) process.stderr.write(`sigma views: ${name}: nothing written: ${rewrite.skipped}\n`)
        else process.stdout.write(`${name}: ${rewrite.changed.length} ${rewrite.changed.length === 1 ? 'state' : 'states'} written or taken out: ${rewriteLine(rewrite)}\n`)
      }
      return apps.some(({ rewrite }) => 'skipped' in rewrite) ? 1 : 0
    }
    const apps = viewsOf({ hub, app })
    process.stdout.write(flags.switches.has('--json') ? `${JSON.stringify(apps, null, 2)}\n` : formatViews(apps))
    return 0
  } catch (error) {
    process.stderr.write(`sigma views: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const PUBLISH_USAGE =
  'usage: sigma publish --hub <dir> [--app <name>] [--json]\n       sigma publish --hub <dir> --app <name> --record --doc system|screens --slug <slug> --url <url> --version <id> [--plan <file>]\n'

/** `sigma publish`: what to send of each app's Design System and screens canvas; `--record`, what was sent. */
function publishMain(args: string[]): number {
  const flags = commandFlags(args, ['--hub', '--app', '--doc', '--slug', '--url', '--version', '--plan'], ['--json', '--record'])
  const hub = flags?.given.get('--hub')
  if (flags === null || hub === undefined) {
    process.stderr.write(PUBLISH_USAGE)
    return 2
  }
  const recording = flags.switches.has('--record')
  const app = flags.given.get('--app')
  const doc = flags.given.get('--doc')
  const slug = flags.given.get('--slug')
  const url = flags.given.get('--url')
  const version = flags.given.get('--version')
  const recordFlags = ['--doc', '--slug', '--url', '--version', '--plan'].filter((flag) => flags.given.has(flag))
  if (recording ? app === undefined || slug === undefined || url === undefined || version === undefined || !PUBLISH_DOCS.some((name) => name === doc) || flags.switches.has('--json') : recordFlags.length > 0) {
    process.stderr.write(PUBLISH_USAGE)
    return 2
  }
  try {
    if (recording && app !== undefined && slug !== undefined && url !== undefined && version !== undefined) {
      const planFile = flags.given.get('--plan')
      const plan = planFile === undefined ? null : (JSON.parse(readFileSync(planFile, 'utf8')) as PublishPlanApp[])
      const record = recordPublish({ hub, app, doc: doc as PublishDoc, slug, url, version, plan })
      process.stdout.write(`${app} ${doc}: recorded ${record.url} at version ${record.version}, ${Object.keys(record.files).length} ${Object.keys(record.files).length === 1 ? 'file' : 'files'}\n`)
      return 0
    }
    const plan = planPublish({ hub, app: app ?? null })
    process.stdout.write(flags.switches.has('--json') ? `${JSON.stringify(plan, null, 2)}\n` : formatPublishPlan(plan))
    return plan.some((entry) => 'skipped' in entry || entry.docs.some((planned) => planned.refused !== undefined)) ? 1 : 0
  } catch (error) {
    process.stderr.write(`sigma publish: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

const COMPARE_ARTBOARD_USAGE = 'usage: sigma compare-artboard --hub <dir> --app <name> --state <id> [--insets <top>,<bottom>[,<left>,<right>]] [--json]\n'

/** `sigma compare-artboard`: one frame drawn offline against its screenshot. `render` is for the tests. */
export async function compareArtboardMain(args: string[], render?: ArtboardRender): Promise<number> {
  const flags = commandFlags(args, ['--hub', '--app', '--state', '--insets'], ['--json'])
  const hub = flags?.given.get('--hub')
  const app = flags?.given.get('--app')
  const state = flags?.given.get('--state')
  const insetsText = flags?.given.get('--insets')
  const insets = insetsText === undefined ? null : parseInsets(insetsText)
  if (flags === null || hub === undefined || app === undefined || state === undefined || (insetsText !== undefined && insets === null)) {
    process.stderr.write(COMPARE_ARTBOARD_USAGE)
    return 2
  }
  try {
    const result = await compareArtboard({ hub, app, state, insets, render: render ?? playwrightRender((line) => process.stderr.write(`sigma compare-artboard: ${line}\n`)) })
    process.stdout.write(flags.switches.has('--json') ? `${JSON.stringify(result, null, 2)}\n` : formatArtboardCompare(result))
    return result.passes ? 0 : 1
  } catch (error) {
    process.stderr.write(`sigma compare-artboard: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'install-browser') return installBrowserMain(rest)
  if (command === 'compare') return compareMain(rest)
  if (command === 'build') return buildMain(rest)
  if (command === 'capture') return captureMain(rest)
  if (command === 'assets') return assetsMain(rest)
  if (command === 'align') return alignMain(rest)
  if (command === 'discover') return discoverMain(rest)
  if (command === 'setup') return setupMain(rest)
  if (command === 'init') return initMain(rest)
  if (command === 'update') return updateMain(rest)
  if (command === 'to-draw') return toDrawMain(rest)
  if (command === 'twins') return twinsMain(rest)
  if (command === 'views') return viewsMain(rest)
  if (command === 'publish') return publishMain(rest)
  if (command === 'compare-artboard') return compareArtboardMain(rest)
  if (command === 'recapture') return recaptureMain(rest, false)
  if (command === 'states') return recaptureMain(rest, true)
  if (command === 'baseline') return baselineMain(rest)
  if (command === 'canvas') return canvasMain(rest)
  if (command === 'gate') return gateMain(rest)
  if (command === 'record') return runRecordCommand(rest, { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) })
  process.stderr.write(
    `usage: sigma <command>\n\ncommands:\n  align            measured boxes checked against a capture's screenshots\n  assets           the asset bucket listed into its snapshot\n  baseline         main's board recorded as the baseline a PR is compared with, or brought up to main's HEAD\n  build            the board of a capture folder, from the project's code\n  canvas           what a PR's gate capture changes on each app's canvas, written and committed in the hub after a yes\n  capture          the stories of a React Native app on its devices, or the pages of a web app in Chromium: those --only matches, or all with --full\n  compare          two capture folders compared by content\n  compare-artboard one frame drawn offline against its screenshot: what differs, and where\n  discover         every app of a hub, read from its files\n  gate             a PR's board captured against the baseline, published, and stamped on its committed tree\n  init             each app's Design System and screens written as Claude Design files, from one full capture a person asks for\n  install-browser  Playwright's Chromium, downloaded after a yes\n  publish          each app's Design System and screens canvas planned for Claude Design, and each publish recorded\n  recapture        only the states a change reaches captured again, and the board's before and after\n  record           a data source's answers recorded once from a dev backend, after the owner's yes\n  setup            the hub's sigma files drafted from a discovery, after its questions\n  states           the captured states a change reaches, per app\n  to-draw          the frames a model still has to draw, each with its brief\n  twins            each screen story's drawing copied from its component's preview into its screen\n  update           each canvas brought to the app's code on main: only what changed captured, and corrected in place\n  views            each screen captured and drawn at the app's device views: what is left, one captured, the captured written\n`,
  )
  return 2
}

/** A reader that closes early (`| head`) is no error: what it wanted is written. */
const quietOnClosedPipe = (stream: NodeJS.WriteStream): void => {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') process.exit(process.exitCode ?? 0)
    throw error
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  quietOnClosedPipe(process.stdout)
  process.exitCode = await main(process.argv.slice(2))
}
