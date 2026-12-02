// grimoire-voice · what is said and what Claude is told, as plain functions (no `$`), so the tests
// read them without an engine. Ported from the voice prototype's speak.mjs (`plain`, `clip`,
// `spoken`, and the voice lists), with code spans and paths now left out of speech, not read aloud.
import type { VoiceMode } from '../types'

// The slash command's name. Not `voice`: Claude Code ships `/voice` (its own voice mode, `[hold|tap|off]`),
// and `$.command.register` refuses a built-in's name.
export const COMMAND = 'talk'

// The tool that lets Claude pick a voice when asked for one in words: the model has no way to run a
// mod's slash command, so `/talk voices` and `/talk use` are also a tool, answered by the same code.
export const TOOL = 'talk'
export const TOOL_NAME = 'mcp__grimoire-voice__talk'
export const TOOL_DESCRIPTION =
  `The voices grimoire-voice can read your replies in, and switching between them, as the user's /${COMMAND} voices and /${COMMAND} use do. ` +
  `Call it when the user asks for another voice (a British voice, a man's voice, Emma): "voices" lists them, grouped by accent and gender; ` +
  `"use" with a name from that list switches to it for every session and plays a sample line. Its answer is for you: tell the user what changed.`

// The mark that opens the paragraph written to be heard.
export const MARK = '🔊'

// A reply without a 🔊 paragraph is not read in full: its start is, up to this many characters.
export const FALLBACK_CHARS = 400

// The system section while voice is on: its id (the plugin's own, `<plugin>:<name>`) and its text.
export const SECTION_ID = 'grimoire-voice:spoken-paragraph'
export const SECTION =
  `Voice is on in this session: the user hears the end of your reply read aloud. ` +
  `End every reply with one last paragraph that starts with ${MARK} and is written to be heard: ` +
  `two to four short spoken sentences, with no file paths, code, symbols, markdown or lists. ` +
  `If you ask a question, say the question, your recommendation and the choices. ` +
  `Otherwise say what you did or found and what comes next. ` +
  `Write everything above that paragraph as you normally would. ` +
  `If the user asks for another voice (a British voice, a man's voice), call the ${TOOL_NAME} tool: ` +
  `"voices" lists them, then "use" with a voice's name switches to it for every session and plays a sample.`

// What the model is told when voice turns off: a thread keeps the system prompt it started with, so
// a section it was sent stays until the thread starts over, and this note says it no longer applies.
export const OFF_NOTE = `Voice is off in this session now: stop ending replies with the ${MARK} paragraph.`

// The command's first argument, lower case: ' Read ' → 'read', '' → ''.
export function subcommand(args: string): string {
  return String(args ?? '').trim().toLowerCase().split(/\s+/)[0] ?? ''
}

// What follows the first argument, as typed: 'use Bad News' → 'Bad News'.
export function argument(args: string): string {
  return String(args ?? '').trim().split(/\s+/).slice(1).join(' ')
}

// A token that names a file or folder: ~/x, ./x, ../x, /a/b, a/b/c, or dir/file.ext (a line number
// after it too). A slash command (/voice), a pair like on/off or TCP/IP, and a URL's leftovers are not.
export function isPath(token: string): boolean {
  const t = token.replace(/^[("'[{<]+/, '').replace(/[)"'\]}>.,;:!?]+$/, '')
  if (/^(~|\.{1,2})\/\S/.test(t)) return true
  if (/^\/[^/\s]+\/\S*$/.test(t)) return true
  if (/^[\w.@-]+(\/[\w.@-]+){2,}\/?(:\d+)*$/.test(t)) return true
  return /^[\w.@-]+\/[\w@-][\w.@-]*\.[A-Za-z0-9]{1,6}(:\d+)*$/.test(t)
}

// A path is left out, the punctuation that ends its sentence kept.
const dropPaths = (s: string) => s.split(/(\s+)/).map((t) => (isPath(t) ? (/[.,;:!?]+$/.exec(t)?.[0] ?? '') : t)).join('')

// Code is left out before anything else: a fenced block (to its closing fence, or to the end when it
// has none), then a span on one line, then a stray backtick.
const withoutCode = (s: string) =>
  s.replace(/^\s{0,3}(```|~~~)[\s\S]*?(^\s{0,3}\1|$(?![\s\S]))/gm, ' ')
    .replace(/(`+)[^\n]*?\1/g, ' ')
    .replaceAll('`', '')

// Markdown to something a voice can read: code (fenced or in a span), images, link targets, URLs,
// paths, tables, HTML tags and markup left out; the words of a link, a heading or emphasis kept.
export function plain(md: string): string {
  return dropPaths(
    withoutCode(String(md ?? ''))
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*([-*_])\s*(\1\s*){2,}$/gm, ' ')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
      .replace(/^\s*\|.*\|\s*$/gm, ' ')
      .replace(/\*{1,3}([^*\n]+)\*{1,3}/g, '$1')
      .replace(/(^|[^\w])_{1,2}([^_\n]+)_{1,2}(?=[^\w]|$)/g, '$1$2')
      .replace(/~~([^~]+)~~/g, '$1')
      .replaceAll(MARK, ' '),
  )
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim()
}

// The start of a text, at most `n` characters, cut after a sentence when one ends past a third of it.
export function clip(s: string, n: number): string {
  if (s.length <= n) return s
  const cut = s.slice(0, n)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return end > n / 3 ? cut.slice(0, end + 1) : `${cut}…`
}

// A mark opens a paragraph only at the start of a line: a 🔊 mentioned mid-sentence is not one.
const PARAGRAPH_MARK = new RegExp(`^[ \\t]*${MARK}`, 'gm')

// What is spoken of a reply: its last 🔊 paragraph, up to the next blank line, as plain text; without
// one, its start, cleaned and clipped; '' when there is nothing to say. A 🔊 inside code, or one that
// does not open a line, is not a paragraph's mark, and what follows the paragraph (a list, more
// text) stays on screen.
export function spoken(answer: string, fallbackChars = FALLBACK_CHARS): string {
  const text = withoutCode(String(answer ?? ''))
  const last = [...text.matchAll(PARAGRAPH_MARK)].at(-1)
  if (!last) return clip(plain(text), fallbackChars)
  const paragraph = text.slice(last.index + last[0].length).split(/\n[ \t]*\n/)[0] ?? ''
  return plain(paragraph)
}

// Why voice cannot run here, from the session's info, or null when it can: the Mac only (D10), and
// never where the audio would play on another machine (a cloud session, or a client of one).
export function whyNot(info: { platform?: string; isHosted?: boolean; isWorkspaceRemote?: boolean }): string | null {
  if (info.isHosted || info.isWorkspaceRemote)
    return 'Voice runs on the Mac you talk to, and this session runs on another machine, where the audio would play. Nothing was turned on.'
  if (info.platform !== 'macos')
    return `Voice needs macOS: speaking and listening run on the Mac itself, and this session runs on ${info.platform && info.platform !== 'unknown' ? info.platform : 'another system'}. Nothing was turned on.`
  return null
}

// What the command with no argument, or one it does not know, answers.
export function usage(mode: VoiceMode): string {
  return (
    `Voice is ${mode === 'off' ? 'off' : 'on, read-only'} in this session. /${COMMAND} read has the Mac read Claude's replies aloud; /${COMMAND} off stops. ` +
    `/${COMMAND} voices lists the voices, /${COMMAND} use <name> picks one, /${COMMAND} setup installs the natural voice.`
  )
}

// ── the natural voice and picking one (spec D4, D11) ──

// Kokoro's voice until the user picks another.
export const DEFAULT_VOICE = 'af_heart'

// The first-time question, and its two answers. Any other answer (the dialog's own text) is a no.
export const ASK_YES = 'Download it'
export const ASK_NO = 'No, keep the Mac voice'
export const askKokoro = (folder: string) => `Download the natural voice (Kokoro), about 430 MB, into ${folder}?`

// The voice folder (spec: never the plugin's own folder, which an update replaces) and what is in it.
export const voiceHome = (home: string) => `${home.replace(/\/+$/, '')}/.claude/grimoire-voice`
export const kokoroFolder = (vh: string) => `${vh}/kokoro`
export const installedMarker = (vh: string) => `${vh}/kokoro/installed.json`
export const voicesFile = (vh: string) => `${vh}/kokoro/voices.txt`

// `~/x` for a path in the home folder, as the person reads it.
export const tilde = (path: string, home: string) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)

// The install, run by Node (the setup uses Node built-ins only), into the voice folder.
export const setupArgv = (root: string, vh: string) => ['node', `${root}/engine/setup.mjs`, '--home', vh]

// Kokoro for one reply: the environment's Python, isolated (-I: nothing on its path but its own),
// the reply on standard input.
export const kokoroArgv = (root: string, vh: string, voice: string) => [`${vh}/kokoro/.venv/bin/python`, '-I', `${root}/engine/kokoro-say.py`, '--home', vh, '--voice', voice]

// The last line a process wrote, to say why it failed.
export const lastLine = (text: string) => String(text ?? '').trim().split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? ''

// Kokoro names a voice <accent><gender>_<name>: af_heart is American, female, Heart.
const KOKORO_GROUPS = [['af', 'American female'], ['am', 'American male'], ['bf', 'British female'], ['bm', 'British male']] as const

// Kokoro's voices, one per line of the voices file setup.mjs writes.
export function kokoroVoices(file: string): string[] {
  return String(file ?? '').split('\n').map((v) => v.trim()).filter((v) => /^[a-z]{2}_[a-z]+$/.test(v))
}

// What a Kokoro voice is, in words: 'bf_emma' → 'British female'.
export const kokoroKind = (voice: string) => KOKORO_GROUPS.find(([p]) => voice.startsWith(`${p}_`))?.[1] ?? 'another language'

// Kokoro's voices grouped American / British × female / male, then the other languages'.
export function listKokoro(voices: readonly string[], current: string): string {
  const named = (vs: readonly string[]) => vs.map((v) => (v === current ? `${v} (current)` : v)).join(', ')
  const lines = KOKORO_GROUPS.map(([p, label]) => [label, voices.filter((v) => v.startsWith(`${p}_`))] as const)
    .filter(([, vs]) => vs.length > 0)
    .map(([label, vs]) => `${label}: ${named(vs)}`)
  const others = voices.filter((v) => kokoroKind(v) === 'another language')
  if (others.length > 0) lines.push(`Other languages: ${named(others)}`)
  return lines.join('\n')
}

// A Kokoro voice by its name or its last part: 'bf_emma', 'Emma' and 'emma' are bf_emma.
export function findKokoro(voices: readonly string[], wanted: string): string | undefined {
  const w = wanted.trim().toLowerCase()
  return voices.find((v) => v === w) ?? voices.find((v) => v.split('_')[1] === w)
}

// A Mac voice as `say -v ?` lists it: its name (spaces allowed) and its locale.
export type MacVoice = { name: string; locale: string }

export function macVoices(sayList: string): MacVoice[] {
  return String(sayList ?? '')
    .split('\n')
    .map((line) => /^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ name: m[1]!.trim(), locale: m[2]! }))
}

// The Mac lists no gender, so its English voices are grouped by accent alone; the other languages'
// are counted, not listed.
const MAC_ACCENTS = [['en_US', 'American'], ['en_GB', 'British'], ['en_AU', 'Australian'], ['en_IE', 'Irish'], ['en_IN', 'Indian'], ['en_ZA', 'South African']] as const

export function listMac(voices: readonly MacVoice[], current: string | undefined): string {
  const named = (vs: readonly MacVoice[]) => vs.map((v) => (v.name === current ? `${v.name} (current)` : v.name)).join(', ')
  const accent = (locale: string) => MAC_ACCENTS.find(([l]) => l === locale)?.[1] ?? 'Other'
  const english = voices.filter((v) => v.locale.startsWith('en_'))
  const lines = [...MAC_ACCENTS.map(([, label]) => label), 'Other']
    .map((label) => [label, english.filter((v) => accent(v.locale) === label)] as const)
    .filter(([, vs]) => vs.length > 0)
    .map(([label, vs]) => `${label} English: ${named(vs)}`)
  const others = voices.length - english.length
  if (others > 0) lines.push(`And ${others} in other languages (say -v '?' lists them).`)
  return lines.join('\n')
}

// A Mac voice by its full name, or by the name before its variant ('Eddy' for 'Eddy (English (US))'),
// an English one first. Its exact name is what the system speaks with.
export function findMac(voices: readonly MacVoice[], wanted: string): MacVoice | undefined {
  const w = wanted.trim().toLowerCase()
  const short = (v: MacVoice) => v.name.toLowerCase().split(' (')[0]
  return voices.find((v) => v.name.toLowerCase() === w) ?? voices.find((v) => short(v) === w && v.locale.startsWith('en_')) ?? voices.find((v) => short(v) === w)
}

// The line a newly picked voice says: 'bf_emma' → Emma, 'Eddy (English (US))' → Eddy.
export function sampleLine(voice: string): string {
  const name = voice.split(' (')[0]!.replace(/^[a-z]{2}_/, '')
  return `Hi, this is ${name.charAt(0).toUpperCase()}${name.slice(1)}. I'll read my replies to you from now on.`
}
