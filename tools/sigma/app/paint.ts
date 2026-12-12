/**
 * What an element paints beyond its style: the gradients it draws and the
 * bundled image it shows (a noise texture over a gradient, say). Read from the
 * props the components were rendered with, during the capture, so values a
 * component computes at render time (a gradient matrix sized to its own box)
 * arrive resolved. The canvas's token inventory stacks them into one paint.
 */

export type GradientStop = {
  /** 0 to 1. */
  offset: number;
  /** The colour exactly as the code gave it. */
  color: string;
  /** 0 to 1: a stop's own opacity (svg `stopOpacity`), 1 when none. */
  opacity: number;
};

type GradientBase = {
  /** How the element uses it: its fill, its outline, or not at all. */
  paint: "fill" | "stroke" | "unused";
  units: "objectBoundingBox" | "userSpaceOnUse";
  /** The svg `gradientTransform`, when it has one. */
  transform: string | null;
  stops: GradientStop[];
};

/** Geometry is kept as svg attributes (`"0.5"`, `"50%"`), as the code wrote it. */
export type CollectedGradient =
  | (GradientBase & {
      kind: "linear";
      x1: string;
      y1: string;
      x2: string;
      y2: string;
    })
  | (GradientBase & {
      kind: "radial";
      cx: string;
      cy: string;
      rx: string;
      ry: string;
      fx: string | null;
      fy: string | null;
    });

export type BundledAsset = {
  /** The image's file name in the app (`noisy-texture-100x100.png`). */
  file: string;
  /** React Native's `resizeMode`: `repeat` tiles it. */
  resizeMode: string;
};

const round = (value: number): number => Math.round(value * 1e6) / 1e6;

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  const parsed = Number.parseFloat(text);
  if (!Number.isFinite(parsed)) return null;
  return text.endsWith("%") ? parsed / 100 : parsed;
};

const attribute = (value: unknown, fallback: string): string =>
  typeof value === "number"
    ? String(value)
    : typeof value === "string"
      ? value
      : fallback;

type Point = { x: number; y: number };

const pointOf = (value: unknown, fallback: Point): Point => {
  if (Array.isArray(value)) {
    const [x, y] = value as unknown[];
    if (typeof x === "number" && typeof y === "number") return { x, y };
  }
  if (typeof value === "object" && value !== null) {
    const { x, y } = value as { x?: unknown; y?: unknown };
    if (typeof x === "number" && typeof y === "number") return { x, y };
  }
  return fallback;
};

/**
 * An expo-linear-gradient `LinearGradient`'s paint, from its props: `colors`
 * spread over `locations` (evenly when it has none), from `start` to `end`
 * in the element's own box (top to bottom when it gives neither).
 */
export const expoGradientOf = (
  props: Record<string, unknown>,
): CollectedGradient | null => {
  const { colors, locations } = props;
  if (
    !Array.isArray(colors) ||
    colors.length === 0 ||
    !colors.every((color): color is string => typeof color === "string")
  )
    return null;
  const at = Array.isArray(locations) ? (locations as unknown[]) : null;
  const start = pointOf(props.start, { x: 0.5, y: 0 });
  const end = pointOf(props.end, { x: 0.5, y: 1 });
  return {
    kind: "linear",
    paint: "fill",
    units: "objectBoundingBox",
    x1: String(start.x),
    y1: String(start.y),
    x2: String(end.x),
    y2: String(end.y),
    transform: null,
    stops: colors.map((color, index) => {
      const given = at ? toNumber(at[index]) : null;
      return {
        offset: round(
          given ?? (colors.length === 1 ? 0 : index / (colors.length - 1)),
        ),
        color,
        opacity: 1,
      };
    }),
  };
};

type ElementLike = { props?: Record<string, unknown> };

const childElements = (children: unknown): ElementLike[] => {
  const list = Array.isArray(children) ? children.flat(Infinity) : [children];
  return list.filter(
    (child): child is ElementLike =>
      typeof child === "object" &&
      child !== null &&
      typeof (child as ElementLike).props === "object",
  );
};

/**
 * A react-native-svg `LinearGradient` / `RadialGradient` definition, from its
 * props and its `Stop` children, with the svg defaults for what it leaves out.
 * Its `paint` is decided by what in the same svg refers to its id.
 */
export const svgGradientOf = (
  name: string,
  props: Record<string, unknown>,
): { id: string | null; gradient: CollectedGradient } | null => {
  if (name !== "LinearGradient" && name !== "RadialGradient") return null;
  const stops: GradientStop[] = [];
  for (const child of childElements(props.children)) {
    const stop = child.props ?? {};
    if (typeof stop.stopColor !== "string") continue;
    stops.push({
      offset: round(toNumber(stop.offset) ?? 0),
      color: stop.stopColor,
      opacity: round(toNumber(stop.stopOpacity) ?? 1),
    });
  }
  if (stops.length === 0) return null;
  const base = {
    paint: "unused" as const,
    units:
      props.gradientUnits === "userSpaceOnUse"
        ? ("userSpaceOnUse" as const)
        : ("objectBoundingBox" as const),
    transform:
      typeof props.gradientTransform === "string"
        ? props.gradientTransform
        : null,
    stops,
  };
  const id = typeof props.id === "string" ? props.id : null;
  if (name === "LinearGradient")
    return {
      id,
      gradient: {
        kind: "linear",
        ...base,
        x1: attribute(props.x1, "0%"),
        y1: attribute(props.y1, "0%"),
        x2: attribute(props.x2, "100%"),
        y2: attribute(props.y2, "0%"),
      },
    };
  return {
    id,
    gradient: {
      kind: "radial",
      ...base,
      cx: attribute(props.cx, "50%"),
      cy: attribute(props.cy, "50%"),
      rx: attribute(props.rx ?? props.r, "50%"),
      ry: attribute(props.ry ?? props.r, "50%"),
      fx: props.fx === undefined ? null : attribute(props.fx, ""),
      fy: props.fy === undefined ? null : attribute(props.fy, ""),
    },
  };
};

/** The gradient id an svg `fill` / `stroke` value refers to (`url(#cold)`). */
export const gradientRefOf = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const match = /^url\(#([^)]+)\)$/.exec(value.trim());
  return match?.[1] ?? null;
};

/**
 * What an element inside an svg draws: its colours as the code states them
 * (`#rrggbb`, `#rrggbbaa`, `currentColor`, `url` for a gradient), and a digest
 * of its outline (its path, its points, its place). An icon has no other style,
 * so without this a recoloured or redrawn icon would leave the tree as it was.
 */
export type SvgMarks = {
  fill?: string;
  stroke?: string;
  /** What `currentColor` is, on the svg itself, as the code writes it. */
  color?: string;
  shape?: string;
};

/** The props of react-native-svg's host elements that place or outline what they draw. */
const SHAPE_PROPS = [
  "align",
  "cx",
  "cy",
  "d",
  "fillOpacity",
  "fillRule",
  "height",
  "matrix",
  "meetOrSlice",
  "minX",
  "minY",
  "opacity",
  "points",
  "r",
  "rx",
  "ry",
  "strokeDasharray",
  "strokeLinecap",
  "strokeLinejoin",
  "strokeOpacity",
  "strokeWidth",
  "vbHeight",
  "vbWidth",
  "width",
  "x",
  "x1",
  "x2",
  "y",
  "y1",
  "y2",
];

const hex2 = (value: number): string => value.toString(16).padStart(2, "0");

/** A colour as React Native hands it to the native side (`0xAARRGGBB`, signed on Android). */
const nativeColor = (value: unknown): string | null => {
  if (typeof value === "string") return value;
  if (typeof value !== "number")
    return value === null || value === undefined ? null : JSON.stringify(value);
  const argb = value >>> 0;
  const alpha = argb >>> 24;
  const rgb = [(argb >>> 16) & 255, (argb >>> 8) & 255, argb & 255]
    .map(hex2)
    .join("");
  return `#${rgb}${alpha === 255 ? "" : hex2(alpha)}`;
};

/** A react-native-svg brush (`extractBrush`): a colour, a reference, or the context's. */
const brushColor = (brush: unknown): string | null => {
  if (typeof brush !== "object" || brush === null) return nativeColor(brush);
  const { type, payload } = brush as { type?: unknown; payload?: unknown };
  if (type === 1) return "url";
  if (type === 2) return "currentColor";
  if (type === 3) return "context-fill";
  if (type === 4) return "context-stroke";
  return nativeColor(payload);
};

/** A value with its numbers to the thousandth, so a rounding of the layout is no change. */
const rounded = (value: unknown): unknown =>
  typeof value === "number"
    ? Math.round(value * 1000) / 1000
    : Array.isArray(value)
      ? value.map(rounded)
      : value;

/** 64 bits of a text, as 16 hexadecimal digits (FNV-1a, twice): enough to tell two outlines apart. */
const digest = (text: string): string => {
  let a = 0x811c9dc5;
  let b = 0x9dc5811c;
  for (let at = 0; at < text.length; at++) {
    a = Math.imul(a ^ text.charCodeAt(at), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(at), 0x01000197);
  }
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, "0")).join("");
};

/** What a react-native-svg host element draws, from its props; null for any other element, or one that states nothing. */
export const svgMarksOf = (
  type: string,
  props: Record<string, unknown>,
): SvgMarks | null => {
  if (!type.startsWith("RNSVG")) return null;
  const marks: SvgMarks = {};
  // react-native-svg fills every element with black unless the code says otherwise: `propList` names what it says.
  const stated = Array.isArray(props.propList)
    ? (props.propList as unknown[])
    : [];
  for (const use of ["fill", "stroke"] as const) {
    if (!stated.includes(use)) continue;
    marks[use] = brushColor(props[use]) ?? "none";
  }
  const color = nativeColor(props.color ?? props.tintColor);
  if (color !== null) marks.color = color;
  const outline = SHAPE_PROPS.filter(
    (name) => props[name] !== undefined && props[name] !== null,
  ).map((name) => [name, rounded(props[name])]);
  if (outline.length > 0) marks.shape = digest(JSON.stringify(outline));
  return Object.keys(marks).length === 0 ? null : marks;
};

const IMAGE_FILE = /([^/?#]+\.(?:png|jpe?g|webp|gif))(?:[?#]|$)/i;

/**
 * The file Metro serves in its `unstable_path` query, as it addresses an asset
 * to Android (`…/assets/?unstable_path=.%2Fassets%2Fimages%2Fnoise.png&platform=android`);
 * null for an address without one.
 */
const metroPathOf = (uri: string): string | null => {
  const match = /[?&]unstable_path=([^&#]*)/.exec(uri);
  return match ? decodeURIComponent(match[1]) : null;
};

const uriOf = (source: unknown): string | null => {
  const first = Array.isArray(source) ? (source as unknown[])[0] : source;
  if (typeof first !== "object" || first === null) return null;
  const { uri } = first as { uri?: unknown };
  return typeof uri === "string" ? uri : null;
};

/**
 * The app's own image an `Image` draws: a Metro asset address in development
 * (`…/assets/…/noise.png?platform=ios`) or a file in a release build. A remote
 * image (user content, the asset CDN) is not the app's design and gives null.
 */
export const bundledAssetOf = (
  source: unknown,
  resizeMode: unknown,
): BundledAsset | null => {
  const uri = uriOf(source);
  if (uri === null) return null;
  const isMetroAsset = /^https?:\/\/[^/]+\/assets\//.test(uri);
  const isRemote = /^https?:/.test(uri) && !isMetroAsset;
  if (isRemote) return null;
  const file = IMAGE_FILE.exec(metroPathOf(uri) ?? uri)?.[1];
  if (!file) return null;
  return {
    file,
    resizeMode: typeof resizeMode === "string" ? resizeMode : "cover",
  };
};
