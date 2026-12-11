// reel · video out's designed screens beside what was built (spec 2026-12-09 D9): each new or changed
// artboard of the run's design, its picture drawn offline beside the picture of its state after the
// build. A state the capture lacks is shown missing, with the reason, never left out.
//
// The recap (scripts/change-review.mjs recap, with the design beside the delta or --design) has drawn
// the artboards into <recap dir>/design/ and paired each one. With --sigma, facts out pairs them again
// (scripts/design.mjs pair) after its own recapture, which captured the states the design names
// (sigma-screens.ts, --states): the built side is then the newest picture. Without it, the recap's
// pairing is shown as it was. The pictures are copied beside the reel, under designed/; one over 16 MB
// is never shown. Nothing is guessed: a side with no picture says why.
//
// Video in's variants (spec 2026-12-09 D8, D11): each variant's own design, docs/prototypes/<id>/<a|b>.design/,
// drawn offline the same way; its A or B chapter shows its new and changed screens (drawVariantDesign).
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJsonObject, shownPath } from './run-folder.ts'
import type { Json } from './run-folder.ts'
import { STILLS_MAX_BYTES, STILLS_PAN_RATIO } from './scenes.ts'
import { sigmaObject, sigmaString } from './sigma-screens.ts'
import type { Scene } from './types.ts'

/** The design CLI, beside the engine: the installed plugin is the whole repository. */
const DESIGN_CLI = fileURLToPath(new URL('../../scripts/design.mjs', import.meta.url))
/** Where the pictures go, in the reel's folder. */
export const DESIGNED_DIR = 'designed'
/** The pairs shown as scenes, at most; the others are rows, and all of them cards. */
export const DESIGNED_SHOTS = 6

/**
 * One designed screen as video out shows it: its picture and the build's, beside the reel (designed/…),
 * each null with the reason there is none; and the scene that shows it (null: past DESIGNED_SHOTS, a row).
 */
export type DesignedPair = { file: string; title: string; role: string; state: string | null; designed: string | null; built: string | null; designedWhy: string | null; builtWhy: string | null; scene: string | null }

/** One fact of the screens chapter, before facts out gives it its group and its id. */
export type DesignedItem = { kind: string; text: string; cause: string | null; detail: string | null; missing: string | null; from: string | null; designed?: DesignedPair }

/** A side's reason, as pair and the recap word it: the cause of a designed side, the missing of a built one. */
const causeText = (v: unknown): string | null => sigmaString(sigmaObject(v)?.text)

/**
 * The design's pairs of the recap: from a fresh `design.mjs pair` against `hub` when one is given and the
 * design folder is there, else the recap's own. Each picture copied under <reelDir>/designed/. A recap
 * with no design has none.
 */
export function readDesigned(recapPath: string | null, { reelDir, root, hub = null }: { reelDir: string; root: string; hub?: string | null }): DesignedItem[] {
  // an earlier run's pictures never outlive it, whatever this one shows
  const out = join(reelDir, DESIGNED_DIR)
  rmSync(out, { recursive: true, force: true })
  if (recapPath === null) return []
  const recap = existsSync(recapPath) ? readJsonObject(recapPath) : null
  const design = sigmaObject(recap?.design)
  if (design === null) return []
  const from = shownPath(recapPath, root)
  const reportDir = dirname(recapPath)
  const why = sigmaString(design.why)
  if (why !== null) return [{ kind: 'designed-unread', text: 'The designed screens', cause: null, detail: null, missing: why, from }]
  const folder = sigmaString(design.folder)
  const renderDir = join(reportDir, 'design')
  // the built side again, after facts out's own recapture: absolute paths, as pair prints them
  let boards: Json[] | null = null
  let fresh = false
  if (hub !== null && folder !== null && existsSync(join(resolve(root, folder), 'canvas.json'))) {
    const run = spawnSync(process.execPath, [DESIGN_CLI, 'pair', resolve(root, folder), '--render', renderDir, '--hub', hub], { encoding: 'utf8', timeout: 120000 })
    try {
      const pairs = sigmaObject(JSON.parse(run.stdout))
      if (pairs && Array.isArray(pairs.boards)) {
        boards = pairs.boards.map(sigmaObject).filter((b): b is Json => b !== null)
        fresh = true
      }
    } catch {
      boards = null
    }
  }
  if (boards === null) boards = (Array.isArray(design.boards) ? design.boards : []).map(sigmaObject).filter((b): b is Json => b !== null)
  const at = (p: string | null): string | null => (p === null ? null : fresh ? p : resolve(reportDir, p))
  // a picture copied beside the reel: its path there, or why it is not shown
  const copy = (src: string | null, name: string): { file: string | null; why: string | null } => {
    if (src === null) return { file: null, why: null }
    try {
      if (statSync(src).size > STILLS_MAX_BYTES) return { file: null, why: `its picture is over ${STILLS_MAX_BYTES / 1048576} MB, which a video never shows` }
      mkdirSync(out, { recursive: true })
      copyFileSync(src, join(out, name))
      return { file: `${DESIGNED_DIR}/${name}`, why: null }
    } catch {
      return { file: null, why: `its picture ${src} could not be read` }
    }
  }
  const items: DesignedItem[] = []
  let shots = 0
  boards.forEach((b, n) => {
    const file = sigmaString(b.file)
    const role = sigmaString(b.role)
    if (file === null || role === null || role === 'today') return
    const title = sigmaString(b.title) ?? file
    const state = sigmaString(b.state) ?? sigmaString(b.route)
    const d = sigmaObject(b.designed)
    const designed = copy(at(sigmaString(d?.png)), `${n}-designed.png`)
    const designedWhy = designed.file ? null : (designed.why ?? causeText(d?.cause) ?? 'not drawn')
    const builtSide = sigmaObject(b.built)
    const built = copy(at(sigmaString(builtSide?.image)), `${n}-built.png`)
    const builtWhy = built.file ? null : (built.why ?? sigmaString(builtSide?.missing) ?? 'the capture was not read: give facts out --sigma <hub>')
    const scene = designed.file || built.file ? (++shots <= DESIGNED_SHOTS ? `screens-designed-${shots}` : null) : null
    const pair: DesignedPair = { file, title, role, state, designed: designed.file, built: built.file, designedWhy, builtWhy, scene }
    const missing = builtWhy !== null ? `built: ${builtWhy}` : designedWhy !== null ? `designed: ${designedWhy}` : null
    // a row says what is missing; a pair with both pictures, which screen it is
    items.push({ kind: builtWhy !== null ? 'designed-missing' : 'designed', text: `${title}: designed beside built`, cause: null, detail: missing === null ? `${role}${state ? `, ${state}` : ''}` : null, missing, from, designed: pair })
  })
  return items
}

/** Each designed screen beside its build: two pictures, nothing compared (ring: false); a side with no picture says it is missing. */
export function designedScenes(items: readonly { id: string; designed?: DesignedPair }[], persona: string, placed: Record<string, string>): Scene[] {
  const words = { persona, say: '', label: '', heading: '' }
  return items.flatMap((i): Scene[] => {
    const p = i.designed
    if (!p || p.scene === null) return []
    placed[i.id] = p.scene
    return [{ kind: 'stills', id: p.scene, ...words, ring: false, a: p.designed ? { label: 'Designed', image: p.designed } : { label: 'Designed: not drawn' }, b: p.built ? { label: 'Built', image: p.built } : { label: 'Built: missing' } }]
  })
}

/** A variant's designed screen as video in shows it: its picture beside the reel, or why there is none. */
export type DesignShot = { file: string; title: string; role: string; image: string | null; tall: boolean; why: string | null }

/**
 * A prototype variant's design drawn offline into <reelDir>/<dir>/ (scripts/design.mjs render, then
 * pair for each artboard's role): each new or changed artboard's picture, in the design's order. Null
 * when the variant has no design (`folder` null: there is no variant); one entry with no picture and
 * its `why` when it could not be drawn. An earlier run's <dir>/ is removed first, on every path.
 */
export function drawVariantDesign(folder: string | null, { reelDir, dir }: { reelDir: string; dir: string }): DesignShot[] | null {
  const out = join(reelDir, dir)
  rmSync(out, { recursive: true, force: true })
  if (folder === null || !existsSync(join(folder, 'canvas.json'))) return null
  const drawn = spawnSync(process.execPath, [DESIGN_CLI, 'render', folder, out], { encoding: 'utf8', timeout: 600000 })
  const paired = drawn.status === 0 || drawn.status === 1 ? spawnSync(process.execPath, [DESIGN_CLI, 'pair', folder, '--render', out], { encoding: 'utf8', timeout: 120000 }) : null
  let boards: Json[] | null = null
  try {
    const pairs = paired ? sigmaObject(JSON.parse(paired.stdout)) : null
    if (pairs && Array.isArray(pairs.boards)) boards = pairs.boards.map(sigmaObject).filter((b): b is Json => b !== null)
  } catch {
    boards = null
  }
  if (boards === null) {
    const said = ((paired ?? drawn).stderr || '').trim().split('\n').at(-1) || 'it printed nothing'
    return [{ file: '', title: 'The design', role: '', image: null, tall: false, why: `design.mjs could not draw it: ${said}` }]
  }
  return boards.flatMap((b): DesignShot[] => {
    const file = sigmaString(b.file)
    const role = sigmaString(b.role)
    if (file === null || role === null || role === 'today') return []
    const d = sigmaObject(b.designed)
    const png = sigmaString(d?.png)
    const size = sigmaObject(d?.size)
    const tall = typeof size?.width === 'number' && typeof size?.height === 'number' && size.height > size.width * STILLS_PAN_RATIO
    return [{ file, title: sigmaString(b.title) ?? file, role, image: png ? `${dir}/${relative(out, png).split(sep).join('/')}` : null, tall, why: png ? null : (causeText(d?.cause) ?? 'not drawn') }]
  })
}
