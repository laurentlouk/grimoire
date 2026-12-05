import type { CollectedTree, DeclaredParameters, StoryIssues } from "./types";

/**
 * Messages on the Storybook channel between Sigma's runner and the app. The
 * Metro-side control server relays every message to the other clients.
 */
export const CONFIGURE_EVENT = "sigma/configure";
export const CONFIGURED_EVENT = "sigma/configured";
export const COLLECT_EVENT = "sigma/collect";
export const TREE_EVENT = "sigma/tree";
/** Turn a story's motion on (reduced motion dropped, story remounted) or off. */
export const MOTION_EVENT = "sigma/motion";
export const MOTION_DONE_EVENT = "sigma/motion-done";

/**
 * The project's values, from the `sigma` block of its config. Sent once a
 * story is on screen, before the first capture; every app on the control
 * server applies it. Until then: no asset host, and every story is framed as
 * a component.
 */
export type ConfigureRequest = {
  requestId: string;
  /**
   * Hosts whose https images a capture may load and waits for (a design-asset
   * CDN). Any other remote image is reported. Exact host names, no port.
   */
  assetHosts: string[];
  /**
   * Story title prefixes shown as the phone shows a whole screen: edge to
   * edge, with the system status bar.
   */
  screenTitles: string[];
  /**
   * Story title prefixes laid out edge to edge without the status bar (a
   * template that handles the safe area itself).
   */
  edgeToEdgeTitles: string[];
};

export type ConfiguredResponse = {
  requestId: string;
  platform: "ios" | "android";
};

/**
 * `platform` addresses one app: the control server relays to every connected
 * client, and an iOS and an Android app can be on it at once.
 */
export type CollectRequest = {
  requestId: string;
  storyId: string;
  platform: "ios" | "android";
  /** Answer with the story's declared parameters only: no tree is walked. */
  paramsOnly?: true;
};

export type MotionRequest = {
  requestId: string;
  storyId: string;
  platform: "ios" | "android";
  on: boolean;
};

/** Sent once the story has been mounted again in the requested mode. */
export type MotionResponse = { requestId: string; error?: string };

/**
 * The tree travels as a JSON string: the channel serialises payloads with a
 * depth limit and would replace a deeply nested tree's lower levels with
 * placeholder strings.
 */
export type TreeResponse =
  | {
      requestId: string;
      /** Null when the story threw and there is nothing to walk. */
      treeJson: string | null;
      issues: StoryIssues;
      /** `parameters.designCanvas` of the story, as the app read it. */
      designCanvas: DeclaredParameters;
    }
  | { requestId: string; error: string };

/**
 * Route mode (a capture of the app's own routes, no Storybook): the runner
 * holds a plain HTTP channel the runtime polls (CONTRACT.md, "Route mode").
 * `POST /sigma/hello {platform}` opens a session; `GET /sigma/next?platform=
 * &session=` hands out the next request (204 when none came in a while);
 * `POST /sigma/answer` carries the answer, with its session and request id.
 */
export const HELLO_PATH = "/sigma/hello";
export const NEXT_PATH = "/sigma/next";
export const ANSWER_PATH = "/sigma/answer";

/** Put the app in a state before its route opens: its network record starts afresh, and the project module prepares it. */
export const PREPARE_EVENT = "sigma/prepare";

export type PrepareRequest = {
  requestId: string;
  stateId: string;
  /** The scenario's `prepare` values, handed to the project module as they are; null when it has none. */
  values: Record<string, unknown> | null;
};

/** What the runner sends in route mode, each request tagged with its type. */
export type RouteRequest =
  | ({ type: typeof CONFIGURE_EVENT } & ConfigureRequest)
  | ({ type: typeof PREPARE_EVENT } & PrepareRequest)
  | { type: typeof COLLECT_EVENT; requestId: string; stateId: string };

export type { CollectedTree };
