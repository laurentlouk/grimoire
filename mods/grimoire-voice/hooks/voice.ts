// grimoire-voice · what is said and what Claude is told, as plain functions (no `$`), so the tests
// read them without an engine. Ported from the voice prototype's speak.mjs (`plain`, `clip`,
// `spoken`), with code spans and paths now left out of speech, not read aloud.
import type { VoiceMode } from '../types'

// The slash command's name. Not `voice`: Claude Code ships `/voice` (its own voice mode, `[hold|tap|off]`),
// and `$.command.register` refuses a built-in's name.
export const COMMAND = 'talk'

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
  `Write everything above that paragraph as you normally would.`

// What the model is told when voice turns off: a thread keeps the system prompt it started with, so
// a section it was sent stays until the thread starts over, and this note says it no longer applies.
export const OFF_NOTE = `Voice is off in this session now: stop ending replies with the ${MARK} paragraph.`

// The command's first argument, lower case: ' Read ' → 'read', '' → ''.
export function subcommand(args: string): string {
  return String(args ?? '').trim().toLowerCase().split(/\s+/)[0] ?? ''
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
  return `Voice is ${mode === 'off' ? 'off' : 'on, read-only'} in this session. /${COMMAND} read has the Mac read Claude's replies aloud; /${COMMAND} off stops.`
}
