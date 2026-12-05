const CHANNEL = "http://127.0.0.1:47001";
const FIXTURE = "http://127.0.0.1:47002";

jest.mock("storybook/internal/preview-api", () => ({
  addons: { getChannel: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }) },
}));

const mockPrepare = jest.fn(async (_values: unknown) => undefined);
// What Sigma's generated Metro config resolves for a route capture: the run's values and the hub's project module.
jest.mock(
  "@grimoire/sigma-runtime/run",
  () => ({ mode: "routes", channel: "http://127.0.0.1:47001", passThrough: ["http://127.0.0.1:47002"], project: { prepare: (values: unknown) => mockPrepare(values) } }),
  { virtual: true },
);

type Call = { url: string; method: string; body: unknown };
const calls: Call[] = [];
const answered: unknown[] = [];
const requests: Record<string, unknown>[] = [
  { type: "sigma/prepare", requestId: "r1", stateId: "route-app-notifications--signed-in", values: { session: "story-user" } },
];
/** The app's fetch, before the runtime loads: the channel and the fixture server answer through it. */
const appFetch = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
  calls.push({ url, method: init?.method ?? "GET", body: init?.body === undefined ? undefined : JSON.parse(init.body) });
  if (url === `${CHANNEL}/sigma/hello`) return { status: 200, ok: true, json: async () => ({ session: "s1" }) };
  if (url.startsWith(`${CHANNEL}/sigma/next`)) {
    const request = requests.shift();
    // A long poll held open once there is nothing more to do.
    if (request === undefined) return new Promise(() => undefined);
    return { status: 200, ok: true, json: async () => request };
  }
  if (url === `${CHANNEL}/sigma/answer`) {
    answered.push(JSON.parse(init?.body ?? "null"));
    return { status: 204, ok: true, json: async () => null };
  }
  return { status: 200, ok: true, json: async () => ({ data: { profile: { id: "story-user" } } }) };
});
(globalThis as { fetch: unknown }).fetch = appFetch;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime = require("../index") as typeof import("../index");

const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!check()) throw new Error("timed out");
};

describe("the runtime in a route capture (no Storybook)", () => {
  it("exports what it exports in a story capture, and nothing else", () => {
    expect(Object.keys(runtime).sort()).toEqual(["STILL_LOADING", "decorator", "guard"]);
  });

  it("says hello to the runner's channel through the app's own fetch, and prepares each state through the project module", async () => {
    await until(() => answered.length === 1);
    expect(calls[0]).toEqual({ url: `${CHANNEL}/sigma/hello`, method: "POST", body: { platform: "ios" } });
    expect(mockPrepare).toHaveBeenCalledWith({ session: "story-user" });
    expect(answered).toEqual([{ session: "s1", requestId: "r1" }]);
  });

  it("lets the app reach the fixture server and blocks anything else, recorded under the state being prepared", async () => {
    await until(() => answered.length === 1);
    await expect(globalThis.fetch(`${FIXTURE}/api-graphql`, { method: "POST", body: "{}" })).resolves.toMatchObject({ status: 200 });
    await expect(globalThis.fetch("https://api.example.com/graphql")).rejects.toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/graphql",
    );
    expect(runtime.guard.calls("route-app-notifications--signed-in")).toEqual(["GET https://api.example.com/graphql"]);
  });
});
