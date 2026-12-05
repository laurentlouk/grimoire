import { isAssetUri } from "./asset-images";
import { type Fiber, HostComponent, HostRoot, propsOf } from "./fiber";

/**
 * http(s) URLs that leave the machine. In a development build every bundled
 * asset is served by Metro over http, from the dev machine or the emulator's
 * alias for it: those are local files, not remote images.
 */
const REMOTE =
  /^https?:\/\/(?!(?:localhost|127\.0\.0\.1|10\.0\.2\.2|\[::1\])(?::\d+)?(?:\/|$))/i;

const urisOf = (source: unknown): string[] => {
  if (typeof source === "string") return REMOTE.test(source) ? [source] : [];
  if (Array.isArray(source)) return source.flatMap(urisOf);
  if (typeof source === "object" && source !== null) {
    const { uri } = source as { uri?: unknown };
    return typeof uri === "string" && REMOTE.test(uri) ? [uri] : [];
  }
  return [];
};

/** The asset-host addresses a `source` is, or holds (the only remote hosts a capture may load). */
export const assetUrisOfSource = (
  source: unknown,
  hosts: readonly string[],
): string[] => urisOf(source).filter((uri) => isAssetUri(uri, hosts));

const allUrisUnder = (
  root: Fiber,
  pick: (source: unknown) => string[],
): string[] => {
  const found = new Set<string>();
  const stack: Fiber[] = [root];
  while (stack.length > 0) {
    const fiber = stack.pop() as Fiber;
    for (const uri of pick(propsOf(fiber).source)) found.add(uri);
    if (fiber.sibling && fiber !== root) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return [...found].sort();
};

/** Asset-host image addresses under `root`, once each and sorted. */
export const assetImageUris = (root: Fiber, hosts: readonly string[]): string[] =>
  allUrisUnder(root, (source) => assetUrisOfSource(source, hosts));

/**
 * Remote image URIs under `root` (any `source` prop that is, or holds, an
 * http(s) URL), once each and sorted, the asset hosts' left out. Those images
 * load from the network, so a capture that shows them depends on it.
 */
export const remoteImageUris = (root: Fiber, hosts: readonly string[]): string[] =>
  allUrisUnder(root, (source) =>
    urisOf(source).filter((uri) => !isAssetUri(uri, hosts)),
  );

/**
 * The outermost host element of the app, for a story that renders outside its
 * own root (a modal or bottom sheet): the collector walks from there.
 */
export const appRootFiber = (fiber: Fiber): Fiber => {
  let top: Fiber = fiber;
  while (top.return && top.tag !== HostRoot) top = top.return;
  const first = (start: Fiber | null): Fiber | null => {
    for (let f = start; f; f = f.sibling) {
      if (f.tag === HostComponent) return f;
      const inner = first(f.child);
      if (inner) return inner;
    }
    return null;
  };
  return first(top.child) ?? fiber;
};
