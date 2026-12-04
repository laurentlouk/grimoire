import { PLATFORMS, type FailureClass, type Manifest, type ManifestStory, type Platform, type PlatformSummary } from '../types.ts'

/** A story's clip, as the site plays it: relative to `site/`. */
export type TileClip = {
  url: string
  duration: number
  width: number
  height: number
}

export type StoryTile =
  | {
      status: 'captured'
      /** Relative to `site/`. */
      image: { url: string; width: number; height: number }
      /** The script that registers this story's inspect data, relative to `site/`. */
      data: string
      /** Why the story draws nothing, when it declared it would. */
      rendersNothing?: string
      clip?: TileClip
    }
  | { status: 'failed'; failure: { class: FailureClass; reason: string } }
  | {
      status: 'quarantined'
      quarantine: { reason: string; date: string; owner: string }
      /** A skipped story still has its clip: the clip is the story. */
      clip?: TileClip
    }

export type StoryEntry = {
  id: string
  name: string
  title: string
  tiles: Partial<Record<Platform, StoryTile>>
}

/** What the story view needs to open a story: which platforms captured it, and where its data is. */
export type StoryIndex = {
  platforms: ({ platform: Platform } & PlatformSummary)[]
  stories: Record<string, StoryEntry>
}

/** The clip, when the story has one (a manifest from before clips has no field). */
const clipOf = (story: ManifestStory): { clip?: TileClip } =>
  story.clip
    ? {
        clip: {
          url: `../clips/${story.clip.hash}.mp4`,
          duration: story.clip.duration,
          width: story.clip.width,
          height: story.clip.height,
        },
      }
    : {}

const tileOf = (story: ManifestStory): StoryTile => {
  if (story.status === 'captured' && story.image) {
    return {
      status: 'captured',
      image: {
        url: `../images/${story.image.hash}.png`,
        width: story.image.width,
        height: story.image.height,
      },
      data: `data/story/${story.platform}/${story.id}.js`,
      ...(story.rendersNothing ? { rendersNothing: story.rendersNothing.reason } : {}),
      ...clipOf(story),
    }
  }
  if (story.status === 'quarantined' && story.quarantine) {
    return {
      status: 'quarantined',
      quarantine: story.quarantine,
      ...clipOf(story),
    }
  }
  return {
    status: 'failed',
    failure: story.failure ?? { class: 'empty', reason: 'no reason recorded' },
  }
}

/** Every captured story by id, a tile per platform. */
export const buildStoryIndex = (manifest: Manifest): StoryIndex => {
  const stories: Record<string, StoryEntry> = {}
  for (const story of manifest.stories) {
    const entry = (stories[story.id] ??= {
      id: story.id,
      name: story.name,
      title: story.title,
      tiles: {},
    })
    entry.tiles[story.platform] = tileOf(story)
  }
  return {
    platforms: PLATFORMS.flatMap((platform) => {
      const summary = manifest.platforms[platform]
      return summary ? [{ platform, ...summary }] : []
    }),
    stories,
  }
}
