// reel · the review page (spec D15): `reel serve` serves the reels in <root>/.grimoire/reels on
// 127.0.0.1, for the owner to watch each video by chapter, its cards under each chapter, and to leave
// notes and keep-or-remove choices, saved to notes.json beside the reel.
//
//   reel serve [--root <dir>] [--port <n>]
//      → root: the cwd by default; port: any free one by default (0). Prints the page's address, then
//        serves until SIGINT or SIGTERM (exit 0, once the writes under way are on disk). Exit 2 on a
//        bad call, 1 when the port cannot be had.
//
//   GET  /                            the list (the page: tools/reel/site/index.html)
//   GET  /reel/<id>                   a reel's page (the same page; it reads the API below)
//   GET  /site/<file>                 the page's own files, as committed in tools/reel/site/
//   GET  /api/reels                   { dir, reels: [{ id, title, video, seconds, chapters, cards, notes, choices, updated }] }
//   GET  /api/reels/<id>              { id, title, video, seconds, chapters: [{ id, title, start, end, cards }],
//                                       transcript, thumbs, notes, missing }
//                                     each card as cards.json holds it, with `at` (its moment, in seconds:
//                                     when its scene settles in the render report, else its scene's start,
//                                     else its chapter's) and `keepable` (an item added without a plan line);
//                                     `transcript`: [{ text, start, end, chapter, persona }], each sentence
//                                     the report times (a scene's `parts`), else its scene's `say` at its
//                                     start, to its end; `thumbs`: the thumbnail sheet's address and layout
//                                     { url, every, width, height, columns, rows, count }, or null;
//                                     and `pictures`, from its screen, pair or drawing (else []):
//                                     [{ kind, label, url, alt, missing }], url null when it is not there
//   GET  /api/reels/<id>/pictures/<file…>  a picture of the reel (PNG, JPEG, SVG), inside its own folder
//                                     only: anything else, or a file that leaves it, is a 404
//   GET  /reels/<id>/<file>           a reel's MP4 (HTTP Range: 206, so a <video> can seek), image (its
//                                     thumbnail sheet too) or JSON
//   POST /api/reels/<id>/notes        { text, chapter?, card?, moment? } → 201 { note, notes }
//   POST /api/reels/<id>/choices      { card, choice: "keep" | "remove" | null } → 200 { notes }
//
// notes.json: { schema: 1, reel, notes: [{ id, at, text, moment, chapter, card, about }],
// choices: { <card id>: { choice, at, kind, task, text } } }. `about` is the card's text, else the
// chapter's title. A note is routed later by its size (D15): this server only records it.
//
// Who may ask: it listens on 127.0.0.1 only. Every request names 127.0.0.1 or localhost at its port as
// its Host (a page elsewhere cannot rebind its domain to it). A write carries the server's own Origin
// and a JSON body, and a request from another origin is refused, so another page in the browser can
// neither post nor read. No CORS header is ever sent.
// What it reaches: the reels folder only. A path's segments are decoded one by one; `.`, `..`, a
// slash or a backslash inside one is refused, and so is any file whose real path (symlinks resolved)
// leaves the folder's real path. Only MP4s, images and JSON are served from it, and a reel's pictures
// under /api/reels/<id>/pictures/ (an SVG with a policy that runs nothing and loads nothing).
// How it writes: one writer per process, one write after the other, each reading notes.json afresh,
// writing notes.json.<pid>.<random>.part where no file is (a link there is never followed), then
// renaming it over notes.json. A notes.json that does not parse, or holds 2000 notes, is not written.
// The page loads nothing from the network: its own files only, under a content security policy.
import { constants, createReadStream, existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'

export const SERVE_USAGE = 'reel serve [--root <dir>] [--port <n>]'

/** The page's own files, beside the built engine: tools/reel/site/. */
const SERVE_SITE = join(dirname(fileURLToPath(import.meta.url)), 'site')

/** What a reel's folder serves, by extension: no page, no script. */
const SERVE_TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json; charset=utf-8' }
/** A reel's pictures, as a card shows them: screens and drawings. */
const SERVE_PICTURE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' }
/** A picture is shown, never run: an SVG opened on its own still loads nothing and runs nothing. */
export const SERVE_PICTURE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
const SERVE_SITE_TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' }

/** The page may load its own files only. */
export const SERVE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const SERVE_MAX_BODY = 64 * 1024
/** Past this much, a body too big is no longer read to its end: the 413 goes at once. */
const SERVE_MAX_DRAIN = 1024 * 1024
const SERVE_MAX_TEXT = 4000
const SERVE_MAX_NOTES = 2000

/**
 * How the .part file is created: write only, and only where no file is (O_EXCL). O_NOFOLLOW refuses
 * a link even where O_EXCL would not apply.
 */
const SERVE_PART_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)

const SERVE_WRONG_HOST = 'wrong host: this server answers 127.0.0.1 and localhost at its own port only'
const SERVE_FOREIGN_WRITE = "refused: a write comes from this server's own page only"
const SERVE_FOREIGN_READ = 'refused: a request from another page'
const SERVE_OUTSIDE = 'refused: that path leaves the reels folder'

type ServeJson = Record<string, unknown>
type ServeCard = ServeJson & { id: string; group: string; text: string; missing: string | null; scene: string | null; path: string | null }
type ServeChapter = { id: string; title: string; cards: ServeCard[] }
type ServeNote = { id: string; at: string; text: string; moment: number | null; chapter: string | null; card: string | null; about: string | null }
type ServeChoice = { choice: 'keep' | 'remove'; at: string; kind: string | null; task: string | null; text: string }
/** notes.json. An entry of `notes` that is not a note (one typed by hand) is kept as it is. */
type ServeNotes = { schema: 1; reel: string; notes: unknown[]; choices: Record<string, ServeChoice>; [key: string]: unknown }
/** A sentence of the transcript, in seconds of the video: its chapter's id and its speaker when known. */
type ServeLine = { text: string; start: number; end: number | null; chapter: string | null; persona: string | null }
/** The thumbnail sheet as the page reads it: its address, and its layout as the render report gives it. */
type ServeThumbs = { url: string; every: number; width: number; height: number; columns: number; rows: number; count: number }

/** A refusal or an answer that ends a request: its status and its error. */
class ServeStop extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const serveIsObject = (v: unknown): v is ServeJson => typeof v === 'object' && v !== null && !Array.isArray(v)
const serveStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const serveNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** A whole number above 0, else null. */
const serveCount = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
const serveInside = (real: string, base: string): boolean => real === base || real.startsWith(base + sep)

/**
 * A picture of a reel's folder (`dir`, a real path): its real path, or null when `rel` is no plain
 * relative path (segments of letters, digits, ".", "_" and "-", none "." or ".."), is not there, is no
 * file, is no picture, or leaves the folder.
 */
function servePictureFile(dir: string, rel: string | readonly string[]): string | null {
  const parts = typeof rel === 'string' ? rel.split('/') : [...rel]
  if (parts.length === 0 || parts.some((x) => !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(x))) return null
  const file = join(dir, ...parts)
  if (!SERVE_PICTURE_TYPES[extname(file).toLowerCase()] || !existsSync(file)) return null
  const real = realpathSync(file)
  return serveInside(real, dir) && real !== dir && SERVE_PICTURE_TYPES[extname(real).toLowerCase()] && statSync(real).isFile() ? real : null
}

/** A picture a card shows: a screen or a drawing, its address on this server (null: not in the reel's folder, said in `missing`). */
type ServePicture = { kind: 'screen' | 'drawing'; label: string; url: string | null; alt: string; missing: string | null }

/**
 * A card's pictures, from what cards.json holds: video out's screen (before and after), video in's
 * screen, a pair (A and B), or a drawing (today and with the change). A card with none has none.
 */
function servePicturesOf(card: ServeCard, dir: string, id: string): ServePicture[] {
  const out: ServePicture[] = []
  const add = (kind: ServePicture['kind'], label: string, rel: unknown, alt: string) => {
    const path = serveStr(rel)
    if (path === null) return
    const file = servePictureFile(dir, path)
    out.push({ kind, label, alt, url: file ? `/api/reels/${encodeURIComponent(id)}/pictures/${path.split('/').map(encodeURIComponent).join('/')}` : null, missing: file ? null : `${path} is not in the reel's folder` })
  }
  const shotName = (s: ServeJson) => [serveStr(s.title), serveStr(s.platform)].filter((x) => x !== null).join(' · ') || 'A screen'
  if (serveIsObject(card.screen)) {
    const s = card.screen
    const name = shotName(s)
    if ('after' in s) {
      add('screen', 'Before', s.before, `${name}, before`)
      add('screen', 'After', s.after, `${name}, after`)
    } else add('screen', name, s.image, name)
  }
  if (serveIsObject(card.pair) && serveIsObject(card.pair.a) && serveIsObject(card.pair.b)) {
    add('screen', `A: ${shotName(card.pair.a)}`, card.pair.a.image, `A: ${shotName(card.pair.a)}`)
    add('screen', `B: ${shotName(card.pair.b)}`, card.pair.b.image, `B: ${shotName(card.pair.b)}`)
  }
  if (serveIsObject(card.drawing)) {
    for (const form of [card.drawing.today, card.drawing.change]) {
      if (!serveIsObject(form)) continue
      const title = serveStr(form.title) ?? card.text
      add('drawing', title, form.image, serveStr(form.alt) ?? title)
    }
  }
  return out
}

/** A file of a reel's folder (`dir`, a real path), or false when it is not there or its real path leaves the folder. */
const serveOwnFile = (dir: string, name: string): boolean => existsSync(join(dir, name)) && serveInside(realpathSync(join(dir, name)), dir)

/**
 * A file of a reel's folder as text, or null when it is not there. A file whose real path leaves the
 * folder (a symlink out of it) is never read: it is named in `problems`.
 */
function serveReadText(dir: string, name: string, problems: string[]): string | null {
  if (!existsSync(join(dir, name))) return null
  if (!serveOwnFile(dir, name)) {
    problems.push(`${name} leaves the reel's folder: it is not read`)
    return null
  }
  return readFileSync(join(dir, name), 'utf8')
}

/** A JSON file of a reel's folder, or null when it is not there; one that does not parse is named in `problems`. */
function serveReadJson(dir: string, name: string, problems: string[]): unknown {
  const text = serveReadText(dir, name, problems)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch (error) {
    problems.push(`${name} does not parse: ${(error as Error).message}`)
    return null
  }
}

/** A reel's MP4: the newest one with a render report beside it, else the newest one. */
function serveVideoOf(dir: string): string | null {
  const mp4s = readdirSync(dir)
    .filter((f) => f.endsWith('.mp4') && !f.startsWith('.') && serveOwnFile(dir, f))
    .map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs, report: serveOwnFile(dir, `${f}.report.json`) }))
    .sort((a, b) => Number(b.report) - Number(a.report) || b.at - a.at || a.f.localeCompare(b.f))
  return mp4s[0]?.f ?? null
}

/** cards.json's chapters, each card kept as written; null when the file is missing or not one. */
function serveChaptersOf(raw: unknown): ServeChapter[] | null {
  if (!serveIsObject(raw) || !Array.isArray(raw.chapters)) return null
  return raw.chapters.filter(serveIsObject).map((c) => ({
    id: String(c.id ?? ''),
    title: String(c.title ?? ''),
    cards: (Array.isArray(c.cards) ? c.cards : []).filter((x): x is ServeCard => serveIsObject(x) && typeof x.id === 'string').map((x) => ({ ...x })),
  }))
}

/** An item added without a plan line, which the owner keeps or removes (the video's "keep or remove" call). */
const serveKeepable = (card: ServeCard): boolean => card.group === 'added' && !card.missing

const SERVE_NO_PICTURES = 'the timeline shows its chapters without pictures'

/**
 * The transcript, from the render report's scenes: each sentence its `parts` time, in seconds of the
 * video. A scene without them (a report from before the sentences were timed) has its `say` at its
 * `start`, to its end. `chapterOf` gives a chapter's id from its title. In the order they are said.
 */
function serveTranscriptOf(scenes: ServeJson[], chapterOf: (title: unknown) => string | null): ServeLine[] {
  const lines: ServeLine[] = []
  for (const s of scenes) {
    const chapter = chapterOf(s.chapter)
    const persona = serveStr(s.persona)
    const parts = (Array.isArray(s.parts) ? s.parts : []).filter(serveIsObject).flatMap((p): ServeLine[] => {
      const text = serveStr(p.text)
      const start = serveNum(p.start)
      return text !== null && start !== null ? [{ text: text.trim(), start, end: serveNum(p.end), chapter, persona }] : []
    })
    const say = serveStr(s.say)
    const start = serveNum(s.start)
    const sec = serveNum(s.sec)
    if (parts.length > 0) lines.push(...parts)
    else if (say !== null && start !== null) lines.push({ text: say.trim(), start, end: sec === null ? null : Number((start + sec).toFixed(3)), chapter, persona })
  }
  return lines.sort((a, b) => a.start - b.start)
}

/**
 * The thumbnail sheet the render report names, as the page reads it; else null, the reason in `missing`.
 * It is a plain .jpg file name and a layout of whole numbers whose grid holds its count. Its file is in
 * the reel's folder, its real path too.
 */
function serveThumbsOf(dir: string, id: string, report: ServeJson, missing: string[]): ServeThumbs | null {
  const raw = report.thumbs
  if (!serveIsObject(raw)) {
    missing.push(`no thumbnail sheet: ${SERVE_NO_PICTURES}`)
    return null
  }
  const file = serveStr(raw.file)
  const every = serveNum(raw.every)
  const [width, height, columns, rows, count] = [raw.width, raw.height, raw.columns, raw.rows, raw.count].map(serveCount)
  if (file === null || !/^[^/\\.][^/\\]*\.jpg$/i.test(file) || every === null || every <= 0 || !width || !height || !columns || !rows || !count || count > columns * rows) {
    missing.push(`the render report's thumbnail sheet is not one: ${SERVE_NO_PICTURES}`)
    return null
  }
  if (!existsSync(join(dir, file)) || !statSync(join(dir, file)).isFile()) {
    missing.push(`no ${file} in the reel's folder: ${SERVE_NO_PICTURES}`)
    return null
  }
  if (!serveOwnFile(dir, file)) {
    missing.push(`${file} leaves the reel's folder: ${SERVE_NO_PICTURES}`)
    return null
  }
  return { url: `/reels/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, every, width, height, columns, rows, count }
}

/**
 * notes.json as it stands, or a fresh one. Throws ServeStop 409 when it does not parse, or when its
 * `notes` is no list or its `choices` no object. Every entry of `notes`, and any other key it holds
 * (one a later step wrote), is kept as it is.
 */
function serveNotesOf(text: string | null, id: string): ServeNotes {
  if (text === null) return { schema: 1, reel: id, notes: [], choices: {} }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new ServeStop(409, `notes.json does not parse (${(error as Error).message}): fix it by hand; nothing was written`)
  }
  if (!serveIsObject(raw)) throw new ServeStop(409, 'notes.json does not parse (it is not a JSON object): fix it by hand; nothing was written')
  const { schema: _schema, reel: _reel, notes = [], choices = {}, ...rest } = raw
  if (!Array.isArray(notes)) throw new ServeStop(409, 'notes.json\'s "notes" is not a list: fix it by hand; nothing was written')
  if (!serveIsObject(choices)) throw new ServeStop(409, 'notes.json\'s "choices" is not an object: fix it by hand; nothing was written')
  return { schema: 1, reel: id, notes, choices: choices as unknown as Record<string, ServeChoice>, ...rest }
}

/** Everything a reel's page shows. */
function serveReelView(dir: string, id: string) {
  const missing: string[] = []
  const cards = serveReadJson(dir, 'cards.json', missing)
  const chapters = serveChaptersOf(cards)
  const video = serveVideoOf(dir)
  const report = video ? serveReadJson(dir, `${video}.report.json`, missing) : null
  const spans = serveIsObject(report) && Array.isArray(report.chapters) ? report.chapters.filter(serveIsObject) : null
  const scenes = serveIsObject(report) && Array.isArray(report.scenes) ? report.scenes.filter(serveIsObject) : []
  if (!existsSync(join(dir, 'cards.json'))) missing.push('no cards.json: the chapters come from the render report, with no cards')
  else if (cards !== null && !chapters) missing.push('cards.json holds no chapters')
  if (!video) missing.push("no MP4 in the reel's folder: render it with reel render")
  if (!spans) missing.push('no render report: the cards cannot seek to their moment')
  // a chapter's span: the report's chapter of the same place and title, else of the same title
  const spanOf = (title: string, n: number) => {
    const same = spans?.[n]
    const s = same && same.title === title ? same : spans?.find((x) => x.title === title)
    return { start: serveNum(s?.start), end: serveNum(s?.end) }
  }
  const list = chapters ?? (spans ?? []).map((s, n) => ({ id: `chapter-${n + 1}`, title: String(s.title ?? ''), cards: [] as ServeCard[] }))
  let notes: ServeNotes
  try {
    notes = serveNotesOf(serveReadText(dir, 'notes.json', missing), id)
  } catch (error) {
    missing.push((error as Error).message)
    notes = serveNotesOf(null, id)
  }
  const thumbs = serveIsObject(report) ? serveThumbsOf(dir, id, report, missing) : null
  const transcript = serveTranscriptOf(scenes, (title) => list.find((c) => c.title === title)?.id ?? null)
  if (transcript.length > 0 && !scenes.some((s) => Array.isArray(s.parts))) missing.push("the render report has no sentence times: the transcript shows each scene's line at its start")
  return {
    id,
    title: serveTitleOf(dir, report, cards, id),
    video: video ? `/reels/${encodeURIComponent(id)}/${encodeURIComponent(video)}` : null,
    seconds: serveIsObject(report) ? serveNum(report.seconds) : null,
    chapters: list.map((c, n) => {
      const span = spanOf(c.title, n)
      return {
        id: c.id,
        title: c.title,
        ...span,
        cards: c.cards.map((card) => {
          const scene = card.path ? scenes.find((s) => s.scene === card.path) : undefined
          // `pictures` is always this server's own: one typed into cards.json never passes through
          return { ...card, at: serveNum(scene?.settled) ?? serveNum(scene?.start) ?? span.start, keepable: serveKeepable(card), pictures: servePicturesOf(card, dir, id) }
        }),
      }
    }),
    transcript,
    thumbs,
    notes,
    missing,
  }
}

/** A reel's title: the render report's, else the storyboard's, else the skeleton's, else its run's id, else the folder's name. */
function serveTitleOf(dir: string, report: unknown, cards: unknown, id: string): string {
  if (serveIsObject(report) && serveStr(report.reel)) return String(report.reel)
  for (const file of ['reel.json', 'skeleton.json']) {
    const raw = serveReadJson(dir, file, [])
    if (serveIsObject(raw) && serveStr(raw.title)) return String(raw.title)
  }
  if (serveIsObject(cards) && serveStr(cards.runId)) return String(cards.runId)
  return id
}

/** One line of the list. */
function serveListEntry(dir: string, id: string) {
  const video = serveVideoOf(dir)
  const report = video ? serveReadJson(dir, `${video}.report.json`, []) : null
  const cards = serveReadJson(dir, 'cards.json', [])
  const chapters = serveChaptersOf(cards)
  const spans = serveIsObject(report) && Array.isArray(report.chapters) ? report.chapters.length : 0
  let notes = { notes: 0, choices: 0 }
  try {
    const doc = serveNotesOf(serveReadText(dir, 'notes.json', []), id)
    notes = { notes: doc.notes.filter(serveIsObject).length, choices: Object.keys(doc.choices).length }
  } catch {
    // a broken notes.json: the reel's page says so
  }
  return {
    id,
    title: serveTitleOf(dir, report, cards, id),
    video,
    seconds: serveIsObject(report) ? serveNum(report.seconds) : null,
    chapters: chapters ? chapters.length : spans,
    cards: chapters ? chapters.reduce((n, c) => n + c.cards.length, 0) : 0,
    ...notes,
    updated: statSync(dir).mtime.toISOString(),
  }
}

/**
 * A request's path as its decoded segments. Each segment is decoded alone, so an encoded slash stays
 * inside its segment; a segment that is empty (but the last), `.` or `..`, or holds a slash, a
 * backslash or a NUL, is refused (403). A bad encoding is a 400.
 */
function serveSegments(url: string): string[] {
  const raw = url.split('?')[0]!.split('#')[0]!
  if (!raw.startsWith('/')) throw new ServeStop(400, 'a path starts with /')
  const parts = raw.slice(1).split('/')
  if (parts.length > 1 && parts.at(-1) === '') parts.pop()
  return parts.map((part, n) => {
    let s: string
    try {
      s = decodeURIComponent(part)
    } catch {
      throw new ServeStop(400, 'a path segment is not well encoded')
    }
    if ((s === '' && !(n === 0 && parts.length === 1)) || s === '.' || s === '..' || /[/\\\0]/.test(s)) throw new ServeStop(403, SERVE_OUTSIDE)
    return s
  })
}

/** HTTP Range on a file of `size` bytes: one range, or 'unsatisfiable', or null to send the whole file. */
export function serveRange(header: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!m || (m[1] === '' && m[2] === '')) return null
  if (m[1] === '') {
    const n = Number(m[2])
    return n === 0 || size === 0 ? 'unsatisfiable' : { start: Math.max(0, size - n), end: size - 1 }
  }
  const start = Number(m[1])
  const end = m[2] === '' ? Infinity : Number(m[2])
  if (!Number.isSafeInteger(start) || (end !== Infinity && (!Number.isSafeInteger(end) || end < start))) return null
  if (start >= size) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

/**
 * Serves the reels of `root` on 127.0.0.1 at `port` (0: any free one). Resolves once it listens:
 * its address, and `close`, which stops it once the writes under way are on disk. `suffix` gives the
 * random part of each .part file's name: a test fixes it, to plant a file there.
 */
export async function serveReels({ root, port = 0, log = () => {}, suffix = () => randomBytes(8).toString('hex') }: { root: string; port?: number; log?: (line: string) => void; suffix?: () => string }): Promise<{ url: string; port: number; dir: string; close: () => Promise<void> }> {
  const reelsDir = join(root, '.grimoire', 'reels')
  const siteFiles = new Set(readdirSync(SERVE_SITE).filter((f) => SERVE_SITE_TYPES[extname(f)] && statSync(join(SERVE_SITE, f)).isFile()))
  let actual = port
  // one writer: each write waits for the one before it
  let writes: Promise<unknown> = Promise.resolve()
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = writes.then(job, job)
    writes = run.catch(() => undefined)
    return run
  }

  const realRoot = (): string | null => {
    try {
      return realpathSync(reelsDir)
    } catch {
      return null
    }
  }
  /** A reel's folder: a folder right inside the reels folder, its real path inside it too. */
  const reelDir = (id: string): string => {
    const base = realRoot()
    if (!base || !existsSync(join(base, id))) throw new ServeStop(404, `no reel ${id}`)
    const real = realpathSync(join(base, id))
    if (!serveInside(real, base) || real === base) throw new ServeStop(403, SERVE_OUTSIDE)
    if (!statSync(real).isDirectory()) throw new ServeStop(404, `no reel ${id}`)
    return real
  }

  const headers = (type: string, extra: Record<string, string | number> = {}) => ({
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin', // never no-referrer: under it a browser may send a write's Origin as null
    'x-frame-options': 'DENY',
    'cross-origin-resource-policy': 'same-origin',
    ...extra,
  })
  const send = (res: ServerResponse, status: number, body: unknown, method = 'GET', extra: Record<string, string> = {}) => {
    const text = JSON.stringify(body)
    res.writeHead(status, headers('application/json; charset=utf-8', { 'content-length': Buffer.byteLength(text), ...extra }))
    res.end(method === 'HEAD' ? undefined : text)
  }
  const sendPage = (res: ServerResponse, file: string, method: string) => {
    const text = readFileSync(join(SERVE_SITE, file))
    res.writeHead(200, headers(SERVE_SITE_TYPES[extname(file)]!, { 'content-length': text.length, ...(file.endsWith('.html') ? { 'content-security-policy': SERVE_CSP } : {}) }))
    res.end(method === 'HEAD' ? undefined : text)
  }
  /** A file of a reel's folder, the range asked for only. */
  const sendFile = (req: IncomingMessage, res: ServerResponse, file: string): void => {
    const size = statSync(file).size
    const type = SERVE_TYPES[extname(file).toLowerCase()]!
    const range = serveRange(req.headers.range, size)
    if (range === 'unsatisfiable') {
      res.writeHead(416, headers('text/plain; charset=utf-8', { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes', 'content-length': 0 }))
      res.end()
      return
    }
    const { start, end } = range ?? { start: 0, end: size - 1 }
    res.writeHead(range ? 206 : 200, headers(type, { 'accept-ranges': 'bytes', 'content-length': size === 0 ? 0 : end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) }))
    if (req.method === 'HEAD' || size === 0) {
      res.end()
      return
    }
    // a request cut short (a seek, a closed tab) destroys the file's stream too, and so closes the file
    pipeline(createReadStream(file, { start, end }), res, () => {})
  }
  /**
   * A request's body. One over SERVE_MAX_BODY is a 413, kept from memory: it is read to its end
   * first, so the answer reaches the browser before the connection closes; past SERVE_MAX_DRAIN, the
   * 413 goes at once.
   */
  const readBody = (req: IncomingMessage): Promise<string> =>
    new Promise((ok, fail) => {
      const chunks: Buffer[] = []
      const tooBig = () => fail(new ServeStop(413, `a write is ${SERVE_MAX_BODY / 1024} KB at most`))
      let n = 0
      req.on('data', (c: Buffer) => {
        n += c.length
        if (n <= SERVE_MAX_BODY) chunks.push(c)
        else if (n > SERVE_MAX_DRAIN) {
          req.pause()
          tooBig()
        }
      })
      req.on('end', () => (n > SERVE_MAX_BODY ? tooBig() : ok(Buffer.concat(chunks).toString('utf8'))))
      req.on('error', fail)
    })
  const bodyOf = async (req: IncomingMessage): Promise<unknown> => {
    // application/json, with or without parameters (; charset=utf-8): never application/json-foo
    if (!/^application\/json\s*(?:;.*)?$/i.test(req.headers['content-type'] ?? '')) throw new ServeStop(415, 'a write is JSON (application/json) only')
    const text = await readBody(req)
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new ServeStop(400, `the body is not JSON: ${(error as Error).message}`)
    }
  }

  /**
   * Reads notes.json afresh, changes it, writes it through a .part file renamed over it; one write at
   * a time. Resolves to the new notes.json and what `change` returned; a throw in `change` writes nothing.
   * The .part file has a random name and is created only where no file is: a link planted there, or
   * any file, refuses the write (409) and is left as it was. The reel's folder must still be a folder,
   * not a link to one.
   */
  const writeNotes = <T>(dir: string, id: string, change: (doc: ServeNotes, cards: ServeChapter[]) => T): Promise<{ doc: ServeNotes; value: T }> =>
    serial(async () => {
      const file = join(dir, 'notes.json')
      if (!(await lstat(dir)).isDirectory()) throw new ServeStop(403, SERVE_OUTSIDE)
      if (existsSync(file) && !serveInside(realpathSync(file), dir)) throw new ServeStop(403, SERVE_OUTSIDE)
      let text: string | null = null
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      const doc = serveNotesOf(text, id)
      const value = change(doc, serveChaptersOf(serveReadJson(dir, 'cards.json', [])) ?? [])
      const part = `${file}.${process.pid}.${suffix()}.part`
      try {
        await writeFile(part, `${JSON.stringify(doc, null, 1)}\n`, { flag: SERVE_PART_FLAGS })
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EEXIST' || code === 'ELOOP') throw new ServeStop(409, `${basename(part)} is in the way of the write, in the reel's folder: nothing was written`)
        await unlink(part).catch(() => {}) // created, then the write failed: no .part left behind
        throw error
      }
      try {
        await rename(part, file)
      } catch (error) {
        await unlink(part).catch(() => {})
        throw error
      }
      return { doc, value }
    })

  const addNote = async (req: IncomingMessage, dir: string, id: string) => {
    const body = await bodyOf(req)
    if (!serveIsObject(body)) throw new ServeStop(400, 'a note is a JSON object')
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text) throw new ServeStop(400, 'a note needs its text')
    if (text.length > SERVE_MAX_TEXT) throw new ServeStop(400, `a note holds ${SERVE_MAX_TEXT} characters at most`)
    const moment = body.moment ?? null
    if (moment !== null && (serveNum(moment) === null || (moment as number) < 0)) throw new ServeStop(400, 'moment: a number of seconds, 0 or more')
    const { doc, value: note } = await writeNotes(dir, id, (d, chapters): ServeNote => {
      const cardId = body.card ?? null
      const chapterId = body.chapter ?? null
      const where = cardId === null ? null : chapters.find((c) => c.cards.some((x) => x.id === cardId))
      const card = where?.cards.find((x) => x.id === cardId) ?? null
      if (cardId !== null && !card) throw new ServeStop(400, `no card ${String(cardId)} in this reel`)
      const chapter = chapterId === null ? (where ?? null) : chapters.find((c) => c.id === chapterId)
      if (!chapter && chapterId !== null) throw new ServeStop(400, `no chapter ${String(chapterId)} in this reel`)
      if (where && chapter && where.id !== chapter.id) throw new ServeStop(400, `card ${String(cardId)} is not in chapter ${String(chapterId)}`)
      if (d.notes.length >= SERVE_MAX_NOTES) throw new ServeStop(409, `this reel holds ${SERVE_MAX_NOTES} notes, the most it takes: nothing was written`)
      const last = Math.max(0, ...d.notes.map((n) => (serveIsObject(n) ? Number(/^note-(\d+)$/.exec(String(n.id))?.[1] ?? 0) : 0)))
      const made: ServeNote = { id: `note-${last + 1}`, at: new Date().toISOString(), text, moment: moment === null ? null : Math.round((moment as number) * 1000) / 1000, chapter: chapter?.id ?? null, card: card?.id ?? null, about: card?.text ?? chapter?.title ?? null }
      d.notes.push(made)
      return made
    })
    log(`reel: ${id}: ${note.id} saved to notes.json`)
    return { status: 201, body: { note, notes: doc } }
  }

  const setChoice = async (req: IncomingMessage, dir: string, id: string) => {
    const body = await bodyOf(req)
    if (!serveIsObject(body)) throw new ServeStop(400, 'a choice is a JSON object: { card, choice }')
    const choice = body.choice
    const { doc } = await writeNotes(dir, id, (d, chapters) => {
      const card = chapters.flatMap((c) => c.cards).find((x) => x.id === body.card)
      if (!card) throw new ServeStop(400, `no card ${String(body.card)} in this reel`)
      if (!serveKeepable(card)) throw new ServeStop(400, `${card.id} is not an item added without a plan line: only those are kept or removed`)
      if (choice !== 'keep' && choice !== 'remove' && choice !== null) throw new ServeStop(400, 'choice: "keep", "remove", or null to take it back')
      if (choice === null) delete d.choices[card.id]
      else d.choices[card.id] = { choice, at: new Date().toISOString(), kind: serveStr(card.kind), task: serveStr(card.task), text: card.text }
    })
    log(`reel: ${id}: ${String(body.card)} ${choice === 'keep' ? 'kept' : choice === 'remove' ? 'to be removed' : 'no longer decided'}, in notes.json`)
    return { status: 200, body: { notes: doc } }
  }

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? 'GET'
    const host = (req.headers.host ?? '').toLowerCase()
    if (host !== `127.0.0.1:${actual}` && host !== `localhost:${actual}`) return send(res, 403, { error: SERVE_WRONG_HOST })
    const own = `http://${host}`
    const origin = req.headers.origin
    if (method === 'POST' && origin !== own) return send(res, 403, { error: SERVE_FOREIGN_WRITE })
    if (origin !== undefined && origin !== own) return send(res, 403, { error: SERVE_FOREIGN_READ })
    const parts = serveSegments(req.url ?? '/')
    const [head, a, b, c] = parts
    const reading = method === 'GET' || method === 'HEAD'
    if (!reading && method !== 'POST') return send(res, 405, { error: 'GET, HEAD or POST' })

    if (head === '' && parts.length === 1) {
      if (!reading) return send(res, 405, { error: 'GET' }, method)
      return sendPage(res, 'index.html', method)
    }
    if (head === 'reel' && a !== undefined && parts.length === 2) {
      if (!reading) return send(res, 405, { error: 'GET' }, method)
      reelDir(a)
      return sendPage(res, 'index.html', method)
    }
    if (head === 'site' && a !== undefined && parts.length === 2) {
      if (!reading) return send(res, 405, { error: 'GET' }, method)
      if (!siteFiles.has(a)) return send(res, 404, { error: 'not found' }, method)
      return sendPage(res, a, method)
    }
    if (head === 'api' && a === 'reels') {
      if (parts.length === 2) {
        if (!reading) return send(res, 405, { error: 'GET' }, method)
        const base = realRoot()
        const reels = base
          ? readdirSync(base)
              .filter((id) => !id.startsWith('.'))
              .flatMap((id) => {
                try {
                  return [serveListEntry(reelDir(id), id)]
                } catch {
                  return [] // a file, or a folder that leaves the reels folder
                }
              })
              .sort((x, y) => y.updated.localeCompare(x.updated) || x.id.localeCompare(y.id))
          : []
        return send(res, 200, { dir: base ?? reelsDir, reels }, method)
      }
      if (b !== undefined && parts.length === 3) {
        if (!reading) return send(res, 405, { error: 'GET' }, method)
        return send(res, 200, serveReelView(reelDir(b), b), method)
      }
      if (b !== undefined && c === 'pictures' && parts.length >= 5) {
        if (!reading) return send(res, 405, { error: 'GET' }, method)
        const file = servePictureFile(reelDir(b), parts.slice(4))
        if (file === null) return send(res, 404, { error: "not found: a reel serves the pictures in its own folder only" }, method)
        const body = readFileSync(file)
        const type = SERVE_PICTURE_TYPES[extname(file).toLowerCase()]!
        res.writeHead(200, headers(type, { 'content-length': body.length, ...(type === 'image/svg+xml' ? { 'content-security-policy': SERVE_PICTURE_CSP } : {}) }))
        return res.end(method === 'HEAD' ? undefined : body)
      }
      if (b !== undefined && parts.length === 4 && (c === 'notes' || c === 'choices')) {
        if (method !== 'POST') return send(res, 405, { error: 'POST' }, method)
        const dir = reelDir(b)
        const done = c === 'notes' ? await addNote(req, dir, b) : await setChoice(req, dir, b)
        return send(res, done.status, done.body)
      }
    }
    if (head === 'reels' && a !== undefined && parts.length >= 3) {
      if (!reading) return send(res, 405, { error: 'GET' }, method)
      const dir = reelDir(a)
      const file = join(dir, ...parts.slice(2))
      if (!existsSync(file)) return send(res, 404, { error: 'not found' }, method)
      const real = realpathSync(file)
      if (!serveInside(real, dir) || !serveInside(real, realRoot() ?? dir)) return send(res, 403, { error: SERVE_OUTSIDE }, method)
      if (!SERVE_TYPES[extname(real).toLowerCase()] || !statSync(real).isFile()) return send(res, 404, { error: 'not served: a reel serves its MP4s, images and JSON only' }, method)
      return sendFile(req, res, real)
    }
    return send(res, 404, { error: 'not found' }, method)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) return res.destroy()
      // a 413 closes its connection once it is answered: the rest of the body is not read
      if (error instanceof ServeStop) return send(res, error.status, { error: error.message }, req.method, error.status === 413 ? { connection: 'close' } : {})
      log(`reel: the review page failed on ${req.method} ${req.url}: ${(error as Error).message}`)
      send(res, 500, { error: 'the server failed: its terminal says why' })
    })
  })
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => ok())
  })
  const address = server.address()
  actual = typeof address === 'object' && address ? address.port : port
  return {
    url: `http://127.0.0.1:${actual}/`,
    port: actual,
    dir: realRoot() ?? reelsDir,
    // a playing video holds its connection open: every one is closed, then the writes under way end
    close: async () => {
      await new Promise<void>((ok) => {
        server.close(() => ok())
        server.closeAllConnections()
      })
      await writes
    },
  }
}

/**
 * `reel serve …` (argv after `serve`). Serves until SIGINT or SIGTERM; resolves to the exit code.
 * REEL_SERVE_PART_SUFFIX (letters, digits and dashes) fixes the random part of each .part file's name:
 * for a test only, which plants a file at that name.
 */
export async function serveMain(argv: readonly string[], { cwd = process.cwd(), env = process.env, log = (line: string) => process.stderr.write(`${line}\n`), print = (line: string) => console.log(line) }: { cwd?: string; env?: NodeJS.ProcessEnv; log?: (line: string) => void; print?: (line: string) => void } = {}): Promise<number> {
  const opts: Record<string, string> = {}
  const bad = (why: string) => {
    log(`reel: ${why}\nusage: ${SERVE_USAGE}`)
    return 2
  }
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]!
    const value = argv[i + 1]
    if (!['--root', '--port'].includes(flag)) return bad(`${flag} is not an option of serve`)
    if (value === undefined || value.startsWith('--')) return bad(`${flag} needs a value`)
    if (opts[flag] !== undefined) return bad(`${flag} is given twice`)
    opts[flag] = value
  }
  const port = Number(opts['--port'] ?? '0')
  if (!/^\d+$/.test(opts['--port'] ?? '0') || port > 65535) return bad(`--port: a port from 0 to 65535, not "${opts['--port']}"`)
  const rootArg = resolve(cwd, opts['--root'] ?? '.')
  if (!existsSync(rootArg) || !statSync(rootArg).isDirectory()) return bad(`--root ${rootArg}: no such folder`)
  const fixed = env.REEL_SERVE_PART_SUFFIX || undefined
  if (fixed !== undefined && !/^[a-z0-9-]{1,32}$/i.test(fixed)) return bad(`REEL_SERVE_PART_SUFFIX: letters, digits and dashes, 32 at most, not "${fixed}"`)
  let served: Awaited<ReturnType<typeof serveReels>>
  try {
    served = await serveReels({ root: realpathSync(rootArg), port, log, ...(fixed ? { suffix: () => fixed } : {}) })
  } catch (error) {
    const e = error as NodeJS.ErrnoException
    log(e.code === 'EADDRINUSE' ? `reel: port ${port} is taken: give another with --port, or 0 for any free one` : `reel: the review page could not start: ${e.message}`)
    return 1
  }
  print(`reel: the review page is at ${served.url} (the reels in ${served.dir}; Ctrl-C stops it)`)
  if (!existsSync(served.dir)) log(`reel: no reels yet: reel facts out and reel render write them to ${served.dir}`)
  return new Promise((done) => {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        log(`reel: stopped by ${signal}: the review page is closed`)
        void served.close().then(() => done(0))
      })
    }
  })
}
