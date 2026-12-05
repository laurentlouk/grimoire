import { type Fiber, HostComponent, HostRoot } from "../fiber";
import { trackAppRoot, type DevToolsTarget } from "../app-root";

const fiber = (tag: number, child: Fiber | null = null): Fiber => ({
  tag,
  type: null,
  memoizedProps: null,
  stateNode: null,
  child,
  sibling: null,
  return: null,
  alternate: null,
});

/** A committed root as React hands it to the DevTools hook: `current` is its HostRoot fiber. */
const rootWith = (child: Fiber | null) => ({ current: fiber(HostRoot, child) });

describe("trackAppRoot: the app's root, read through React DevTools' global hook", () => {
  it("starts from the roots the hook already holds, and follows every later commit, still calling the hook's own handler", () => {
    const earlier = rootWith(fiber(HostComponent));
    const own = jest.fn();
    const target: DevToolsTarget = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        renderers: new Map([[1, {}]]),
        getFiberRoots: (id: number) => new Set(id === 1 ? [earlier] : []),
        onCommitFiberRoot: own,
      },
    };

    const tracked = trackAppRoot(target);
    expect(tracked.root()).toBe(earlier.current);

    const later = rootWith(fiber(HostComponent));
    target.__REACT_DEVTOOLS_GLOBAL_HOOK__?.onCommitFiberRoot?.(1, later, 0);
    expect(tracked.root()).toBe(later.current);
    expect(own).toHaveBeenCalledWith(1, later, 0);
  });

  it("reads the renderers whether the hook keeps them in a Map or a plain object", () => {
    const earlier = rootWith(fiber(HostComponent));
    const target = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        renderers: { 7: {} },
        getFiberRoots: (id: number) => new Set(id === 7 ? [earlier] : []),
      },
    } as unknown as DevToolsTarget;
    expect(trackAppRoot(target).root()).toBe(earlier.current);
  });

  it("reads the root's current fiber when asked, not when it was committed: React swaps it at each commit", () => {
    const root = rootWith(fiber(HostComponent));
    const target: DevToolsTarget = { __REACT_DEVTOOLS_GLOBAL_HOOK__: { renderers: new Map(), onCommitFiberRoot: () => undefined } };
    const tracked = trackAppRoot(target);
    target.__REACT_DEVTOOLS_GLOBAL_HOOK__?.onCommitFiberRoot?.(1, root);

    const next = fiber(HostRoot, fiber(HostComponent));
    root.current = next;
    expect(tracked.root()).toBe(next);
  });

  it("leaves out a root that was unmounted (nothing under it), and holds none before a commit", () => {
    const target: DevToolsTarget = { __REACT_DEVTOOLS_GLOBAL_HOOK__: { renderers: new Map(), onCommitFiberRoot: () => undefined } };
    const tracked = trackAppRoot(target);
    expect(tracked.root()).toBeNull();

    const live = rootWith(fiber(HostComponent));
    const gone = rootWith(null);
    target.__REACT_DEVTOOLS_GLOBAL_HOOK__?.onCommitFiberRoot?.(1, live);
    target.__REACT_DEVTOOLS_GLOBAL_HOOK__?.onCommitFiberRoot?.(1, gone);
    expect(tracked.root()).toBe(live.current);
  });

  it("says so when the app has no DevTools hook: a route capture needs a development build", () => {
    const tracked = trackAppRoot({});
    expect(tracked.root()).toBeNull();
    expect(tracked.missing).toBe(
      "React DevTools' global hook is not installed: a route capture reads the app's root through it, so it needs a development build",
    );
  });
});
