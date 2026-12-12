import type { BundledAsset, CollectedGradient, SvgMarks } from "./paint";

/**
 * Shared shapes of a Sigma capture on React Native.
 *
 * Boxes are in points (dp), in window coordinates: the same space as the
 * screenshot divided by the device's pixel density.
 */

export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** One host element of the rendered story. */
export type TreeNode = {
  /** Host component name as React sees it (e.g. `View`, `RCTText`). */
  type: string;
  testID: string | null;
  /** NativeWind class string, read from the `CssInterop.*` wrapper fiber. */
  className: string | null;
  /** The element's style, flattened (arrays and nested objects resolved). */
  style: Record<string, unknown>;
  /**
   * Addresses of the images from an asset host this element draws (the
   * capture waited for them to load). Absent when it draws none.
   */
  images?: string[];
  /**
   * The gradients the element paints (an expo `LinearGradient`, or those an
   * svg defines), resolved as rendered. Absent when none.
   */
  gradients?: CollectedGradient[];
  /** The app's own image the element draws (a texture). Absent when none. */
  asset?: BundledAsset;
  /** What an element inside an svg draws: its colours and its outline. Absent on any other. */
  svg?: SvgMarks;
  /** Concatenated text of the element's text children, when it has any. */
  text: string | null;
  /** Composite components from the story root down to this element. */
  owners: string[];
  /** Measured box in window points; null when the element can't be measured. */
  box: Box | null;
  children: TreeNode[];
};

export type WindowMetrics = {
  width: number;
  height: number;
  /** Pixels per point. */
  scale: number;
  fontScale: number;
};

export type CollectedTree = {
  storyId: string;
  platform: "ios" | "android";
  window: WindowMetrics;
  root: TreeNode;
};

/**
 * What a story declares for the capture, in its `parameters.designCanvas`:
 * the reasons that are text, and `motion` exactly as the story wrote it (the
 * runner checks it, so a bad value is named there).
 */
export type DeclaredParameters = {
  /** Not a still (it loops, it needs a person): quarantined with this reason. */
  skip?: string;
  /** Shows nothing on purpose (hidden, empty): captured, flagged as empty. */
  expectEmpty?: string;
  /** The story animates: a clip is recorded after the still. Unchecked here. */
  motion?: unknown;
};

/** What went wrong while a story rendered. */
export type StoryIssues = {
  /** `METHOD url` of every network call the story made. */
  network: string[];
  /** URIs of remote images the story shows (asset hosts left out). */
  remoteImages: string[];
  /** The error message when the story threw while rendering. */
  threw: string | null;
};
