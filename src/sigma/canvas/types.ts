// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · what the writer reads and what it writes
// ════════════════════════════════════════════════════════════════════════════
//
//  The writer (writer.ts) is pure: an app's catalog and the trees of one capture in, a list of
//  files out. The files are the two Claude Design types' own files, as each type's `format.md`
//  describes them (read with `describe_type`, never guessed):
//    system/project/    the Design System: tokens, one component per catalog component, fonts, assets
//    screens/project/   the Design canvas: one artboard per screen state, pages by the code's folders
//    sigma.json         grimoire's sidecar: per state, its artboard, its tree hash and its source
//    trees/ trees.json  the tree each frame was drawn from, and what an update starts from (trees.ts)

import type { Catalog } from '../catalog/types.ts'
import type { DrawBrief } from './brief.ts'
import type { Box, CollectedTree, ManifestStory, Platform } from '../types.ts'
import type { PatchSide } from './patch.ts'

/** The caps of the two types (spec D8): a canvas holds 40 pages and 512 files, a Design System 4,080 files. */
export type CanvasLimits = { pages: number; canvasFiles: number; systemFiles: number }

export const CANVAS_LIMITS: CanvasLimits = { pages: 40, canvasFiles: 512, systemFiles: 4080 }

/** A font file is copied into the system at most this large (spec D11, as the reel's look). */
export const MAX_FONT_BYTES = 8 * 1024 * 1024

/** An image of the asset CDN is copied into the system at most this large; a larger one is a picture slot. */
export const MAX_CDN_IMAGE_BYTES = 8 * 1024 * 1024

/** An image of the asset CDN, read: its bytes and its extension by content (`png`, `jpg`, `gif`, `webp`). */
export type CdnImage = { bytes: Buffer; ext: string }

export type CanvasInput = {
  /** The app's name in the sigma block. */
  app: string
  /** The platform whose captures are drawn: one screen size per canvas. */
  platform: Platform
  /** The commit the capture was taken from. */
  commit: string
  /** When the files are written (ISO 8601): the index's `lastChange` and the canvas's `createdOnFiles`. */
  at: string
  /**
   * The commit the canvas stands for now, when an update moved it past `commit` (update.ts): said in
   * `sigma.json` alone, so every file no changed tree reaches keeps its bytes.
   */
  upTo?: string
  /** The device the capture was taken on, as its manifest names it. */
  device?: string
  catalog: Catalog
  /** The capture's states on `platform`, captured or not. */
  stories: ManifestStory[]
  /** The tree of each captured state on `platform`, by story id. */
  trees: ReadonlyMap<string, CollectedTree>
  /** The routes folder (`app`): a screen's section is its route file's folder under it. */
  routesDir: string
  /** The library's level folders, in order: the system's groups follow them. */
  levels: readonly string[]
  /**
   * Each bundled image the trees name, by its file name: its bytes and size in points, null when the
   * app holds no such file; `among`, from the app root, when other files of that name could be it.
   */
  assets: ReadonlyMap<string, { bytes: Buffer; width: number; height: number; among?: string[] } | null>
  /** Each font file the catalog declares (from the app root): its bytes, or why it is not copied (missing, past `MAX_FONT_BYTES`). */
  fonts: ReadonlyMap<string, Buffer | string>
  /** Each asset CDN address the trees load, read once: its bytes, or why it is not copied (another host, a failed fetch, too large). */
  cdnImages: ReadonlyMap<string, CdnImage | string>
  /** Where each component (by catalog id) and each screen (by route file) is declared: `file:line`. */
  sources: ReadonlyMap<string, string>
  /** Where the app declares each owner a captured tree names (`file:line`), null when it declares none: the briefs' sources. */
  declared: ReadonlyMap<string, string | null>
  /** The source around each of those declarations, from its line on (brief.ts `excerptOf`). */
  excerpts: ReadonlyMap<string, string>
  /**
   * What the app's design folder holds now, when it was written from this platform. A frame whose
   * state's tree did not change keeps what a model drew in it.
   */
  previous?: CanvasDrawing
  /** The app's device views (views.ts), in the order their frames follow each screen's; absent when it has none. */
  views?: CanvasView[]
  /**
   * What the folder held in the hub's history, newest first, read once, and only when `previous`
   * cannot keep a frame: a tree that comes back (a PR closed unmerged) gets back what a model drew of it.
   */
  earlier?: () => Iterable<CanvasDrawing>
  /** The frames corrected with no model (atomic.ts), by `frameKey`: written as drawn. */
  patched?: ReadonlyMap<string, string>
  /** The frames corrected that did not pass that check, by `frameKey`: what their briefs start from. */
  seeds?: ReadonlyMap<string, string>
  limits: CanvasLimits
}

/**
 * A device view to draw each screen at: its name, its label and its window, and what its folder
 * holds of the screens as they are now, by the screen's id: each state's result, captured or not,
 * and the tree of each captured one. A state captured beside another version of its screen is not
 * in it (input.ts): the canvas keeps what it holds of it.
 */
export type CanvasView = { name: string; label: string; width: number; height: number; statusBar?: Box; stories: ManifestStory[]; trees: ReadonlyMap<string, CollectedTree> }

/**
 * A canvas as written once: each state's tree hash and the file its frame is in (relative to the
 * app's design folder: an artboard, or a component's preview; `base`, for a device view's state, its
 * screen's hash when it was captured), and a file's bytes by that path. A state that is a screen and a
 * component's story is in two files: its artboard, and its component's `preview`. Of the canvas as it is now,
 * also why each state is not drawn, its images not copied, and the system's copied images by path.
 */
export type CanvasDrawing = {
  states: ReadonlyMap<string, { treeHash: string; artboard: string; preview?: string; base?: string; window?: { width: number; height: number } }>
  file: (file: string) => Buffer | null
  uncaptured?: ReadonlyMap<string, string>
  missingImages?: readonly CdnMissing[]
  image?: (file: string) => Buffer | null
}

/** A state's frame of one kind: a story that is a component's and a screen's has two. */
export const frameKey = (kind: CanvasState['kind'], id: string): string => `${kind} ${id}`

/**
 * A frame to draw again that the canvas as it is holds drawn, from a tree it kept: the drawing, in
 * which file it will be, the two sides of its change (patch.ts), and the state whose screenshot shows it
 * (a web variant's is its page's).
 */
export type CanvasRedraw = { id: string; kind: CanvasState['kind']; drawn: string; file: string; was: PatchSide; is: PatchSide; shot: string; statusBar: Box | null }

/** One file to write, its path relative to the app's design folder (`system/project/tokens.json`). */
export type CanvasFile = { path: string; bytes: Buffer }

/**
 * A state of `sigma.json`: its artboard (a screen) or its component and variant, its tree hash, its
 * source. A screen at a device view (views.ts) names the view, the screen it is of, and that screen's
 * tree hash when the view captured it: another hash now, and the view is stale.
 */
export type CanvasState =
  | { id: string; kind: 'screen'; artboard: string; source: string | null; treeHash: string; view?: string; of?: string; base?: string; window?: { width: number; height: number } }
  | { id: string; kind: 'component'; component: string; variant: string; source: string | null; treeHash: string }

export type CanvasReport = {
  components: number
  artboards: number
  pages: number
  /** Sections merged into their parent folder to fit the page cap. */
  merged: { into: string; from: string[] }[]
  /** Pages whose states share one artboard to fit the file cap. */
  sheets: string[]
  /** What the writer left out or set, and why. */
  notes: string[]
  /** The asset CDN's images copied into the system (one file per content), and those not copied, with why. */
  cdn: { files: number; bytes: number; missing: CdnMissing[] }
  /** The states whose frame is still to draw by a model, screens and components, each with a brief (brief.ts). */
  toDraw: string[]
}

/** An asset CDN image not copied: its address, why, and the states that show it. */
export type CdnMissing = { address: string; why: string; states: string[] }

/** `redraws`: of the frames left to draw, those the last drawing may be corrected for (atomic.ts). */
export type CanvasOutput = { files: CanvasFile[]; report: CanvasReport; briefs: DrawBrief[]; redraws: CanvasRedraw[] }

/** The file beside `sigma.json` that records each document's publish to Claude Design (publish.ts). */
export const PUBLISHED_FILE = 'published.json'

/** The system's tokens, as its drawings read them. */
export const TOKENS_FILE = 'system/project/tokens.css'

/** The folder of the Design System's cover, beside its components': its title card, no component. */
export const COVER_FOLDER = 'Cover'
