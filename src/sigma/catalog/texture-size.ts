import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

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

/** A bundled image's file, at the density the canvas reads it at. */
type Found = { file: string; density: number }

/** A bundled image as the lookup gives it: `among`, from the app root, when other files of its name could be the one. */
export type BundledImage = Found & { among?: string[] }

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Each bundled image under `dir` by the name the app's `require` resolves (`noise.png` also finds
 * `noise@3x.png`): every file of that name at the lowest density there is, by path. The same files
 * whatever order the folder lists them in.
 */
const texturesUnder = (dir: string): Map<string, Found[]> => {
  const byName = new Map<string, Found[]>()
  for (const file of filesUnder(dir).sort(byPath)) {
    const [name, density] = densityOf(path.basename(file))
    const known = byName.get(name)
    if (!known || density < (known[0] as Found).density) byName.set(name, [{ file, density }])
    else if (density === (known[0] as Found).density) known.push({ file, density })
  }
  return byName
}

/** A path as the disk resolves it, links followed; the path itself when it does not exist. */
const diskPathOf = (file: string): string => {
  try {
    return realpathSync(file)
  } catch {
    return path.resolve(file)
  }
}

/** Whether `file` is inside the app at `root` (both as the disk resolves them), and not in a package. */
const insideApp = (root: string, file: string): boolean => {
  const relative = path.relative(root, diskPathOf(file))
  return !(relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep).includes('node_modules'))
}

/** The folders the search for the app's code never enters: packages, native projects, builds. */
const NOT_THE_APPS = new Set(['node_modules', '.git', 'ios', 'android', '.expo', 'dist', 'build', 'web-build', '.next', 'coverage'])

/** The app's source files, by path, sorted: what may load an image. */
const sourcesUnder = (dir: string): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir, { withFileTypes: true })
        .flatMap((entry) => (entry.isDirectory() ? (NOT_THE_APPS.has(entry.name) ? [] : sourcesUnder(path.join(dir, entry.name))) : /\.[cm]?[jt]sx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

/** `require("…png")`, `import x from "…png"`, `import "…png"`: the image a line of code loads by a literal path. */
const IMAGE_LOAD = /(?:\brequire\(\s*|\bfrom\s+|\bimport\s+)(['"])([^'"\n]+\.(?:png|jpe?g|webp|gif))\1/gi

/** The app's tsconfig `paths` with one `*` each (`@/*` → `./*`), from its folder or `baseUrl`; none when it does not read. */
const aliasesOf = (appRoot: string): { prefix: string; target: string }[] => {
  const file = path.join(appRoot, 'tsconfig.json')
  if (!existsSync(file)) return []
  // A tsconfig is JSON with comments and trailing commas: both are taken out first, strings kept whole.
  const text = readFileSync(file, 'utf8')
    .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_match, string: string | undefined) => string ?? '')
    .replace(/,(\s*[}\]])/g, '$1')
  try {
    const options = (JSON.parse(text) as { compilerOptions?: { baseUrl?: unknown; paths?: unknown } }).compilerOptions ?? {}
    const base = path.join(appRoot, typeof options.baseUrl === 'string' ? options.baseUrl : '.')
    const paths = typeof options.paths === 'object' && options.paths !== null ? (options.paths as Record<string, unknown>) : {}
    return Object.entries(paths).flatMap(([pattern, targets]) => {
      const target = Array.isArray(targets) && typeof targets[0] === 'string' ? targets[0] : null
      return target !== null && pattern.endsWith('*') && target.endsWith('*') ? [{ prefix: pattern.slice(0, -1), target: path.join(base, target.slice(0, -1)) }] : []
    })
  } catch {
    return []
  }
}

/**
 * Each image the app's code loads by a literal path, by the name the capture records (`star.png`):
 * every file such a path resolves to, relative or through the tsconfig alias, at its lowest
 * density, by density then path. Only files inside the app as the disk resolves it, never a
 * package's. A source file that cannot be read is skipped.
 */
const scanCodeLoadedImages = (appRoot: string): Map<string, Found[]> => {
  const root = path.resolve(appRoot)
  const real = diskPathOf(root)
  const aliases = aliasesOf(root)
  const byName = new Map<string, Found[]>()
  for (const source of sourcesUnder(root)) {
    let code: string
    try {
      code = readFileSync(source, 'utf8')
    } catch {
      continue
    }
    for (const match of code.matchAll(IMAGE_LOAD)) {
      const specifier = match[2] as string
      const alias = aliases.find((entry) => specifier.startsWith(entry.prefix))
      const resolved = specifier.startsWith('.') ? path.resolve(path.dirname(source), specifier) : alias === undefined ? null : path.resolve(alias.target, specifier.slice(alias.prefix.length))
      if (resolved === null) continue
      const [name, asked] = densityOf(path.basename(resolved))
      const extension = path.extname(name)
      const stem = name.slice(0, name.length - extension.length)
      // Metro picks a density for the device; the lowest that exists is the one the canvas reads.
      const density = [1, 2, 3].filter((at) => at >= asked).find((at) => existsSync(path.join(path.dirname(resolved), at === 1 ? name : `${stem}@${at}x${extension}`)))
      if (density === undefined) continue
      const file = path.join(path.dirname(resolved), density === 1 ? name : `${stem}@${density}x${extension}`)
      if (!insideApp(real, file)) continue
      const known = byName.get(name) ?? []
      if (!known.some((entry) => diskPathOf(entry.file) === diskPathOf(file))) byName.set(name, [...known, { file, density }].sort((a, b) => a.density - b.density || byPath(a.file, b.file)))
    }
  }
  return byName
}

/** What the scan of an app's code read: each source file and the tsconfig, with its size and time of change. Listing it reads no file. */
const scanSignatureOf = (root: string): string =>
  [...sourcesUnder(root), path.join(root, 'tsconfig.json')]
    .map((file) => {
      try {
        const stat = statSync(file)
        return `${file}\0${stat.size}\0${stat.mtimeMs}`
      } catch {
        return `${file}\0-`
      }
    })
    .join('\n')

/**
 * The scan of each app's code, kept with what it read: every caller in one run reads it once, and a
 * long-lived host scans again once a source file is added, removed or changed.
 */
const codeLoadedScans = new Map<string, { signature: string; images: Map<string, Found[]> }>()

/** Drops every kept scan: the next lookup reads the code again. */
export const resetCodeLoadedImages = (): void => codeLoadedScans.clear()

const codeLoadedImagesIn = (appRoot: string): Map<string, Found[]> => {
  const key = path.resolve(appRoot)
  const signature = scanSignatureOf(key)
  const known = codeLoadedScans.get(key)
  if (known !== undefined && known.signature === signature) return known.images
  const images = scanCodeLoadedImages(key)
  codeLoadedScans.set(key, { signature, images })
  return images
}

/** One of `files`, the first, with the others named from the app root when there are any. */
const pickedOf = (root: string, files: readonly Found[]): BundledImage => {
  const [first] = files as [Found, ...Found[]]
  return files.length === 1 ? first : { ...first, among: files.map((entry) => path.relative(root, entry.file).split(path.sep).join('/')) }
}

/**
 * Where each bundled image is, by its file name as the capture records it: under
 * `<appRoot>/<assetsDir>/` first (`texturesUnder`), else where the app's code loads it from
 * (`codeLoadedImagesIn`). A name with several files is the one the code loads by its exact path
 * when only one of them is; else the first, with the others in `among`. Only files inside the app,
 * as the disk resolves it. The assets folder is read once, when this is called; the code once a run, and again when it changed.
 */
export const bundledImagesIn = (appRoot: string, assetsDir: string): ((name: string) => BundledImage | null) => {
  const root = path.resolve(appRoot)
  const real = diskPathOf(root)
  const underAssets = texturesUnder(path.join(root, assetsDir))
  // The code's scan, checked against the disk once for this lookup, when a name first needs it.
  let loadedHere: Map<string, Found[]> | null = null
  const loadedImages = (): Map<string, Found[]> => (loadedHere ??= codeLoadedImagesIn(root))
  return (name) => {
    const held = (underAssets.get(name) ?? []).filter((entry) => insideApp(real, entry.file))
    if (held.length === 1) return held[0] as Found
    const loaded = loadedImages().get(name) ?? []
    if (held.length === 0) return loaded.length === 0 ? null : pickedOf(root, loaded)
    const loadedFiles = new Set(loaded.map((entry) => diskPathOf(entry.file)))
    const exact = held.filter((entry) => loadedFiles.has(diskPathOf(entry.file)))
    return exact.length === 1 ? (exact[0] as Found) : pickedOf(root, exact.length > 1 ? exact : held)
  }
}

/**
 * A bundled image's size in points, by its file name as the app's `require`
 * resolves it, read from the PNG header of its file (`bundledImagesIn`). An
 * image it cannot find, or not a PNG, measures 0 × 0.
 */
export const textureSizeIn = (appRoot: string, assetsDir: string): ((file: string) => { width: number; height: number }) => {
  const imageOf = bundledImagesIn(appRoot, assetsDir)
  return (name) => {
    const found = /\.png$/i.test(name) ? imageOf(name) : null
    if (!found) return { width: 0, height: 0 }
    const header = readFileSync(found.file).subarray(16, 24)
    return {
      width: header.readUInt32BE(0) / found.density,
      height: header.readUInt32BE(4) / found.density,
    }
  }
}

/** Where a bundled image lives, by its file name (`bundledImagesIn`); null when the app does not hold it. */
export const texturePathIn = (appRoot: string, assetsDir: string, name: string): string | null => bundledImagesIn(appRoot, assetsDir)(name)?.file ?? null
