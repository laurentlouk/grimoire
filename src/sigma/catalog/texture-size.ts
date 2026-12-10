import { existsSync, readdirSync, readFileSync } from 'node:fs'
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
 * the file that path resolves to, relative or through the tsconfig alias, at its lowest density.
 * Only files inside the app, never a package's. Two loads of one name: the lowest density, then the
 * first by path, as `texturesUnder` picks.
 */
const codeLoadedImagesIn = (appRoot: string): Map<string, { file: string; density: number }> => {
  const root = path.resolve(appRoot)
  const aliases = aliasesOf(root)
  const byName = new Map<string, { file: string; density: number }>()
  for (const source of sourcesUnder(root)) {
    for (const match of readFileSync(source, 'utf8').matchAll(IMAGE_LOAD)) {
      const specifier = match[2] as string
      const alias = aliases.find((entry) => specifier.startsWith(entry.prefix))
      const resolved = specifier.startsWith('.') ? path.resolve(path.dirname(source), specifier) : alias === undefined ? null : path.resolve(alias.target, specifier.slice(alias.prefix.length))
      if (resolved === null) continue
      const relative = path.relative(root, resolved)
      if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep).includes('node_modules')) continue
      const [name, asked] = densityOf(path.basename(resolved))
      const extension = path.extname(name)
      const stem = name.slice(0, name.length - extension.length)
      // Metro picks a density for the device; the lowest that exists is the one the canvas reads.
      const density = [1, 2, 3].filter((at) => at >= asked).find((at) => existsSync(path.join(path.dirname(resolved), at === 1 ? name : `${stem}@${at}x${extension}`)))
      if (density === undefined) continue
      const file = path.join(path.dirname(resolved), density === 1 ? name : `${stem}@${density}x${extension}`)
      const known = byName.get(name)
      if (!known || density < known.density || (density === known.density && file < known.file)) byName.set(name, { file, density })
    }
  }
  return byName
}

/**
 * Where each bundled image is, by its file name as the capture records it: under
 * `<appRoot>/<assetsDir>/` first (`texturesUnder`), else where the app's code loads it from
 * (`codeLoadedImagesIn`). Each folder is read once, when this is called.
 */
export const bundledImagesIn = (appRoot: string, assetsDir: string): ((name: string) => { file: string; density: number } | null) => {
  const underAssets = texturesUnder(path.join(appRoot, assetsDir))
  let loaded: Map<string, { file: string; density: number }> | null = null
  return (name) => underAssets.get(name) ?? (loaded ??= codeLoadedImagesIn(appRoot)).get(name) ?? null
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
