// reel · `reel narrated <skeleton.json> <reel.json>`: the narrator's storyboard checked against the
// skeleton it was given. The narrator writes words only: each scene's `say`, `heading`, `sub`, `label`
// and `points`, in the slots the skeleton has (it may leave an optional one out, never add one).
// Every other field is data, from files: a changed number, mark, row or clip, a dropped or added
// scene or chapter, or a new order is refused with its path, so no number in a video is invented.
// The brief's word limits hold here too (narrate.md): a `say` of at most 35 words, a `heading` of 8
// and a `label` of 3; one word more is refused with its path, as a narration change is.
// The storyboard must then hold as a reel (a word left empty is refused there).
// `--plain` writes the storyboard itself, with no narrator: every empty word is filled from the scene's
// own data and its chapter's title, so a narrator that fails twice never costs the owner their video.
// Exit 0 when it holds, 1 when it is refused (each path on stderr), 2 on a bad call or a file that
// does not read as JSON.
import { readFileSync, writeFileSync } from 'node:fs'
import { checkReel } from './types.ts'

/** The fields a narrator writes, on a scene. Everywhere else (a row's text, a stat's label) is data. */
export const NARRATOR_WORDS: readonly string[] = ['say', 'heading', 'sub', 'label', 'points']

/** The brief's word limits (skills/factory/narrate.md, skills/orchestrate/narrate.md): the most words each slot holds, and what it is called. */
export const WORD_LIMITS: Readonly<Record<string, { most: number; what: string }>> = { say: { most: 35, what: 'a line' }, heading: { most: 8, what: 'a heading' }, label: { most: 3, what: 'a label' } }

/** What parts words: whitespace, or a dash that is not a hyphen (`a—b` is two words, `well-known` one). */
const WORD_BREAK = /\s+|(?:(?![-\u2010\u2011])\p{Pd})+/u
/** A script written without spaces: each of its characters is said as a word, or near enough to one. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/gu

/**
 * The words of a text, as a voice says them. Whitespace and a dash between words part them; a part
 * counts when it holds a letter or a digit (a dash alone is no word; `*so*` is one). Each character of
 * an unspaced script (Han, Hiragana, Katakana, Hangul, Thai) is a word, and the rest of its part one more.
 */
export const wordCount = (text: string): number =>
  text.split(WORD_BREAK).reduce((n, part) => {
    const unspaced = part.match(UNSPACED)?.length ?? 0
    const rest = part.replace(UNSPACED, '').replace(/\u30fc/g, '')
    return n + unspaced + (/[\p{L}\p{N}]/u.test(rest) ? 1 : 0)
  }, 0)

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const shown = (v: unknown): string => (v === undefined ? 'nothing' : JSON.stringify(v))

/** Every difference between two data values, each with its path. */
function dataChanges(was: unknown, now: unknown, at: string, out: string[]): void {
  if (Array.isArray(was) && Array.isArray(now)) {
    if (was.length !== now.length) {
      out.push(`${at}: held ${was.length} item${was.length === 1 ? '' : 's'}, now ${now.length}`)
      return
    }
    was.forEach((x, i) => dataChanges(x, now[i], `${at}[${i}]`, out))
    return
  }
  if (isPlain(was) && isPlain(now)) {
    for (const key of Object.keys(was)) if (!Object.hasOwn(now, key)) out.push(`${at}.${key}: was removed (it was ${shown(was[key])})`)
    for (const key of Object.keys(now)) {
      if (!Object.hasOwn(was, key)) out.push(`${at}.${key}: was added (${shown(now[key])})`)
      else dataChanges(was[key], now[key], `${at}.${key}`, out)
    }
    return
  }
  if (!Object.is(was, now)) out.push(`${at}: changed from ${shown(was)} to ${shown(now)}`)
}

/** Lists matched by id: what was dropped or added, and what moved (paths in the narrator's file). */
function idChanges(was: unknown[], now: unknown[], at: string, what: string, out: string[]): [number, number][] {
  const idOf = (x: unknown): string | null => (isPlain(x) && typeof x.id === 'string' ? x.id : null)
  const wasIds = was.map(idOf)
  const nowIds = now.map(idOf)
  wasIds.forEach((id, i) => {
    if (id === null || !nowIds.includes(id)) out.push(`${at}[${i}]: ${what} ${id ?? '(no id)'} was dropped`)
  })
  const seen = new Set<string>()
  const kept: [number, number][] = []
  nowIds.forEach((id, j) => {
    if (id === null || !wasIds.includes(id)) out.push(`${at}[${j}]: ${what} ${id ?? '(no id)'} was added`)
    else if (seen.has(id)) out.push(`${at}[${j}]: ${what} ${id} is repeated`)
    else kept.push([wasIds.indexOf(id), j])
    if (id !== null) seen.add(id)
  })
  const before = [...kept].sort((a, b) => a[0] - b[0])
  kept.forEach(([i, j], k) => {
    if (before[k]![0] !== i) out.push(`${at}[${j}]: ${what} ${nowIds[j]} moved (it was ${at}[${i}])`)
  })
  return kept
}

/** Each change the narrator made outside its words, with its path, then the storyboard's own problems. */
export function narratedChanges(skeleton: unknown, narrated: unknown): string[] {
  if (!isPlain(skeleton)) return ['the skeleton: must be a JSON object']
  if (!isPlain(narrated)) return ['the storyboard: must be a JSON object']
  const out: string[] = []
  const rest = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'chapters'))
  dataChanges(rest(skeleton), rest(narrated), '', out)
  const wasChapters = Array.isArray(skeleton.chapters) ? skeleton.chapters : []
  const nowChapters = Array.isArray(narrated.chapters) ? narrated.chapters : []
  for (const [c0, c] of idChanges(wasChapters, nowChapters, 'chapters', 'chapter', out)) {
    const was = wasChapters[c0] as Record<string, unknown>
    const now = nowChapters[c] as Record<string, unknown>
    const at = `chapters[${c}]`
    dataChanges(Object.fromEntries(Object.entries(was).filter(([k]) => k !== 'scenes')), Object.fromEntries(Object.entries(now).filter(([k]) => k !== 'scenes')), at, out)
    const wasScenes = Array.isArray(was.scenes) ? was.scenes : []
    const nowScenes = Array.isArray(now.scenes) ? now.scenes : []
    for (const [s0, s] of idChanges(wasScenes, nowScenes, `${at}.scenes`, 'scene', out)) {
      const a = wasScenes[s0] as Record<string, unknown>
      const b = nowScenes[s] as Record<string, unknown>
      const sat = `${at}.scenes[${s}]`
      for (const key of NARRATOR_WORDS) if (!Object.hasOwn(a, key) && Object.hasOwn(b, key)) out.push(`${sat}.${key}: the skeleton has no such slot here, so no word may be added`)
      const data = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => !NARRATOR_WORDS.includes(k)))
      dataChanges(data(a), data(b), sat, out)
    }
  }
  nowChapters.forEach((chapter, c) => {
    const scenes = isPlain(chapter) && Array.isArray(chapter.scenes) ? chapter.scenes : []
    scenes.forEach((scene, s) => {
      if (!isPlain(scene)) return
      for (const [key, limit] of Object.entries(WORD_LIMITS)) {
        const text = scene[key]
        const n = typeof text === 'string' ? wordCount(text) : 0
        if (n > limit.most) out.push(`chapters[${c}].scenes[${s}].${key}: ${n} words, over the ${limit.most} ${limit.what} holds`)
      }
    })
  })
  const paths = out.map((line) => line.replace(/^\./, ''))
  return [...paths, ...checkReel(narrated).problems]
}

/** A row whose mark says that something is wrong, missing or final. The mark is drawn, never heard: read aloud, its text alone would say the opposite. */
const warns = (row: unknown): boolean => isPlain(row) && ['missing', 'stop', 'hard'].includes(String(row.mark))
/** What a scene shows, as texts a voice can read: its rows, items, steps, points or decision. */
function shownIn(scene: Record<string, unknown>): string[] {
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
  if (scene.kind === 'decision') return [str(scene.question), str(scene.choice), ...list(scene.why).map(str)]
  if (scene.kind === 'stats') return list(scene.items).map((i) => (isPlain(i) ? [str(i.value), str(i.unit), str(i.label)].filter(Boolean).join(' ') : ''))
  if (scene.kind === 'stills' || scene.kind === 'compare') return [scene.a, scene.b].map((x) => (isPlain(x) ? str(x.label) : ''))
  return [scene.rows, scene.items, scene.steps, scene.points, scene.notes].flatMap(list).map((x) => (isPlain(x) ? (warns(x) ? '' : str(x.text)) || str(x.title) || [str(x.label), typeof x.value === 'number' ? String(x.value) : ''].filter(Boolean).join(' ') : str(x)))
}

/** The first `most` words of a text, as wordCount counts them. */
function firstWords(text: string, most: number): string {
  let out = ''
  for (const part of text.trim().split(/(?<=\s)/)) {
    if (wordCount(out + part) > most) break
    out += part
  }
  return out.trim().replace(/[\s,;:·–—-]+$/, '')
}

/**
 * The storyboard with no narrator: each empty word filled from the scene's own data and its chapter's
 * title. It invents nothing, and it always holds.
 */
export function plainStoryboard(skeleton: unknown): unknown {
  const reel = structuredClone(skeleton)
  if (!isPlain(reel) || !Array.isArray(reel.chapters)) return reel
  for (const chapter of reel.chapters) {
    if (!isPlain(chapter) || !Array.isArray(chapter.scenes)) continue
    const title = typeof chapter.title === 'string' && chapter.title.trim() ? chapter.title.trim() : 'This chapter'
    for (const scene of chapter.scenes) {
      if (!isPlain(scene)) continue
      if (scene.sub === '') delete scene.sub
      if (scene.heading === '') scene.heading = firstWords(title, WORD_LIMITS.heading!.most) || 'This chapter'
      if (scene.label === '') scene.label = firstWords(title, WORD_LIMITS.label!.most) || 'Chapter'
      if (scene.say !== '') continue
      // whole texts only, as long as they fit: a sentence cut in two says nothing
      const look = Array.isArray(scene.rows) && scene.rows.some(warns) ? ' Look at the marked rows.' : ''
      let say = `${firstWords(title, 12).replace(/[.!?]+$/, '')}.`
      let read = false
      for (const text of shownIn(scene)) {
        if (!text || text.endsWith('…')) continue // cut for the screen: half a sentence says nothing
        const more = `${say} ${text.replace(/[.!?]+$/, '')}.`
        if (wordCount(`${more}${look} too`) > WORD_LIMITS.say!.most) break
        say = more
        read = true
      }
      scene.say = say + (read ? look.replace('rows.', 'rows too.') : look)
    }
  }
  return reel
}

export const NARRATED_USAGE = 'reel narrated [--plain] <skeleton.json> <reel.json>'

/** `reel narrated <skeleton> <reel>`. Resolves to the exit code. */
export function narratedMain(args: readonly string[], { log = (line: string) => process.stderr.write(`${line}\n`) }: { log?: (line: string) => void } = {}): number {
  const plain = args.includes('--plain')
  const argv = args.filter((a) => a !== '--plain')
  if (argv.length !== 2) {
    log(`reel: narrated takes the skeleton and the narrated storyboard\nusage: ${NARRATED_USAGE}`)
    return 2
  }
  const read = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      log(`reel: ${file}: ${(error as NodeJS.ErrnoException).code === 'ENOENT' ? 'no such file' : `does not read as JSON (${(error as Error).message})`}`)
      return undefined
    }
  }
  const skeleton = read(argv[0]!)
  if (plain && skeleton !== undefined) writeFileSync(argv[1]!, `${JSON.stringify(plainStoryboard(skeleton), null, 2)}\n`)
  const narrated = skeleton === undefined ? undefined : read(argv[1]!)
  if (skeleton === undefined || narrated === undefined) return 2
  const changes = narratedChanges(skeleton, narrated)
  if (changes.length > 0) {
    log(`reel: ${argv[1]} is refused: ${changes.length} change${changes.length === 1 ? '' : 's'} outside the words, or a storyboard that does not hold:\n${changes.map((c) => `  ${c}`).join('\n')}`)
    return 1
  }
  console.log(plain ? `reel: ${argv[1]} is written with plain words, taken from the files` : `reel: ${argv[1]} holds: only the words changed`)
  return 0
}
