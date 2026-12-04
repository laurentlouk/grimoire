import type { Fiber } from "./fiber";
import type { Box } from "./types";

type Measurable = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type Renderer = {
  getPublicInstanceFromInternalInstanceHandle(handle: Fiber): Measurable | null;
};

const MEASURE_TIMEOUT_MS = 500;

/**
 * Fabric creates a host fiber's public instance (the object with
 * `measureInWindow`) only when something holds a ref to it, so most elements
 * have none until asked: the renderer builds it on demand. Required lazily and
 * only for Fabric fibers (`stateNode.canonical`): it is a private RN module
 * that does not load under Jest.
 */
const publicInstanceOf = (fiber: Fiber): Measurable | null => {
  const stateNode = fiber.stateNode as
    ({ canonical?: unknown } & Measurable) | null;
  if (!stateNode) return null;
  if (stateNode.canonical === undefined) return stateNode;
  const renderer =
    require("react-native/Libraries/ReactNative/RendererImplementation") as Renderer;
  return renderer.getPublicInstanceFromInternalInstanceHandle(fiber);
};

/** The element's box in window points, or null when it can't be measured. */
export const measureHostFiber = (fiber: Fiber): Promise<Box | null> =>
  new Promise((resolve) => {
    const instance = publicInstanceOf(fiber);
    if (typeof instance?.measureInWindow !== "function") {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);
    instance.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      resolve({ x, y, width, height });
    });
  });
