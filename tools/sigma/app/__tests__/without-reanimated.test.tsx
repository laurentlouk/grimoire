import React from "react";
import { Text, View } from "react-native";
import { cssInterop } from "react-native-css-interop";
import { act, render, screen } from "@testing-library/react-native";
import type { StoryContext } from "@storybook/react";
import { createDecorator, ROOT_TEST_ID } from "../decorator";

// Jest skips css-interop's component registry; register what a device has.
cssInterop(View, { className: "style" });
cssInterop(Text, { className: "style" });

type Handler = (payload: unknown) => void | Promise<void>;

const mockChannel = {
  handlers: new Map<string, Handler>(),
  emitted: [] as { event: string; payload: unknown }[],
  on: (event: string, handler: Handler) => {
    mockChannel.handlers.set(event, handler);
  },
  off: (event: string) => {
    mockChannel.handlers.delete(event);
  },
  emit: (event: string, payload: unknown) => {
    mockChannel.emitted.push({ event, payload });
  },
};

jest.mock("storybook/internal/preview-api", () => ({
  addons: { getChannel: () => mockChannel },
}));

jest.mock("../root-fiber", () => ({
  fiberOfRef: () =>
    (
      jest.requireActual("@testing-library/react-native") as {
        screen: { getByTestId: (id: string) => { unstable_fiber: unknown } };
      }
    ).screen.getByTestId("sigma-root").unstable_fiber,
}));


// The app has no react-native-reanimated: Metro's optional require of it throws.
jest.mock("react-native-reanimated", () => {
  throw new Error("Cannot find module 'react-native-reanimated'");
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  mockChannel.handlers.clear();
  mockChannel.emitted.length = 0;
});

describe("an app without Reanimated", () => {
  it("captures without Reanimated: no reduced-motion config, motion requests still remount and confirm", async () => {
    const mounts = { count: 0 };
    const Counted = () => {
      React.useEffect(() => {
        mounts.count += 1;
      }, []);
      return <Text testID="story">Hello</Text>;
    };
    const rendered = await render(
      createDecorator()(() => <Counted />, { id: "atoms-x--y" } as StoryContext),
    );

    await act(async () => {
      await mockChannel.handlers.get("sigma/motion")?.({
        requestId: "m1",
        storyId: "atoms-x--y",
        platform: "ios",
        on: true,
      });
    });
    await flush();

    expect(JSON.stringify(rendered.toJSON())).not.toContain("ReducedMotion");
    expect(screen.getByTestId(ROOT_TEST_ID).props.style).toEqual({
      flex: 1,
      paddingTop: 0,
      paddingBottom: 0,
    });
    expect(mounts.count).toBe(2);
    expect(mockChannel.emitted).toEqual([
      { event: "sigma/motion-done", payload: { requestId: "m1" } },
    ]);
  });
});
