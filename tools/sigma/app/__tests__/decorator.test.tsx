import React from "react";
import { Image, StatusBar, Text, View } from "react-native";
import { cssInterop } from "react-native-css-interop";
import { act, render, screen } from "@testing-library/react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { StoryContext } from "@storybook/react";
import { createDecorator, ROOT_TEST_ID } from "../decorator";
import type { Fiber } from "../fiber";
import type { TreeNode } from "../types";

// Jest skips css-interop's component registry; register what a device has.
cssInterop(View, { className: "style" });
cssInterop(Text, { className: "style" });

type Handler = (payload: unknown) => void | Promise<void>;

const mockChannel = {
  handlers: new Map<string, Handler>(),
  emitted: [] as { event: string; payload: unknown }[],
  on: jest.fn((event: string, handler: Handler) => {
    mockChannel.handlers.set(event, handler);
  }),
  off: jest.fn((event: string) => {
    mockChannel.handlers.delete(event);
  }),
  emit: jest.fn((event: string, payload: unknown) => {
    mockChannel.emitted.push({ event, payload });
  }),
};

jest.mock("storybook/internal/preview-api", () => ({
  addons: { getChannel: () => mockChannel },
}));

// Jest has no native views, hence no public instance to read the handle from:
// hand the collector the fiber of the root the test renderer made.
jest.mock("../root-fiber", () => ({
  fiberOfRef: () =>
    (
      jest.requireActual("@testing-library/react-native") as {
        screen: { getByTestId: (id: string) => { unstable_fiber: Fiber } };
      }
    ).screen.getByTestId("sigma-root").unstable_fiber,
}));

// Like Reanimated's own, the config component draws nothing: its mode is read
// from the props it was rendered with.
jest.mock("react-native-reanimated", () => ({
  ReduceMotion: { Always: "always", Never: "never" },
  ReducedMotionConfig: function ReducedMotionConfig() {
    return null;
  },
}));

/** The props every fiber of `type` under the canvas root was rendered with. */
const propsOfType = (name: string): unknown[] => {
  const found: unknown[] = [];
  const root = screen.getByTestId(ROOT_TEST_ID).unstable_fiber as unknown as Fiber;
  const stack: Fiber[] = root.child ? [root.child] : [];
  for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
    const type = fiber.type as { name?: string } | string | null;
    const typeName = typeof type === "function" ? (type as { name: string }).name : type;
    if (typeName === name || (name === "StatusBar" && fiber.type === StatusBar))
      found.push(fiber.memoizedProps);
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return found;
};

const reducedMotionMode = () =>
  (propsOfType("ReducedMotionConfig")[0] as { mode?: string } | undefined)?.mode;

const flush = () => new Promise((resolve) => setImmediate(resolve));

const configure = async (config: {
  assetHosts?: string[];
  screenTitles?: string[];
  edgeToEdgeTitles?: string[];
}) => {
  await act(async () => {
    await mockChannel.handlers.get("sigma/configure")?.({
      requestId: "c1",
      assetHosts: [],
      screenTitles: [],
      edgeToEdgeTitles: [],
      ...config,
    });
  });
  await flush();
  mockChannel.emitted.length = 0;
};

const collect = async (storyId: string) => {
  await mockChannel.handlers.get("sigma/collect")?.({
    requestId: "r9",
    storyId,
    platform: "ios",
  });
  await flush();
  const { payload } = mockChannel.emitted[0] as {
    payload: { treeJson: string | null; issues: unknown };
  };
  return {
    tree:
      payload.treeJson === null
        ? null
        : (JSON.parse(payload.treeJson) as { root: TreeNode }),
    issues: payload.issues,
  };
};

const decorator = createDecorator();
const decorate = (id: string) =>
  decorator(() => <Text testID="story">Hello</Text>, { id } as StoryContext);

beforeEach(() => {
  mockChannel.handlers.clear();
  mockChannel.emitted.length = 0;
});

describe("the Sigma decorator", () => {
  it("answers a collect request for its story with the tree under the root", async () => {
    const { unmount } = await render(decorate("atoms-x--y"));

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r1",
      storyId: "atoms-x--y",
      platform: "ios",
    });
    await flush();

    // jest has no native views, so no element can be measured: box is null.
    expect(
      mockChannel.emitted.map(({ event, payload }) => {
        const { requestId, treeJson, issues } = payload as {
          requestId: string;
          treeJson: string;
          issues: unknown;
        };
        return {
          event,
          payload: { requestId, tree: JSON.parse(treeJson) as unknown, issues },
        };
      }),
    ).toEqual([
      {
        event: "sigma/tree",
        payload: {
          requestId: "r1",
          issues: { network: [], remoteImages: [], threw: null },
          tree: {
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
        },
      },
    ]);

    await unmount();
    expect(mockChannel.handlers.size).toBe(0);
  });

  it("answers a parameters-only request with the story's designCanvas parameters and no tree", async () => {
    await render(
      decorator(() => <Text>Hello</Text>, {
        id: "atoms-x--y",
        parameters: {
          designCanvas: { skip: "motion", expectEmpty: "", other: "x" },
        },
      } as unknown as StoryContext),
    );

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r5",
      storyId: "atoms-x--y",
      platform: "ios",
      paramsOnly: true,
    });
    await flush();

    expect(mockChannel.emitted).toEqual([
      {
        event: "sigma/tree",
        payload: {
          requestId: "r5",
          treeJson: null,
          issues: { network: [], remoteImages: [], threw: null },
          designCanvas: { skip: "motion" },
        },
      },
    ]);
  });

  it("reports no parameters for a story that declares none", async () => {
    await render(decorate("atoms-x--y"));

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r6",
      storyId: "atoms-x--y",
      platform: "ios",
      paramsOnly: true,
    });
    await flush();

    expect(
      (mockChannel.emitted[0] as { payload: { designCanvas: unknown } }).payload
        .designCanvas,
    ).toEqual({});
  });

  it("forces Reanimated's reduced motion", async () => {
    await render(decorate("a--b"));
    expect(propsOfType("ReducedMotionConfig")).toEqual([{ mode: "always" }]);
  });

  it("forwards the motion a story declares, unchecked", async () => {
    await render(
      decorator(() => <Text>Hello</Text>, {
        id: "atoms-x--y",
        parameters: { designCanvas: { motion: { duration: 3 } } },
      } as unknown as StoryContext),
    );

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r7",
      storyId: "atoms-x--y",
      platform: "ios",
      paramsOnly: true,
    });
    await flush();

    expect(
      (mockChannel.emitted[0] as { payload: { designCanvas: unknown } }).payload
        .designCanvas,
    ).toEqual({ motion: { duration: 3 } });
  });

  describe("motion requests", () => {
    const mounts = { count: 0 };
    const Counted = () => {
      React.useEffect(() => {
        mounts.count += 1;
      }, []);
      return <Text>Hello</Text>;
    };
    const switchMotion = async (
      requestId: string,
      on: boolean,
      storyId = "atoms-x--y",
      platform = "ios",
    ) => {
      await act(async () => {
        await mockChannel.handlers.get("sigma/motion")?.({
          requestId,
          storyId,
          platform,
          on,
        });
      });
      await flush();
    };

    beforeEach(() => {
      mounts.count = 0;
    });

    it("drops forced reduced motion and mounts the story again from zero, then confirms", async () => {
      await render(decorator(() => <Counted />, { id: "atoms-x--y" } as StoryContext));
      expect([mounts.count, reducedMotionMode()]).toEqual([1, "always"]);

      await switchMotion("m1", true);

      expect([mounts.count, reducedMotionMode()]).toEqual([2, "never"]);
      expect(mockChannel.emitted).toEqual([
        { event: "sigma/motion-done", payload: { requestId: "m1" } },
      ]);
    });

    it("puts reduced motion back and settles the story again when switched off", async () => {
      await render(decorator(() => <Counted />, { id: "atoms-x--y" } as StoryContext));
      await switchMotion("m1", true);
      mockChannel.emitted.length = 0;

      await switchMotion("m2", false);

      expect([mounts.count, reducedMotionMode()]).toEqual([3, "always"]);
      expect(mockChannel.emitted).toEqual([
        { event: "sigma/motion-done", payload: { requestId: "m2" } },
      ]);
    });

    it("ignores a request for another story or another platform", async () => {
      await render(decorator(() => <Counted />, { id: "atoms-x--y" } as StoryContext));

      await switchMotion("m3", true, "atoms-other--z");
      await switchMotion("m4", true, "atoms-x--y", "android");

      expect([mounts.count, reducedMotionMode()]).toEqual([1, "always"]);
      expect(mockChannel.emitted).toEqual([]);
    });

    it("tells the story the system's Reduce Motion is on, and off only while motion is on", async () => {
      const originalCheck = async () => false;
      const accessibility = { isReduceMotionEnabled: originalCheck };
      const seen: boolean[] = [];
      const ReadsSetting = () => {
        React.useEffect(() => {
          void accessibility.isReduceMotionEnabled().then((on) => {
            seen.push(on);
          });
        }, []);
        return <Text>Hello</Text>;
      };
      const withSetting = createDecorator(null, accessibility);
      expect(accessibility.isReduceMotionEnabled).not.toBe(originalCheck);
      await render(withSetting(() => <ReadsSetting />, { id: "atoms-x--y" } as StoryContext));
      await flush();

      await switchMotion("m6", true);
      await switchMotion("m7", false);

      expect(seen).toEqual([true, false, true]);
    });

    it("is off again as soon as another story is on screen", async () => {
      const rendered = await render(
        decorator(() => <Counted />, { id: "atoms-x--y" } as StoryContext),
      );
      await switchMotion("m5", true);
      expect(reducedMotionMode()).toBe("never");

      await rendered.rerender(
        decorator(() => <Counted />, { id: "atoms-x--next" } as StoryContext),
      );

      expect(reducedMotionMode()).toBe("always");
    });
  });

  describe("framing", () => {
    const framed = createDecorator();
    const show = async (context: Partial<StoryContext>) => {
      const rendered = await render(
        framed(() => <Text>Hello</Text>, context as StoryContext),
      );
      const shown = {
        style: screen.getByTestId(ROOT_TEST_ID).props.style as unknown,
        statusBar: propsOfType("StatusBar"),
      };
      return { rendered, shown };
    };
    const SHEET = { id: "molecules-infobox--complete", title: "Molecules/InfoBox" };
    const TEMPLATE = { id: "templates-authlayout--default", title: "Templates/AuthLayout" };
    const SCREEN = { id: "screens-detail--default", title: "Screens/Detail/Joinable" };

    beforeEach(() => {
      jest
        .mocked(useSafeAreaInsets)
        .mockReturnValue({ top: 62, bottom: 34, left: 0, right: 0 });
    });

    it("frames every story as a component until the runner names screens and edge-to-edge titles", async () => {
      const { rendered, shown } = await show(SCREEN);
      expect(shown).toEqual({
        style: { flex: 1, paddingTop: 62, paddingBottom: 34 },
        statusBar: [{ hidden: true }],
      });
      await rendered.unmount();
    });

    it("keeps a component inside the safe area without a status bar, an edge-to-edge story without one, and a screen with it", async () => {
      const first = await show(SHEET);
      await configure({ screenTitles: ["Screens/"], edgeToEdgeTitles: ["Templates/"] });
      // The story on screen takes the new framing at once.
      expect(screen.getByTestId(ROOT_TEST_ID).props.style).toEqual({
        flex: 1,
        paddingTop: 62,
        paddingBottom: 34,
      });
      await first.rendered.unmount();

      const results = [];
      for (const context of [SHEET, TEMPLATE, SCREEN]) {
        const { rendered, shown } = await show(context);
        results.push(shown);
        await rendered.unmount();
      }

      expect(results).toEqual([
        { style: { flex: 1, paddingTop: 62, paddingBottom: 34 }, statusBar: [{ hidden: true }] },
        { style: { flex: 1 }, statusBar: [{ hidden: true }] },
        { style: { flex: 1 }, statusBar: [{ hidden: false }] },
      ]);
    });
  });

  it("confirms a configure request, naming its platform", async () => {
    await render(decorate("atoms-x--y"));

    await act(async () => {
      await mockChannel.handlers.get("sigma/configure")?.({
        requestId: "c7",
        assetHosts: ["assets.example.com"],
        screenTitles: [],
        edgeToEdgeTitles: [],
      });
    });
    await flush();

    expect(mockChannel.emitted).toEqual([
      { event: "sigma/configured", payload: { requestId: "c7", platform: "ios" } },
    ]);
  });

  it("ignores a request addressed to the other platform", async () => {
    await render(decorate("atoms-x--y"));

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r3",
      storyId: "atoms-x--y",
      platform: "android",
    });
    await flush();

    expect(mockChannel.emitted).toEqual([]);
  });

  it("ignores a request for another story", async () => {
    await render(decorate("atoms-x--y"));

    await mockChannel.handlers.get("sigma/collect")?.({
      requestId: "r2",
      storyId: "atoms-other--z",
      platform: "ios",
    });
    await flush();

    expect(mockChannel.emitted).toEqual([]);
  });

  it("reports what the guard recorded for the story and the remote images it shows", async () => {
    const guard = {
      setStory: jest.fn(),
      calls: jest.fn(() => ["GET https://api.example.com/feed"]),
      errors: jest.fn(() => []),
      answerGraphQL: jest.fn(),
    };
    const withGuard = createDecorator(guard);
    await render(
      withGuard(
        () => (
          <Image
            testID="photo"
            source={{ uri: "https://images.example.com/a.png" }}
          />
        ),
        { id: "organisms-feed--default" } as StoryContext,
      ),
    );

    const { issues } = await collect("organisms-feed--default");

    expect(guard.setStory).toHaveBeenCalledWith("organisms-feed--default");
    expect(guard.calls).toHaveBeenCalledWith("organisms-feed--default");
    expect(issues).toEqual({
      network: ["GET https://api.example.com/feed"],
      remoteImages: ["https://images.example.com/a.png"],
      threw: null,
    });
  });

  it("loads the images of the asset hosts the runner names, and reports only the other remote images", async () => {
    const prefetch = jest.spyOn(Image, "prefetch").mockResolvedValue(true);
    const withHosts = createDecorator();
    await render(
      withHosts(
        () => (
          <View>
            <Image testID="badge" source={{ uri: "https://assets.example.com/badge.png" }} />
            <Image testID="photo" source={{ uri: "https://images.example.com/a.png" }} />
          </View>
        ),
        { id: "organisms-badges--default" } as StoryContext,
      ),
    );
    await configure({ assetHosts: ["assets.example.com"] });

    const { tree, issues } = await collect("organisms-badges--default");

    expect(prefetch.mock.calls).toEqual([["https://assets.example.com/badge.png"]]);
    expect(issues).toEqual({
      network: [],
      remoteImages: ["https://images.example.com/a.png"],
      threw: null,
    });
    expect(
      tree?.root.children[0]?.children.map((n) => [n.testID, n.images]),
    ).toEqual([
      ["badge", ["https://assets.example.com/badge.png"]],
      ["photo", undefined],
    ]);
    prefetch.mockRestore();
  });

  it("answers with the error, and no tree, when the story throws while rendering", async () => {
    const Boom = (): React.ReactElement => {
      throw new Error("Cannot read properties of undefined (reading 'name')");
    };
    const spy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await render(
      decorator(() => <Boom />, {
        id: "atoms-boom--x",
      } as StoryContext),
    );
    spy.mockRestore();

    const { tree, issues } = await collect("atoms-boom--x");

    expect(tree).toBeNull();
    expect(issues).toEqual({
      network: [],
      remoteImages: [],
      threw: "Cannot read properties of undefined (reading 'name')",
    });
  });

  it("walks from the app root for a story flagged canvas.portal", async () => {
    await render(
      <View testID="app-root">
        {decorator(
          () => (
            <Text testID="in-sheet">Sheet</Text>
          ),
          {
            id: "organisms-sheet--open",
            parameters: { canvas: { portal: true } },
          } as unknown as StoryContext,
        )}
      </View>,
    );

    const { tree } = await collect("organisms-sheet--open");

    expect(tree?.root.testID).toBe("app-root");
  });
});
