// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the frames a model draws: one per captured state, kept one by one
// ════════════════════════════════════════════════════════════════════════════
//
//  Every captured state is drawn in a frame of its own (issue #283): a screen in its artboard
//  (screens.ts), a component's story in its preview (system.ts). A frame is a `<div>` whose opening
//  tag names its state (`data-sigma-state`). The code writes each new or changed frame "to draw"
//  (`data-sigma-draw`, labelled); a model draws it from its brief (brief.ts). One tag decides it,
//  for the writer, `sigma to-draw`, `sigma compare-artboard` and `sigma init --cleanup` alike: the
//  frame's opening tag carries the mark or it does not. A drawn frame is kept on its own: when one
//  state of a sheet or a preview changes, its siblings keep their drawings (`frameOf`).

import { canvasEscape, inlineCss } from './style.ts'
import type { CanvasState } from './types.ts'

/** The file a state's frame is in, relative to the app's design folder: its artboard, or its component's preview. */
export const artboardOfState = (state: CanvasState): string => (state.kind === 'screen' ? state.artboard : `system/project/components/${state.component}/preview.html`)

/** Whether a path names a file a frame can be in: an artboard of the canvas, or a component's preview. */
export const isFramePath = (file: string): boolean => /^screens\/project\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.dc\.html$/.test(file) || /^system\/project\/components\/[A-Za-z0-9_$]+\/preview\.html$/.test(file)

/** What marks a frame no model drew yet, in its opening tag. */
export const TO_DRAW_MARK = 'data-sigma-draw="to draw"'

/** Where the frame of `state` opens in `html`: the `<div` of its opening tag, and its end; null when none. */
function frameTagOf(html: string, state: string): { open: number; close: number } | null {
  const named = `data-sigma-state="${canvasEscape(state)}"`
  for (let at = html.indexOf(named); at >= 0; at = html.indexOf(named, at + 1)) {
    const open = html.lastIndexOf('<', at)
    const close = html.indexOf('>', at)
    // The attribute of a `<div>` tag, not text that reads like one.
    if (open < 0 || close < 0 || !/^<div\s/i.test(html.slice(open, at)) || html.slice(open + 1, at).includes('>')) continue
    return { open, close }
  }
  return null
}

/** Whether the frame of `state` in an artboard is still to draw: its opening tag carries the mark. */
export function frameToDraw(html: string, state: string): boolean {
  const tag = frameTagOf(html, state)
  return tag !== null && html.slice(tag.open, tag.close).includes(TO_DRAW_MARK)
}

/**
 * The frame of `state` in an artboard, its whole `<div>`: from its opening tag to the `</div>` that
 * closes it, counting the `<div>` tags inside. Null when the artboard has no such frame, or it does
 * not close.
 */
export function frameOf(html: string, state: string): string | null {
  const tag = frameTagOf(html, state)
  if (tag === null) return null
  const divs = /<div\b|<\/div\s*>/gi
  divs.lastIndex = tag.close
  let depth = 1
  for (let found = divs.exec(html); found !== null; found = divs.exec(html)) {
    depth += found[0].startsWith('</') ? -1 : 1
    if (depth === 0) return html.slice(tag.open, found.index + found[0].length)
  }
  return null
}

/** A frame to draw: the box the state is drawn in, labelled with what it shows. */
export const toDrawFrame = (state: string, title: string, width: number, height: number): string =>
  `<div data-sigma-state="${canvasEscape(state)}" ${TO_DRAW_MARK} style="${canvasEscape(
    inlineCss([
      ['width', `${width}px`],
      ['height', `${height}px`],
      ['position', 'relative'],
      ['overflow', 'hidden'],
      ['display', 'flex'],
      ['align-items', 'center'],
      ['justify-content', 'center'],
      ['box-sizing', 'border-box'],
      ['flex-shrink', '0'],
      ['border', '1px dashed #8a8a8a'],
      ['background-color', '#f2f2f2'],
      ['color', '#555555'],
      ['font-family', 'system-ui, sans-serif'],
      ['font-size', '14px'],
    ]),
  )}">To draw: ${canvasEscape(title)}</div>`
