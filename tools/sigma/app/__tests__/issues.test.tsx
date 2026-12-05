import React from "react";
import { Image, Text, View } from "react-native";
import { cssInterop } from "react-native-css-interop";
import { render, screen } from "@testing-library/react-native";
import type { Fiber } from "../fiber";
import { appRootFiber, assetImageUris, assetUrisOfSource, remoteImageUris } from "../issues";

cssInterop(View, { className: "style" });
cssInterop(Text, { className: "style" });

const HOSTS = ["assets.example.com"];

const fiberOf = (testID: string) =>
  screen.getByTestId(testID).unstable_fiber as unknown as Fiber;

describe("remoteImageUris", () => {
  it("lists every remote image under the root once, sorted, and ignores local, dev-server and data sources", async () => {
    await render(
      <View testID="root">
        <Image source={{ uri: "https://images.example.com/b.png" }} />
        <Image source={{ uri: "https://images.example.com/a.png" }} />
        <Image source={{ uri: "https://images.example.com/a.png" }} />
        <Image source={[{ uri: "http://cdn.example.com/c.png" }]} />
        <Image source={{ uri: "data:image/png;base64,AAAA" }} />
        <Image source={{ uri: "file:///tmp/local.png" }} />
        <Image
          source={{
            uri: "http://localhost:8091/assets/?unstable_path=./a.png",
          }}
        />
        <Image source={{ uri: "http://10.0.2.2:8091/assets/a.png" }} />
        <Image source={{ uri: "http://127.0.0.1:8091/assets/a.png" }} />
        <Image source={1} />
      </View>,
    );

    expect(remoteImageUris(fiberOf("root"), HOSTS)).toEqual([
      "http://cdn.example.com/c.png",
      "https://images.example.com/a.png",
      "https://images.example.com/b.png",
    ]);
  });

  it("finds a string source on a custom component, as expo-image takes it", async () => {
    const Photo = ({ source }: { source: string }) => (
      <View testID="photo" accessibilityHint={source} />
    );
    await render(
      <View testID="root2">
        <Photo source="https://images.example.com/p.jpg" />
      </View>,
    );

    expect(remoteImageUris(fiberOf("root2"), HOSTS)).toEqual([
      "https://images.example.com/p.jpg",
    ]);
  });
});

describe("the asset hosts", () => {
  it("is not a remote image: its images may load in a capture, and nothing else may", async () => {
    await render(
      <View testID="root3">
        <Image source={{ uri: "https://assets.example.com/levels/lvl-1.png" }} />
        <Image source={[{ uri: "https://assets.example.com/boosters/booster-3.png" }]} />
        <Image source={{ uri: "https://cdn.example.net/orbits/a.jpg" }} />
        <Image source={{ uri: "http://assets.example.com/levels/lvl-2.png" }} />
        <Image source={{ uri: "https://assets.example.com.evil.example/a.png" }} />
      </View>,
    );

    expect(remoteImageUris(fiberOf("root3"), HOSTS)).toEqual([
      "http://assets.example.com/levels/lvl-2.png",
      "https://assets.example.com.evil.example/a.png",
      "https://cdn.example.net/orbits/a.jpg",
    ]);
    expect(assetImageUris(fiberOf("root3"), HOSTS)).toEqual([
      "https://assets.example.com/boosters/booster-3.png",
      "https://assets.example.com/levels/lvl-1.png",
    ]);
  });

  it("reads the asset addresses of one source, whatever its shape", () => {
    expect(assetUrisOfSource("https://assets.example.com/coin/coin.png", HOSTS)).toEqual([
      "https://assets.example.com/coin/coin.png",
    ]);
    expect(
      assetUrisOfSource([
        { uri: "https://assets.example.com/a.png", cache: "force-cache" },
        { uri: "https://cdn.example.net/b.png" },
      ], HOSTS),
    ).toEqual(["https://assets.example.com/a.png"]);
    expect(assetUrisOfSource(7, HOSTS)).toEqual([]);
  });

  it("reports every remote image when the project names no asset host", async () => {
    await render(
      <View testID="root4">
        <Image source={{ uri: "https://assets.example.com/levels/lvl-1.png" }} />
      </View>,
    );

    expect(remoteImageUris(fiberOf("root4"), [])).toEqual([
      "https://assets.example.com/levels/lvl-1.png",
    ]);
    expect(assetImageUris(fiberOf("root4"), [])).toEqual([]);
  });
});

describe("appRootFiber", () => {
  it("climbs from a story's fiber to the outermost host element of the app", async () => {
    await render(
      <View testID="app-root">
        <View testID="screen">
          <Text testID="story-text">hi</Text>
        </View>
      </View>,
    );

    const top = appRootFiber(fiberOf("story-text"));

    expect((top.memoizedProps as { testID?: string }).testID).toBe("app-root");
  });
});
