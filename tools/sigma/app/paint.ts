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
  /** The image's file name in the app (`noisy-texture-100x100.png`), its density suffix (`@3x`) left out. */
  file: string;
  /** React Native's `resizeMode`: `repeat` tiles it. */
  resizeMode: string;
  /**
   * The folder Metro serves it from, relative to Metro's root (`src/images`), as the address names
   * it. Absent when the address names none (a release build's file).
   */
  dir?: string;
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

/** `noise@3x.png` → `noise.png`: the name the app's `require` gives. */
const withoutDensity = (file: string): string =>
  file.replace(/@[0-9.]+x(\.[A-Za-z]+)$/, "$1");

/**
 * The folder of a Metro asset address, relative to Metro's root: Android's
 * `unstable_path` (`./src/images/noise.png`), else the path after `/assets/`
 * (`http://host/assets/src/images/noise@3x.png?…`). Null for any other address.
 */
export const metroDirOf = (uri: string): string | null => {
  const local = metroPathOf(uri);
  const served = /^https?:\/\/[^/]+\/assets\/([^?#]*)/.exec(uri)?.[1];
  let file: string | null = local;
  if (file === null && served !== undefined) {
    try {
      file = decodeURIComponent(served);
    } catch {
      // A malformed escape (`%E0%A4%A`): no folder, rather than a capture that throws.
      return null;
    }
  }
  if (file === null) return null;
  const parts = file.replace(/^\.\//, "").split("/");
  parts.pop();
  return parts.join("/");
};

/**
 * The app's own image an `Image` draws: a Metro asset address in development
 * (`…/assets/…/noise.png?platform=ios`) or a file in a release build. A remote
 * image (user content, the asset CDN) is not the app's design and gives null.
 * The file is named as the app requires it, and the folder Metro serves it
 * from is kept, so the canvas finds it wherever the app keeps it.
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
  const dir = isMetroAsset || metroPathOf(uri) !== null ? metroDirOf(uri) : null;
  return {
    file: withoutDensity(file),
    resizeMode: typeof resizeMode === "string" ? resizeMode : "cover",
    ...(dir === null || dir === "" ? {} : { dir }),
  };
};

/** A react-native-svg element's drawing attributes, by their svg names in camel case; stops under `stops`. */
export type SvgAttributes = { [name: string]: string | number | GradientStop[] };

/** The attributes an svg element draws with, kept as the code gave them. */
const SVG_ATTRIBUTES = [
  "x", "y", "dx", "dy", "width", "height", "rx", "ry", "cx", "cy", "r", "fx", "fy",
  "x1", "y1", "x2", "y2", "d", "points", "fill", "fillOpacity", "fillRule",
  "stroke", "strokeWidth", "strokeOpacity", "strokeLinecap", "strokeLinejoin",
  "strokeDasharray", "strokeDashoffset", "strokeMiterlimit", "opacity",
  "transform", "clipPath", "clipRule", "mask", "id", "viewBox",
  "preserveAspectRatio", "gradientUnits", "gradientTransform", "patternUnits",
  "patternContentUnits", "patternTransform", "maskUnits", "maskContentUnits",
  "clipPathUnits", "href", "xlinkHref", "fontSize", "fontWeight", "fontFamily",
  "fontStyle", "textAnchor", "letterSpacing", "color", "content",
] as const;

/** react-native-svg's element components, by the name React sees. */
export const SVG_COMPONENTS: ReadonlySet<string> = new Set([
  "Svg", "G", "Path", "Rect", "Circle", "Ellipse", "Line", "Polygon",
  "Polyline", "Text", "TSpan", "TextPath", "Use", "Image", "Symbol", "Defs",
  "LinearGradient", "RadialGradient", "ClipPath", "Mask", "Pattern", "Marker",
]);

/**
 * An svg element's drawing attributes, from the props it was rendered with:
 * strings and finite numbers as given, a dash array as its numbers, a 6-number
 * transform as a `matrix()`. A paint react-native-svg has already turned into
 * its native form (an object) is left out. A gradient keeps its stops.
 */
export const svgAttributesOf = (
  name: string,
  props: Record<string, unknown>,
): SvgAttributes => {
  const attributes: SvgAttributes = {};
  for (const key of SVG_ATTRIBUTES) {
    const value = props[key];
    const as = key === "xlinkHref" ? "href" : key;
    if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) attributes[as] = value;
    else if (key === "strokeDasharray" && Array.isArray(value) && value.every((n) => typeof n === "number")) attributes[as] = value.join(" ");
    else if (key === "transform" && Array.isArray(value) && value.length === 6 && value.every((n) => typeof n === "number")) attributes[as] = `matrix(${value.join(" ")})`;
  }
  const gradient = svgGradientOf(name, props);
  if (gradient) attributes.stops = gradient.gradient.stops;
  return attributes;
};

/**
 * A text input's hint and value, as its props gave them. A secure input keeps
 * only `length`, the number of dots it shows: never its characters.
 */
export type TextInputState = {
  placeholder?: string;
  placeholderTextColor?: string;
  value?: string;
  defaultValue?: string;
  length?: number;
  secureTextEntry?: boolean;
  multiline?: boolean;
};

/**
 * A text input host's hint and value: `placeholder` and its colour, `value`
 * (else the `text` the host holds), `defaultValue`, `secureTextEntry`,
 * `multiline`. Each only when the props give it. A secure input (a password)
 * keeps the length of what it holds, and nothing of the characters.
 */
export const textInputOf = (props: Record<string, unknown>): TextInputState => {
  const text = (key: string): string | undefined =>
    typeof props[key] === "string" ? (props[key] as string) : undefined;
  const held = text("text");
  const value = text("value") ?? (held === "" ? undefined : held);
  const placeholder = text("placeholder");
  const placeholderTextColor = text("placeholderTextColor");
  const defaultValue = text("defaultValue");
  const secure = props.secureTextEntry === true;
  const shown = value ?? defaultValue;
  return {
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(placeholderTextColor === undefined ? {} : { placeholderTextColor }),
    ...(secure
      ? shown === undefined ? {} : { length: Array.from(shown).length }
      : {
          ...(value === undefined ? {} : { value }),
          ...(defaultValue === undefined ? {} : { defaultValue }),
        }),
    ...(typeof props.secureTextEntry === "boolean" ? { secureTextEntry: props.secureTextEntry } : {}),
    ...(typeof props.multiline === "boolean" ? { multiline: props.multiline } : {}),
  };
};
