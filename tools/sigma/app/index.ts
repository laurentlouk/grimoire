/**
 * Sigma's React Native runtime: what the app reaches through its one optional
 * require (see CONTRACT.md). Being loaded at all means a capture run: Sigma's
 * Metro config resolves `@grimoire/sigma-runtime` to this file only when it
 * starts Metro for a capture, and every other build leaves the require empty.
 * So the network guard is installed here, as the module evaluates, and the
 * decorator always works in capture mode.
 *
 * In a capture of the app's own routes (no Storybook, the run module says
 * `routes`), the runtime also starts route mode as it loads: the guard lets
 * the app reach Sigma's own servers, and the runtime answers the runner's
 * channel from the app's root.
 */
import { trackAppRoot, type DevToolsTarget } from "./app-root";
import { createDecorator } from "./decorator";
import { installStoryGuard, STILL_LOADING, type GuardTarget } from "./guard";
import { type ChannelFetch, startRouteMode } from "./route";
import { loadRun } from "./run";

export type { GraphQLAnswers, StoryGuard } from "./guard";

const run = loadRun();

// Taken before the guard replaces it: the channel is reached through it.
const appFetch = (globalThis as unknown as GuardTarget).fetch;

/** The network guard, on the JS global: `fetch` and `XMLHttpRequest` blocked, GraphQL answered by the story's fixtures. */
export const guard = installStoryGuard(globalThis as unknown as GuardTarget, {
  passThrough: run.mode === "routes" ? [run.channel, ...run.passThrough] : [],
});

/** The Storybook decorator: the app adds it last, so it wraps everything the story shows. */
export const decorator = createDecorator(guard);

if (run.mode === "routes" && appFetch) {
  startRouteMode({
    run,
    guard,
    fetch: appFetch as unknown as ChannelFetch,
    roots: trackAppRoot(globalThis as unknown as DevToolsTarget),
  });
}

export { STILL_LOADING };
