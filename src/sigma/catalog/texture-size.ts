import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

/** Whether `relative` climbs out of the folder it is relative to. */
const climbsOut = (relative: string): boolean => relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)

/**
 * Whether `file` (absolute, or from `root`) is inside `root`: by its path (no `..` out of it), and,
 * when it exists, where its links lead (a link to a file outside is outside). What the canvas copies
 * or hashes from an app is only ever the app's own.
 */
export const insideApp = (root: string, file: string): boolean => {
  const at = path.resolve(root, file)
  if (climbsOut(path.relative(path.resolve(root), at))) return false
  if (!existsSync(at)) return true
  return !climbsOut(path.relative(realpathSync(root), realpathSync(at)))
}

/** Every file under `dir`, by path. */
const filesUnder = (dir: string): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
      )

/** `noise@3x.png` → `["noise.png", 3]`. */
const densityOf = (file: string): [string, number] => {
  const match = /^(.*)@([23])x(\.[a-z]+)$/i.exec(file)
  return match ? [`${match[1]}${match[3]}`, Number(match[2])] : [file, 1]
}

/**
 * Each bundled image under `dir` by the name the app's `require` resolves (`noise.png` also finds
 * `noise@3x.png`): its lowest-density file, the first by path when two have that density. The
 * same file whatever order the folder lists them in, for its size and its bytes alike.
 */
const texturesUnder = (dir: string): Map<string, { file: string; density: number }> => {
  const byName = new Map<string, { file: string; density: number }>()
  for (const file of filesUnder(dir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [name, density] = densityOf(path.basename(file))
    const known = byName.get(name)
    if (!known || density < known.density) byName.set(name, { file, density })
  }
  return byName
}

/**
 * A bundled image's size in points, by its file name as the app's `require`
 * resolves it, read from the PNG header of its file (`texturesUnder`) under
 * `<appRoot>/<assetsDir>/`. An image it cannot find measures 0 × 0.
 */
export const textureSizeIn = (appRoot: string, assetsDir: string): ((file: string) => { width: number; height: number }) => {
  const byName = new Map([...texturesUnder(path.join(appRoot, assetsDir))].filter(([name]) => /\.png$/i.test(name)))
  return (name) => {
    const found = byName.get(name)
    if (!found) return { width: 0, height: 0 }
    const header = readFileSync(found.file).subarray(16, 24)
    return {
      width: header.readUInt32BE(0) / found.density,
      height: header.readUInt32BE(4) / found.density,
    }
  }
}

/** Where a bundled image lives under `<appRoot>/<assetsDir>/`, by its file name (`texturesUnder`'s file); null when it is not there. */
export const texturePathIn = (appRoot: string, assetsDir: string, name: string): string | null => texturesUnder(path.join(appRoot, assetsDir)).get(name)?.file ?? null

/**
 * Folders a bundled image or a font is never looked for in: dependencies, native projects, builds,
 * and the dot folders of tools (`.git`, `.expo`, caches). The app's own dot folders (`.storybook`) are.
 */
export const NOT_THE_APPS: ReadonlySet<string> =new Set(['node_modules', 'ios', 'android', 'build', 'dist', 'Pods', '.git', '.expo', '.cache', '.next', '.turbo'])

/** Every file under `dir` but in the folders `NOT_THE_APPS` names, by path. A dot folder the app keeps (`.storybook`) is looked in. */
const appFilesUnder = (dir: string): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? (NOT_THE_APPS.has(entry.name) ? [] : appFilesUnder(path.join(dir, entry.name))) : [path.join(dir, entry.name)],
      )

/** Each image of `files` by the name the app's `require` resolves, its lowest density first, then by path. */
const byRequiredName = (files: readonly string[]): Map<string, { file: string; density: number }> => {
  const byName = new Map<string, { file: string; density: number }>()
  for (const file of [...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [name, density] = densityOf(path.basename(file))
    const known = byName.get(name)
    if (!known || density < known.density) byName.set(name, { file, density })
  }
  return byName
}

/** A bundled image as found in the app: its file and its size in points (0 × 0 when it is not a PNG). */
export type FoundImage = { file: string; width: number; height: number }

/**
 * Finds a bundled image wherever the app's bundler resolves it: first in the folder its address
 * named (`dir`, relative to the app root), then under the assets folder, then anywhere in the app
 * but its dependencies, native projects and builds. A name with a density suffix (`bg@3x.png`) is
 * looked for as the app requires it (`bg.png`). Not found: why, with the folders looked in.
 */
export const bundledImageFinder = (appRoot: string, assetsDir: string): ((asset: { file: string; dir?: string }) => FoundImage | string) => {
  let assets: Map<string, { file: string; density: number }> | null = null
  let anywhere: Map<string, { file: string; density: number }> | null = null
  const sized = (found: { file: string; density: number }): FoundImage => {
    const header = /\.png$/i.test(found.file) ? readFileSync(found.file).subarray(16, 24) : Buffer.alloc(0)
    if (header.length < 8) return { file: found.file, width: 0, height: 0 }
    return { file: found.file, width: header.readUInt32BE(0) / found.density, height: header.readUInt32BE(4) / found.density }
  }
  const own = (files: readonly string[]): string[] => files.filter((file) => insideApp(appRoot, file))
  return (asset) => {
    const [name] = densityOf(asset.file)
    const looked: string[] = []
    // A folder out of the app (`../..`) is never looked in: its address names it, the app does not hold it.
    if (asset.dir !== undefined && asset.dir !== '' && insideApp(appRoot, asset.dir)) {
      const dir = path.resolve(appRoot, asset.dir)
      looked.push(path.relative(appRoot, dir) || '.')
      const direct = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() || entry.isSymbolicLink()).map((entry) => path.join(dir, entry.name)) : []
      const inDir = byRequiredName(own(direct)).get(name)
      if (inDir) return sized(inDir)
    }
    assets ??= byRequiredName(own(filesUnder(path.join(appRoot, assetsDir))))
    looked.push(assetsDir)
    const inAssets = assets.get(name)
    if (inAssets) return sized(inAssets)
    anywhere ??= byRequiredName(own(appFilesUnder(appRoot)))
    const inApp = anywhere.get(name)
    if (inApp) return sized(inApp)
    return `not found in the app: looked in ${looked.join(', ')} and the app's other folders (not node_modules, ios, android, build, dist, .git)`
  }
}
