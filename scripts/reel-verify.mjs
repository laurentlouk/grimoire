#!/usr/bin/env node
// grimoire · reel's local verification behind a stamp: the tests hosted CI may skip, run on the
// owner's Mac with nothing skipped.
//
//   npm run reel:verify   (or: node scripts/reel-verify.mjs)
//
// On a clean tree only (the stamp certifies the committed tree), it runs reel's tests
// (tools/reel/tests/*.test.mjs) with REEL_VERIFY=1: a test that needs Chrome, FFmpeg, Python or
// Kokoro fails without it, instead of skipping. A full render waits, as every render does, while a
// lock file named in REEL_WAIT_LOCKS exists.
// Then, only when the committed tree is the one the run started on and the worktree still clean,
// it writes tools/reel/.verify-green (gitignored): the tree hash, then a line on what ran. The old
// stamp goes first, so a failed or refused run never leaves one behind.
// Exit 0 when stamped, 1 when the tests failed or the tree changed, 2 on a bad call or a dirty tree.

import { spawn, execFileSync } from 'node:child_process'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const STAMP = 'tools/reel/.verify-green'
const USAGE = 'usage: npm run reel:verify'

/**
 * Runs the verification of the grimoire checkout at `root`. `git(args)` runs git there and returns
 * its trimmed output; `run(file, args, { cwd, env })` runs the tests, their output shown, and resolves
 * to their exit code; `log` prints a line. Resolves to the exit code.
 */
export async function runVerify({ root, argv, env, git, run, log }) {
  const stampFile = path.join(root, STAMP)
  rmSync(stampFile, { force: true })
  if (argv.length > 0) {
    log(`reel:verify: it takes no argument: ${argv.join(' ')}\n${USAGE}`)
    return 2
  }
  const dirty = git(['status', '--porcelain'])
  if (dirty !== '') {
    log(`reel:verify: the tree has uncommitted changes: commit everything first, the stamp certifies the committed tree:\n  ${dirty.split('\n').join('\n  ')}`)
    return 2
  }
  const tree = git(['rev-parse', 'HEAD^{tree}'])
  const tests = readdirSync(path.join(root, 'tools', 'reel', 'tests'))
    .filter((file) => file.endsWith('.test.mjs'))
    .sort()
    .map((file) => `tools/reel/tests/${file}`)
  log(`reel:verify: reel's tests, nothing skipped (${tests.length} files)`)
  const code = await run(process.execPath, [path.join(root, 'scripts', 'run-tests.mjs'), ...tests], { cwd: root, env: { ...env, REEL_VERIFY: '1' } })
  if (code !== 0) {
    log(`reel:verify: reel's tests failed (exit ${code}): no stamp`)
    return 1
  }
  const after = git(['rev-parse', 'HEAD^{tree}'])
  if (after !== tree) {
    log(`reel:verify: the committed tree was ${tree} when the run started, it is ${after}: no stamp. Commit, then run it again.`)
    return 1
  }
  const left = git(['status', '--porcelain'])
  if (left !== '') {
    log(`reel:verify: the run left uncommitted changes: no stamp.\n  ${left.split('\n').join('\n  ')}`)
    return 1
  }
  writeFileSync(stampFile, `${tree}\nreel tests: ${tests.length} files under tools/reel/tests, Chrome, FFmpeg, Python and Kokoro required\n`)
  log(`reel:verify: green, stamped ${stampFile} (tree ${tree})`)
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
