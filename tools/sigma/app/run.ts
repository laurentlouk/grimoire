/**
 * What kind of capture run loaded the runtime. Sigma's generated Metro config
 * resolves `@grimoire/sigma-runtime/run` to a module it writes for each run:
 * `{ mode: "stories" }` for a Storybook capture, or, for a capture of the
 * app's own routes, the runner's channel, the origins the app may reach (the
 * fixture server) and the hub's project module, if the capture config names
 * one. Without the module (the runtime's own tests), it is a story capture.
 */

/** The hub's project module (the capture config's `routes.project`): puts the app in a state before its route opens. */
export type ProjectModule = {
  prepare?: (values: Record<string, unknown> | null) => unknown;
};

export type RunConfig =
  | { mode: "stories" }
  | {
      mode: "routes";
      /** The runner's channel, `http://127.0.0.1:<port>`. */
      channel: string;
      /** Origins the app may reach besides the channel: the fixture server. */
      passThrough: string[];
      /** The project module; null when the capture config names none. */
      project: ProjectModule | null;
      /** Why the project module could not be loaded; null when it was (or there is none). */
      projectError: string | null;
    };

const isOrigin = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\/[^/]+$/.test(value);

/** The run module's values, checked: a run module Sigma did not write the way this runtime reads is named. */
export const runConfigOf = (value: unknown): RunConfig => {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (record.mode === "stories") return { mode: "stories" };
  if (record.mode !== "routes") {
    throw new Error(`Sigma's run module says mode ${JSON.stringify(record.mode)}: stories or routes`);
  }
  const passThrough = Array.isArray(record.passThrough) ? record.passThrough : [];
  if (!isOrigin(record.channel) || !passThrough.every(isOrigin)) {
    throw new Error("Sigma's run module names its channel and pass-through origins as http://host:port");
  }
  const project = record.project;
  return {
    mode: "routes",
    channel: record.channel,
    passThrough: passThrough as string[],
    project: typeof project === "object" && project !== null ? (project as ProjectModule) : null,
    projectError: typeof record.projectError === "string" ? record.projectError : null,
  };
};

/** The run this runtime was loaded for; a story capture when no run module resolves. */
export const loadRun = (): RunConfig => {
  let value: unknown;
  try {
    value = require("@grimoire/sigma-runtime/run");
  } catch {
    return { mode: "stories" };
  }
  return runConfigOf(value);
};
