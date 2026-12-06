#!/usr/bin/env node
// grimoire · PostToolUse pick record (AskUserQuestion). The factory asks the owner to pick A, B or
// neither; this hook writes the answer to docs/prototypes/<id>/pick.json, the file the pick gate
// (pick-gate.mjs) reads before a build on a prototype's spec may launch.
//
// Reads the PostToolUse payload on stdin ({ tool_name, tool_input: { questions }, tool_response:
// { questions, answers, annotations? }, cwd }).
//   • It acts on a question whose header is "Factory pick" and whose text names docs/prototypes/<id>
//     (relative to the project, or by absolute path). Every other question passes in silence.
//   • It writes only in <root>/docs/prototypes/<id> (pick-roots.mjs: the base, CLAUDE_PROJECT_DIR
//     else cwd, and its repository's worktrees), where the guard protects pick.json. A folder named
//     anywhere else records nothing.
//   • The answer is read from tool_response.answers["<question text>"]: an offered label (A, B or
//     Neither, in any case), or a typed answer that starts with one, then a separator and notes
//     ("Neither: too slow"). Notes also come from tool_response.annotations["<question text>"].notes.
//   • It writes { schema: 1, prototype, pick: "a" | "b" | "neither", notes, at, via: "AskUserQuestion" },
//     atomically, over any earlier pick.
//   • A factory pick question it cannot read (no answer, an answer that is no offered pick, a
//     multi-select question, no prototype folder in the project) writes nothing and exits 2 with
//     one line, so the session learns that no pick was recorded and asks again. The gate then
//     still refuses.
// The guard refuses every tool's write to pick.json (guard.mjs), so this hook is its only writer.
import { readFileSync, writeFileSync, renameSync, statSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isPickFolder, pickBase, projectRoots, withinRoots } from './pick-roots.mjs'

export const HEADER = 'Factory pick'
const NAMED = /(\/[^\s()"'`<>]*\/)?docs\/prototypes\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})/g
const LABELS = { a: 'a', b: 'b', neither: 'neither' }
const TYPED = /^(a|b|neither)\s*(?:[:;,.·–—-]\s*|$)([\s\S]*)$/i

class NoPick extends Error {}
const noPick = (why) => { throw new NoPick(`grimoire pick: no pick recorded: ${why}; ask the factory pick question again (header "Factory pick", options A, B and Neither)`) }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const isDir = (p) => { try { return statSync(p).isDirectory() } catch { return false } }
const parseMaybe = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return v } }

/** The prototype a question names: { id, prefix } from its first docs/prototypes/<id>, or null. */
export function namedPrototype(text) {
  const found = [...String(text).matchAll(NAMED)].map((m) => ({ prefix: m[1] ?? null, id: m[2].replace(/\.+$/, '') }))
  if (found.length === 0) return null
  if (new Set(found.map((f) => f.id)).size > 1) noPick(`the question names more than one prototype (${[...new Set(found.map((f) => f.id))].join(', ')})`)
  return found.find((f) => f.prefix) ?? found[0]
}

/** The pick and notes in one answer, given the picks the question offered. */
export function readAnswer(answer, offered) {
  const said = answer.trim()
  const label = LABELS[said.toLowerCase()]
  if (label) return offered.has(label) ? { pick: label, typed: null } : noPick(`the answer "${said}" was not offered`)
  const m = said.match(TYPED)
  if (!m) return noPick(`the answer "${said.slice(0, 80)}" is not A, B or Neither`)
  const pick = LABELS[m[1].toLowerCase()]
  if (!offered.has(pick)) noPick(`the answer "${said.slice(0, 80)}" picks ${pick}, which was not offered`)
  return { pick, typed: m[2].trim() || null }
}

/** pick.json's content for one payload, or null when the payload holds no factory pick question. */
export function record(input, env = process.env, now = new Date()) {
  if (!isObj(input) || input.tool_name !== 'AskUserQuestion') return null
  const ti = parseMaybe(input.tool_input)
  const questions = isObj(ti) && Array.isArray(ti.questions) ? ti.questions.filter(isObj) : []
  const picks = questions.filter((q) => typeof q.header === 'string' && q.header.trim() === HEADER && typeof q.question === 'string')
  const named = picks.map((q) => ({ q, at: namedPrototype(q.question) })).filter((p) => p.at !== null)
  if (named.length === 0) return null
  if (named.length > 1) noPick('more than one factory pick question was asked at once')
  const { q, at } = named[0]
  if (q.multiSelect === true) noPick('the factory pick question allowed several answers; it must be single-select')

  const response = parseMaybe(input.tool_response)
  if (!isObj(response) || !isObj(response.answers)) noPick('the tool response carries no answers')
  const answers = response.answers
  let answer = answers[q.question]
  if (answer === undefined && questions.length === 1 && Object.keys(answers).length === 1) answer = Object.values(answers)[0]
  if (Array.isArray(answer) && answer.length === 1) answer = answer[0]
  if (typeof answer !== 'string' || answer.trim() === '') noPick('the owner\'s answer to the factory pick question is missing')

  const offered = new Set((Array.isArray(q.options) ? q.options : []).map((o) => (isObj(o) && typeof o.label === 'string' ? LABELS[o.label.trim().toLowerCase()] : undefined)).filter(Boolean))
  if (offered.size === 0) noPick('the question offers none of A, B and Neither as an option label')
  const { pick, typed } = readAnswer(answer, offered)
  const annotation = isObj(response.annotations) && isObj(response.annotations[q.question]) ? response.annotations[q.question].notes : null
  const notes = [typed, typeof annotation === 'string' ? annotation.trim() : null].filter((n) => n).join('\n') || null

  const cwd = typeof input.cwd === 'string' && path.isAbsolute(input.cwd) ? input.cwd : null
  const roots = projectRoots(cwd, env)
  const outside = `outside the project (CLAUDE_PROJECT_DIR, else the session's folder, and its repository's worktrees), where the guard does not protect pick.json`
  if (at.prefix && !withinRoots(at.prefix, roots)) noPick(`the question names ${at.prefix}docs/prototypes/${at.id}, which is ${outside}`)
  const starts = at.prefix ? [at.prefix] : [pickBase(cwd, env), cwd].filter((r) => typeof r === 'string' && path.isAbsolute(r))
  let folder = null
  for (const start of starts) {
    for (let dir = path.resolve(start); withinRoots(dir, roots); dir = path.dirname(dir)) { // up to the project's top, never past it
      const p = path.join(dir, 'docs', 'prototypes', at.id)
      if (isDir(p) && isPickFolder(p, at.id, roots)) { folder = p; break }
      if (at.prefix || path.dirname(dir) === dir) break
    }
    if (folder) break
  }
  if (folder === null) noPick(`docs/prototypes/${at.id}/ does not exist in the project`)
  return { folder, pick: { schema: 1, prototype: at.id, pick, notes, at: now.toISOString(), via: 'AskUserQuestion' } }
}

function write(folder, pick) {
  const file = path.join(folder, 'pick.json')
  const tmp = path.join(folder, `.pick.json.${process.pid}.tmp`)
  try {
    writeFileSync(tmp, `${JSON.stringify(pick, null, 2)}\n`)
    renameSync(tmp, file)
  } catch (e) {
    rmSync(tmp, { force: true })
    noPick(`${path.join('docs', 'prototypes', pick.prototype, 'pick.json')} could not be written (${e.code ?? e.message})`)
  }
}

function main() {
  let raw = ''
  try { raw = readFileSync(0, 'utf8') } catch { /* no input */ }
  try {
    let input
    try { input = JSON.parse(raw) } catch {
      if (raw.includes(HEADER)) noPick('the hook could not read its input')
      return 0
    }
    const out = record(input)
    if (out !== null) write(out.folder, out.pick)
    return 0
  } catch (e) {
    if (!(e instanceof NoPick) && !raw.includes(HEADER)) return 0
    const line = e instanceof NoPick ? e.message : `grimoire pick: no pick recorded: the pick hook failed (${String(e?.message ?? e)})`
    process.stderr.write(`${line.replace(/\s+/g, ' ')}\n`)
    return 2
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main())
