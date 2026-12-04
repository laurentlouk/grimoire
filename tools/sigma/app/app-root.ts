import type { Fiber } from "./fiber";

/** A root as React hands it to DevTools: its `current` is the HostRoot fiber of what is on screen. */
type FiberRoot = { current: Fiber };

/**
 * The part of React DevTools' global hook a route capture reads. A
 * development build installs it before React loads (React Native's
 * `setUpReactDevTools`); every renderer then calls `onCommitFiberRoot` at each
 * commit, and the hook keeps the mounted roots (`getFiberRoots`).
 */
export type DevToolsHook = {
  /** A Map in React DevTools' own hook; a plain object in some others (a test environment's). */
  renderers?: Map<number, unknown> | Record<string, unknown>;
  getFiberRoots?: (rendererId: number) => Set<FiberRoot>;
  onCommitFiberRoot?: (rendererId: number, root: FiberRoot, ...rest: unknown[]) => void;
};

export type DevToolsTarget = { __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevToolsHook };

export type TrackedRoot = {
  /** The HostRoot fiber of the app's latest committed root that still shows something; null before one. */
  root(): Fiber | null;
  /** Why no root can ever be read, or null when the hook is there. */
  missing: string | null;
};

const NO_HOOK =
  "React DevTools' global hook is not installed: a route capture reads the app's root through it, so it needs a development build";

/**
 * Follows the app's React root without a ref into it: a route capture has no
 * decorator around the screen, so the tree is walked from the root the app
 * renders. The hook's own handler keeps running; the latest root that still
 * has something under it is the app.
 */
export const trackAppRoot = (target: DevToolsTarget): TrackedRoot => {
  const hook = target.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (!hook) return { root: () => null, missing: NO_HOOK };
  // Most recent last.
  const roots: FiberRoot[] = [];
  const note = (root: FiberRoot) => {
    const at = roots.indexOf(root);
    if (at >= 0) roots.splice(at, 1);
    roots.push(root);
  };
  const renderers = hook.renderers ?? {};
  const ids = renderers instanceof Map ? [...renderers.keys()] : Object.keys(renderers).map(Number);
  for (const id of ids) {
    for (const root of hook.getFiberRoots?.(id) ?? []) note(root);
  }
  const own = hook.onCommitFiberRoot;
  hook.onCommitFiberRoot = (rendererId, root, ...rest) => {
    note(root);
    own?.call(hook, rendererId, root, ...rest);
  };
  return {
    root: () => {
      for (let at = roots.length - 1; at >= 0; at--) {
        const current = roots[at]?.current;
        if (current?.child) return current;
      }
      return null;
    },
    missing: null,
  };
};
