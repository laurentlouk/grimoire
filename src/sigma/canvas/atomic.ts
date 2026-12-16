// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · each drawing a change reached, corrected and checked before it is kept
// ════════════════════════════════════════════════════════════════════════════
//
//  A state whose tree changed was drawn once by a model. The writer returns that drawing with its old
//  tree and its new one (writer.ts `redraws`), and this corrects it with no model (spec
//  2026-12-12-sigma-atomic-update D3):
//  1. The change is written into the drawing (patch.ts). One it cannot state leaves the frame to a model.
//  2. The last drawing and the corrected one are drawn offline, side by side, in one browser, from a
//     copy of the files the writer is about to write: the app's design folder is not touched.
//  3. Each element that carries a reference must be as near its new box as it was near its old one.
//  4. The texts are in place and in colour, and, when the capture holds the state's screenshot, no
//     element and no region past its limit (artboard-compare.ts) where the change is. What already
//     failed somewhere the change does not touch is no fault of the correction.
//  A correction that passes is the frame. One that does not is what its brief starts from: its
//  references are the new tree's, and most of it is right.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Box, Platform, TreeNode } from '../types.ts'
import { checkDrawing, checkTexts, checkedTreeOf, expectedTextsOf, type ArtboardDrawer, type ArtboardDrawing } from './artboard-compare.ts'
import { frameOf } from './frames.ts'
import { safeAreaInsetsOf } from './insets.ts'
import { patchFrame, tokensOfCss, type FramePatch } from './patch.ts'
import { TOKENS_FILE, frameKey, type CanvasFile, type CanvasRedraw } from './types.ts'

/** How much further from its box than it was an element of a corrected drawing may be, in points: what a browser and a device round apart. */
export const CORRECTION_SLACK = 1.5

/** How many frames are drawn at once. */
const CORRECTIONS_AT_ONCE = 4

/** The corrected frames that passed and those that did not, by `frameKey`, and why a frame is left to a model. */
export type Corrections = { patched: Map<string, string>; seeds: Map<string, string>; left: { id: string; why: string }[] }

const edgesOf = (box: Box): number[] => [box.x, box.y, box.x + box.width, box.y + box.height]

/** The furthest any edge of `drawn` is from `box`'s. */
const offBy = (drawn: Box, box: Box): number => Math.max(...edgesOf(drawn).map((edge, index) => Math.abs(edge - (edgesOf(box)[index] ?? 0))))

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Why the corrected drawing is not what the app shows now; null when it is. */
export function correctionFault(input: { redraw: CanvasRedraw; patch: FramePatch; before: ArtboardDrawing; after: ArtboardDrawing; platform: Platform; screenshot: Buffer | null }): string | null {
  const { redraw, patch, before, after, platform } = input
  const { tree, frame } = redraw.is
  for (const [ref, { from, was, is }] of Object.entries(patch.boxes)) {
    const [old, now] = [before.boxes?.[from], after.boxes?.[ref]]
    if (is === null || now === undefined) continue
    const off = offBy(now, is)
    // What the drawing was already off by, it may still be.
    const held = was === null || old === undefined ? 0 : offBy(old, was)
    if (off > held + CORRECTION_SLACK) return `${ref} is drawn ${Math.round(off * 10) / 10} pt from where the app shows it`
  }
  // Where the change is: each element whose content changed, and each one it moved.
  const touched = new Set(patch.touched)
  const area: Box[] = []
  for (const [ref, { was, is }] of Object.entries(patch.boxes)) {
    const moved = was === null || is === null ? was !== is : offBy(was, is) > 0.5
    if (moved) touched.add(ref)
    if (touched.has(ref)) for (const box of [was, is]) if (box !== null) area.push(box)
  }
  const changed = (box: Box): boolean => area.some((other) => overlaps(box, other))
  const noFile = (node: TreeNode): boolean => (node.images ?? []).some((address) => redraw.is.image(address) === null) || (node.asset !== undefined && redraw.is.asset(node.asset.file) === null)
  const root = checkedTreeOf(tree.root, redraw.is.refs, noFile)
  const { texts, fills, elementsOver, regionsOver } =
    input.screenshot === null
      ? { texts: checkTexts(expectedTextsOf(root, frame, platform === 'web').filter((text) => text.faded !== true), after.texts), fills: [], elementsOver: [], regionsOver: [] }
      : checkDrawing(after, { kind: redraw.kind, platform, root, frame, scale: tree.window.scale, screenshot: input.screenshot, leftOut: redraw.kind === 'component' || platform === 'web' ? null : safeAreaInsetsOf(tree), statusBar: redraw.statusBar })
  for (const [said, findings] of [['is missing', texts.missing], ['is out of place', texts.misplaced], ['is in another colour', texts.recoloured]] as const) {
    const text = findings.find((finding) => touched.has(finding.ref) || changed(finding.box))
    if (text !== undefined) return `the text ${JSON.stringify(text.text)} ${said}`
  }
  const fill = fills.find((finding) => touched.has(finding.ref))
  if (fill !== undefined) return `${fill.ref} is filled with ${fill.drawnColor}, and the app's is ${fill.color}`
  const element = elementsOver.find((finding) => touched.has(finding.ref) || changed(finding.box))
  if (element !== undefined) return `${element.ref} does not look as the app shows it`
  const region = regionsOver.find((finding) => changed(finding.box))
  return region === undefined ? null : `${Math.round(region.area)} pt² of the change is not drawn as the app shows it`
}

/**
 * Corrects each frame of `redraws`, in a copy of `files`, the canvas the writer is about to write over
 * the design folder `dir`. `screenshots`: each state's, when the capture holds it.
 */
export async function correctedFrames(input: { redraws: readonly CanvasRedraw[]; files: readonly CanvasFile[]; dir: string; platform: Platform; screenshots: ReadonlyMap<string, string>; drawer: () => ArtboardDrawer }): Promise<Corrections> {
  const done: Corrections = { patched: new Map(), seeds: new Map(), left: [] }
  const held = new Map(input.files.map((file) => [file.path, file.bytes]))
  const tokens = tokensOfCss(held.get(TOKENS_FILE)?.toString('utf8') ?? '')
  const work = input.redraws.flatMap((redraw) => {
    const patch = patchFrame({ drawn: redraw.drawn, was: redraw.was, is: redraw.is, tokens })
    if ('refused' in patch) {
      done.left.push({ id: redraw.id, why: patch.refused })
      return []
    }
    return [{ redraw, patch }]
  })
  if (work.length === 0) return done

  const stage = mkdtempSync(path.join(tmpdir(), 'sigma-correct-'))
  const drawer = input.drawer()
  try {
    // The images the last drawings show, then the files as they will be.
    for (const folder of ['system/project/assets', 'screens/project/ds']) if (existsSync(path.join(input.dir, folder))) cpSync(path.join(input.dir, folder), path.join(stage, folder), { recursive: true })
    for (const file of input.files) {
      if (file.path.startsWith('trees')) continue
      mkdirSync(path.dirname(path.join(stage, file.path)), { recursive: true })
      writeFileSync(path.join(stage, file.path), file.bytes)
    }
    /** The frame of a state drawn in its own file, as `frame`. */
    const drawn = async (redraw: CanvasRedraw, frame: string, name: string): Promise<ArtboardDrawing> => {
      const page = held.get(redraw.file)?.toString('utf8') ?? ''
      const slot = frameOf(page, redraw.id)
      if (slot === null) throw new Error(`${redraw.file} holds no frame of it`)
      // Beside its file, so each link leads where it will.
      const at = path.join(stage, path.dirname(redraw.file), `${name}.dc.html`)
      writeFileSync(at, page.replace(slot, () => frame))
      return drawer.render(at, redraw.id, redraw.is.tree.window, stage)
    }
    let next = 0
    const worker = async (): Promise<void> => {
      for (let index = next++; index < work.length; index = next++) {
        const { redraw, patch } = work[index] as (typeof work)[number]
        const key = frameKey(redraw.kind, redraw.id)
        let why: string | null
        try {
          const before = await drawn(redraw, redraw.drawn, `sigma-was-${index}`)
          const after = await drawn(redraw, patch.frame, `sigma-is-${index}`)
          const shot = input.screenshots.get(redraw.shot)
          why = correctionFault({ redraw, patch, before, after, platform: input.platform, screenshot: shot === undefined ? null : readFileSync(shot) })
        } catch (error) {
          why = `it could not be checked: ${error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error)}`
        }
        if (why === null) done.patched.set(key, patch.frame)
        else {
          done.seeds.set(key, patch.frame)
          done.left.push({ id: redraw.id, why })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CORRECTIONS_AT_ONCE, work.length) }, worker))
  } finally {
    await drawer.close()
    rmSync(stage, { recursive: true, force: true })
  }
  return done
}
