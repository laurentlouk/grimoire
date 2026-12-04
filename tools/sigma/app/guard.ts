type FetchLike = (input: unknown, init?: unknown) => Promise<unknown>;

type XhrPrototype = {
  open: (method: string, url: string, ...rest: unknown[]) => void;
  send: (...args: unknown[]) => void;
};

/** The slice of the JS global the guard replaces. */
export type GuardTarget = {
  /** React Native's handler for errors nothing caught. */
  ErrorUtils?: {
    setGlobalHandler: (
      handler: (error: Error, isFatal?: boolean) => void,
    ) => void;
  };
  fetch?: FetchLike;
  XMLHttpRequest?: { prototype: XhrPrototype };
};

/**
 * An answer that never comes: the request stays in flight, and the screen in
 * the state it shows while it waits (its skeleton). A registered symbol, so an
 * app's fixtures write `Symbol.for("sigma.still-loading")` without importing
 * Sigma, and get the same value.
 */
export const STILL_LOADING: symbol = Symbol.for("sigma.still-loading");

/**
 * GraphQL operations a story answers itself, by operation name: the data the
 * server would send for those variables, or `STILL_LOADING`.
 */
export type GraphQLAnswers = Record<
  string,
  (variables: Record<string, unknown>) => unknown
>;

export type StoryGuard = {
  /** Calls made from now on belong to this story (and start its record afresh). */
  setStory(id: string): void;
  /** `METHOD url` of every blocked call the story made. */
  calls(id: string): string[];
  /** Messages of the uncaught errors raised while the story was current. */
  errors(id: string): string[];
  /**
   * From now on, a GraphQL operation named here is answered with its data
   * instead of being blocked; `null` takes the answers back. Any other
   * request is still blocked and recorded.
   */
  answerGraphQL(answers: GraphQLAnswers | null): void;
};

type GraphQLRequest = { operation: string; variables: Record<string, unknown> };

/** The operation a GraphQL POST body asks for, or null for anything else. */
const graphQLRequestOf = (init: unknown): GraphQLRequest | null => {
  const body = (init as { body?: unknown } | undefined)?.body;
  if (typeof body !== "string") return null;
  try {
    const parsed = JSON.parse(body) as { query?: unknown; variables?: unknown };
    if (typeof parsed.query !== "string") return null;
    const operation =
      /\b(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/.exec(
        parsed.query,
      )?.[1];
    if (operation === undefined) return null;
    const variables =
      typeof parsed.variables === "object" && parsed.variables !== null
        ? (parsed.variables as Record<string, unknown>)
        : {};
    return { operation, variables };
  } catch {
    return null;
  }
};

/** What `fetch` resolves with: as much of a Response as a JSON client reads. */
const jsonResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  headers: {
    get: (name: string) =>
      name.toLowerCase() === "content-type" ? "application/json" : null,
  },
  json: async () => payload,
  text: async () => JSON.stringify(payload),
});

const blocked = (call: string): Error =>
  new Error(`Network request blocked by the Sigma capture: ${call}`);

/** The URL a fetch asks for, whatever form its input takes. */
const urlOfFetch = (input: unknown): string =>
  typeof input === "string"
    ? input
    : ((input as { url?: string; href?: string } | null)?.url ??
      (input as { href?: string } | null)?.href ??
      String(input));

const describeFetch = (input: unknown, init: unknown): string => {
  const method =
    (init as { method?: string } | undefined)?.method ??
    (input as { method?: string } | null)?.method ??
    "GET";
  return `${method.toUpperCase()} ${urlOfFetch(input)}`;
};

export type GuardOptions = {
  /**
   * Origins (`http://127.0.0.1:41234`) a request may reach: Sigma's own
   * servers in a route capture (its fixture server, its channel). A request
   * to one goes to the real network and is not recorded; any other is still
   * blocked.
   */
  passThrough?: readonly string[];
};

/**
 * Capture runs must not depend on the network or on live data: blocks `fetch`
 * and `XMLHttpRequest` (which GraphQL, gRPC-web and most data libraries sit
 * on) and records what each story tried, so the runner can name the story. A
 * story that needs data gets a fixture.
 *
 * It sees those two only. A `WebSocket`, an image the native side loads
 * (`<Image source={{ uri }}>`) and a native module's own client (a gRPC
 * stream) pass it: remote images are reported after the render (issues.ts),
 * and the app keeps the rest offline itself in capture mode (CONTRACT.md).
 */
export const installStoryGuard = (
  target: GuardTarget,
  options: GuardOptions = {},
): StoryGuard => {
  const origins = options.passThrough ?? [];
  const allowed = (url: string): boolean =>
    origins.some((origin) => url === origin || url.startsWith(`${origin}/`));
  const realFetch = target.fetch;
  const records = new Map<string, string[]>();
  const errorRecords = new Map<string, string[]>();
  let current: string | null = null;
  let answers: GraphQLAnswers | null = null;
  const record = (call: string) => {
    if (current === null) return;
    records.get(current)?.push(call);
  };

  target.fetch = (input, init) => {
    if (realFetch && allowed(urlOfFetch(input))) return realFetch(input, init);
    const request = graphQLRequestOf(init);
    const answer = request ? answers?.[request.operation] : undefined;
    if (request && answer) {
      const data = answer(request.variables);
      if (data === STILL_LOADING) return new Promise<never>(() => undefined);
      return Promise.resolve(jsonResponse({ data }));
    }
    const call = request
      ? `${describeFetch(input, init)} (${request.operation})`
      : describeFetch(input, init);
    record(call);
    return Promise.reject(blocked(call));
  };

  const xhr = target.XMLHttpRequest?.prototype;
  if (xhr) {
    const realOpen = xhr.open;
    const realSend = xhr.send;
    const pending = new WeakMap<object, string>();
    const through = new WeakSet<object>();
    xhr.open = function (this: object, method: string, url: string, ...rest: unknown[]) {
      if (allowed(url)) {
        through.add(this);
        realOpen.call(this, method, url, ...rest);
        return;
      }
      through.delete(this);
      const call = `${method.toUpperCase()} ${url}`;
      pending.set(this, call);
      record(call);
    };
    xhr.send = function (this: object, ...args: unknown[]) {
      if (through.has(this)) {
        realSend.apply(this, args);
        return;
      }
      throw blocked(pending.get(this) ?? "unknown request");
    };
  }

  // Uncaught errors are only recorded: handed on, they would raise the redbox,
  // which stays on screen over every story captured after it.
  target.ErrorUtils?.setGlobalHandler((error) => {
    if (current !== null) errorRecords.get(current)?.push(error.message);
  });

  return {
    setStory(id) {
      if (id === current) return;
      current = id;
      records.set(id, []);
      errorRecords.set(id, []);
    },
    calls: (id) => records.get(id) ?? [],
    errors: (id) => errorRecords.get(id) ?? [],
    answerGraphQL(next) {
      answers = next;
    },
  };
};
