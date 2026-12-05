/** The levels the app draws art for. */
export type LevelType = 1 | 2 | "mystery";

const ORIGIN = "https://asset.example.com";

/** The address of a level's art. */
export function levelArtUrl(level: LevelType, locked: boolean): string {
  const name = level === "mystery" ? "mystery" : `lvl-${level}`;
  return `${ORIGIN}/${locked ? "levels-lock" : "levels"}/${name}.png`;
}
