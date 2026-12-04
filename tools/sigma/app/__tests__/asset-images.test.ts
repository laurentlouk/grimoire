import { AssetImageError, isAssetUri, loadAssetImages } from "../asset-images";

const HOSTS = ["assets.example.com", "static.example.org"];

describe("isAssetUri", () => {
  it.each([
    "https://assets.example.com/levels/lvl-1.png",
    "https://ASSETS.example.com/levels/lvl-1.png",
    "https://assets.example.com/levels/lvl-1.png?v=2",
    "https://assets.example.com",
    "https://static.example.org/coin.png#x",
  ])("allows %s", (uri) => {
    expect(isAssetUri(uri, HOSTS)).toBe(true);
  });

  it.each([
    "http://assets.example.com/levels/lvl-1.png",
    "https://cdn.example.com/photos/a.jpg",
    "https://assets.example.com.evil.example/levels/lvl-1.png",
    "https://assets.example.com@evil.example/levels/lvl-1.png",
    "https://evil.example/https://assets.example.com/levels/lvl-1.png",
    "https://xassets.example.com/levels/lvl-1.png",
    "https://assets.example.com:8443/levels/lvl-1.png",
    "file:///assets.example.com/a.png",
    "",
  ])("does not allow %s", (uri) => {
    expect(isAssetUri(uri, HOSTS)).toBe(false);
  });

  it("allows nothing when the project names no asset host", () => {
    expect(isAssetUri("https://assets.example.com/a.png", [])).toBe(false);
  });

  it("reads a host's dots as dots, not as any character", () => {
    expect(isAssetUri("https://assetsxexample.com/a.png", ["assets.example.com"])).toBe(false);
  });
});

describe("loadAssetImages", () => {
  const ok = async () => undefined;

  it("loads each address once and resolves when all are loaded", async () => {
    const loaded: string[] = [];
    await loadAssetImages(
      ["https://assets.example.com/a.png", "https://assets.example.com/b.png", "https://assets.example.com/a.png"],
      async (uri) => {
        loaded.push(uri);
      },
      1000,
    );
    expect(loaded).toEqual([
      "https://assets.example.com/a.png",
      "https://assets.example.com/b.png",
    ]);
  });

  it("fails naming the address and the reason when an image does not load", async () => {
    const error = await loadAssetImages(
      ["https://assets.example.com/a.png", "https://assets.example.com/gone.png"],
      async (uri) => {
        if (uri.endsWith("gone.png")) throw new Error("HTTP 403");
      },
      1000,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AssetImageError);
    expect((error as AssetImageError).message).toBe(
      "asset image did not load: https://assets.example.com/gone.png (HTTP 403)",
    );
  });

  it("fails an image the loader reports as not fetched", async () => {
    const error = await loadAssetImages(
      ["https://assets.example.com/a.png"],
      async () => false,
      1000,
    ).catch((e: unknown) => e);

    expect(error).toEqual(
      new AssetImageError("https://assets.example.com/a.png", "the image could not be fetched"),
    );
  });

  it("fails when an image takes longer than the limit", async () => {
    const never = () => new Promise<void>(() => undefined);
    const error = await loadAssetImages(
      ["https://assets.example.com/slow.png"],
      never,
      20,
    ).catch((e: unknown) => e);

    expect((error as AssetImageError).message).toBe(
      "asset image did not load: https://assets.example.com/slow.png (not loaded after 20 ms)",
    );
  });

  it("does nothing for a story with no asset image", async () => {
    await expect(loadAssetImages([], ok, 1000)).resolves.toBeUndefined();
  });
});
