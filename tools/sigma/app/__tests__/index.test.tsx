import React from "react";
import { Text } from "react-native";
import { render, screen } from "@testing-library/react-native";
import type { StoryContext } from "@storybook/react";
import type { Fiber } from "../fiber";

jest.mock("storybook/internal/preview-api", () => ({
  addons: {
    getChannel: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }),
  },
}));

jest.mock("react-native-reanimated", () => ({
  ReduceMotion: { Always: "always", Never: "never" },
  ReducedMotionConfig: function ReducedMotionConfig() {
    return null;
  },
}));

// Before the runtime loads: the fetch it must replace.
const appFetch = globalThis.fetch;

// The app's optional require, once per test file (Jest's module registry is per file).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime = require("../index") as typeof import("../index");

describe("the runtime the app reaches through its one optional require", () => {
  it("exports the decorator, the guard and STILL_LOADING, and nothing else", () => {
    expect(Object.keys(runtime).sort()).toEqual(["STILL_LOADING", "decorator", "guard"]);
  });

  it("is in capture mode as soon as it is loaded, with no flag to read: Reanimated's reduced motion is forced", async () => {
    const { decorator } = runtime;

    await render(decorator(() => <Text>Hello</Text>, { id: "a--b" } as StoryContext));

    const root = screen.getByTestId("sigma-root").unstable_fiber as unknown as Fiber;
    const modes: unknown[] = [];
    const stack: Fiber[] = root.child ? [root.child] : [];
    for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
      if ((fiber.type as { name?: string } | null)?.name === "ReducedMotionConfig")
        modes.push(fiber.memoizedProps);
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
    expect(modes).toEqual([{ mode: "always" }]);
  });

  it("installs the network guard on the JS global when it is loaded", async () => {
    const { guard } = runtime;
    expect(globalThis.fetch).not.toBe(appFetch);
    guard.setStory("organisms-feed--default");

    await expect(globalThis.fetch("https://api.example.com/feed")).rejects.toThrow(
      "Network request blocked by the Sigma capture: GET https://api.example.com/feed",
    );
    expect(guard.calls("organisms-feed--default")).toEqual([
      "GET https://api.example.com/feed",
    ]);
  });

  it("gives the decorator the installed guard, so the story on screen owns the calls", async () => {
    const { decorator, guard } = runtime;
    await render(decorator(() => <Text>Hello</Text>, { id: "atoms-x--y" } as StoryContext));

    await globalThis.fetch("https://api.example.com/x").catch(() => undefined);

    expect(guard.calls("atoms-x--y")).toEqual(["GET https://api.example.com/x"]);
  });

  it("names STILL_LOADING by the registered symbol", () => {
    expect(runtime.STILL_LOADING).toBe(Symbol.for("sigma.still-loading"));
  });
});
