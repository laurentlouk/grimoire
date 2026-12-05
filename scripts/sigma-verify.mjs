#!/usr/bin/env node
// grimoire · Sigma's local verification behind a stamp (spec D8a): what hosted CI never runs.
//
//   npm run sigma:verify -- --app <path> [--hub <dir> --rn-app <name> --story <id>]
//   (or: node scripts/sigma-verify.mjs …; SIGMA_APP_ROOT may name the app instead of --app)
//
// On a clean tree only (the stamp certifies the committed tree), in order, stopping at the first
// failure:
//   1. Sigma's node tests (tools/sigma/tests/*.test.mjs) with SIGMA_VERIFY=1: a test that needs
//      Sigma's dependencies or Playwright's Chromium fails without them, instead of skipping.
//   2. The React Native runtime's Jest suite (tools/sigma/app/run-tests.sh) under the app `--app`
//      names: its folder holds package.json, babel.config.js and node_modules with jest-expo.
//   3. With --hub, --rn-app and --story (all three, or none): a device smoke. `sigma capture` of
//      that one story on each device the app's capture config pins, into a temporary folder (never
//      the app's capture folder), and the story must come out captured on each.
// Then, only when the committed tree is the one the run started on and the worktree still clean,
// it writes tools/sigma/.verify-green (gitignored): the tree hash, then a line per step run. The
// old stamp goes first, so a failed or refused run never leaves one behind.
// Exit 0 when stamped, 1 when a step failed or the tree changed, 2 on a bad call or a dirty tree.

import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { hubApp, onlyPattern, readHub } from '../tools/sigma/sigma.mjs'

export const STAMP = 'tools/sigma/.verify-green'
const USAGE = 'usage: npm run sigma:verify -- --app <path> [--hub <dir> --rn-app <name> --story <id>]'

/** Why a step failed; the run stops there. */
class StepFailure extends Error {}

/**
 * Runs the verification of the grimoire checkout at `root`. `git(args)` runs git there and returns
 * its trimmed output; `run(file, args, { cwd, env })` runs a step, its output shown, and resolves to
 * its exit code; `log` prints a line. Resolves to the exit code.
 */
export async function runVerify({ root, argv, env, git, run, log }) {
  const stampFile = path.join(root, STAMP)
  rmSync(stampFile, { force: true })
  let values
  try {
    values = parseArgs({ args: argv, options: { app: { type: 'string' }, hub: { type: 'string' }, 'rn-app': { type: 'string' }, story: { type: 'string' } } }).values
  } catch (error) {
    log(`sigma:verify: ${error.message}\n${USAGE}`)
    return 2
  }
  const appGiven = values.app ?? env.SIGMA_APP_ROOT
  if (appGiven === undefined || appGiven === '') {
    log(`sigma:verify: name the React Native app whose Jest runs the runtime's tests: --app <path> or SIGMA_APP_ROOT\n${USAGE}`)
    return 2
  }
  const app = path.resolve(appGiven)
  if (!existsSync(app) || !statSync(app).isDirectory()) {
    log(`sigma:verify: --app ${app} is not a folder`)
    return 2
  }
  const smokeOptions = [values.hub, values['rn-app'], values.story]
  if (smokeOptions.some((value) => value !== undefined) && smokeOptions.some((value) => value === undefined)) {
    log(`sigma:verify: the device smoke needs --hub, --rn-app and --story together\n${USAGE}`)
    return 2
  }
  const dirty = git(['status', '--porcelain'])
  if (dirty !== '') {
    log(`sigma:verify: the tree has uncommitted changes: commit everything first, the stamp certifies the committed tree:\n  ${dirty.split('\n').join('\n  ')}`)
    return 2
  }
  const tree = git(['rev-parse', 'HEAD^{tree}'])
  const done = []
  const step = async (what, file, args, stepEnv) => {
    log(`sigma:verify: ${what}`)
    const code = await run(file, args, { cwd: root, env: { ...env, ...stepEnv } })
    if (code !== 0) throw new StepFailure(`${what} failed (exit ${code})`)
  }
  try {
    // 1. The node tests, nothing skipped.
    const testsDir = path.join(root, 'tools', 'sigma', 'tests')
    const tests = readdirSync(testsDir)
      .filter((file) => file.endsWith('.test.mjs'))
      .sort()
      .map((file) => `tools/sigma/tests/${file}`)
    await step("Sigma's node tests", process.execPath, [path.join(root, 'scripts', 'run-tests.mjs'), ...tests], { SIGMA_VERIFY: '1' })
    done.push(`node tests: ${tests.length} files under tools/sigma/tests, Chromium required`)
    // 2. The runtime's Jest, under the app.
    await step("the runtime's tests", 'bash', [path.join(root, 'tools', 'sigma', 'app', 'run-tests.sh')], { SIGMA_APP_ROOT: app })
    done.push(`runtime tests: under ${app}`)
    // 3. The device smoke, when asked.
    if (values.hub !== undefined && values['rn-app'] !== undefined && values.story !== undefined) {
      const hub = readHub(path.resolve(values.hub))
      const rnApp = hubApp(hub, values['rn-app'])
      if (rnApp.captureConfig === null) throw new StepFailure(`the device smoke: ${rnApp.name} has no capture config in the sigma block`)
      const devices = JSON.parse(readFileSync(rnApp.captureConfig, 'utf8')).devices ?? {}
      const platforms = ['ios', 'android'].filter((platform) => typeof devices[platform] === 'string' && devices[platform] !== '')
      if (platforms.length === 0) throw new StepFailure(`the device smoke: ${rnApp.captureConfig} pins no device`)
      for (const platform of platforms) {
        const out = mkdtempSync(path.join(tmpdir(), `sigma-verify-smoke-${platform}-`))
        const args = [path.join(root, 'tools', 'sigma', 'sigma.mjs'), 'capture', '--hub', hub.hub, '--app', rnApp.root, '--config', rnApp.captureConfig, '--source', 'stories', '--only', onlyPattern([values.story]), '--platform', platform, '--out', out]
        try {
          await step(`the device smoke on ${platform}`, process.execPath, args, {})
          const manifestFile = path.join(out, 'manifest.json')
          const stories = existsSync(manifestFile) ? (JSON.parse(readFileSync(manifestFile, 'utf8')).stories ?? []) : []
          const status = stories.find((entry) => entry.id === values.story && entry.platform === platform)?.status ?? 'missing'
          if (status !== 'captured') throw new StepFailure(`the device smoke on ${platform}: ${values.story} is ${status}, not captured`)
        } finally {
          rmSync(out, { recursive: true, force: true })
        }
        done.push(`device smoke ${platform}: ${values.story} captured`)
      }
    }
  } catch (error) {
    if (!(error instanceof StepFailure)) throw error
    log(`sigma:verify: ${error.message}: no stamp`)
    return 1
  }
  // The stamp, only for the tree the run started on.
  const after = git(['rev-parse', 'HEAD^{tree}'])
  if (after !== tree) {
    log(`sigma:verify: the committed tree was ${tree} when the run started, it is ${after}: no stamp. Commit, then run it again.`)
    return 1
  }
  const left = git(['status', '--porcelain'])
  if (left !== '') {
    log(`sigma:verify: the run left uncommitted changes: no stamp.\n  ${left.split('\n').join('\n  ')}`)
    return 1
  }
  writeFileSync(stampFile, `${[tree, ...done].join('\n')}\n`)
  log(`sigma:verify: green, stamped ${stampFile} (tree ${tree})`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  process.exitCode = await runVerify({
    root,
    argv: process.argv.slice(2),
    env: process.env,
    git: (args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd(),
    run: (file, args, options) =>
      new Promise((resolve) => {
        spawn(file, args, { cwd: options.cwd, env: options.env, stdio: 'inherit' })
          .on('error', () => resolve(127))
          .on('close', (code) => resolve(code ?? 1))
      }),
    log: (line) => process.stderr.write(`${line}\n`),
  })
}
