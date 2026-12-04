/**
 * The remote hosts a capture may reach: the project's own design-asset hosts
 * (`assetHosts` in the `sigma` config, sent over the control protocol). Only
 * image loads from them are allowed, and the capture waits for each; every
 * other remote call or image still fails the story.
 */

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An https address on exactly one of `hosts`: no port, no user info, no
 * look-alike host. Case-insensitive, as host names are.
 */
export const isAssetUri = (uri: string, hosts: readonly string[]): boolean =>
  hosts.some((host) =>
    new RegExp(`^https://${escape(host)}(?=[/?#]|$)`, "i").test(uri),
  );

const FAILURE_PREFIX = "asset image did not load: ";

/**
 * An image of an asset host did not load (the host answered with an error,
 * or too slowly). Its message is what the runner reads back from the channel.
 */
export class AssetImageError extends Error {
  constructor(
    readonly uri: string,
    readonly reason: string,
  ) {
    super(`${FAILURE_PREFIX}${uri} (${reason})`);
    this.name = "AssetImageError";
  }
}

/**
 * Resolves once every image is loaded (once each); rejects with an
 * `AssetImageError` for the first that fails or is not loaded within
 * `timeoutMs`, so a capture never shows an image still on its way.
 */
export const loadAssetImages = async (
  uris: readonly string[],
  load: (uri: string) => Promise<unknown>,
  timeoutMs: number,
): Promise<void> => {
  const loadOne = (uri: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new AssetImageError(uri, `not loaded after ${timeoutMs} ms`)),
        timeoutMs,
      );
      load(uri).then(
        (loaded) => {
          clearTimeout(timer);
          if (loaded === false) reject(new AssetImageError(uri, "the image could not be fetched"));
          else resolve();
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(
            new AssetImageError(uri, error instanceof Error ? error.message : String(error)),
          );
        },
      );
    });
  await Promise.all([...new Set(uris)].map(loadOne));
};
