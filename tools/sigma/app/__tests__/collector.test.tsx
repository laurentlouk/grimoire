import React from "react";
import { Image, Text, View } from "react-native";
import { cssInterop } from "react-native-css-interop";
import { render, screen } from "@testing-library/react-native";
import { AssetImageError } from "../asset-images";
import { collectTree } from "../collector";
import type { Fiber } from "../fiber";
import type { Box } from "../types";

// Jest never loads css-interop's component registry (it is skipped when
// NODE_ENV is "test"), so register the two wrappers a device always has.
cssInterop(View, { className: "style" });
cssInterop(Text, { className: "style" });

const Row = () => (
  <View
    testID="row"
    className="flex-row p-2"
    style={[{ backgroundColor: "#112233" }, { padding: 8 }]}
  >
    <Text testID="title" className="text-white">
      Hello
    </Text>
    <View testID="bare" />
  </View>
);

const Screen = () => (
  <View testID="root">
    <Row />
  </View>
);

const BOXES: Record<string, Box> = {
  root: { x: 0, y: 0, width: 390, height: 200 },
  row: { x: 8, y: 20, width: 374, height: 40 },
  title: { x: 16, y: 28, width: 60, height: 24 },
};

const measure = async (fiber: Fiber): Promise<Box | null> => {
  const props = fiber.memoizedProps as { testID?: string } | null;
  return (props?.testID && BOXES[props.testID]) || null;
};

describe("collectTree", () => {
  it("returns the full element tree of a rendered story", async () => {
    await render(<Screen />);
    const rootFiber = screen.getByTestId("root")
      .unstable_fiber as unknown as Fiber;

    const tree = await collectTree(rootFiber, { measure });

    expect(tree).toEqual({
      type: "View",
      testID: "root",
      className: null,
      style: {},
      text: null,
      owners: [],
      box: BOXES.root,
      children: [
        {
          type: "View",
          testID: "row",
          className: "flex-row p-2",
          style: { backgroundColor: "#112233", padding: 8 },
          text: null,
          owners: ["Row"],
          box: BOXES.row,
          children: [
            {
              type: "Text",
              testID: "title",
              className: "text-white",
              style: {},
              text: "Hello",
              owners: ["Row"],
              box: BOXES.title,
              children: [],
            },
            {
              type: "View",
              testID: "bare",
              className: null,
              style: {},
              text: null,
              owners: ["Row"],
              box: null,
              children: [],
            },
          ],
        },
      ],
    });
  });

  it("leaves tooling components out of the owner chains", async () => {
    const Harness = ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    );
    await render(
      <View testID="outer">
        <Harness>
          <Row />
        </Harness>
      </View>,
    );
    const rootFiber = screen.getByTestId("outer")
      .unstable_fiber as unknown as Fiber;

    const tree = await collectTree(rootFiber, {
      measure,
      hiddenOwners: ["Harness"],
    });

    expect(tree.children[0]?.owners).toEqual(["Row"]);
  });
});

describe("collectTree and the asset hosts", () => {
  const LVL = "https://assets.example.com/levels/lvl-1.png";
  const COIN = "https://assets.example.com/coin/coin.png";
  const HOSTS = ["assets.example.com"];
  const rootOf = () =>
    screen.getByTestId("assets-root").unstable_fiber as unknown as Fiber;
  const box = async (): Promise<Box | null> => ({ x: 0, y: 0, width: 10, height: 10 });

  const renderAssets = () =>
    render(
      <View testID="assets-root">
        <Image testID="lvl" source={{ uri: LVL, cache: "force-cache" }} />
        <Image testID="coin" source={[{ uri: COIN }]} />
        <Image testID="local" source={{ uri: "http://localhost:8081/assets/a.png" }} />
        <View testID="plain" />
      </View>,
    );

  it("loads every asset image once, before reading the tree, and notes on each element the addresses it draws", async () => {
    await renderAssets();
    const events: string[] = [];
    const tree = await collectTree(rootOf(), {
      assetHosts: HOSTS,
      measure: async (fiber) => {
        events.push(`measure:${(fiber.memoizedProps as { testID?: string }).testID}`);
        return box();
      },
      loadImage: async (uri) => {
        events.push(`load:${uri}`);
      },
    });

    expect(events.slice(0, 2)).toEqual([`load:${COIN}`, `load:${LVL}`]);
    expect(events.slice(2)).toHaveLength(5);
    expect(
      tree.children.map((n) => [n.testID, n.images]),
    ).toEqual([
      ["lvl", [LVL]],
      ["coin", [COIN]],
      ["local", undefined],
      ["plain", undefined],
    ]);
  });

  it("fails with the image's address when one does not load, and reads no tree", async () => {
    await renderAssets();
    let measured = 0;
    const result = await collectTree(rootOf(), {
      assetHosts: HOSTS,
      measure: async () => {
        measured += 1;
        return box();
      },
      loadImage: async (uri) => {
        if (uri === COIN) throw new Error("HTTP 404");
      },
    }).catch((e: unknown) => e);

    expect(result).toEqual(new AssetImageError(COIN, "HTTP 404"));
    expect(measured).toBe(0);
  });

  it("fails an image that is still loading after the limit", async () => {
    await renderAssets();
    const result = await collectTree(rootOf(), {
      assetHosts: HOSTS,
      measure: box,
      loadImage: () => new Promise(() => undefined),
      imageTimeoutMs: 15,
    }).catch((e: unknown) => e);

    expect(result).toEqual(new AssetImageError(COIN, "not loaded after 15 ms"));
  });

  it("loads nothing and notes no image when the project names no asset host", async () => {
    await renderAssets();
    const loaded: string[] = [];
    const tree = await collectTree(rootOf(), {
      measure: box,
      loadImage: async (uri) => {
        loaded.push(uri);
      },
    });

    expect(loaded).toEqual([]);
    expect(tree.children.map((n) => [n.testID, n.images])).toEqual([
      ["lvl", undefined],
      ["coin", undefined],
      ["local", undefined],
      ["plain", undefined],
    ]);
  });
});
