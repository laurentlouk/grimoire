import React from "react";
import { Text, View } from "react-native";
import { cssInterop } from "react-native-css-interop";
import { render, screen } from "@testing-library/react-native";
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


// The app has no react-native-safe-area-context: Metro's optional require of it throws.
jest.mock("react-native-safe-area-context", () => {
  throw new Error("Cannot find module 'react-native-safe-area-context'");
});

// The app has no react-native-reanimated: Metro's optional require of it throws.
jest.mock("react-native-reanimated", () => {
  throw new Error("Cannot find module 'react-native-reanimated'");
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  mockChannel.handlers.clear();
  mockChannel.emitted.length = 0;
});

describe("an app without react-native-safe-area-context or Reanimated", () => {
  it("captures without react-native-safe-area-context: a component is framed with no inset", async () => {
    await render(
      createDecorator()(() => <Text>Hello</Text>, {
        id: "molecules-infobox--complete",
        title: "Molecules/InfoBox",
      } as StoryContext),
    );

    expect(screen.getByTestId(ROOT_TEST_ID).props.style).toEqual({
      flex: 1,
      paddingTop: 0,
      paddingBottom: 0,
    });
  });

  it("still answers a collect request with the whole tree when both are absent", async () => {
    await render(
      createDecorator()(() => <Text testID="story">Hello</Text>, {
        id: "atoms-x--y",
      } as StoryContext),
    );

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r1",
      storyId: "atoms-x--y",
      platform: "ios",
    });
    await flush();

    const { payload } = mockChannel.emitted[0] as {
      payload: { requestId: string; treeJson: string; issues: unknown };
    };
    expect({ ...payload, treeJson: JSON.parse(payload.treeJson) as unknown }).toEqual({
      requestId: "r1",
      designCanvas: {},
      issues: { network: [], remoteImages: [], threw: null },
      treeJson: {
        storyId: "atoms-x--y",
        platform: "ios",
        window: { width: 390, height: 1334, scale: 2, fontScale: 2 },
        root: {
          type: "View",
          testID: "sigma-root",
          className: null,
          style: { flex: 1, paddingTop: 0, paddingBottom: 0 },
          text: null,
          owners: [],
          box: null,
          children: [
            {
              type: "Text",
              testID: "story",
              className: null,
              style: {},
              text: "Hello",
              owners: [],
              box: null,
              children: [],
            },
          ],
        },
      },
    });
  });
});
