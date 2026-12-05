import type { ConfigureRequest } from "./protocol";

/** The project's values the runtime holds, as the runner last sent them. */
export type RuntimeConfig = {
  assetHosts: readonly string[];
  screenTitles: readonly string[];
  edgeToEdgeTitles: readonly string[];
};

const EMPTY: RuntimeConfig = {
  assetHosts: [],
  screenTitles: [],
  edgeToEdgeTitles: [],
};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item !== "")
    : [];

/** The request's lists, each kept to its non-empty strings: the channel carries untyped JSON. */
export const configOf = (request: Partial<ConfigureRequest>): RuntimeConfig => ({
  assetHosts: strings(request.assetHosts),
  screenTitles: strings(request.screenTitles),
  edgeToEdgeTitles: strings(request.edgeToEdgeTitles),
});

export type ConfigStore = {
  get(): RuntimeConfig;
  set(next: RuntimeConfig): void;
  subscribe(listener: () => void): () => void;
};

/** Holds the config for `useSyncExternalStore`: a story on screen takes a new one at once. */
export const createConfigStore = (): ConfigStore => {
  let current = EMPTY;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next) {
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
