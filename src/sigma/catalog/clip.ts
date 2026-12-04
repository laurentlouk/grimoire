import type { Manifest, ManifestStory } from '../types.ts'
import type { Platform } from '../types.ts'
import type { CollectedTree } from '../types.ts'
import type { CaptureClip } from './types.ts'

type Window = { width: number; height: number }

/**
 * The window (in points) a story's clip shows. A story with a tree has its
 * own; one without (a skipped story: only its clip exists) takes the window of
 * the first captured story of its platform, the same device's.
 */
export const windowResolver = (
  manifest: Manifest | undefined,
  treeOf: ((story: ManifestStory) => CollectedTree | null) | undefined,
): ((story: ManifestStory) => Window | null) => {
  const windowOf = (story: ManifestStory): Window | null => {
    const tree = story.image !== null ? (treeOf?.(story) ?? null) : null
    return tree ? { width: tree.window.width, height: tree.window.height } : null
  }
  const reference = new Map<Platform, Window | null>()
  const referenceOf = (platform: Platform): Window | null => {
    if (!reference.has(platform)) {
      let found: Window | null = null
      for (const story of manifest?.stories ?? []) {
        if (story.platform !== platform || story.status !== 'captured') continue
        found = windowOf(story)
        if (found) break
      }
      reference.set(platform, found)
    }
    return reference.get(platform) ?? null
  }
  return (story) => windowOf(story) ?? referenceOf(story.platform)
}

/** The clip of a story as the catalog and the site name it; absent when it has none. */
export const captureClipOf = (story: ManifestStory, windowOf: (story: ManifestStory) => Window | null): { clip: CaptureClip } | Record<string, never> => {
  if (!story.clip) return {}
  const window = windowOf(story)
  if (!window) return {}
  return {
    clip: {
      path: `../clips/${story.clip.hash}.mp4`,
      duration: story.clip.duration,
      window,
    },
  }
}
