// ════════════════════════════════════════════════════════════════════════════
//  sigma · run-time dependencies
// ════════════════════════════════════════════════════════════════════════════
//
//  The plugin ships no node_modules, so the TypeScript compiler API (pinned in
//  tools/sigma/package.json + lockfile) is found, in order, in:
//    1. tools/sigma/node_modules              (CI, development: `npm ci --prefix tools/sigma`)
//    2. $GRIMOIRE_SIGMA_DEPS/node_modules     (an explicit cache)
//    3. <user cache>/grimoire/sigma-deps/<lockfile hash>/node_modules
//  and installed into 3 with `npm ci --omit=dev` (integrity-checked against the lockfile) when
//  none has it. Comparing two captures never needs it: only a build reads the project's code.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type TS from 'typescript'
import { useTypeScript } from './ts-api.ts'

/** tools/sigma/: the built file's own folder, where its package.json and lockfile are. */
const SIGMA_HOME = path.dirname(fileURLToPath(import.meta.url))
const SIGMA_LOCK = path.join(SIGMA_HOME, 'package-lock.json')

const sigmaLockHash = (): string => createHash('sha256').update(readFileSync(SIGMA_LOCK)).digest('hex').slice(0, 12)
const hasSigmaDeps = (dir: string): boolean => existsSync(path.join(dir, 'typescript', 'package.json'))

/** Where the dependencies are installed when tools/sigma/node_modules has none. */
export function sigmaCacheDir(): string {
  if (process.env.GRIMOIRE_SIGMA_DEPS) return process.env.GRIMOIRE_SIGMA_DEPS
  const base = process.env.XDG_CACHE_HOME || (process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Caches') : path.join(homedir(), '.cache'))
  return path.join(base, 'grimoire', 'sigma-deps', sigmaLockHash())
}

/** The node_modules that holds the dependencies, or null when none does yet. */
export function findSigmaDeps(): string | null {
  for (const dir of [path.join(SIGMA_HOME, 'node_modules'), path.join(sigmaCacheDir(), 'node_modules')]) if (hasSigmaDeps(dir)) return dir
  return null
}

export function installSigmaDeps(log: (line: string) => void = () => {}): string {
  const dir = sigmaCacheDir()
  mkdirSync(dir, { recursive: true })
  copyFileSync(path.join(SIGMA_HOME, 'package.json'), path.join(dir, 'package.json'))
  copyFileSync(SIGMA_LOCK, path.join(dir, 'package-lock.json'))
  log(`installing the TypeScript compiler API (~25 MB) into ${dir}`)
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const r = spawnSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts', '--prefix', dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const nm = path.join(dir, 'node_modules')
  if (r.status !== 0 || !hasSigmaDeps(nm)) throw new Error(`could not install the TypeScript compiler API (npm ci in ${dir} exited ${r.status}): ${(r.stderr || r.error?.message || '').trim().slice(-400)}\nInstall it by hand: npm ci --omit=dev --prefix "${dir}"`)
  return nm
}

/** Loads the compiler API (installing it on first use unless `install` is false) and makes it the one every module reads. */
export async function loadTypeScript({ install = true, log }: { install?: boolean; log?: (line: string) => void } = {}): Promise<typeof TS> {
  const nm = findSigmaDeps() ?? (install ? installSigmaDeps(log) : null)
  if (!nm) throw new Error('the TypeScript compiler API is not installed: run a build once (it installs it) or `npm ci --prefix tools/sigma`')
  const loaded = (await import(pathToFileURL(path.join(nm, 'typescript', 'lib', 'typescript.js')).href)) as { default: typeof TS }
  useTypeScript(loaded.default)
  return loaded.default
}
