/**
 * The few React fiber fields the collector reads. React keeps the fiber shape
 * private, so only what is needed is declared, and only here.
 */
export type Fiber = {
  tag: number;
  type: unknown;
  /** Props for components and host elements, the text itself for host text. */
  memoizedProps: Record<string, unknown> | string | null;
  stateNode: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
  alternate: Fiber | null;
};

export const FunctionComponent = 0;
export const ClassComponent = 1;
export const HostRoot = 3;
export const HostComponent = 5;
export const HostText = 6;
export const ForwardRef = 11;
export const MemoComponent = 14;
export const SimpleMemoComponent = 15;

const COMPOSITE_TAGS: ReadonlySet<number> = new Set([
  FunctionComponent,
  ClassComponent,
  ForwardRef,
  MemoComponent,
  SimpleMemoComponent,
]);

export const isComposite = (fiber: Fiber): boolean =>
  COMPOSITE_TAGS.has(fiber.tag);

type NamedType = {
  displayName?: unknown;
  name?: unknown;
  type?: unknown;
  render?: unknown;
};

const nameOf = (type: unknown): string | null => {
  if (typeof type === "function") {
    const named = type as NamedType;
    if (typeof named.displayName === "string" && named.displayName) {
      return named.displayName;
    }
    return typeof named.name === "string" && named.name ? named.name : null;
  }
  if (typeof type === "object" && type !== null) {
    const named = type as NamedType;
    if (typeof named.displayName === "string" && named.displayName) {
      return named.displayName;
    }
    // forwardRef wraps `render`, memo wraps `type`.
    return nameOf(named.render) ?? nameOf(named.type);
  }
  return null;
};

/** Display name of a composite fiber, or null for an anonymous one. */
export const componentName = (fiber: Fiber): string | null =>
  nameOf(fiber.type);

/** The props of a non-text fiber. */
export const propsOf = (fiber: Fiber): Record<string, unknown> =>
  typeof fiber.memoizedProps === "object" && fiber.memoizedProps !== null
    ? fiber.memoizedProps
    : {};

/**
 * React keeps two fibers per element (current and work-in-progress) and a
 * ref's instance handle can point at either. The current one is the one
 * reachable from the root's `current`, found here by its shared `stateNode`.
 */
export const resolveCurrentFiber = (handle: Fiber): Fiber => {
  let top: Fiber = handle;
  while (top.return) top = top.return;
  const rootContainer = top.stateNode as { current?: Fiber } | null;
  const root = top.tag === HostRoot ? rootContainer?.current : undefined;
  if (!root) return handle;

  const stack: Fiber[] = [root];
  while (stack.length > 0) {
    const fiber = stack.pop() as Fiber;
    if (fiber.stateNode === handle.stateNode && fiber.tag === handle.tag) {
      return fiber;
    }
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return handle;
};
