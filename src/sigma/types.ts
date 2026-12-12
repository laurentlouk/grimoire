// ════════════════════════════════════════════════════════════════════════════
//  sigma · the shapes a capture folder holds
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture folder: `manifest.json` (one record per story and platform), the element tree of
//  each captured story (`trees/<platform>/<id>.json`), the screenshots (`images/<hash>.png`) and
//  the clips (`clips/<hash>.mp4`). Boxes are in points, in window coordinates: the screenshot's
//  pixels divided by the device's density. On the web a point is a CSS pixel, and the window is
//  the whole page (a page is captured full length), its top left at the document's.

export type Platform = 'ios' | 'android' | 'web'

/** The platforms captured on a device: a simulator, an emulator. */
export type NativePlatform = Exclude<Platform, 'web'>

export type Box = { x: number; y: number; width: number; height: number }

export type GradientStop = {
  /** 0 to 1. */
  offset: number
  /** The colour exactly as the code gave it. */
  color: string
  /** 0 to 1: a stop's own opacity (svg `stopOpacity`), 1 when none. */
  opacity: number
}

type GradientBase = {
  /** How the element uses it: its fill, its outline, or not at all. */
  paint: 'fill' | 'stroke' | 'unused'
  units: 'objectBoundingBox' | 'userSpaceOnUse'
  /** The svg `gradientTransform`, when it has one. */
  transform: string | null
  stops: GradientStop[]
}

/** Geometry is kept as svg attributes (`"0.5"`, `"50%"`), as the code wrote it. */
export type CollectedGradient =
  | (GradientBase & { kind: 'linear'; x1: string; y1: string; x2: string; y2: string })
  | (GradientBase & { kind: 'radial'; cx: string; cy: string; rx: string; ry: string; fx: string | null; fy: string | null })

export type BundledAsset = {
  /** The image's file name in the app (`noise.png`). */
  file: string
  /** React Native's `resizeMode`: `repeat` tiles it. */
  resizeMode: string
}

/** What an element inside an svg draws: its colours, what `currentColor` is there, the colour of a gradient's stop (the web's: a React Native icon's gradients are in `gradients`), and a digest of its outline. */
export type SvgMarks = { fill?: string; stroke?: string; color?: string; stop?: string; shape?: string }

/** One host element of the rendered story. */
export type TreeNode = {
  /** Host component name as React sees it (e.g. `View`, `RCTText`). */
  type: string
  testID: string | null
  /** The class string the element was styled with, when it has one. */
  className: string | null
  /** The element's style, flattened (arrays and nested objects resolved). */
  style: Record<string, unknown>
  /** Addresses of the images from the asset CDN the element draws. Absent when none. */
  images?: string[]
  /** The gradients the element paints, resolved as rendered. Absent when none. */
  gradients?: CollectedGradient[]
  /** The app's own image the element draws (a texture). Absent when none. */
  asset?: BundledAsset
  /** What an element inside an svg draws; absent on any other, and in a tree captured before Sigma recorded it. */
  svg?: SvgMarks
  /** Concatenated text of the element's text children, when it has any. */
  text: string | null
  /** Composite components from the story root down to this element. */
  owners: string[]
  /**
   * On the web: one key per owner, the same for every element one instance of a component renders,
   * so two buttons of one page tell apart. Absent on React Native.
   */
  ownerKeys?: number[]
  /** Measured box in window points; null when the element can't be measured. */
  box: Box | null
  children: TreeNode[]
}

export type WindowMetrics = {
  width: number
  height: number
  /** Pixels per point. */
  scale: number
  fontScale: number
  /** On the web: the browser window the page was laid out in, in CSS pixels (`width` and `height` are the whole page's). */
  viewport?: { width: number; height: number }
}

/** A font face a web page loaded from the app's own server, kept by content in the capture folder. */
export type WebFont = {
  /** The family the page's stylesheets name it by (its `@font-face`). */
  family: string
  weight: number
  italic: boolean
  /** The file in the capture folder (`fonts/<sha256-16>.<ext>`); when `why` is set, the URL it was loaded from. */
  file: string
  /** Why the face was not kept (another host, not a font, past 8 MB); absent when it was. */
  why?: string
}

/**
 * On the web: the bytes a page drew from the app's own server, kept by content in the capture
 * folder while the dev server ran (spec docs/specs/2026-12-11-sigma-web-canvas-design.md, W7 and W8).
 */
export type WebFiles = {
  /** Each same-origin image the page drew, by its address: its file (`assets/<sha256-16>.<ext>`), or why it was not kept. */
  images: Record<string, { file: string } | { why: string }>
  /** Each font face the page loaded from the app's own server. */
  fonts: WebFont[]
}

export type CollectedTree = {
  storyId: string
  platform: Platform
  window: WindowMetrics
  root: TreeNode
  /** On the web: the fonts and images the page drew, kept by content. Absent on React Native. */
  web?: WebFiles
}

export type FailureClass =
  | 'network'
  | 'remote-image'
  | 'asset-image'
  | 'threw'
  | 'empty'
  | 'timeout'
  | 'unstable'
  | 'stuck'
  | 'parameters'
  | 'clip'
  /** A web page that went elsewhere (a redirect) or is not a development build. */
  | 'redirected'
  | 'production'
  /** A page that asked its data for a request no recording answers (spec D7): the request is named. */
  | 'replay-miss'
  /** On a device view (views.ts): shown in a window that is not the view's. */
  | 'window'

export type StoryStatus = 'captured' | 'failed' | 'quarantined'

/** A recorded clip, `clips/<hash>.mp4`. */
export type ClipInfo = { hash: string; duration: number; width: number; height: number; bytes: number }

/** One story on one platform, as the manifest records it. */
export type ManifestStory = {
  id: string
  title: string
  name: string
  level: string
  platform: Platform
  status: StoryStatus
  durationMs: number
  image: { hash: string; width: number; height: number } | null
  /** Tree file, relative to the capture folder. */
  tree: string | null
  failure: { class: FailureClass; reason: string } | null
  clip: ClipInfo | null
  clipMs?: number
  quarantine: { reason: string; date: string; owner: string } | null
  /** Set on a captured story that draws nothing and declared it would. */
  rendersNothing?: { reason: string }
  /** Sorted addresses of the images from the asset CDN the story shows. */
  assetImages?: string[]
}

export type PlatformSummary = {
  device: string
  seconds: number
  clipSeconds: number
  counts: {
    captured: number
    failed: number
    quarantined: number
    rendersNothing: number
    clips: number
    clipFailures: number
  }
}

/**
 * Where a capture run's time went (spec D15), in seconds: the whole run, Metro's start, and the
 * devices' preparation. Each state's own time is its `durationMs`.
 */
export type RunTiming = { runSeconds: number; metroSeconds: number; prepareSeconds: number }

export type Manifest = {
  version: 1
  commit: string
  treeHash: string
  dirty: boolean
  platforms: Partial<Record<Platform, PlatformSummary>>
  stories: ManifestStory[]
  /** Where the last run that wrote it spent its time; absent before it was recorded, or from a capture that does not record it. */
  timing?: RunTiming
}

/** Every platform, in the order every list of the board shows them. */
export const PLATFORMS: Platform[] = ['ios', 'android', 'web']

/** The native platforms `sigma capture` takes when no one platform is given (`--platform both`, its default). */
export const BOTH_NATIVE: readonly NativePlatform[] = ['ios', 'android']

/** Code-point order, as every sorted list of the catalog is. */
export const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
