import { Dimensions, PixelRatio, Platform } from "react-native";
import type { TrackedRoot } from "./app-root";
import { collectTree } from "./collector";
import { configOf, createConfigStore } from "./config";
import type { Fiber } from "./fiber";
import type { StoryGuard } from "./guard";
import { appRootFiber, remoteImageUris } from "./issues";
import { measureHostFiber } from "./measure";
import {
  ANSWER_PATH,
  COLLECT_EVENT,
  CONFIGURE_EVENT,
  type ConfigureRequest,
  HELLO_PATH,
  NEXT_PATH,
  PREPARE_EVENT,
} from "./protocol";
import type { RunConfig } from "./run";
import type { CollectedTree, StoryIssues } from "./types";

/**
 * Route mode: the app runs its own root (no Storybook), and the runner opens
 * each route by deep link. The runtime polls the runner's channel over plain
 * HTTP for what to do (CONTRACT.md, "Route mode").
 */

type ChannelResponse = { status: number; ok: boolean; json(): Promise<unknown> };

/** The fetch the agent talks through: the app's own, taken before the guard replaced it. */
export type ChannelFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<ChannelResponse>;

export type RouteCollected = { treeJson: string | null; issues: StoryIssues };

export type RouteAgentDeps = {
  /** The runner's channel, `http://127.0.0.1:<port>`. */
  channel: string;
  platform: "ios" | "android";
  fetch: ChannelFetch;
  /** Applies the project's values (`sigma/configure`). */
  configure(request: ConfigureRequest): void;
  /** Puts the app in a state before its route opens. */
  prepare(stateId: string, values: Record<string, unknown> | null): Promise<void>;
  /** The tree of what the app shows, for the state on screen. */
  collect(stateId: string): Promise<RouteCollected>;
  sleep(ms: number): Promise<void>;
};

/** How long the agent waits before asking again when the channel cannot be reached. */
const RETRY_MS = 1000;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

type Incoming = { type?: unknown; requestId?: unknown; stateId?: unknown; values?: unknown };

/**
 * The app's side of the channel: says hello (the runner learns the app has
 * started), then asks for requests until stopped, answering each in turn.
 */
export const createRouteAgent = (deps: RouteAgentDeps) => {
  let stopped = false;
  const post = (path: string, body: unknown) =>
    deps.fetch(`${deps.channel}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const handle = async (request: Incoming): Promise<Record<string, unknown>> => {
    const requestId = String(request.requestId);
    const stateId = String(request.stateId);
    try {
      if (request.type === CONFIGURE_EVENT) {
        deps.configure(request as unknown as ConfigureRequest);
        return { requestId, platform: deps.platform };
      }
      if (request.type === PREPARE_EVENT) {
        const values =
          typeof request.values === "object" && request.values !== null
            ? (request.values as Record<string, unknown>)
            : null;
        await deps.prepare(stateId, values);
        return { requestId };
      }
      if (request.type === COLLECT_EVENT) {
        return { requestId, ...(await deps.collect(stateId)), designCanvas: {} };
      }
      return { requestId, error: `the app's Sigma runtime does not know ${String(request.type)}` };
    } catch (error) {
      return { requestId, error: messageOf(error) };
    }
  };

  const run = async (): Promise<void> => {
    let session: string | null = null;
    while (!stopped) {
      try {
        if (session === null) {
          const hello = await post(HELLO_PATH, { platform: deps.platform });
          session = String(((await hello.json()) as { session?: unknown }).session);
          continue;
        }
        const next = await deps.fetch(
          `${deps.channel}${NEXT_PATH}?platform=${deps.platform}&session=${encodeURIComponent(session)}`,
        );
        // The runner relaunched the app, or restarted: a new session starts with a new hello.
        if (next.status === 409) {
          session = null;
          continue;
        }
        if (next.status !== 200) continue;
        const request = (await next.json()) as Incoming;
        await post(ANSWER_PATH, { session, ...(await handle(request)) });
      } catch {
        // The runner is not listening yet, or restarted its channel.
        await deps.sleep(RETRY_MS);
      }
    }
  };

  return {
    run,
    stop: () => {
      stopped = true;
    },
  };
};

const appPlatform = (): "ios" | "android" =>
  Platform.OS === "ios" ? "ios" : "android";

/**
 * The element tree of what the app shows, walked from its outermost host
 * element (there is no story root in route mode), with what the state did:
 * its blocked network calls, its remote images, the first error it raised.
 */
export const collectRouteTree = async (input: {
  stateId: string;
  /** The HostRoot fiber of the app's root, or null when it has rendered nothing. */
  root: () => Fiber | null;
  /** Why a root can never be read (no DevTools hook), or null. */
  missing: string | null;
  guard: StoryGuard;
  assetHosts: readonly string[];
}): Promise<RouteCollected> => {
  const { stateId, guard, assetHosts } = input;
  const issues: StoryIssues = {
    network: guard.calls(stateId),
    remoteImages: [],
    threw: guard.errors(stateId)[0] ?? null,
  };
  if (issues.threw !== null) return { treeJson: null, issues };
  if (input.missing !== null) throw new Error(input.missing);
  const hostRoot = input.root();
  if (hostRoot === null) throw new Error("the app has rendered nothing yet: no React root holds anything");
  const start = appRootFiber(hostRoot);
  const window = Dimensions.get("window");
  const tree: CollectedTree = {
    storyId: stateId,
    platform: appPlatform(),
    window: {
      width: window.width,
      height: window.height,
      scale: PixelRatio.get(),
      fontScale: PixelRatio.getFontScale(),
    },
    root: await collectTree(start, { measure: measureHostFiber, assetHosts }),
  };
  return {
    treeJson: JSON.stringify(tree),
    issues: { ...issues, remoteImages: remoteImageUris(start, assetHosts) },
  };
};

/**
 * Starts route mode as the runtime loads: the agent polls the runner's
 * channel through the app's own fetch (taken before the guard replaced it),
 * applies `sigma/configure`, prepares each state through the hub's project
 * module, and walks the tree from the app's root.
 */
export const startRouteMode = (input: {
  run: Extract<RunConfig, { mode: "routes" }>;
  guard: StoryGuard;
  fetch: ChannelFetch;
  roots: TrackedRoot;
}): void => {
  const { run, guard, roots } = input;
  const config = createConfigStore();
  const agent = createRouteAgent({
    channel: run.channel,
    platform: appPlatform(),
    fetch: input.fetch,
    configure: (request) => config.set(configOf(request)),
    prepare: async (stateId, values) => {
      // Calls made from now on (the project module's, the route's) belong to this state.
      guard.setStory(stateId);
      if (run.projectError !== null) throw new Error(`the project module could not be loaded: ${run.projectError}`);
      const prepareState = run.project?.prepare;
      if (prepareState === undefined) {
        if (values !== null) throw new Error("the state has values to prepare, but the capture config names no project module (routes.project) to prepare it");
        return;
      }
      await prepareState(values);
    },
    collect: (stateId) =>
      collectRouteTree({ stateId, root: roots.root, missing: roots.missing, guard, assetHosts: config.get().assetHosts }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  void agent.run();
};
