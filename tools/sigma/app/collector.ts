import { Image, StyleSheet } from "react-native";
import { loadAssetImages } from "./asset-images";
import {
  type Fiber,
  HostComponent,
  HostText,
  componentName,
  isComposite,
  propsOf,
} from "./fiber";
import { assetImageUris, assetUrisOfSource } from "./issues";
import {
  type CollectedGradient,
  SVG_COMPONENTS,
  type SvgAttributes,
  bundledAssetOf,
  expoGradientOf,
  gradientRefOf,
  svgAttributesOf,
  svgGradientOf,
  textInputOf,
} from "./paint";
import type { Box, TreeNode } from "./types";

export type CollectDeps = {
  /** Measures a host fiber in window points; null when it can't be measured. */
  measure: (hostFiber: Fiber) => Promise<Box | null>;
  /** Components of the tooling itself, left out of every owner chain. */
  hiddenOwners?: readonly string[];
  /** Hosts whose images the capture loads and waits for (none by default). */
  assetHosts?: readonly string[];
  /** Loads one asset-host image (default: React Native's `Image.prefetch`). */
  loadImage?: (uri: string) => Promise<unknown>;
  /** How long an asset-host image may take to load before the story fails (default 6 s, under the runner's tree timeout). */
  imageTimeoutMs?: number;
};

const DEFAULT_IMAGE_TIMEOUT_MS = 6000;

/** NativeWind's interop wrapper: `CssInterop.View`, `CssInterop.Text`, … */
const INTEROP_PREFIX = "CssInterop.";

type WalkState = {
  owners: readonly string[];
  /** className seen on a wrapper above, waiting for its host element. */
  pendingClassName: string | null;
  /**
   * Below an interop wrapper and above its host element: the composites there
   * are the primitive the wrapper wraps (`View`, `Text`), not an owner.
   */
  insideInterop: boolean;
  /** An expo gradient seen on a composite above, waiting for its host element. */
  pendingGradient: CollectedGradient | null;
  /** The svg being walked: the gradients it defines and what refers to them. */
  svg: SvgScope | null;
  /** The drawing attributes of a react-native-svg element seen above, waiting for its `RNSVG*` host. */
  pendingSvg: SvgAttributes | null;
};

type SvgScope = {
  defs: { id: string | null; gradient: CollectedGradient }[];
  /** Gradient id → how the first element referring to it uses it. */
  refs: Map<string, "fill" | "stroke">;
};

/** react-native-svg's root host element (`RNSVGSvgView`, `RNSVGSvgViewAndroid`). */
const isSvgRoot = (type: string): boolean => /^RNSVGSvgView/.test(type);

/** A react-native-svg host element (`RNSVGRect`, `RNSVGGroup`, …). */
const isSvgHost = (type: string): boolean => /^RNSVG/.test(type);

/** A text input host (`RCTSinglelineTextInputView`, `RCTMultilineTextInputView`, `AndroidTextInput`). */
const isTextInputHost = (type: string): boolean => /TextInput/.test(type);

/** react-native-masked-view's host: its first child is the mask (`maskElement`), the rest what it masks. */
const isMaskedViewHost = (type: string): boolean => /MaskedView$/.test(type);

/** Notes which gradients an element's `fill` / `stroke` refers to. */
const noteRefs = (props: Record<string, unknown>, svg: SvgScope | null) => {
  if (!svg) return;
  for (const use of ["fill", "stroke"] as const) {
    const id = gradientRefOf(props[use]);
    if (id !== null && !svg.refs.has(id)) svg.refs.set(id, use);
  }
};

/**
 * Text under a fiber. Stops at the next host element unless `crossHosts`: a
 * Text's nested spans belong to its paragraph, a View's text is its children's.
 */
const textOf = (fiber: Fiber, crossHosts: boolean): string => {
  let text = "";
  for (let child = fiber.child; child; child = child.sibling) {
    if (child.tag === HostText && typeof child.memoizedProps === "string") {
      text += child.memoizedProps;
    } else if (child.tag !== HostComponent || crossHosts) {
      text += textOf(child, crossHosts);
    }
  }
  return text;
};

const isTextHost = (type: string): boolean => /Text$/.test(type);

const flattenStyle = (style: unknown): Record<string, unknown> => {
  const flat: unknown = StyleSheet.flatten(
    style as Parameters<typeof StyleSheet.flatten>[0],
  );
  return typeof flat === "object" && flat !== null
    ? { ...(flat as Record<string, unknown>) }
    : {};
};

const hostTypeName = (fiber: Fiber): string =>
  typeof fiber.type === "string" ? fiber.type : "unknown";

/**
 * Walks the fibers under `rootFiber` and returns the tree of host elements:
 * measured box, flattened style, testID, the composite components that own it
 * and the NativeWind class string.
 *
 * NativeWind 4 turns `className` into a style inside a `CssInterop.*` wrapper
 * component and removes it from the host element's props, so the string is
 * read from that wrapper's props and handed to the first host fiber below it.
 */
export const collectTree = async (
  rootFiber: Fiber,
  deps: CollectDeps,
): Promise<TreeNode> => {
  const assetHosts = deps.assetHosts ?? [];
  const walk = async (fiber: Fiber, state: WalkState): Promise<TreeNode[]> => {
    if (fiber.tag === HostComponent) {
      const props = propsOf(fiber);
      const testID = props.testID;
      const node: TreeNode = {
        type: hostTypeName(fiber),
        testID: typeof testID === "string" ? testID : null,
        className: state.pendingClassName,
        style: flattenStyle(props.style),
        text: null,
        owners: [...state.owners],
        box: await deps.measure(fiber),
        children: [],
      };
      const images = assetUrisOfSource(props.source, assetHosts);
      if (images.length > 0) node.images = images;
      const asset = bundledAssetOf(props.source, props.resizeMode);
      if (asset) node.asset = asset;
      if (state.pendingGradient) node.gradients = [state.pendingGradient];
      if (isSvgHost(node.type)) {
        // The element component's props, as the code wrote them; else the host's own (geometry is
        // passed through as given, paints arrive in their native form and are left out).
        const svg = state.pendingSvg ?? svgAttributesOf("", props);
        if (Object.keys(svg).length > 0 || isSvgRoot(node.type)) node.svg = svg;
      }
      if (isTextInputHost(node.type)) node.input = textInputOf(props);
      noteRefs(props, state.svg);
      const text = textOf(fiber, isTextHost(node.type));
      node.text = text === "" ? null : text;
      const ownSvg: SvgScope | null =
        state.svg === null && isSvgRoot(node.type)
          ? { defs: [], refs: new Map() }
          : null;
      node.children = await walkChildren(fiber, {
        owners: state.owners,
        pendingClassName: null,
        insideInterop: false,
        pendingGradient: null,
        svg: ownSvg ?? state.svg,
        pendingSvg: null,
      });
      const [mask] = node.children;
      if (isMaskedViewHost(node.type) && mask) mask.role = "mask";
      if (ownSvg && ownSvg.defs.length > 0)
        node.gradients = ownSvg.defs.map(({ id, gradient }) => ({
          ...gradient,
          paint: (id !== null && ownSvg.refs.get(id)) || "unused",
        }));
      return [node];
    }

    if (isComposite(fiber)) {
      const name = componentName(fiber);
      const isInterop = name?.startsWith(INTEROP_PREFIX) === true;
      const props = propsOf(fiber);
      const className = props.className;
      noteRefs(props, state.svg);
      const svgGradient =
        state.svg && name !== null ? svgGradientOf(name, props) : null;
      if (svgGradient) state.svg?.defs.push(svgGradient);
      const expoGradient =
        !state.svg && name === "LinearGradient" ? expoGradientOf(props) : null;
      const svgElement =
        name !== null && SVG_COMPONENTS.has(name) && (state.svg !== null || name === "Svg")
          ? svgAttributesOf(name, props)
          : null;
      const isOwner =
        name !== null &&
        !isInterop &&
        !state.insideInterop &&
        !deps.hiddenOwners?.includes(name) &&
        state.owners[state.owners.length - 1] !== name;
      return walkChildren(fiber, {
        owners: isOwner ? [...state.owners, name] : state.owners,
        pendingClassName:
          isInterop && typeof className === "string"
            ? className
            : state.pendingClassName,
        insideInterop: isInterop || state.insideInterop,
        pendingGradient: expoGradient ?? state.pendingGradient,
        svg: state.svg,
        pendingSvg: svgElement ?? state.pendingSvg,
      });
    }

    return walkChildren(fiber, state);
  };

  const walkChildren = async (
    fiber: Fiber,
    state: WalkState,
  ): Promise<TreeNode[]> => {
    const nodes: TreeNode[] = [];
    for (let child = fiber.child; child; child = child.sibling) {
      nodes.push(...(await walk(child, state)));
    }
    return nodes;
  };

  // An asset-host image still on its way would be captured half drawn: wait
  // until each is loaded (a failure fails the story, naming the image).
  await loadAssetImages(
    assetImageUris(rootFiber, assetHosts),
    deps.loadImage ?? ((uri) => Image.prefetch(uri)),
    deps.imageTimeoutMs ?? DEFAULT_IMAGE_TIMEOUT_MS,
  );

  const [root] = await walk(rootFiber, {
    owners: [],
    pendingClassName: null,
    insideInterop: false,
    pendingGradient: null,
    svg: null,
    pendingSvg: null,
  });
  if (!root) throw new Error("collectTree: no host element under the root");
  return root;
};
