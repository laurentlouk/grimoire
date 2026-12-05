import React from "react";
import { Text, View } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { type Fiber, HostRoot } from "../fiber";
import { installStoryGuard } from "../guard";
import { collectRouteTree, createRouteAgent, type ChannelFetch, type RouteAgentDeps } from "../route";

const CHANNEL = "http://127.0.0.1:47000";

type Sent = { url: string; method: string; body: unknown };

/**
 * The runner's channel, in memory, as the agent sees it over HTTP: `hello`
 * opens a session, `next` hands out the queued requests (204 when none),
 * `answer` takes the app's answers.
 */
const fakeChannel = (requests: Record<string, unknown>[]) => {
  const sent: Sent[] = [];
  const answers: unknown[] = [];
  const queue = [...requests];
  let failNext = 0;
  let turnAway = 0;
  const fetch: ChannelFetch = async (url, init) => {
    const method = init?.method ?? "GET";
    const body = init?.body === undefined ? undefined : JSON.parse(init.body);
    sent.push({ url, method, body });
    if (url === `${CHANNEL}/sigma/hello`) return { status: 200, ok: true, json: async () => ({ session: "s1" }) };
    if (url.startsWith(`${CHANNEL}/sigma/next?`)) {
      if (turnAway > 0) {
        turnAway -= 1;
        return { status: 409, ok: false, json: async () => ({ error: "not the current session: say hello again" }) };
      }
      if (failNext > 0) {
        failNext -= 1;
        throw new Error("Network request failed");
      }
      const request = queue.shift();
      if (request === undefined) {
        stop();
        return { status: 204, ok: true, json: async () => null };
      }
      return { status: 200, ok: true, json: async () => request };
    }
    if (url === `${CHANNEL}/sigma/answer`) {
      answers.push(body);
      return { status: 204, ok: true, json: async () => null };
    }
    throw new Error(`unexpected ${method} ${url}`);
  };
  let stop = () => undefined as void;
  return {
    sent,
    answers,
    fetch,
    failPolls: (count: number) => {
      failNext = count;
    },
    turnAway: (count: number) => {
      turnAway = count;
    },
    onEmpty: (fn: () => void) => {
      stop = fn;
    },
  };
};

const depsWith = (channel: ReturnType<typeof fakeChannel>, overrides: Partial<RouteAgentDeps> = {}): RouteAgentDeps => ({
  channel: CHANNEL,
  platform: "ios",
  fetch: channel.fetch,
  configure: jest.fn(),
  prepare: jest.fn(async () => undefined),
  collect: jest.fn(async () => ({ treeJson: "{}", issues: { network: [], remoteImages: [], threw: null } })),
  sleep: jest.fn(async () => undefined),
  ...overrides,
});

/** Runs the agent until the channel has nothing more to hand out. */
const runAgent = async (deps: RouteAgentDeps, channel: ReturnType<typeof fakeChannel>) => {
  const agent = createRouteAgent(deps);
  channel.onEmpty(() => agent.stop());
  await agent.run();
};

describe("the route agent: the app's side of the runner's channel in a route capture", () => {
  it("says hello with its platform, then polls with its session and answers sigma/configure once applied", async () => {
    const channel = fakeChannel([
      { type: "sigma/configure", requestId: "r1", assetHosts: ["assets.example.com"], screenTitles: [], edgeToEdgeTitles: [] },
    ]);
    const deps = depsWith(channel);
    await runAgent(deps, channel);

    expect(channel.sent[0]).toEqual({ url: `${CHANNEL}/sigma/hello`, method: "POST", body: { platform: "ios" } });
    expect(channel.sent[1]).toEqual({ url: `${CHANNEL}/sigma/next?platform=ios&session=s1`, method: "GET", body: undefined });
    expect(deps.configure).toHaveBeenCalledWith({ type: "sigma/configure", requestId: "r1", assetHosts: ["assets.example.com"], screenTitles: [], edgeToEdgeTitles: [] });
    expect(channel.answers).toEqual([{ session: "s1", requestId: "r1", platform: "ios" }]);
  });

  it("prepares a state with its values, and answers the error when preparing fails", async () => {
    const channel = fakeChannel([
      { type: "sigma/prepare", requestId: "r1", stateId: "route-app-notifications--signed-in", values: { session: "story-user" } },
      { type: "sigma/prepare", requestId: "r2", stateId: "route-auth-login", values: null },
    ]);
    const prepare = jest.fn(async (stateId: string) => {
      if (stateId === "route-auth-login") throw new Error("no database yet");
    });
    await runAgent(depsWith(channel, { prepare }), channel);

    expect(prepare.mock.calls).toEqual([
      ["route-app-notifications--signed-in", { session: "story-user" }],
      ["route-auth-login", null],
    ]);
    expect(channel.answers).toEqual([
      { session: "s1", requestId: "r1" },
      { session: "s1", requestId: "r2", error: "no database yet" },
    ]);
  });

  it("answers sigma/collect with the state's tree, or with why it could not walk it", async () => {
    const channel = fakeChannel([
      { type: "sigma/collect", requestId: "r1", stateId: "route-auth-login" },
      { type: "sigma/collect", requestId: "r2", stateId: "route-auth-login" },
    ]);
    const collect = jest
      .fn()
      .mockResolvedValueOnce({ treeJson: '{"storyId":"route-auth-login"}', issues: { network: ["GET https://x.example"], remoteImages: [], threw: null } })
      .mockRejectedValueOnce(new Error("the app has rendered nothing yet"));
    await runAgent(depsWith(channel, { collect }), channel);

    expect(collect.mock.calls).toEqual([["route-auth-login"], ["route-auth-login"]]);
    expect(channel.answers).toEqual([
      { session: "s1", requestId: "r1", treeJson: '{"storyId":"route-auth-login"}', issues: { network: ["GET https://x.example"], remoteImages: [], threw: null }, designCanvas: {} },
      { session: "s1", requestId: "r2", error: "the app has rendered nothing yet" },
    ]);
  });

  it("waits and polls again when the channel cannot be reached, and ignores a request it does not know", async () => {
    const channel = fakeChannel([{ type: "sigma/unknown", requestId: "r1" }, { type: "sigma/collect", requestId: "r2", stateId: "route-x" }]);
    channel.failPolls(2);
    const deps = depsWith(channel);
    await runAgent(deps, channel);

    expect(deps.sleep).toHaveBeenCalledTimes(2);
    expect(deps.sleep).toHaveBeenCalledWith(1000);
    expect(channel.answers).toEqual([
      { session: "s1", requestId: "r1", error: "the app's Sigma runtime does not know sigma/unknown" },
      { session: "s1", requestId: "r2", treeJson: "{}", issues: { network: [], remoteImages: [], threw: null }, designCanvas: {} },
    ]);
  });
});

describe("the route agent, turned away", () => {
  it("says hello again when the runner no longer knows its session (409), then goes on", async () => {
    const channel = fakeChannel([{ type: "sigma/collect", requestId: "r1", stateId: "route-x" }]);
    channel.turnAway(1);
    await runAgent(depsWith(channel), channel);

    expect(channel.sent.filter((call) => call.url === `${CHANNEL}/sigma/hello`)).toHaveLength(2);
    expect(channel.answers).toEqual([
      { session: "s1", requestId: "r1", treeJson: "{}", issues: { network: [], remoteImages: [], threw: null }, designCanvas: {} },
    ]);
  });
});

describe("collectRouteTree: the tree walked from the app's own root", () => {
  /** The HostRoot fiber above a rendered element: what the DevTools hook hands over. */
  const hostRootAbove = (testID: string): Fiber => {
    let fiber = screen.getByTestId(testID).unstable_fiber as unknown as Fiber;
    while (fiber.return && fiber.tag !== HostRoot) fiber = fiber.return;
    return fiber;
  };

  it("walks from the app's outermost host element, with what the state did on the network and the errors it raised", async () => {
    const Welcome = () => (
      <View testID="welcome">
        <Text>Sign in</Text>
      </View>
    );
    await render(
      <View testID="app">
        <Welcome />
      </View>,
    );
    const guard = installStoryGuard({});
    guard.setStory("route-auth-login");
    const root = hostRootAbove("welcome");

    const collected = await collectRouteTree({ stateId: "route-auth-login", root: () => root, missing: null, guard, assetHosts: [] });

    const tree = JSON.parse(collected.treeJson ?? "null");
    expect(tree.storyId).toBe("route-auth-login");
    expect(tree.platform).toBe("ios");
    expect(tree.window).toEqual({ width: 390, height: 1334, scale: 2, fontScale: 2 });
    expect(tree.root.testID).toBe("app");
    expect(tree.root.children[0]).toMatchObject({ testID: "welcome", owners: ["Welcome", "View"] });
    expect(collected.issues).toEqual({ network: [], remoteImages: [], threw: null });
  });

  it("names the error the state raised, and walks nothing then", async () => {
    await render(<View testID="app2" />);
    const guard = installStoryGuard({});
    guard.setStory("route-broken");
    const root = hostRootAbove("app2");
    const target = guard as unknown as { errors: (id: string) => string[] };
    jest.spyOn(target, "errors").mockReturnValue(["Cannot read property 'id' of undefined"]);

    const collected = await collectRouteTree({ stateId: "route-broken", root: () => root, missing: null, guard, assetHosts: [] });
    expect(collected).toEqual({ treeJson: null, issues: { network: [], remoteImages: [], threw: "Cannot read property 'id' of undefined" } });
  });

  it("fails when there is no root to walk, naming why", async () => {
    const guard = installStoryGuard({});
    await expect(collectRouteTree({ stateId: "route-x", root: () => null, missing: null, guard, assetHosts: [] })).rejects.toThrow(
      "the app has rendered nothing yet: no React root holds anything",
    );
    await expect(collectRouteTree({ stateId: "route-x", root: () => null, missing: "no hook", guard, assetHosts: [] })).rejects.toThrow("no hook");
  });
});
