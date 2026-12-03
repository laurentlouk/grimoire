#!/usr/bin/env node
// grimoire · PreToolUse reread memo (Read). A dispatched agent that reads the same range of a file it
// already read, unchanged since, is told once to use the result it already has.
//
// Reads the PreToolUse payload on stdin ({ tool_name, tool_input, cwd, agent_id, agent_type? }).
// Only a dispatched agent's Read is judged (the input carries `agent_id`): the main session's context
// is compacted, so a re-read there is often the only way back to the text.
//   • Each Read is recorded in `.grimoire/economy/reads/<agent_id>.json`, in the project's main
//     checkout: its key (path, offset, limit, pages) and the file's fingerprint (size, mtime).
//   • The same key again, with the same fingerprint: denied once (exit 2, one line on stderr).
//   • The same call once more passes, and every later one for that key and fingerprint: the agent
//     asked twice, so the earlier result is no longer in its context.
//   • An edit (the agent's own, or anyone's) changes the fingerprint, so the next read passes.
//
// Why: in recorded runs, 13% of subagent reads repeated a range already read, unchanged, by the same
// agent. Each one adds the whole range to the context again, and every later turn pays for it.
//
// `"economy": {"rereads": "off"}` in grimoire.config.json, or `GRIMOIRE_ECONOMY=0`, turns it off.
// Malformed input, an unreadable file and any internal error exit 0 silently: the memo fails open.
import { readFileSync, writeFileSync, mkdirSync, renameSync, statSync, readdirSync, rmSync, realpathSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectRoot, economyDir } from '../../scripts/economy/paths.mjs'
import { readConfig } from '../../scripts/project-config.mjs'

const AGENT_ID = /^[A-Za-z0-9_.-]{1,128}$/
const MAX_KEYS = 4000 // one agent's distinct reads: past this the oldest half is dropped
const KEEP_MS = 7 * 86400000 // an agent's file is pruned a week after its last read

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/** The memo's mode from the merged config: 'on' (the default) or 'off'. */
export function modeOf(cfg, env = process.env) {
  if (env.GRIMOIRE_ECONOMY === '0') return 'off'
  const e = isObj(cfg) && isObj(cfg.economy) ? cfg.economy : {}
  return e.rereads === 'off' ? 'off' : 'on'
}

/** A Read's key: the file and the range asked for. */
export const keyOf = (ti) => [ti.file_path, ti.offset ?? '', ti.limit ?? '', ti.pages ?? ''].join('|')

/**
 * The verdict for one Read, and the state after it. `state.keys[key] = { fp, denied }`.
 * Pure: no file system. `fp` is null when the file cannot be read (the Read will fail on its own).
 */
export function judge(state, key, fp) {
  const keys = isObj(state) && isObj(state.keys) ? { ...state.keys } : {}
  if (!fp) return { deny: false, state: { keys } }
  const seen = keys[key]
  if (seen && seen.fp === fp && !seen.denied) {
    keys[key] = { fp, denied: true }
    return { deny: true, state: { keys } }
  }
  if (!seen || seen.fp !== fp) {
    delete keys[key] // re-inserted last: the oldest keys are the first ones dropped
    keys[key] = { fp, denied: false }
  }
  const names = Object.keys(keys)
  if (names.length > MAX_KEYS) for (const k of names.slice(0, names.length - MAX_KEYS / 2)) delete keys[k]
  return { deny: false, state: { keys } }
}

export const denyText = (file) =>
  `grimoire reread: you already read this range of ${file} in this task and the file has not changed since. ` +
  'Use that earlier result instead of reading it again. If it is no longer in your context, repeat this exact call: it will pass.'

function fingerprint(file) {
  try {
    const s = statSync(file)
    return s.isFile() ? `${s.size}:${Math.floor(s.mtimeMs)}` : null
  } catch { return null }
}

function prune(dir, now) {
  try {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      try { if (now - statSync(p).mtimeMs > KEEP_MS) rmSync(p, { force: true }) } catch {}
    }
  } catch {}
}

function main() {
  let input
  try { input = JSON.parse(readFileSync(0, 'utf8')) } catch { return 0 }
  if (!isObj(input) || input.tool_name !== 'Read') return 0
  const agent = input.agent_id
  if (typeof agent !== 'string' || !AGENT_ID.test(agent)) return 0
  const ti = isObj(input.tool_input) ? input.tool_input : {}
  if (typeof ti.file_path !== 'string' || !isAbsolute(ti.file_path)) return 0
  const root = projectRoot({ cwd: typeof input.cwd === 'string' ? input.cwd : null })
  if (modeOf(readConfig(root)) === 'off') return 0
  const dir = join(economyDir(root), 'reads')
  const file = join(dir, `${agent}.json`)
  let state = null
  try { state = JSON.parse(readFileSync(file, 'utf8')) } catch { mkdirSync(dir, { recursive: true }); prune(dir, Date.now()) }
  const v = judge(state, keyOf(ti), fingerprint(ti.file_path))
  // atomic: a parallel read of the same agent loses at most its own entry, never the file
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(v.state))
  renameSync(tmp, file)
  if (!v.deny) return 0
  process.stderr.write(denyText(ti.file_path) + '\n')
  return 2
}

// run as the hook (not imported by its tests): the plugin's path may go through a symlink
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) } catch { return false } })()
if (isMain) {
  let code = 0
  try { code = main() } catch { code = 0 }
  process.exit(code)
}
