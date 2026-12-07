import { installStoryGuard, STILL_LOADING } from "../guard";

type FakeXhr = {
  open: (method: string, url: string) => void;
  send: () => void;
};

const target = () => {
  const realFetch = jest.fn(async () => "real response");
  const realOpen = jest.fn();
  const realSend = jest.fn();
  return {
    realFetch,
    realOpen,
    realSend,
    global: {
      fetch: realFetch as unknown as (
        input: unknown,
        init?: unknown,
      ) => Promise<unknown>,
      XMLHttpRequest: {
        prototype: { open: realOpen, send: realSend } as FakeXhr,
      },
    },
  };
};

describe("installStoryGuard: uncaught errors", () => {
  const withErrorUtils = () => {
    let handler: ((error: Error, isFatal?: boolean) => void) | null = null;
    const previous = jest.fn();
    return {
      previous,
      call: (error: Error, isFatal?: boolean) => handler?.(error, isFatal),
      global: {
        ErrorUtils: {
          getGlobalHandler: () => previous,
          setGlobalHandler: (h: (error: Error, isFatal?: boolean) => void) => {
            handler = h;
          },
        },
      },
    };
  };

  it("records an uncaught error under the current story, and does not hand it to the redbox", () => {
    const { global, call, previous } = withErrorUtils();
    const guard = installStoryGuard(global);
    guard.setStory("organisms-xpearnedpanel--stacked-grants");

    call(new TypeError("undefined is not a function"), true);
    call(new Error("second"), false);
    guard.setStory("organisms-other--x");
    call(new Error("belongs to the other story"));

    expect(guard.errors("organisms-xpearnedpanel--stacked-grants")).toEqual([
      "undefined is not a function",
      "second",
    ]);
    expect(guard.errors("organisms-other--x")).toEqual([
      "belongs to the other story",
    ]);
    expect(previous).not.toHaveBeenCalled();
  });
});

describe("installStoryGuard", () => {
  it("blocks fetch and records each call under the story that was current", async () => {
    const { global, realFetch } = target();
    const guard = installStoryGuard(global);

    guard.setStory("organisms-share--default");
    await expect(global.fetch("https://api.example.com/x")).rejects.toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/x",
    );
    await expect(
      global.fetch({ url: "https://api.example.com/y" }, { method: "POST" }),
    ).rejects.toThrow("POST https://api.example.com/y");
    guard.setStory("atoms-pill--time");
    await expect(
      global.fetch(new URL("https://cdn.example.com/z")),
    ).rejects.toThrow("GET https://cdn.example.com/z");

    expect(guard.calls("organisms-share--default")).toEqual([
      "GET https://api.example.com/x",
      "POST https://api.example.com/y",
    ]);
    expect(guard.calls("atoms-pill--time")).toEqual([
      "GET https://cdn.example.com/z",
    ]);
    expect(guard.calls("never-selected")).toEqual([]);
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("blocks XMLHttpRequest the same way", () => {
    const { global, realOpen, realSend } = target();
    const guard = installStoryGuard(global);
    guard.setStory("molecules-feed--list");

    const xhr = global.XMLHttpRequest.prototype;
    xhr.open("GET", "https://api.example.com/feed");
    expect(() => xhr.send()).toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/feed",
    );

    expect(guard.calls("molecules-feed--list")).toEqual([
      "GET https://api.example.com/feed",
    ]);
    expect(realOpen).not.toHaveBeenCalled();
    expect(realSend).not.toHaveBeenCalled();
  });

  it("starts a story's record afresh when it is selected again", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("a--b");
    await global.fetch("https://x.test/1").catch(() => undefined);
    guard.setStory("c--d");
    guard.setStory("a--b");

    expect(guard.calls("a--b")).toEqual([]);
  });
});

describe("installStoryGuard: GraphQL answers", () => {
  const post = (query: string, variables: unknown) => ({
    method: "POST",
    body: JSON.stringify({ query, variables }),
  });
  const SEARCH = "query SearchGuilds($filters: Filters) { searchGuilds { items { id } } }";
  const PROFILE = "query Profile { profile { id } }";

  type JsonResponse = {
    status: number;
    headers: { get: (name: string) => string | null };
    json: () => Promise<unknown>;
  };

  it("answers an operation the story answers, from its variables, without the network", async () => {
    const { global, realFetch } = target();
    const guard = installStoryGuard(global);
    guard.setStory("screens-tabs-chat--with-chats");
    guard.answerGraphQL({
      SearchGuilds: (variables) => ({
        searchGuilds: { items: [{ id: "o1" }], asked: variables },
      }),
    });

    const response = (await global.fetch(
      "https://api.example.com/graphql",
      post(SEARCH, { filters: { onlyAttending: true } }),
    )) as JsonResponse;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({
      data: {
        searchGuilds: {
          items: [{ id: "o1" }],
          asked: { filters: { onlyAttending: true } },
        },
      },
    });
    expect(guard.calls("screens-tabs-chat--with-chats")).toEqual([]);
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("blocks an operation the story does not answer, and names it", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("screens-tabs-chat--with-chats");
    guard.answerGraphQL({ SearchGuilds: () => ({}) });

    await expect(
      global.fetch("https://api.example.com/graphql", post(PROFILE, {})),
    ).rejects.toThrow("POST https://api.example.com/graphql (Profile)");
    expect(guard.calls("screens-tabs-chat--with-chats")).toEqual([
      "POST https://api.example.com/graphql (Profile)",
    ]);
  });

  it("answers nothing once the answers are taken back", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("a--b");
    guard.answerGraphQL({ SearchGuilds: () => ({}) });
    guard.answerGraphQL(null);

    await expect(
      global.fetch("https://api.example.com/graphql", post(SEARCH, {})),
    ).rejects.toThrow("POST https://api.example.com/graphql (SearchGuilds)");
  });
});

describe("installStoryGuard: an operation left loading", () => {
  it("never settles the request, so the screen stays in its loading state, and records nothing", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("screens-tabs-discover--loading");
    guard.answerGraphQL({ SearchGuilds: () => STILL_LOADING });

    const settled = jest.fn();
    void global
      .fetch(
        "https://api.example.com/graphql",
        { method: "POST", body: JSON.stringify({ query: "query SearchGuilds { x }", variables: {} }) },
      )
      .then(settled, settled);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(settled).not.toHaveBeenCalled();
    expect(guard.calls("screens-tabs-discover--loading")).toEqual([]);
  });
});

describe("STILL_LOADING", () => {
  it("is the registered symbol an app's fixtures name without importing Sigma", () => {
    expect(STILL_LOADING).toBe(Symbol.for("sigma.still-loading"));
  });

  it("leaves a request in flight when a fixture answers with Symbol.for, not the export", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("screens-feed--loading");
    guard.answerGraphQL({ Feed: () => Symbol.for("sigma.still-loading") });

    const settled = jest.fn();
    void global
      .fetch("https://api.example.com/graphql", {
        method: "POST",
        body: JSON.stringify({ query: "query Feed { feed { id } }", variables: {} }),
      })
      .then(settled, settled);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(settled).not.toHaveBeenCalled();
    expect(guard.calls("screens-feed--loading")).toEqual([]);
  });

  it("answers any other symbol as data, so only the registered one means loading", async () => {
    const { global } = target();
    const guard = installStoryGuard(global);
    guard.setStory("a--b");
    guard.answerGraphQL({ Feed: () => Symbol("still loading") });

    const response = (await global.fetch("https://api.example.com/graphql", {
      method: "POST",
      body: JSON.stringify({ query: "query Feed { feed { id } }", variables: {} }),
    })) as { status: number };

    expect(response.status).toBe(200);
  });
});

describe("installStoryGuard: Sigma's own servers (route mode)", () => {
  const FIXTURE = "http://127.0.0.1:41234";

  it("hands a fetch to an allowed origin to the real fetch, records nothing, and still blocks the rest", async () => {
    const { global, realFetch } = target();
    const guard = installStoryGuard(global, { passThrough: [FIXTURE] });
    guard.setStory("route-auth-login");

    const init = { method: "POST", body: '{"query":"query Profile { profile { id } }"}' };
    await expect(global.fetch(`${FIXTURE}/api-graphql`, init)).resolves.toBe("real response");
    await expect(global.fetch({ url: `${FIXTURE}/rest/feed` })).resolves.toBe("real response");
    await expect(global.fetch("http://127.0.0.1:41234.evil.example/x")).rejects.toThrow(
      "Network request blocked by the Sigma capture: GET http://127.0.0.1:41234.evil.example/x",
    );
    await expect(global.fetch("https://api.example.com/graphql")).rejects.toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/graphql",
    );

    expect(realFetch.mock.calls).toEqual([
      [`${FIXTURE}/api-graphql`, init],
      [{ url: `${FIXTURE}/rest/feed` }, undefined],
    ]);
    expect(guard.calls("route-auth-login")).toEqual([
      "GET http://127.0.0.1:41234.evil.example/x",
      "GET https://api.example.com/graphql",
    ]);
  });

  it("lets an XMLHttpRequest to an allowed origin through, and blocks the rest", () => {
    const { global, realOpen, realSend } = target();
    const guard = installStoryGuard(global, { passThrough: [FIXTURE] });
    guard.setStory("route-auth-login");

    const allowed = Object.create(global.XMLHttpRequest.prototype) as FakeXhr;
    allowed.open("POST", `${FIXTURE}/api-graphql`);
    allowed.send();
    const other = Object.create(global.XMLHttpRequest.prototype) as FakeXhr;
    other.open("GET", "https://api.example.com/feed");
    expect(() => other.send()).toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/feed",
    );

    expect(realOpen.mock.calls).toEqual([["POST", `${FIXTURE}/api-graphql`]]);
    expect(realSend).toHaveBeenCalledTimes(1);
    expect(guard.calls("route-auth-login")).toEqual(["GET https://api.example.com/feed"]);
  });
});
