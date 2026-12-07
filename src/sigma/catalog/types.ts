import type { TokenInventory } from './token-inventory.ts'
/**
 * The design-system catalog: one machine-readable entry per component of the
 * app, written as `site/data/catalog.json` by `sigma build`. Agents read it
 * before building UI, to compose from what exists.
 */
import type { Platform } from '../types.ts'

/** One of the library's level folders (the project's config names them), or `other`: a file directly in the library's folder. */
export type CatalogLevel = string

export type PropEntry = {
  name: string
  /** The type as the compiler prints it, e.g. `"time" | "XP"`. */
  type: string
  optional: boolean
  /** Source text of the default in the component's parameter, or null. */
  default: string | null
  /** JSDoc of the prop, or null. */
  description: string | null
}

export type CaptureStatus = 'captured' | 'failed' | 'quarantined'

/** The part of a screenshot that shows the component, in points of the window. */
export type Crop = {
  x: number
  y: number
  width: number
  height: number
  /** Pixels per point: the cropped image is `width * scale` pixels wide. */
  scale: number
}

/**
 * The clip of an animated story (`designCanvas.motion`): the whole screen
 * moving, H.264 at half the device pixels. Drawn at `window` points, it lines
 * up with the screenshot, so a crop (in points) applies to it as to the still.
 */
export type CaptureClip = {
  /** Relative to `site/`: `../clips/<hash>.mp4`. */
  path: string
  /** Seconds the clip runs. */
  duration: number
  /** The window the clip shows, in points. */
  window: { width: number; height: number }
}

export type VariantCapture = {
  status: CaptureStatus
  /** Content hash of the screenshot (`images/<hash>.png`); null unless captured. */
  imageHash: string | null
  /** What shows the component; null unless captured with a tree. */
  crop: Crop | null
  /** The cropped image, relative to `site/` (`crops/<hash>-<pixels>.png`); null with `crop`. */
  cropImage: string | null
  /**
   * The story's clip, when it has one. A skipped story (a loop with no still)
   * has `status: "quarantined"`, no crop, and its clip: the clip is the story.
   */
  clip?: CaptureClip
}

/** One story of a component. */
export type Variant = {
  /** Storybook story id, the key of the board's story view. */
  storyId: string
  /** Display name: the story's `name`, or its export name spelled out. */
  name: string
  exportName: string
  /** Repo-relative path of the stories file. */
  storyFile: string
  /** Source text of each arg (the meta's, then the story's). */
  args: Record<string, string>
  /** A capture per platform; a platform missing from the manifest is absent. */
  captures: Partial<Record<Platform, VariantCapture>>
  /**
   * On the web, where a variant is extracted from pages rather than written as a story: every
   * state it is drawn in (the first is `storyId`), and how many times there. Absent from a story.
   */
  seenIn?: { storyId: string; count: number }[]
}

/** A file that imports a component, and the catalog components that file declares. */
export type UsageRef = {
  file: string
  /** Ids of the catalog components declared in `file`; empty for a screen, hook, … */
  componentIds: string[]
}

/** What a component's source says about its look: the join key for the token inventory . */
export type TokenUsage = {
  /** NativeWind class names, sorted and unique. */
  classes: string[]
  /** Style properties with a literal value (`StyleSheet.create`, `style={{…}}`), sorted and unique. */
  styles: { property: string; value: string }[]
  /** Colour literals (`#fff`, `rgba(…)`) anywhere in the file, sorted and unique. */
  colors: string[]
}

export type ComponentEntry = {
  /** `<file>#<exportName>`. */
  id: string
  /** The name to use in JSX: the barrel's export name, else the file's. */
  name: string
  level: CatalogLevel
  /** Directory under the level, e.g. `icon` for `components/atoms/icon/add.tsx`. */
  group: string
  /** Repo-relative path of the file that declares it. */
  file: string
  /** The name the file exports it under; `default` for a default export. */
  exportName: string
  /** How to import it: the directory's barrel (`index.ts`) when it exports it, else the file. */
  import: { from: string; named: string | null }
  /** JSDoc of the component, or null. */
  description: string | null
  /** Props declared in the project; see `inheritsExternalProps` for the rest. */
  props: PropEntry[]
  /** True when the props type also extends a library type (`ViewProps`, …) whose props are left out. */
  inheritsExternalProps: boolean
  variants: Variant[]
  hasStory: boolean
  /** Ids of the components its file imports from `components/`. */
  composes: string[]
  /** Files that import its file's components, stories and tests excluded. */
  usedBy: UsageRef[]
  /** File-level: a file holding several components shares one set. */
  tokens: TokenUsage
}

export type UnmatchedStory = {
  storyId: string
  title: string
  storyFile: string
  reason: string
}

/** How a route is shown by its `_layout`, when that is a modal or a sheet. */
export type ScreenPresentation = 'modal' | 'transparentModal' | 'containedModal' | 'containedTransparentModal' | 'fullScreenModal' | 'formSheet' | 'pageSheet'

/** A screen story's capture on one platform: the whole window, uncropped. */
export type ScreenCapture = {
  status: CaptureStatus
  /** Content hash of the screenshot (`images/<hash>.png`); null unless captured. */
  imageHash: string | null
  /** The window in points, from the element tree; null unless captured with a tree. */
  window: { width: number; height: number } | null
  /** The story's clip, when it has one. */
  clip?: CaptureClip
}

export type ScreenVariant = {
  storyId: string
  name: string
  exportName: string
  /** Repo-relative path of the stories file. */
  storyFile: string
  /**
   * How the story was tied to the route: `imports-route` (its file imports the
   * route's module) or `shares-components` (the route reaches the most of the
   * components its file imports); `route`: the state is the route itself (a web page, or a React
   * Native route captured without Storybook).
   */
  mappedBy: 'imports-route' | 'shares-components' | 'route'
  captures: Partial<Record<Platform, ScreenCapture>>
}

/** A modal or sheet component a screen reaches through its imports. */
export type ScreenModal = {
  componentId: string
  name: string
  file: string
  /** Story ids of the component's variants (see `components[].variants`). */
  storyIds: string[]
}

/** One expo-router route of `app/`. */
export type ScreenEntry = {
  /** The route file: `app/(app)/guild.tsx`. */
  id: string
  /** The URL path: groups left out, `index` left out (`/guild`, `/chat/[id]`). */
  route: string
  file: string
  /** The groups the route sits in below the root group, e.g. `["tabs"]`: no path segment, but they tell routes of one path apart. */
  groups: string[]
  /** The folder or group the route lives in; `standalone` when it has none of its own. */
  area: string
  /** Set when the route's `_layout` presents it as a modal or sheet. */
  presentation: ScreenPresentation | null
  variants: ScreenVariant[]
  /** The modals and sheets among `components`, minus those another one of them is made of. */
  modals: ScreenModal[]
  /** Ids of the components the route file imports. */
  imports: string[]
  /** Ids of every component reached from the route file, through imports and composition. */
  components: string[]
  hasStory: boolean
}

export type ScreenCatalog = {
  summary: {
    screens: number
    withStory: number
    withoutStory: number
    /** Routes presented as a modal or sheet by their layout. */
    modalRoutes: number
    variants: number
    unmatchedStories: number
  }
  screens: ScreenEntry[]
  /** Screen stories (titled `Screens/…`, or importing a route) tied to no route, with why. */
  unmatchedStories: UnmatchedStory[]
}

/** Where the keys an asset builder is fed come from. */
export type AssetKeySource =
  /** The code enumerates them (a union type, a constant table). */
  | 'code'
  /** The backend's enum catalog at runtime: any key the bucket holds can be built. */
  | 'backend-catalog'

/** Code that builds asset CDN addresses. */
export type AssetBuilder = {
  id: string
  symbol: string
  file: string
  line: number
  keys: AssetKeySource
  /** Non-test, non-story files that import the builder (screens, hooks, components): where the addresses are asked for. */
  calledFrom: string[]
  /** Components in the builder's file or in a file that imports it, and what uses them. */
  componentIds: string[]
}

export type AssetStatus =
  /** Some builder can build its address. */
  | 'referenced'
  /** In the bucket, and no code builds its address. */
  | 'unused'
  /** The code can build its address, and the bucket has no such file. */
  | 'missing'

export type AssetEntry = {
  /** The object key: `levels/lvl-1.png`. */
  key: string
  url: string
  folder: string
  /** The file name without extension or `-small`: `lvl-1`. */
  name: string
  variant: 'full' | 'small'
  /** Key of the other size of the same art, when it is in the bucket or built by the code. */
  pair: string | null
  inBucket: boolean
  /** What the bucket says about the file; null when it is not in the bucket. */
  object: {
    size: number
    lastModified: string
    etag: string
    width: number | null
    height: number | null
  } | null
  status: AssetStatus
  /** Ids of the builders that can build its address. */
  builtBy: string[]
  /** Ids of the components that are in a builder's file or import it. */
  componentIds: string[]
  /** Stories whose capture loaded it. */
  storyIds: string[]
}

/** The asset CDN: what its bucket holds, joined with the code that builds the addresses. */
export type AssetCatalog = {
  bucket: { name: string; region: string; host: string; listedAt: string }
  summary: {
    total: number
    inBucket: number
    referenced: number
    unused: number
    missing: number
    byFolder: Record<string, { total: number; unused: number; missing: number }>
  }
  builders: AssetBuilder[]
  assets: AssetEntry[]
}

export type Catalog = {
  version: 1
  /** The capture the variants' images come from; null when built without one. */
  capture: { commit: string; treeHash: string; dirty: boolean } | null
  summary: {
    components: number
    withStory: number
    withoutStory: number
    stories: number
    unmatchedStories: number
    byLevel: Record<string, { components: number; withStory: number }>
  }
  components: ComponentEntry[]
  unmatchedStories: UnmatchedStory[]
  /** Every route of `app/`, with the stories that render it. */
  screens: ScreenCatalog
  /** The asset CDN's files and who builds their addresses; null when the build config names no asset snapshot. */
  assets: AssetCatalog | null
  /**
   * Every font, text style, colour, paint, radius, spacing and border width
   * the captures draw (and the colours only the source writes), named after
   * the token the code declares for it, with what diverges per component.
   */
  tokens: TokenInventory
}

/** One object of the asset bucket, as the project's snapshot lists it. */
export type AssetObject = {
  /** `levels/lvl-1.png` */
  key: string
  /** The key's directory. */
  folder: string
  /** Bytes. */
  size: number
  /** ISO 8601. */
  lastModified: string
  etag: string
  /** Pixels; null when the file's header could not be read as a PNG. */
  width: number | null
  height: number | null
}

/** A read-only listing of the asset bucket, committed by the project: a build needs no access to the bucket. */
export type AssetSnapshot = {
  version: 1
  bucket: string
  region: string
  /** The CDN host that serves the bucket. */
  host: string
  /** ISO 8601 time of the listing. */
  listedAt: string
  objects: AssetObject[]
}
