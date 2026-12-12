// grimoire-voice · what is said and what Claude is told, as plain functions (no `$`), so the tests
// read them without an engine. Ported from the voice prototype's speak.mjs (`plain`, `clip`,
// `spoken`, and the voice lists), with code spans and paths now left out of speech, not read aloud.
import type { Band, BandMode, MeterProps, Mic, Speaker, VoiceMode } from '../types'

// The slash command's name. Not `voice`: Claude Code ships `/voice` (its own voice mode, `[hold|tap|off]`),
// and `$.command.register` refuses a built-in's name.
export const COMMAND = 'talk'

// The tool that lets Claude pick a voice when asked for one in words: the model has no way to run a
// mod's slash command, so `/talk voices` and `/talk use` are also a tool, answered by the same code.
export const TOOL = 'talk'
export const TOOL_NAME = 'mcp__grimoire-voice__talk'
export const TOOL_DESCRIPTION =
  `The voices grimoire-voice can read your replies in, and switching between them, as the user's /${COMMAND} voices and /${COMMAND} use do. ` +
  `Call it when the user asks for another voice (a man's voice, a calmer voice, Grace): "voices" lists them, grouped by kind; ` +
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
  `The user may answer by voice, and a spoken answer can arrive cut off mid-sentence: ` +
  `if their message stops mid-sentence, reply only "${MARK} Go on." and do nothing else, no tool call and no action, so they can finish. ` +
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

// What the command answers to an argument it does not know: what is on, and the commands.
export function usage(mode: VoiceMode, isAlwaysOn = false): string {
  const now = mode === 'off' ? 'off' : mode === 'read' ? 'on, read-only' : 'on, speaking and listening'
  return (
    `Voice is ${now} in this session. Always on is ${isAlwaysOn ? 'on' : 'off'}. /${COMMAND} reads Claude's replies aloud and listens for your answers; /${COMMAND} read only reads them; /${COMMAND} off stops. ` +
    `/${COMMAND} always turns voice on by itself in every new session, and /${COMMAND} always off stops that. ` +
    `/${COMMAND} voices lists the voices, /${COMMAND} use <name> picks one, /${COMMAND} setup installs the natural voice, and /${COMMAND} setup parakeet the ears that write down your answers. ` +
    `/${COMMAND} pause sets how long a pause sends your answer, and /${COMMAND} band off hides the band above the prompt. ` +
    `/${COMMAND} ask-on-roast brings back the roast's offer of voice after "${ROAST_NEVER}".`
  )
}

// What /talk always and /talk always off say (spec D1). The setting is for sessions that start from
// now on; this one is as it is.
export function alwaysText(isOn: boolean, isOffHere: boolean): string {
  if (!isOn) return `Always on is off: a new session starts with voice off, and /${COMMAND} turns it on. Sessions where voice is on keep it.`
  return (
    `Always on: every session you start from now on, on this Mac, turns voice on by itself, speaking and listening, as /${COMMAND} does. ` +
    `/${COMMAND} always off stops that.${isOffHere ? ` /${COMMAND} turns it on in this session.` : ''}`
  )
}

// What the transcript says when always on has turned voice on at a session's start.
export const ALWAYS_NOTE = `Always on (/${COMMAND} always off stops it).`

// What turning voice on says, read-only or listening too.
export const READ_ON = `Voice on, read-only: each reply now ends with a short paragraph read aloud. Typing a prompt stops the voice; /${COMMAND} off turns it off.`
export const TALK_ON =
  `Voice on: each reply now ends with a short paragraph read aloud, then the Mac listens for your answer, on this Mac only, and sends it once you pause. ` +
  `While Claude works it listens only for stop, wait, hold on, hang on or pause, which interrupt it. ` +
  `Typing a prompt stops the voice; /${COMMAND} read only reads, /${COMMAND} off turns voice off.`

// What turning voice on adds when another session holds the microphone (spec D7): it comes here
// with this session's next reply.
export const MIC_ELSEWHERE = `Another session has the microphone now: it comes here once this session's next reply is read.`

// ── the natural voice and picking one (spec D4, D11) ──

// The natural voice: Kitten (KittenTTS 2 Mini), as Grace until the user picks another of its voices.
export const DEFAULT_KITTEN = 'grace'

// The first-time question, and its answers. Any other answer (the dialog's own text) is a no. Asked
// of someone Kokoro read to (grimoire-voice before 0.5.0), it says Kokoro is gone, and where its
// folder is: the plugin never removes what is in the voice folder.
export const ASK_YES = 'Download it'
export const ASK_NO = 'No, keep the Mac voice'
export const askKitten = (folder: string, oldKokoro?: string) =>
  oldKokoro
    ? `grimoire-voice no longer uses Kokoro: the natural voice is now Grace, from KittenTTS 2 Mini (Apache 2.0). Download it, about 300 MB, into ${folder}? Until it is ready the Mac voice reads replies. Kokoro's folder, ${oldKokoro}, is no longer used and can be removed.`
    : `Download the natural voice (Grace, from KittenTTS 2 Mini, Apache 2.0), about 300 MB, into ${folder}?`
// The first time voice turns on, grimoire's default install is both engines: the natural voice and
// the ears. One question asks for both (Kitten's alone when Parakeet is on disk already), and a yes
// installs Kitten, then Parakeet.
export const FIRST_YES = 'Download both'
export const FIRST_NO = "No, keep the Mac voice and Apple's words"
export const askFirst = (kitten: string, parakeet: string) =>
  `Download the natural voice (Grace, from KittenTTS 2 Mini, Apache 2.0), about 300 MB, into ${kitten}, and Parakeet (NVIDIA, CC BY 4.0), about 640 MB, into ${parakeet}, which writes down your answers on this Mac more accurately than Apple's recognizer?`
export const DOWNLOADING_BOTH =
  "The natural voice (Grace, from Kitten) and Parakeet are downloading, one after the other; until each is ready, the Mac voice reads replies and Apple's recognizer writes down your answers."
export const NO_BOTH = `The Mac voice reads replies and Apple's recognizer writes down your answers; /${COMMAND} setup offers the natural voice again, and /${COMMAND} setup parakeet Parakeet.`
// What someone Kokoro read to is told when Kitten is installed already: it reads from now on.
export const KOKORO_GONE_KITTEN_READS = (voice: string, oldKokoro: string) =>
  `grimoire-voice no longer uses Kokoro: Kitten, installed already, reads replies from now on, as ${voice}. Kokoro's folder, ${oldKokoro}, is no longer used and can be removed.`
// What `/talk setup kokoro` answers now.
export const KOKORO_GONE = `Kokoro is no longer part of grimoire-voice: the natural voice is Kitten, and /${COMMAND} setup installs it.`
// The ears' question (`/talk setup parakeet`), and its answers.
export const EARS_YES = 'Download it'
export const EARS_NO = "No, keep Apple's words"
export const askParakeet = (folder: string) =>
  `Download Parakeet (NVIDIA, CC BY 4.0), about 640 MB, into ${folder}? It writes down each answer again once you pause, on this Mac, more accurately than Apple's recognizer, in English, French and 23 other European languages.`

// The voice folder (spec: never the plugin's own folder, which an update replaces) and what is in it.
export const voiceHome = (home: string) => `${home.replace(/\/+$/, '')}/.claude/grimoire-voice`
export const kittenFolder = (vh: string) => `${vh}/kitten`
export const kittenMarker = (vh: string) => `${vh}/kitten/installed.json`
export const kittenVoicesFile = (vh: string) => `${vh}/kitten/voices.txt`
// Where Kokoro was, before 0.5.0: named to its user, never touched.
export const kokoroFolder = (vh: string) => `${vh}/kokoro`
// The ears (Parakeet): installed beside the natural voice, and used by every listener once its install is done.
export const parakeetFolder = (vh: string) => `${vh}/parakeet`
export const parakeetMarker = (vh: string) => `${vh}/parakeet/installed.json`
export const parakeetSetupArgv = (root: string, vh: string) => setupArgv(root, vh, 'parakeet')

// `~/x` for a path in the home folder, as the person reads it.
export const tilde = (path: string, home: string) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)

// An engine's install, run by Node (the setup uses Node built-ins only), into the voice folder.
export const setupArgv = (root: string, vh: string, engine: 'kitten' | 'parakeet' = 'kitten') => ['node', `${root}/engine/setup.mjs`, '--engine', engine, '--home', vh]

// The natural voice for one reply: the environment's Python, the reply on standard input. The script's
// file comes right after the interpreter, so Claude Code's security mod reads what follows as the
// script's data. With a flag there (`-I`), it took every argument and the reply for text handed
// to Python to run, and refused the voice whenever one repeated a word of the model's own calls: the
// voice of a `talk use` call, so its sample was read by the Mac voice.
export const kittenArgv = (root: string, vh: string, voice: string) => [`${vh}/kitten/.venv/bin/python`, `${root}/engine/kitten-say.py`, '--home', vh, '--voice', voice]

// What `-I` did, set in a natural voice's environment: nothing on Python's path but its own (not the
// script's folder, not the user's site, not the host's PYTHONPATH or PYTHONHOME; Python reads an
// empty variable as unset).
export const PYTHON_ENV: Readonly<Record<string, string>> = { PYTHONSAFEPATH: '1', PYTHONNOUSERSITE: '1', PYTHONPATH: '', PYTHONHOME: '' }

// The last line a process wrote, to say why it failed.
export const lastLine = (text: string) => String(text ?? '').trim().split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? ''

// Kitten's English voices, as its model card describes them: who they sound like, by gender.
const KITTEN_KINDS: Readonly<Record<string, readonly [string, string]>> = {
  eleanor: ['Female', 'somber historian'], martha: ['Female', 'weathered radio journalist'], serena: ['Female', 'gentle yoga instructor'],
  iris: ['Female', 'hushed museum guide'], grace: ['Female', 'soothing nurse'], edith: ['Female', 'soft grandmother'],
  diana: ['Female', 'stern military officer'], otis: ['Male', 'rumbling blues musician'], vincent: ['Male', 'hushed museum guide'],
  max: ['Male', 'energetic sports announcer'], danny: ['Male', 'cheerful podcast host'],
}

// Kitten's voices, one per line of the voices file setup.mjs writes: lowercase names.
export function kittenVoices(file: string): string[] {
  return String(file ?? '').split('\n').map((v) => v.trim()).filter((v) => /^[a-z]+$/.test(v))
}

// Kitten's voices by gender, each with what it sounds like, in the model's order.
export function listKitten(voices: readonly string[], current: string): string {
  const named = (v: string) => `${v} (${KITTEN_KINDS[v]?.[1] ?? 'a voice'}${v === current ? ', current' : ''})`
  return ['Female', 'Male', 'Other']
    .map((g) => [g, voices.filter((v) => (KITTEN_KINDS[v]?.[0] ?? 'Other') === g)] as const)
    .filter(([, vs]) => vs.length > 0)
    .map(([g, vs]) => `${g}: ${vs.map(named).join(', ')}`)
    .join('\n')
}

// What a Kitten voice is, in words: 'grace' → 'female, soothing nurse'.
export const kittenKind = (voice: string) => (KITTEN_KINDS[voice] ? `${KITTEN_KINDS[voice]![0].toLowerCase()}, ${KITTEN_KINDS[voice]![1]}` : 'a voice')

// A Kitten voice by its name, in any case: 'Grace' is grace.
export function findKitten(voices: readonly string[], wanted: string): string | undefined {
  const w = wanted.trim().toLowerCase()
  return voices.find((v) => v === w)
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

// The line a newly picked voice says: 'bf_emma' → Emma, 'grace' → Grace, 'Eddy (English (US))' → Eddy.
export function sampleLine(voice: string): string {
  const name = voice.split(' (')[0]!.replace(/^[a-z]{2}_/, '')
  return `Hi, this is ${name.charAt(0).toUpperCase()}${name.slice(1)}. I'll read my replies to you from now on.`
}

// ── answering by voice (spec D3, D9, D6) ──

// The listening app, built from listen/ on this Mac the first time listening turns on, into the
// voice folder (a plugin update never replaces it). Its grants are kept under this identifier.
export const LISTEN_ID = 'local.grimoire-voice.listen'
export const listenApp = (vh: string) => `${vh}/VoiceListen.app`
export const stateFolder = (vh: string) => `${vh}/state`

// How long a pause in words sends the answer, and how long when the sentence is left open (it ends
// on "like", "because", "the": the listener's language tagger decides). Both are settings, kept for
// every session ($.store), between PAUSE_MIN and PAUSE_MAX seconds, the open one never shorter.
export const PAUSE_SECONDS = 2.5
export const OPEN_PAUSE_SECONDS = 5
export const PAUSE_MIN = 1
export const PAUSE_MAX = 15
export type Pauses = { pause: number; openPause: number }

const isPause = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= PAUSE_MIN && v <= PAUSE_MAX

// The pauses as stored, each falling back to its default when unset or out of range.
export function pausesOf(pause: unknown, openPause: unknown): Pauses {
  const p = isPause(pause) ? pause : PAUSE_SECONDS
  return { pause: p, openPause: Math.max(p, isPause(openPause) ? openPause : OPEN_PAUSE_SECONDS) }
}

// `/talk pause` with its arguments: none (null: say what they are), the pause, or the pause and the
// open one, in seconds. A pause alone keeps the open one, lengthened to it if shorter. What is not
// a number in range is a string saying what is.
export function pauseArgs(args: string, now: Pauses): Pauses | string | null {
  const given = String(args ?? '').trim().split(/\s+/).slice(1).filter(Boolean)
  if (given.length === 0) return null
  const n = given.map((g) => Number(g.replace(/s$/i, '').replace(',', '.')))
  if (given.length > 2 || !n.every(isPause)) return `A pause is a number of seconds from ${PAUSE_MIN} to ${PAUSE_MAX}: /${COMMAND} pause 2.5, or /${COMMAND} pause 2.5 5 to set the one left open too.`
  const [pause, open] = n as [number, number | undefined]
  return { pause, openPause: Math.max(pause, open ?? now.openPause) }
}

const seconds = (n: number) => `${Number(n.toFixed(2))} s`

// What /talk pause says: the pauses now, and how to change them, or that they changed.
export function pauseText(p: Pauses, isChanged: boolean): string {
  const rule = `after a ${seconds(p.pause)} pause, or ${seconds(p.openPause)} when the sentence is left open ("like", "because", "the")`
  return isChanged
    ? `From the next answer, in every session, your answer is sent ${rule}.`
    : `Your answer is sent ${rule}. /${COMMAND} pause <seconds> [<seconds left open>] changes them for every session.`
}

// build.sh builds the app, or with --check says whether the one in place is built from these sources.
export const buildArgv = (root: string, vh: string, check = false) => ['/bin/sh', `${root}/listen/build.sh`, ...(check ? ['--check'] : []), '--out', listenApp(vh), '--id', LISTEN_ID]

export const NO_TOOLS =
  `Listening needs the Xcode Command Line Tools, to build its app on this Mac, and they are not installed. ` +
  `Install them with xcode-select --install, then /${COMMAND} again; replies are read aloud meanwhile.`

// The relay between the listener and the mod. The listener is started through `open`, as an app in
// its own right: started as a child of Claude Code, macOS holds Claude Code responsible for the
// microphone and kills it (exit 134). So the relay makes a named pipe, puts `cat` on it before the
// app opens it (macOS drops what is written to a pipe nobody reads), and launches the app with its
// output on the pipe: the listener's JSON lines arrive on the relay's standard output, which
// `$.process.spawn` streams. The listener follows the relay (`--owner $$`): whatever ends the relay
// (the mod letting go of it, the module unloading) ends the listener within half a second. Once the
// app has ended, the pipe is opened once more without blocking, which frees a `cat` still waiting
// for an app that never came, with the reason when `open` failed, and is removed. The state folder
// holds what the person said (the log, the live state), so the relay makes it private first, and
// tightens one that exists already: `mkdir -p` would leave an older folder as it found it.
//   $1 the state folder, $2 the app, then the listener's own arguments
export const RELAY = [
  'umask 077',
  'state=$1 app=$2',
  'shift 2',
  'fifo=$state/listen-$$.fifo',
  'mkdir -p "$state" && chmod 700 "$state" && rm -f "$fifo" && /usr/bin/mkfifo -m 600 "$fifo" || exit 1',
  'cat "$fifo" &',
  'reader=$!',
  '{',
  '  /usr/bin/open -n -W -g -a "$app" --stdout "$fifo" --stderr "$state/listen.log" --args "$@" --owner $$',
  '  code=$?',
  '  exec 3<>"$fifo"',
  `  [ "$code" -eq 0 ] || printf '{"type":"error","message":"macOS could not start the listener (open ended with %s)."}\\n' "$code" >&3`,
  '  exec 3>&-',
  '  rm -f "$fifo"',
  '} >>"$state/listen.log" 2>&1 &',
  'wait "$reader"',
].join('\n')

// One listener, for one answer (--once), or while Claude works, for interruption words only and
// the answer they open (--interrupt-only, spec D8): the relay, the app, the pauses, the state
// folder, the session's own play folder (it plays this session's voice, never another's), the
// processes it follows besides the relay (Claude Code's, so a session that dies never leaves the
// microphone on), and, once Parakeet is installed, the ears (`earsRoot`, the plugin's folder, which
// holds the transcriber).
export const relayArgv = (vh: string, p: Pauses, owner?: string, isWork = false, key?: string, earsRoot?: string) => [
  '/bin/sh', '-c', RELAY, 'grimoire-voice-listen', stateFolder(vh), listenApp(vh),
  '--once', ...(isWork ? ['--interrupt-only'] : []), '--pause', String(p.pause), '--open-pause', String(p.openPause), '--state', stateFolder(vh),
  ...(key ? ['--play', sessionPlay(vh, key)] : []), ...(owner ? ['--owner', owner] : []),
  ...(earsRoot ? ['--parakeet', parakeetFolder(vh), '--parakeet-script', `${earsRoot}/engine/parakeet-hear.py`] : []),
]

// ── the voice through the listener (spec D5) ──

// While listening is on, the listener plays Claude's voice itself: the Mac's echo cancellation
// removes from the microphone only what the listening app plays, so a voice played by anything else
// reaches the recognizer as words. Each session has a play folder of its own, state/play/<session>/
// (its listener plays from it alone, --play), and each reply a folder in it, its id the time it was
// asked, so the newest sorts last: its words in `text` (what the listener takes for their echo), its
// sentences as the voice makes them, played in name order, then `end`. A natural voice writes a wav
// a sentence or a line (--queue), the Mac voice one aiff for the whole reply (`say -o`), each under a dot name
// first, so the listener never reads half a file.
export const sessionPlay = (vh: string, key: string) => `${stateFolder(vh)}/play/${key}`
export const playFolder = (vh: string, key: string, id: string) => `${sessionPlay(vh, key)}/${id}`
export const replyId = (now: number, n: number) => `${String(Math.max(0, Math.floor(now))).padStart(13, '0')}-${String(n % 10000).padStart(4, '0')}`

// The reply's folder, made by one process under umask 077: the state folder private first (0700,
// tightened when it exists: it holds the conversation), this session's replies before this one
// removed (one voice at a time), then this one's words. Another session's folder is left alone.
//   $1 the state folder, $2 the session's key, $3 the reply's id, $4 its words
export const PLAY = [
  'umask 077',
  'state=$1 dir=$1/play/$2 id=$3',
  'mkdir -p "$dir" && chmod 700 "$state" || exit 1',
  'for old in "$dir"/*; do [ "$old" = "$dir/$id" ] || rm -rf "$old"; done',
  'mkdir "$dir/$id" && printf \'%s\\n\' "$4" >"$dir/$id/text"',
].join('\n')
export const playArgv = (vh: string, key: string, id: string, text: string) => ['/bin/sh', '-c', PLAY, 'grimoire-voice-play', stateFolder(vh), key, id, text]

// The Mac voice into a reply's folder: the whole reply as one file, then `end`. A folder removed
// meanwhile (the voice was cut) fails the move, and nothing is left behind.
//   $1 the reply's folder, $2 the Mac voice ('' for the one set in System Settings)
export const SAY_INTO = [
  'umask 077',
  'dir=$1 voice=$2',
  'set -- -o "$dir/.mac.aiff" -f "$dir/text"',
  '[ -z "$voice" ] || set -- -v "$voice" "$@"',
  '/usr/bin/say "$@" && mv "$dir/.mac.aiff" "$dir/mac.aiff" && : >"$dir/end"',
].join('\n')
export const sayIntoArgv = (dir: string, voice?: string) => ['/bin/sh', '-c', SAY_INTO, 'grimoire-voice-say', dir, voice ?? '']
export const kittenQueueArgv = (root: string, vh: string, voice: string, dir: string) => [...kittenArgv(root, vh, voice), '--queue', dir]

// A sentence file, as the writers name them: never a dot name (one still being written).
export const isSentence = (name: string) => !name.startsWith('.') && /\.(wav|aiff?|caf)$/i.test(name)

// What the listener prints, one JSON object a line.
export type ListenerEvent =
  // voiceProcessing false: it listens without Apple's voice processing (`why`), and leaves the voice
  // to the mod
  | { type: 'ready'; onDevice?: boolean; locale?: string; voiceProcessing?: boolean; why?: string }
  | { type: 'utterance'; text: string }
  | { type: 'error'; message: string }
  | { type: 'end'; code: number }
  // the voice it plays: on, then off (read to its end, or its reply removed), cut when talked over
  | { type: 'speaking'; on: boolean; cut?: boolean; reply?: string }
  // while Claude works: an interruption word heard (spec D8), the words of it
  | { type: 'interrupt'; words?: string }

// The whole lines in what arrived so far, read as the listener's events, and the part line left
// for the next piece. A line that is not one of its events (`open`'s own words) is skipped.
export function listenerLines(text: string): { events: ListenerEvent[]; rest: string } {
  const lines = String(text ?? '').split('\n')
  const rest = lines.pop() ?? ''
  const events: ListenerEvent[] = []
  for (const line of lines) {
    try {
      const e = JSON.parse(line) as ListenerEvent
      if (e && typeof e === 'object' && ['ready', 'utterance', 'error', 'end', 'speaking', 'interrupt'].includes(e.type)) events.push(e)
    } catch {
      // not the listener's
    }
  }
  return { events, rest }
}

// How a listener ended, from its events: an answer to send; stopped from its menu (3); failed (4,
// or an error, which says why); cancelled (5); or no end line at all, a crash.
export type Heard =
  | { kind: 'sent'; text: string }
  | { kind: 'stopped' }
  | { kind: 'failed'; why: string }
  | { kind: 'cancelled' }
  | { kind: 'crashed' }

const of = <T extends ListenerEvent['type']>(events: readonly ListenerEvent[], type: T) => events.filter((e): e is Extract<ListenerEvent, { type: T }> => e.type === type)

// The hesitations a recognizer writes down, in English and French ("uh", "um", "euh", "heu",
// "hmm"), dropped from a spoken answer before it is sent, by Apple's recognizer as by Parakeet.
// - Each goes with the comma, ellipsis or dash after it, and with a comma before it.
// - "um" and "hum" are words too (German "um 5 Uhr", Portuguese "um", English "hum"): they go only
//   when a comma, an ellipsis or a dash follows, as a recognizer writes a hesitation.
// - Not "er", "mm", "ah", "eh", "ben" or "bah": a word in German, a unit, or meaningful.
// - A word joined to it by a hyphen keeps it: "uh-huh" and "mm-hmm" mean yes.
// - A hesitation that opened a sentence leaves the next word capitalized, unless that word has a
//   capital already inside it ("iPhone").
const WORDISH = String.raw`[\p{L}\p{N}'’-]`
const ALWAYS = String.raw`u+h+m*|u+m{2,}|e+r+m+|e+u+h+m*|h+e+u+|h+m+|m{3,}`
const SET_OFF = String.raw`um|hum`
const SET_OFF_BY = String.raw`\s*(?:,|…|\.{3}|—|–|-(?=\s))`
const HESITATION = new RegExp(String.raw`(,\s*)?(?<!${WORDISH})(?:(?:${ALWAYS})(?!${WORDISH})|(?:${SET_OFF})(?=${SET_OFF_BY}))(${SET_OFF_BY})?`, 'giu')
const GAP = '\u0002'
const CAPITAL = '\u0001'

export function withoutHesitations(text: string): string {
  const s = String(text ?? '')
  return s
    .replace(HESITATION, (_m, before: string | undefined, _after, offset: number) => {
      const prefix = s.slice(0, offset).trimEnd()
      return GAP + (before === undefined && (prefix === '' || /[.!?]$/.test(prefix)) ? CAPITAL : '')
    })
    .replace(new RegExp(String.raw`${CAPITAL}\s*(\p{Ll})(?=\p{Ll}*(?:[^\p{L}]|$))`, 'gu'), (_m, c: string) => c.toUpperCase())
    .replaceAll(CAPITAL, '')
    .replace(new RegExp(String.raw`^[\s${GAP}]*`, 'u'), '')
    .replace(new RegExp(String.raw`[\s${GAP}]*${GAP}(?=\s*(?:[,.!?;:…]|$))`, 'gu'), '')
    .replace(new RegExp(String.raw`[\s${GAP}]*${GAP}[\s${GAP}]*`, 'gu'), ' ')
    .trim()
}

export function heard(events: readonly ListenerEvent[]): Heard {
  const text = of(events, 'utterance').map((e) => withoutHesitations(String(e.text ?? '')).trim()).filter(Boolean).at(-1)
  if (text) return { kind: 'sent', text }
  const code = of(events, 'end').map((e) => e.code).at(-1)
  const why = of(events, 'error').map((e) => String(e.message ?? '')).at(-1)
  if (code === 3) return { kind: 'stopped' }
  if (code === 4 || why !== undefined) return { kind: 'failed', why: why || 'It could not listen.' }
  if (code !== undefined) return { kind: 'cancelled' }
  return { kind: 'crashed' }
}

// ── several sessions (spec D7) ──

// With voice on in several sessions, the microphone follows the session whose reply finished last,
// never while the person is answering the one that holds it, and voices play one at a time, in the
// order their replies finished. Three things in the state folder say so, each written with
// $.fs.write's version check (it lands only while the file stands as it was read, atomic against
// every session's), so that two sessions never both win:
//   mic.json, who holds the microphone (types, Mic). Only that session runs a listener. A reply that
//     finishes takes it, once nothing holds it back (micBlocker); /talk takes it only when it is free.
//     The taker writes session, pid and since; the holder alone writes hearing.
//   voice.json, whose voice plays now (types, Speaker): taken by a voice once its turn has come, and
//     removed by it once it ends.
//   voices/, the queue: an empty file a voice, waiting or playing, named for when its reply finished,
//     its session's pid and the session (voiceEntry), written and removed by that session, and by
//     any session once its pid has ended.
// A holder whose Claude Code has ended holds nothing (its pid, checked with kill -0), nor does a voice
// that has held voice.json for longer than any reply is read (SPEAKER_MAX_MS), nor a queued voice
// older than ENTRY_MAX_MS.
export const micFile = (vh: string) => `${stateFolder(vh)}/mic.json`
export const speakerFile = (vh: string) => `${stateFolder(vh)}/voice.json`
export const voicesFolder = (vh: string) => `${stateFolder(vh)}/voices`

// How often a session that listens looks at mic.json (it lost it, the hearing it writes, another
// session's voice to pause for), how often a waiting voice looks again, how long a voice waits at
// most for the listener of the session holding the microphone to stop, and how often it looks.
export const MIC_POLL_MS = 200
export const WAIT_MS = 250
export const QUIET_MS = 3000
export const QUIET_POLL_MS = 100
// How long the session holding the microphone must have been quiet, as a waiting session sees it
// (not hearing the person, no voice playing), before that session takes the microphone or plays a
// voice over it: the person who has just heard a reply gets a moment to start answering it.
export const SILENCE_MS = 2500
// How long a voice talked over counts as the person being heard, until the listener's live state
// says so itself: written to mic.json before that voice lets go of voice.json.
export const TALK_OVER_MS = 1000
// How long a process found alive (or ended) is taken as such before kill -0 is asked again.
export const ALIVE_MS = 1000
export const SPEAKER_MAX_MS = 120_000
export const ENTRY_MAX_MS = 600_000

// A session's id as a file name: what is not a letter, a digit, - or _ becomes _.
export const sessionKey = (session: string) => String(session ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'session'

const isWhole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0

// mic.json as read, or null when it is missing or not one (a free microphone).
export function micOf(text: string | null): Mic | null {
  try {
    const m = JSON.parse(String(text)) as Partial<Mic>
    if (!m || typeof m.session !== 'string' || !m.session || !isWhole(m.pid) || !isWhole(m.since)) return null
    return { session: m.session, pid: m.pid, since: m.since, hearing: m.hearing === true }
  } catch {
    return null
  }
}

// voice.json as read, or null when it is missing or not one (no voice plays).
export function speakerOf(text: string | null): Speaker | null {
  const m = micOf(text)
  return m ? { session: m.session, pid: m.pid, since: m.since } : null
}

// A voice's file in the queue: when its reply finished and its number in that session (replyId),
// its session's pid, and the session. The names sort in the order the replies finished.
export type VoiceEntry = { name: string; at: number; pid: number; key: string }
export const voiceEntry = (at: number, n: number, pid: number, key: string) => `${replyId(at, n)}-${pid}-${key}`
export function entryOf(name: string): VoiceEntry | null {
  const m = /^(\d{13})-\d{4}-(\d+)-([A-Za-z0-9_-]+)$/.exec(name)
  return m ? { name, at: Number(m[1]), pid: Number(m[2]), key: m[3]! } : null
}

// The owner rule (spec D7): what holds back a session whose reply has finished from taking the
// microphone, or a voice from playing, or null when nothing does. Each is read from the files, with
// any holder whose session has gone already left out: another session's voice queued before this
// one (it plays first); another session's voice playing; the session holding the microphone hearing
// the person, who is answering it. The session's own never holds it back.
export type MicBlocker = 'queue' | 'voice' | 'hearing'
export function micBlocker(session: string, now: { ahead: number; speaker: Speaker | null; mic: Mic | null }): MicBlocker | null {
  if (now.ahead > 0) return 'queue'
  if (now.speaker && now.speaker.session !== session) return 'voice'
  if (now.mic && now.mic.session !== session && now.mic.hearing) return 'hearing'
  return null
}

// Whether a listener runs: the live state fresh (written in the last STALE_MS) and not its last
// word, off. A voice waits for the listener of the session holding the microphone to stop for it.
export function isListening(live: string | null, now: number): boolean {
  try {
    const raw = JSON.parse(String(live)) as { t?: unknown; mode?: unknown }
    return now - (Number(raw.t) || 0) < STALE_MS && raw.mode !== 'off'
  } catch {
    return false
  }
}

// The state folder made private before the first file a session writes there itself (the queue,
// mic.json): 0700, tightened when it exists, as the relay and the play script do, the queue's
// folder in it.
//   $1 the state folder
export const PRIVATE = ['umask 077', 'mkdir -p "$1/voices" && chmod 700 "$1"'].join('\n')
export const privateArgv = (vh: string) => ['/bin/sh', '-c', PRIVATE, 'grimoire-voice-private', stateFolder(vh)]

// ── the band (spec D12) ──

// The listener's live state, which it writes about ten times a second while it runs:
// {"t": ms, "mode": …, "level": 0…1, "heard": "…"}, with "voiceProcessing": false while it listens
// without Apple's voice processing.
export const liveFile = (vh: string) => `${stateFolder(vh)}/live.json`

// The band is polled this often while it shows, and this often while it does not. A live state
// older than STALE_MS is a listener gone (it writes every 100 ms).
export const BAND_FAST_MS = 120
export const BAND_SLOW_MS = 1000
export const STALE_MS = 2000

// The meter's key, and what the band does once a surface has torn the meter down (ui.fault): the
// desktop app does when its frame has not loaded within 10 s, or has not answered a draw within
// 2 s. The engine draws the band once more, and draws nothing for a meter that fails again: the
// band stayed an empty box until the window was resized. So the band draws its one line on that
// surface instead, and tries the meter again METER_RETRY_MS later. Each fault that follows within
// METER_QUIET_MS of the last doubles that wait, up to METER_RETRY_MAX_MS.
export const METER_KEY = 'voice-meter'
export const METER_RETRY_MS = 3000
export const METER_RETRY_MAX_MS = 60_000
export const METER_QUIET_MS = 120_000

// When the meter last failed on a surface, how many times in a row, and until when the line stands in.
export type MeterRest = { at: number; tries: number; until: number }

export function meterRest(was: MeterRest | undefined, now: number): MeterRest {
  const tries = was !== undefined && now - was.at < METER_QUIET_MS ? was.tries + 1 : 1
  return { at: now, tries, until: now + Math.min(METER_RETRY_MAX_MS, METER_RETRY_MS * 2 ** (tries - 1)) }
}

export const BAND_OFF: Band = { mode: 'off', level: 0, heard: '' }

const LIVE_MODES: readonly BandMode[] = ['starting', 'listening', 'hearing', 'working', 'paused', 'held', 'speaking', 'error']

// What the band shows in this session. While its listener runs (since `listeningSince`), the
// listener's live state says, when it is fresh and written since that listener started; until it
// is, the listener is starting. Otherwise the Mac voice reading a reply is Speaking, and with no
// listener here while another session holds the microphone (spec D7), that shows; nothing else does.
export function bandOf(live: string | null, now: number, own: { listeningSince: number | null; isSpeaking: boolean; isElsewhere?: boolean }): Band {
  if (own.listeningSince !== null && live !== null) {
    try {
      const raw = JSON.parse(live) as { t?: unknown; mode?: unknown; level?: unknown; heard?: unknown; voiceProcessing?: unknown }
      const t = Number(raw.t) || 0
      const mode = raw.mode as BandMode
      if (now - t < STALE_MS && t >= own.listeningSince && LIVE_MODES.includes(mode)) {
        const level = Math.min(1, Math.max(0, Number(raw.level) || 0))
        const band: Band = { mode, level: Math.round(level * 20) / 20, heard: String(raw.heard ?? '').slice(-300) }
        return raw.voiceProcessing === false ? { ...band, isPlain: true } : band
      }
    } catch {
      // between two writes, or not yet written: as if stale
    }
  }
  if (own.isSpeaking) return { ...BAND_OFF, mode: 'speaking' }
  if (own.listeningSince !== null) return { ...BAND_OFF, mode: 'starting' }
  if (own.isElsewhere) return { ...BAND_OFF, mode: 'elsewhere' }
  return BAND_OFF
}

export const sameBand = (a: Band, b: Band) => a.mode === b.mode && a.level === b.level && a.heard === b.heard && a.isPlain === b.isPlain

// What each state is called, and the hint under it while nothing moves.
export const BAND_LABEL: Record<Exclude<BandMode, 'off'>, string> = {
  starting: '🎙 Starting',
  listening: '🎙 Listening',
  hearing: '🎙 Hearing you',
  working: '🎙 Listening for stop',
  paused: '⏸ Paused',
  held: '⏸ Microphone in use',
  speaking: '🔊 Claude is speaking',
  error: '⚠ Not listening',
  elsewhere: '🎙 Mic in another session',
}
const BAND_HINT: Partial<Record<BandMode, string>> = {
  starting: 'allow the microphone if macOS asks',
  listening: 'talk when ready; a pause sends it',
  working: 'Claude is working: say stop, wait, hold on or hang on to interrupt it',
  paused: 'resume from the menu bar',
  held: 'another app has it; listening resumes once it lets go',
  error: 'see the menu bar or listen.log',
  elsewhere: "it comes here once this session's next reply is read",
}

// Listening without Apple's voice processing: the mod reads each reply aloud, and talking over it no
// longer stops it on speakers.
export const PLAIN_HINT = 'talk once Claude has finished: no voice processing, so no talking over it'

// What the band's Client module draws (hooks/meter.tsx), the words included, so they are written once.
export const meterProps = (b: Band): MeterProps => {
  const { isPlain, ...shown } = b
  const hint = isPlain && b.mode === 'listening' ? PLAIN_HINT : (BAND_HINT[b.mode] ?? '')
  return { ...shown, label: b.mode === 'off' ? '' : BAND_LABEL[b.mode], hint }
}

// Said once a session, in the transcript, when a listener starts without Apple's voice processing
// (it could not start with it on this Mac): why, and what changes.
export const plainLine = (why: string, log: string) =>
  `grimoire-voice: Listening works without Apple's voice processing on this Mac (${why.slice(0, 200)}). Replies are read aloud as when listening is off, and talking over one no longer stops it on speakers: answer once it ends. Its log: ${log}.`

// The microphone's level as a bar of blocks.
const BLOCKS = '▁▂▃▄▅▆▇█'
export const levelBar = (level: number, width = 20) => {
  const full = Math.round(Math.min(1, Math.max(0, level)) * width)
  return BLOCKS.charAt(7).repeat(full) + BLOCKS.charAt(0).repeat(width - full)
}

// The band as one line, where the surface draws no Client module (the editor, the phone).
export const bandLine = (b: Band) =>
  b.mode === 'off' ? '' : `${BAND_LABEL[b.mode]}${b.mode === 'listening' || b.mode === 'hearing' ? ` ${levelBar(b.level)}` : ''}`

// What /talk band says.
export const bandText = (isHidden: boolean, isChanged: boolean) =>
  isHidden
    ? `The band above the prompt is hidden${isChanged ? ' in every session' : ''}. /${COMMAND} band on shows it.`
    : `The band above the prompt is shown${isChanged ? ' in every session' : ''} while voice is on: Starting, Listening, Hearing you, Listening for stop (while Claude works), Claude is speaking, Mic in another session. /${COMMAND} band off hides it.`

// ── the roast offer (spec D13) ──

// The dialog grimoire's roast opens when it starts while voice is off, and its four answers. Any
// other answer (a dialog dismissed, no one to ask, the dialog's own text) is "Not now".
export const ROAST_ASK = 'Talk this roast through?'
export const ROAST_TALK = 'Voice on'
export const ROAST_READ = 'Read-only voice'
export const ROAST_NOT_NOW = 'Not now'
export const ROAST_NEVER = "Don't ask again"

// What the roast's own prompt gains while voice is on: its questions are heard, so each is short,
// alone in its message, and said in the 🔊 paragraph with the recommendation and the choices.
export const ROAST_LINES =
  `Voice is on for this roast: the user hears your questions read aloud and may answer out loud. ` +
  `Keep each question short and easy to follow by ear, and ask only one question per message. ` +
  `Say it in the ${MARK} paragraph with your recommendation and the choices, in a few short spoken sentences, so the user can answer without reading the screen.`

// The roast's prompt as the model reads it while voice is on: the spoken-question lines, and the
// system section too when the dialog has just turned voice on, since this thread's system prompt
// was composed without it (the command's hidden context does that for /talk).
export const roastPrompt = (text: string, isTurnedOn: boolean) =>
  `${text.trimEnd()}\n\n## Voice\n\n${isTurnedOn ? `${SECTION}\n\n` : ''}${ROAST_LINES}\n`

// What "Don't ask again" says, and what /talk ask-on-roast says.
export const ROAST_NEVER_NOTE = `A roast will not offer voice again, in any session. /${COMMAND} ask-on-roast brings the offer back, and /${COMMAND} turns voice on at any time.`
export const roastOfferText = (wasOff: boolean) =>
  wasOff
    ? 'A roast offers voice again when it starts, in every session.'
    : `A roast already offers voice when it starts while voice is off. "${ROAST_NEVER}" in its dialog stops that, and /${COMMAND} ask-on-roast brings it back.`
