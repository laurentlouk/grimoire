// grimoire graph · a change review's drawings as standalone SVG documents (spec 2026-12-09 D1, D6).
// The drawing code is TypeScript (src/graph/review-svg.ts, built into ./review-drawing.mjs); it
// imports nothing, so each drawing takes the layout it draws with. This file binds the graph page's
// own layouts, so callers pass none:
//   tablesSvg  laid out by data/layout.mjs layoutErd, as the Data tab lays them out
//   flowsSvg   laid out by flows.mjs layoutFlows
//   archSvg    laid out by arch.mjs layoutArch; overlayArch reads targets with data/delta.mjs parseArchTarget
import { layoutFlows } from './flows.mjs'
import { layoutArch } from './arch.mjs'
import { layoutErd } from './data/layout.mjs'
import { parseArchTarget } from './data/delta.mjs'
import * as drawing from './review-drawing.mjs'

export const { MAX_SVG, MARK_WORD, MARK_FORM } = drawing

export const tablesSvg = (cards, opts = {}) => drawing.tablesSvg(cards, { ...opts, layout: layoutErd })
export const flowsSvg = (opts) => drawing.flowsSvg({ ...opts, layout: layoutFlows })
export const archSvg = (opts) => drawing.archSvg({ ...opts, layout: layoutArch })
export const overlayArch = (docs, items) => drawing.overlayArch(docs, items, parseArchTarget)
