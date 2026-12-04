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

export type { CollectedTree };
