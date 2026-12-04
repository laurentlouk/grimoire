import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cropPixels } from '../catalog/crop.ts'
import { texturePathIn } from '../catalog/texture-size.ts'
import type { Catalog, Crop, Variant } from '../catalog/types.ts'
import type { SigmaBuildConfig } from '../config.ts'
import { flattenTree } from '../inspect.ts'
import { cropRaster, decodePng, encodePng, type Raster } from '../png.ts'
import type { CollectedTree, Manifest, ManifestStory } from '../types.ts'
import { buildStoryIndex } from './story-index.ts'

/** `<` is written as `<`: nothing in the data can end a script tag. */
const safeJson = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c')

/** A script file that registers one story's inspect data under `key`. */
export const storyDataScript = (key: string, data: unknown): string => `window.CANVAS_STORY(${JSON.stringify(key)},${safeJson(data)});\n`

/** What the browser side reads of the build config, as `window.SIGMA_SITE`. */
export type SiteSettings = SigmaBuildConfig['site'] & {
  /** Points per rem, as the Tokens panel says a scale is drawn. */
  rem: number
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The page: the project's title, its settings inline, then the data and the views. */
export const indexHtml = (settings: SiteSettings): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(settings.title)}</title>
<link rel="stylesheet" href="site.css">
</head>
<body>
<div id="app"></div>
<script>window.SIGMA_SITE=${safeJson(settings)};</script>
<script src="data/stories.js"></script>
<script src="data/catalog.js"></script>
<script src="motion.js"></script>
<script src="canvas.js"></script>
<script src="tokens.js"></script>
<script src="design-system.js"></script>
<script src="screens.js"></script>
<script src="assets.js"></script>
<script src="site.js"></script>
</body>
</html>
`

export const readCaptureManifest = (dir: string): Manifest => JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest

/** Reads the element tree of a captured story from the capture folder. */
export const readTreeOf =
  (dir: string) =>
  (story: ManifestStory): CollectedTree | null =>
    story.tree === null ? null : (JSON.parse(readFileSync(path.join(dir, story.tree), 'utf8')) as CollectedTree)

/**
 * Writes the cropped screenshots the catalog names under `<dir>/site/crops/`,
 * so the canvas loads small component images, not full screens. The file
 * names hold the screenshot's hash and the rectangle: one that exists is
 * already right; ones nothing names any more are removed. Returns how many were written and their total size.
 */
export const writeCrops = (
  dir: string,
  catalog: {
    components: { variants: Pick<Variant, 'captures'>[] }[]
  },
): { written: number; existing: number; bytes: number } => {
  /** Per screenshot, the crops wanted of it: file name to rectangle. */
  const wanted = new Map<string, Map<string, Crop>>()
  for (const component of catalog.components)
    for (const variant of component.variants)
      for (const capture of Object.values(variant.captures)) {
        if (!capture.imageHash || !capture.crop || !capture.cropImage) continue
        const forImage = wanted.get(capture.imageHash) ?? new Map<string, Crop>()
        forImage.set(capture.cropImage, capture.crop)
        wanted.set(capture.imageHash, forImage)
      }

  const site = path.join(dir, 'site')
  const result = { written: 0, existing: 0, bytes: 0 }
  for (const [hash, crops] of wanted) {
    let raster: Raster | null = null
    for (const [file, crop] of crops) {
      const target = path.join(site, file)
      if (existsSync(target)) {
        result.existing += 1
        result.bytes += statSync(target).size
        continue
      }
      raster ??= decodePng(readFileSync(path.join(dir, 'images', `${hash}.png`)))
      const png = encodePng(cropRaster(raster, cropPixels(crop)))
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, png)
      result.written += 1
      result.bytes += png.length
    }
  }
  // A crop no variant names any more (the component changed shape) goes.
  const keep = new Set([...wanted.values()].flatMap((crops) => [...crops.keys()].map((file) => path.basename(file))))
  const cropsDir = path.join(site, 'crops')
  if (existsSync(cropsDir)) for (const file of readdirSync(cropsDir)) if (!keep.has(file)) unlinkSync(path.join(cropsDir, file))
  return result
}

/** The browser side, beside the built file: `tools/sigma/site/`. */
const SITE_SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site')

const writeSiteFile = (file: string, content: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

/**
 * Copies what the Tokens panel draws with from the app: the fonts the app
 * embeds (`site/fonts/`) and the textures its paints lay over their colours
 * (`site/textures/`), so a specimen and a swatch draw as on device.
 */
const copyTokenAssets = (site: string, catalog: Catalog, appRoot: string, assetsDir: string) => {
  for (const font of catalog.tokens.fonts) {
    const from = path.join(appRoot, font.file)
    if (!existsSync(from)) continue
    mkdirSync(path.join(site, 'fonts'), { recursive: true })
    copyFileSync(from, path.join(site, 'fonts', path.basename(font.file)))
  }
  const textures = new Set(catalog.tokens.paints.flatMap((paint) => paint.layers.flatMap((layer) => (layer.kind === 'texture' ? [layer.file] : []))))
  for (const file of textures) {
    const from = texturePathIn(appRoot, assetsDir, file)
    if (!from) continue
    mkdirSync(path.join(site, 'textures'), { recursive: true })
    copyFileSync(from, path.join(site, 'textures', file))
  }
}

/**
 * Turns a capture folder (manifest, trees, images) into `<dir>/site/`: plain
 * static files that open from disk. The story index is one script; each
 * story's inspect data is its own script, loaded when the story is opened.
 * The catalog goes out twice: `data/catalog.json` for agents, and
 * `data/catalog.js`, the same data as a script, for the Screens and Design
 * system views (a page opened from disk cannot fetch JSON).
 */
export const writeSite = (
  dir: string,
  catalog: Catalog,
  options: {
    settings: SiteSettings
    /** The app root and its bundled images' folder: the fonts and textures the Tokens panel draws with are copied from there. */
    app?: { root: string; assetsDir: string }
  },
): void => {
  const manifest = readCaptureManifest(dir)
  const site = path.join(dir, 'site')

  writeSiteFile(path.join(site, 'index.html'), indexHtml(options.settings))
  if (options.app) copyTokenAssets(site, catalog, options.app.root, options.app.assetsDir)
  for (const asset of ['site.css', 'site.js', 'motion.js', 'canvas.js', 'tokens.js', 'design-system.js', 'screens.js', 'assets.js']) {
    mkdirSync(site, { recursive: true })
    copyFileSync(path.join(SITE_SOURCE, asset), path.join(site, asset))
  }
  writeSiteFile(path.join(site, 'data', 'stories.js'), `window.CANVAS_STORIES=${safeJson(buildStoryIndex(manifest))};\n`)

  writeSiteFile(path.join(site, 'data', 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`)
  writeSiteFile(path.join(site, 'data', 'catalog.js'), `window.CANVAS_CATALOG=${safeJson(catalog)};\n`)

  for (const story of manifest.stories) {
    if (story.status !== 'captured' || !story.image || !story.tree) continue
    const tree = JSON.parse(readFileSync(path.join(dir, story.tree), 'utf8')) as CollectedTree
    writeSiteFile(
      path.join(site, 'data', 'story', story.platform, `${story.id}.js`),
      storyDataScript(`${story.platform}/${story.id}`, {
        id: story.id,
        title: story.title,
        name: story.name,
        platform: story.platform,
        device: manifest.platforms[story.platform]?.device ?? '',
        image: {
          url: `../images/${story.image.hash}.png`,
          width: story.image.width,
          height: story.image.height,
        },
        window: tree.window,
        nodes: flattenTree(tree),
      }),
    )
  }
}
