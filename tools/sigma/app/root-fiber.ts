import type { Fiber } from "./fiber";

type WithInstanceHandle = { __internalInstanceHandle?: Fiber };

/**
 * The fiber behind a host view's ref. On Fabric the public instance
 * (`ReactNativeElement`) keeps it as `__internalInstanceHandle`.
 */
export const fiberOfRef = (instance: unknown): Fiber => {
  const handle = (instance as WithInstanceHandle | null)
    ?.__internalInstanceHandle;
  if (!handle) throw new Error("the story root has no React instance handle");
  return handle;
};
