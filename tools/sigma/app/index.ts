/**
 * Sigma's React Native runtime: what the app reaches through its one optional
 * require (see CONTRACT.md). Being loaded at all means a capture run: Sigma's
 * Metro config resolves `@grimoire/sigma-runtime` to this file only when it
 * starts Metro for a capture, and every other build leaves the require empty.
 * So the network guard is installed here, as the module evaluates, and the
 * decorator always works in capture mode.
 */
import { createDecorator } from "./decorator";
import { installStoryGuard, STILL_LOADING, type GuardTarget } from "./guard";

export type { GraphQLAnswers, StoryGuard } from "./guard";

/** The network guard, on the JS global: `fetch` and `XMLHttpRequest` blocked, GraphQL answered by the story's fixtures. */
export const guard = installStoryGuard(globalThis as unknown as GuardTarget);

/** The Storybook decorator: the app adds it last, so it wraps everything the story shows. */
export const decorator = createDecorator(guard);

export { STILL_LOADING };
