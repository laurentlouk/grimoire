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
 * A bundled image's size in points, by its file name as the app's `require`
 * resolves it (`noise.png` also finds `noise@3x.png`), read from the PNG
 * header under `<appRoot>/<assetsDir>/`. An image it cannot find measures 0 × 0.
 */
export const textureSizeIn = (appRoot: string, assetsDir: string): ((file: string) => { width: number; height: number }) => {
  const byName = new Map<string, { file: string; density: number }>()
  for (const file of filesUnder(path.join(appRoot, assetsDir))) {
    if (!/\.png$/i.test(file)) continue
    const [name, density] = densityOf(path.basename(file))
    const known = byName.get(name)
    if (!known || density < known.density) byName.set(name, { file, density })
  }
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

/** Where a bundled image lives under `<appRoot>/<assetsDir>/`, by its file name; null when it is not there. */
export const texturePathIn = (appRoot: string, assetsDir: string, name: string): string | null => {
  for (const file of filesUnder(path.join(appRoot, assetsDir))) if (densityOf(path.basename(file))[0] === name) return file
  return null
}
