#!/usr/bin/env node
// grimoire · PreToolUse pick gate (Workflow). A build launched on a prototype's spec waits for the
// owner's pick: the factory's pick question records it in docs/prototypes/<id>/pick.json
// (pick-record.mjs), and this hook refuses the launch until that pick names the spec's variant.
//
// Reads the PreToolUse payload on stdin ({ tool_name, tool_input: { scriptPath | script | name, args }, cwd }).
// Orchestrate launches Workflow({ scriptPath, args }) with args.specPath (skills/orchestrate/SKILL.md).
//   • A spec is prototype-born when it sits in docs/prototypes/<id>/, or carries the marker
//     <!-- grimoire:prototype <id> <a|b> -->. Its variant is the marker's, else its name (a-design.md).
//   • A prototype-born spec needs docs/prototypes/<id>/pick.json with `prototype` equal to <id> and
//     `pick` equal to its variant. Missing, unreadable, another pick, "neither": exit 2, one line.
//   • Any other spec, and a launch with no specPath, passes at once.
//   • The id must be a folder name (letters, digits, ".", "_", "-"; never "." or ".."), and the
//     folder must be exactly <root>/docs/prototypes/<id> in the project (pick-roots.mjs: the base,
//     CLAUDE_PROJECT_DIR else cwd, and its repository's worktrees), where the guard protects pick.json.
//     Any other folder is refused, never read, and an args.root outside the project is ignored.
// It fails closed: a prototype-born spec whose variant, folder or pick cannot be read is refused, and
// so is a payload it cannot read that names a prototype. No config key and no environment variable
// turns it off; the harness manifest (scripts/harness-manifest.mjs) shows any edit to it in CI.
import { readFileSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PROTOTYPE_ID, isPickFolder, projectRoots, withinRoots } from './pick-roots.mjs'

export const MARKER = /<!--\s*grimoire:prototype\s+(\S+)\s+(a|b)\s*-->/
const MENTION = /grimoire:prototype/
const NAMES_PROTOTYPE = /docs[\\/]+prototypes[\\/]|grimoire:prototype/i
const SEGMENT = /(?:^|[\\/])docs[\\/]+prototypes[\\/]+([^\\/]+)[\\/]/i
const PICKS = new Set(['a', 'b', 'neither'])
const MAX_SPEC = 4 * 1024 * 1024 // a spec past this is not read whole: its marker sits near the top
const FOLD = process.platform === 'darwin' || process.platform === 'win32' // case-insensitive file systems

class Refuse extends Error {}
const refuse = (why) => { throw new Refuse(`grimoire pick gate: ${why}`) }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => (FOLD ? a.toLowerCase() === b.toLowerCase() : a === b)
const isDir = (p) => { try { return statSync(p).isDirectory() } catch { return false } }

function readText(file) {
  try {
    const st = statSync(file)
    if (!st.isFile()) return null
    const text = readFileSync(file, 'utf8')
    return text.length > MAX_SPEC ? text.slice(0, MAX_SPEC) : text
  } catch { return null }
}

/** The spec's absolute path: as given when absolute, else against the first base where it exists. */
function resolveSpec(specPath, bases) {
  if (path.isAbsolute(specPath)) return path.normalize(specPath)
  const all = bases.map((b) => path.resolve(b, specPath))
  return all.find((p) => existsSync(p)) ?? all[0] ?? path.resolve(specPath)
}

/**
 * The prototype folder `docs/prototypes/<id>/`: the spec's own, else one found above it or under a
 * base. Only `<root>/docs/prototypes/<id>` counts (`isFolder`): `{ folder }`, else `{ outside }`
 * when the only one found is elsewhere, else `{}`.
 */
function findFolder(id, spec, fromPath, bases, isFolder) {
  if (fromPath) {
    const m = spec.match(new RegExp(`^(.*?[\\\\/])?docs[\\\\/]+prototypes[\\\\/]+${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\\\/])`, FOLD ? 'i' : ''))
    if (m) return isFolder(m[0]) ? { folder: m[0] } : { outside: m[0] }
  }
  let outside = null
  const seen = (p) => { if (!isDir(p)) return false; if (isFolder(p)) return true; outside ??= p; return false }
  for (let dir = path.dirname(spec); ; dir = path.dirname(dir)) {
    const p = path.join(dir, 'docs', 'prototypes', id)
    if (seen(p)) return { folder: p }
    if (path.dirname(dir) === dir) break
  }
  for (const base of bases) {
    const p = path.join(base, 'docs', 'prototypes', id)
    if (seen(p)) return { folder: p }
  }
  return outside ? { outside } : {}
}

/** The gate's verdict on one payload: null to pass, else it throws Refuse. */
export function judge(input, env = process.env) {
  if (!isObj(input)) return null
  if (typeof input.tool_name === 'string' && input.tool_name !== 'Workflow') return null
  const ti = isObj(input.tool_input) ? input.tool_input : {}
  let args = ti.args
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch {
      if (NAMES_PROTOTYPE.test(args)) refuse('this launch names a prototype, but its args do not parse, so its spec cannot be checked')
      return null
    }
  }
  const specPath = isObj(args) ? args.specPath : undefined
  if (typeof specPath !== 'string' || specPath.trim() === '') {
    if (NAMES_PROTOTYPE.test(JSON.stringify(args ?? null))) refuse('this launch names a prototype but carries no specPath, so its pick cannot be checked; launch it with args.specPath')
    return null
  }

  const cwd = typeof input.cwd === 'string' && path.isAbsolute(input.cwd) ? input.cwd : null
  let roots = null // the project's roots, read once, when a path must be placed
  const inProject = (p) => withinRoots(p, (roots ??= projectRoots(cwd, env)))
  const argRoot = isObj(args) && typeof args.root === 'string' && path.isAbsolute(args.root) ? args.root : null
  const bases = [argRoot !== null && inProject(argRoot) ? argRoot : null, cwd, env.CLAUDE_PROJECT_DIR && path.isAbsolute(env.CLAUDE_PROJECT_DIR) ? env.CLAUDE_PROJECT_DIR : null].filter(Boolean)
  const spec = resolveSpec(specPath.trim(), bases)
  const shown = specPath.trim()
  const folderId = (spec.match(SEGMENT) ?? shown.match(SEGMENT))?.[1] ?? null
  const text = readText(spec)
  const marker = text === null ? null : text.match(MARKER)
  if (text !== null && !marker && MENTION.test(text)) refuse(`${shown} mentions grimoire:prototype without a valid marker (<!-- grimoire:prototype <id> <a|b> -->), so its variant cannot be read`)
  if (folderId === null && !marker) return null // an ordinary spec: it passes at once

  const markerId = marker ? marker[1] : null
  if (folderId !== null && markerId !== null && !same(folderId, markerId)) refuse(`${shown}: the marker names ${markerId}, the folder ${folderId} (docs/prototypes/${folderId}/), so its pick cannot be placed`)
  const id = markerId ?? folderId
  for (const named of new Set([folderId, markerId].filter((x) => x !== null))) {
    if (!PROTOTYPE_ID.test(named)) refuse(`${shown} names prototype ${JSON.stringify(named)}, which is no prototype id (a folder name of letters, digits, ".", "_" and "-", never "." or ".."), so its pick cannot be placed`)
  }
  const variant = marker ? marker[2] : (path.basename(spec).match(/^(a|b)-design\.md$/i)?.[1]?.toLowerCase() ?? null)
  if (variant === null) refuse(`${shown} is in a prototype folder but is neither a-design.md nor b-design.md and carries no marker, so its variant is unknown`)

  const { folder, outside } = findFolder(id, spec, folderId !== null, bases, (p) => isPickFolder(p, id, (roots ??= projectRoots(cwd, env))))
  if (outside) refuse(`${shown} is prototype ${id}'s variant ${variant}, but its folder ${outside} is not docs/prototypes/${id} at the top of the project: it is outside the project (CLAUDE_PROJECT_DIR, else the session's folder, and its repository's worktrees), or below its top, where the guard does not protect pick.json; launch it from the project that holds the prototype`)
  if (!folder) refuse(`${shown} is prototype ${id}'s variant ${variant}, but no docs/prototypes/${id}/ was found to hold its pick`)
  const pickRel = `docs/prototypes/${id}/pick.json`
  const ask = `ask the owner the factory pick question (header "Factory pick") and launch variant ${variant} only after they pick it`
  let raw
  try { raw = readFileSync(path.join(folder, 'pick.json'), 'utf8') } catch { refuse(`no pick yet: ${pickRel} is missing, so variant ${variant} of ${shown} cannot launch; ${ask}`) }
  let pick
  try { pick = JSON.parse(raw) } catch { refuse(`${pickRel} does not parse, so the pick for variant ${variant} cannot be read; ${ask}`) }
  if (!isObj(pick) || typeof pick.prototype !== 'string' || !same(pick.prototype, id)) refuse(`${pickRel} is not the pick for prototype ${id}; ${ask}`)
  if (typeof pick.pick !== 'string' || !PICKS.has(pick.pick)) refuse(`${pickRel} holds no pick of "a", "b" or "neither"; ${ask}`)
  if (pick.pick !== variant) refuse(`the owner picked "${pick.pick}" in ${pickRel}, so variant ${variant} of ${shown} cannot launch`)
  return null
}

function main() {
  let raw = ''
  try { raw = readFileSync(0, 'utf8') } catch { /* no input: nothing to judge */ }
  try {
    let input
    try { input = JSON.parse(raw) } catch {
      if (NAMES_PROTOTYPE.test(raw)) refuse('the launch payload does not parse but names a prototype, so its pick cannot be checked')
      return 0
    }
    judge(input)
    return 0
  } catch (e) {
    if (e instanceof Refuse) { process.stderr.write(`${e.message.replace(/\s+/g, ' ')}\n`); return 2 }
    if (/specPath|docs[\\/]+prototypes[\\/]|grimoire:prototype/i.test(raw)) { process.stderr.write(`grimoire pick gate: the gate failed (${String(e?.message ?? e).replace(/\s+/g, ' ')}), so this launch is refused\n`); return 2 }
    return 0
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main())
