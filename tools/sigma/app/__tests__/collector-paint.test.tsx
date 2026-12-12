import React from "react";
import { Image, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient as SvgRadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { render, screen } from "@testing-library/react-native";
import { collectTree } from "../collector";
import type { Fiber } from "../fiber";
import type { Box, TreeNode } from "../types";

const box = async (): Promise<Box | null> => ({
  x: 0,
  y: 0,
  width: 100,
  height: 40,
});

const collect = async (): Promise<TreeNode> =>
  collectTree(screen.getByTestId("paint-root").unstable_fiber as unknown as Fiber, {
    measure: box,
  });

/** Every node of the tree, depth first. */
const nodesOf = (node: TreeNode): TreeNode[] => [
  node,
  ...node.children.flatMap(nodesOf),
];

const NOISE_URI =
  "http://localhost:8081/assets/assets/images/noisy-texture-100x100.png?platform=ios&hash=0f1e";

describe("collectTree and paints", () => {
  it("notes on the element an expo linear gradient draws its colours, stops and direction, as given", async () => {
    await render(
      <View testID="paint-root">
        <LinearGradient
          testID="pill"
          colors={["#FFC5ED", "#F9C61A", "#FBFF31"]}
          locations={[0, 0.6979, 1]}
          start={{ x: 0.1514, y: 0 }}
          end={{ x: 1, y: 1 }}
        />
      </View>,
    );

    const pill = nodesOf(await collect()).find((n) => n.testID === "pill");

    expect(pill?.gradients).toEqual([
      {
        kind: "linear",
        paint: "fill",
        units: "objectBoundingBox",
        x1: "0.1514",
        y1: "0",
        x2: "1",
        y2: "1",
        transform: null,
        stops: [
          { offset: 0, color: "#FFC5ED", opacity: 1 },
          { offset: 0.6979, color: "#F9C61A", opacity: 1 },
          { offset: 1, color: "#FBFF31", opacity: 1 },
        ],
      },
    ]);
  });

  it("spreads an expo gradient's stops evenly and runs it top to bottom when it gives neither locations nor a direction", async () => {
    await render(
      <View testID="paint-root">
        <LinearGradient testID="fade" colors={["transparent", "#000"]} />
      </View>,
    );

    const fade = nodesOf(await collect()).find((n) => n.testID === "fade");

    expect(fade?.gradients).toEqual([
      {
        kind: "linear",
        paint: "fill",
        units: "objectBoundingBox",
        x1: "0.5",
        y1: "0",
        x2: "0.5",
        y2: "1",
        transform: null,
        stops: [
          { offset: 0, color: "transparent", opacity: 1 },
          { offset: 1, color: "#000", opacity: 1 },
        ],
      },
    ]);
  });

  it("notes on the svg the gradients it defines, with their geometry, stop opacity and whether they fill or stroke", async () => {
    await render(
      <View testID="paint-root">
        <Svg testID="cta" width={220} height={39}>
          <Defs>
            <SvgRadialGradient
              id="cold"
              cx="0"
              cy="0"
              rx="1"
              ry="1"
              gradientUnits="userSpaceOnUse"
              gradientTransform="matrix(-20.748 -3.9 21.293 -3.7021 207.48 39)"
            >
              <Stop offset="17.192%" stopColor="#EE99F7" />
              <Stop offset="43.238%" stopColor="#AD70FF" stopOpacity={0.73} />
            </SvgRadialGradient>
            <SvgLinearGradient id="edge" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
              <Stop offset="1" stopColor="#000000" />
            </SvgLinearGradient>
          </Defs>
          <Rect width="220" height="39" fill="url(#cold)" />
          <Rect width="220" height="39" stroke="url(#edge)" fill="none" />
        </Svg>
      </View>,
    );

    const cta = nodesOf(await collect()).find((n) => n.testID === "cta");

    expect(cta?.gradients).toEqual([
      {
        kind: "radial",
        paint: "fill",
        units: "userSpaceOnUse",
        cx: "0",
        cy: "0",
        rx: "1",
        ry: "1",
        fx: null,
        fy: null,
        transform: "matrix(-20.748 -3.9 21.293 -3.7021 207.48 39)",
        stops: [
          { offset: 0.17192, color: "#EE99F7", opacity: 1 },
          { offset: 0.43238, color: "#AD70FF", opacity: 0.73 },
        ],
      },
      {
        kind: "linear",
        paint: "stroke",
        units: "objectBoundingBox",
        x1: "0",
        y1: "0",
        x2: "1",
        y2: "0",
        transform: null,
        stops: [
          { offset: 0, color: "#ffffff", opacity: 0.5 },
          { offset: 1, color: "#000000", opacity: 1 },
        ],
      },
    ]);
    // The gradient definitions inside the svg carry nothing themselves.
    expect(
      nodesOf(cta as TreeNode)
        .slice(1)
        .filter((n) => n.gradients !== undefined),
    ).toEqual([]);
  });

  /** The marks of every svg element under an icon, its outline aside. */
  const coloursIn = (tree: TreeNode, testID: string) => {
    const icon = nodesOf(tree).find((n) => n.testID === testID);
    return nodesOf(icon as TreeNode).flatMap((n) => {
      const { shape: _shape, ...colours } = n.svg ?? {};
      return Object.keys(colours).length === 0 ? [] : [{ type: n.type, ...colours }];
    });
  };
  const shapesIn = (tree: TreeNode, testID: string) =>
    nodesOf(nodesOf(tree).find((n) => n.testID === testID) as TreeNode).map(
      (n) => n.svg?.shape,
    );

  it("notes on each svg element the colours the code states, a gradient without its id, and nothing where the code is silent", async () => {
    await render(
      <View testID="paint-root">
        <Svg testID="icon" width={24} height={24} color="#FF0000" fill="none">
          <Path d="M0 0h24" stroke="#1B17FC" strokeWidth={2} />
          <Path d="M0 4h24" fill="rgba(0, 0, 0, 0.5)" />
          <Circle cx={12} cy={12} r={4} fill="currentColor" />
          <Rect width={24} height={2} fill="url(#cold)" />
          <Path d="M0 9h24" />
        </Svg>
      </View>,
    );

    expect(coloursIn(await collect(), "icon")).toEqual([
      { type: "RNSVGSvgView", color: "#FF0000" },
      { type: "RNSVGGroup", fill: "none" },
      { type: "RNSVGPath", stroke: "#1b17fc" },
      { type: "RNSVGPath", fill: "#00000080" },
      { type: "RNSVGCircle", fill: "currentColor" },
      { type: "RNSVGRect", fill: "url" },
    ]);
  });

  it("gives an icon another outline when its path changes, and the same one when only its colour does", async () => {
    await render(
      <View testID="paint-root">
        <Svg testID="cross" width={24} height={24}>
          <Path d="M18 6 6 18" stroke="#000000" />
        </Svg>
        <Svg testID="blue-cross" width={24} height={24}>
          <Path d="M18 6 6 18" stroke="#1B17FC" />
        </Svg>
        <Svg testID="bar" width={24} height={24}>
          <Path d="M18 6 6 6" stroke="#000000" />
        </Svg>
      </View>,
    );

    const tree = await collect();
    const cross = shapesIn(tree, "cross");

    expect(cross[cross.length - 1]).toMatch(/^[0-9a-f]{16}$/);
    expect(shapesIn(tree, "blue-cross")).toEqual(cross);
    expect(shapesIn(tree, "bar").slice(0, -1)).toEqual(cross.slice(0, -1));
    expect(shapesIn(tree, "bar")[cross.length - 1]).not.toBe(
      cross[cross.length - 1],
    );
  });

  it("notes no svg on an element outside one", async () => {
    await render(
      <View testID="paint-root">
        <View testID="plain" />
      </View>,
    );

    expect(
      nodesOf(await collect()).filter((n) => n.svg !== undefined),
    ).toEqual([]);
  });

  it("names the bundled image an element draws and how it is fitted, and leaves remote images alone", async () => {
    await render(
      <View testID="paint-root">
        <Image
          testID="noise"
          source={{ uri: NOISE_URI, width: 100, height: 100 }}
          resizeMode="repeat"
        />
        <Image
          testID="android-release"
          source={{ uri: "file:///data/app/assets/images/noise-tv.png" }}
        />
        <Image
          testID="android-metro"
          source={{
            uri: "http://10.0.2.2:58292/assets/?unstable_path=.%2Fassets%2Fimages%2Fnoisy-texture-100x100.png&platform=android&hash=93da",
          }}
          resizeMode="stretch"
        />
        <Image
          testID="avatar"
          source={{ uri: "https://images.example.com/u/1.png" }}
        />
      </View>,
    );

    const nodes = nodesOf(await collect());

    expect(
      ["noise", "android-release", "android-metro", "avatar"].map(
        (id) => nodes.find((n) => n.testID === id)?.asset,
      ),
    ).toEqual([
      { file: "noisy-texture-100x100.png", resizeMode: "repeat" },
      { file: "noise-tv.png", resizeMode: "cover" },
      // Metro hands Android the file in its `unstable_path` query.
      { file: "noisy-texture-100x100.png", resizeMode: "stretch" },
      undefined,
    ]);
  });
});
