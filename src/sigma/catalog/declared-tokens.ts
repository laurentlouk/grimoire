import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type TS from 'typescript'
import type { TokenFiles } from '../config.ts'
import { ts } from '../ts-api.ts'
import { NOT_THE_APPS, insideApp } from './texture-size.ts'

/**
 * The tokens the code declares on purpose: the text component's variants, the
 * fonts the app embeds, the colours the Tailwind config adds and the colour
 * constants of the constants folder, each from the file the build config
 * names. Read statically, with the TypeScript compiler API. The token inventory names what the captures measure after
 * these; whatever matches none is shown as off-token.
 */

export type TextStyleValue = {
  fontFamily: string | null
  fontSize: number
  fontWeight: string | null
  lineHeight: number | null
  letterSpacing: number | null
}

export type DeclaredTextStyle = {
  name: string
  file: string
  style: TextStyleValue
}

export type DeclaredFontFace = {
  /** Repo-relative path of the font file. */
  file: string
  /** The family the file belongs to, from its name (`Montserrat-Bold.ttf`). */
  family: string
  weight: number
  italic: boolean
  /** The names `useFonts` also registers it under (`MontSerratBold`). */
  registeredAs: string[]
}

export type DeclaredColor = { name: string; value: string; file: string }

/** A gradient's colours in order, declared as a stop list. */
export type DeclaredRamp = { name: string; file: string; stops: string[] }

export type DeclaredTokens = {
  textStyles: DeclaredTextStyle[]
  fonts: DeclaredFontFace[]
  tailwindColors: DeclaredColor[]
  constantColors: DeclaredColor[]
  ramps: DeclaredRamp[]
}

const DECLARED_COLOR = /^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla)\(.*\))$/i

/** `x as const`, `x satisfies T`, `(x)`: the expression underneath. */
const tokenUnwrap = (node: TS.Expression): TS.Expression => {
  let current = node
  while (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current) || ts.isTypeAssertionExpression(current))
    current = current.expression
  return current
}

const nameOf = (name: TS.PropertyName): string | null => (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? name.text : null)

const tokenStringOf = (node: TS.Expression): string | null => {
  const value = tokenUnwrap(node)
  return ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) ? value.text : null
}

const numberOf = (node: TS.Expression): number | null => {
  const value = tokenUnwrap(node)
  if (ts.isNumericLiteral(value)) return Number(value.text)
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(value.operand)) return -Number(value.operand.text)
  return null
}

const propertiesOf = (object: TS.ObjectLiteralExpression): [string, TS.Expression][] =>
  object.properties.flatMap((property) => {
    if (!ts.isPropertyAssignment(property)) return []
    const name = nameOf(property.name)
    return name === null ? [] : [[name, property.initializer]]
  })

/** The initializer of the top-level `const <name> = …`, unwrapped. */
const constInitializer = (file: TS.SourceFile, name: string): TS.Expression | null => {
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) return tokenUnwrap(declaration.initializer)
  }
  return null
}

/** The text component's variants, from the object `exportName` (variant → style) its file declares. */
export const textStylesOf = (file: TS.SourceFile, relativePath: string, exportName: string): DeclaredTextStyle[] => {
  const object = constInitializer(file, exportName)
  if (!object || !ts.isObjectLiteralExpression(object)) return []
  return propertiesOf(object).flatMap(([name, value]) => {
    const style = tokenUnwrap(value)
    if (!ts.isObjectLiteralExpression(style)) return []
    const props = new Map(propertiesOf(style))
    const read = <T>(key: string, as: (node: TS.Expression) => T | null) => {
      const node = props.get(key)
      return node ? as(node) : null
    }
    const fontSize = read('fontSize', numberOf)
    if (fontSize === null) return []
    const weight = props.get('fontWeight')
    return [
      {
        name,
        file: relativePath,
        style: {
          fontFamily: read('fontFamily', tokenStringOf),
          fontSize,
          fontWeight: weight ? (tokenStringOf(weight) ?? numberOf(weight)?.toString() ?? null) : null,
          lineHeight: read('lineHeight', numberOf),
          letterSpacing: read('letterSpacing', numberOf),
        },
      },
    ]
  })
}

const FONT_FILE = /\.(?:ttf|otf)$/i

/** Weight names in font file names, longest first so `ExtraBold` wins over `Bold`. */
const WEIGHTS: [string, number][] = [
  ['ExtraLight', 200],
  ['UltraLight', 200],
  ['SemiBold', 600],
  ['DemiBold', 600],
  ['ExtraBold', 800],
  ['UltraBold', 800],
  ['Regular', 400],
  ['Medium', 500],
  ['Light', 300],
  ['Black', 900],
  ['Heavy', 900],
  ['Thin', 100],
  ['Bold', 700],
]

const faceOf = (file: string): Omit<DeclaredFontFace, 'registeredAs'> => {
  const base = path.basename(file).replace(FONT_FILE, '')
  const [family = base, rest = ''] = base.split('-')
  const italic = /Italic$/.test(rest)
  const weightName = rest.replace(/Italic$/, '')
  const weight = WEIGHTS.find(([name]) => name === weightName)?.[1] ?? (italic ? 400 : 400)
  return { file, family, weight, italic }
}

/** `./assets/…` or `../assets/…` → `assets/…`: a path the app config gives from the app root. */
const repoPath = (file: string): string => path.posix.normalize(file).replace(/^(\.\.\/)+|^\.\//, '')

/** A path a source file requires, from the app root: resolved from the file's own folder. */
const requiredPath = (fromFile: string, spec: string): string => (spec.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(fromFile.split(path.sep).join('/')), spec)) : repoPath(spec))

/** The font file a module of the app's dependencies holds for `name` (`@expo-google-fonts/inter` → `…/Inter_400Regular.ttf`), from the app root; null when none. */
type PackageFontFinder = (module: string, name: string) => string | null

/** The fonts each name of a `useFonts` / `loadAsync` map loads, in `file`: the require it gives, or the import its identifier names. */
const fontMapsOf = (file: TS.SourceFile, findInPackage: PackageFontFinder | null): Map<string, string[]> => {
  const registered = new Map<string, string[]>()
  const imports = new Map<string, string>()
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.importClause) continue
    const from = statement.moduleSpecifier.text
    if (statement.importClause.name) imports.set(statement.importClause.name.text, from)
    const bindings = statement.importClause.namedBindings
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) imports.set(element.name.text, `${from}\u0000${(element.propertyName ?? element.name).text}`)
  }
  const fontOfIdentifier = (name: string): string | null => {
    const from = imports.get(name)
    if (from === undefined) return null
    const [module = '', exported] = from.split('\u0000')
    if (exported === undefined) return FONT_FILE.test(module) ? requiredPath(file.fileName, module) : null
    return module.startsWith('.') || findInPackage === null ? null : findInPackage(module, exported)
  }
  const add = (name: string, font: string) => registered.set(font, [...(registered.get(font) ?? []), name])
  const visit = (node: TS.Node, inLoader: boolean): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ''
      if (name === 'useFonts' || name === 'loadAsync') {
        for (const argument of node.arguments) visit(argument, true)
        return
      }
    }
    if (ts.isPropertyAssignment(node)) {
      const name = nameOf(node.name)
      const requires: TS.StringLiteral[] = []
      stringLiteralsUnder(node.initializer, requires)
      const font = requires.find((literal) => FONT_FILE.test(literal.text))
      if (name !== null && font) {
        add(name, requiredPath(file.fileName, font.text))
        return
      }
      const value = tokenUnwrap(node.initializer)
      const found = name !== null && inLoader && ts.isIdentifier(value) ? fontOfIdentifier(value.text) : null
      if (name !== null && found !== null) {
        add(name, found)
        return
      }
    }
    if (inLoader && ts.isShorthandPropertyAssignment(node)) {
      const found = fontOfIdentifier(node.name.text)
      if (found !== null) add(node.name.text, found)
      return
    }
    ts.forEachChild(node, (child) => visit(child, inLoader))
  }
  visit(file, false)
  return registered
}

/** Every string literal under `node`. */
const stringLiteralsUnder = (node: TS.Node, found: TS.StringLiteral[]): void => {
  if (ts.isStringLiteral(node)) found.push(node)
  ts.forEachChild(node, (child) => stringLiteralsUnder(child, found))
}

/**
 * The fonts the app embeds (the `expo-font` plugin's list in the app config)
 * and, from the root layout, the extra names `useFonts` registers them under.
 */
export const fontFacesOf = (appConfig: TS.SourceFile, rootLayout: TS.SourceFile | null): DeclaredFontFace[] => {
  const literals: TS.StringLiteral[] = []
  stringLiteralsUnder(appConfig, literals)
  const files = new Set(
    literals
      .map((literal) => literal.text)
      .filter((text) => FONT_FILE.test(text))
      .map(repoPath),
  )

  return facesOf(files, rootLayout ? [rootLayout] : [], null)
}

/**
 * The faces of `files` and of the fonts the maps of `sources` load, each with the names it is
 * registered under. A path that climbs out of the app root (`../x.ttf`) is never one of its fonts.
 */
const facesOf = (files: Set<string>, sources: readonly TS.SourceFile[], findInPackage: PackageFontFinder | null): DeclaredFontFace[] => {
  const registered = new Map<string, string[]>()
  for (const source of sources) {
    for (const [file, names] of fontMapsOf(source, findInPackage)) {
      files.add(file)
      registered.set(file, [...new Set([...(registered.get(file) ?? []), ...names])])
    }
  }
  return [...files].filter((file) => file !== '..' && !file.startsWith('../') && !path.posix.isAbsolute(file)).sort().map((file) => ({
    ...faceOf(file),
    registeredAs: registered.get(file) ?? [],
  }))
}

/** Folders the app's own source and fonts are never looked for in. */
const NOT_SOURCE = new Set(['node_modules', 'build', 'dist', 'Pods', 'DerivedData', 'coverage'])

/**
 * Every file under `dir` (relative to `root`) whose name `keep` accepts, but in `skip` and the dot
 * folders of tools (`NOT_THE_APPS`): the app's own dot folders (`.storybook`) are looked in, as for
 * its pictures.
 */
const appFilesOf = (root: string, dir: string, keep: (name: string) => boolean, skip: ReadonlySet<string> = NOT_SOURCE): string[] => {
  const full = path.join(root, dir)
  if (!existsSync(full)) return []
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const at = dir === '' ? entry.name : `${dir}/${entry.name}`
    if (entry.isDirectory()) return skip.has(entry.name) || (entry.name.startsWith('.') && NOT_THE_APPS.has(entry.name)) ? [] : appFilesOf(root, at, keep, skip)
    return keep(entry.name) ? [at] : []
  })
}

/**
 * Every font the app loads: the `expo-font` plugin's list in the app config; each `useFonts` /
 * `Font.loadAsync` map in its source, by the names it registers (a require, a font file imported, or
 * a font package's export, found in its node_modules folder); the folders `react-native.config.js`
 * lists as assets; the fonts its native projects bundle (`android/app/src/main/assets/fonts`, `ios/`),
 * when no font of the same file name is already listed.
 */
const appFontsOf = (appRoot: string, files: TokenFiles): DeclaredFontFace[] => {
  const found = new Set<string>()
  const appConfig = files.appConfig ? parseSource(appRoot, files.appConfig) : null
  if (appConfig) {
    const literals: TS.StringLiteral[] = []
    stringLiteralsUnder(appConfig, literals)
    for (const literal of literals) if (FONT_FILE.test(literal.text)) found.add(repoPath(literal.text))
  }
  const loaders = appFilesOf(appRoot, '', (name) => /\.[cm]?[jt]sx?$/.test(name) && !/\.d\.ts$/.test(name), new Set([...NOT_SOURCE, 'ios', 'android']))
    .filter((file) => /useFonts|loadAsync/.test(readFileSync(path.join(appRoot, file), 'utf8')))
    .flatMap((file) => parseSource(appRoot, file) ?? [])
  const layout = files.rootLayout ? parseSource(appRoot, files.rootLayout) : null
  if (layout && !loaders.some((source) => source.fileName === layout.fileName)) loaders.push(layout)
  // Each font package's folder is walked once, its fonts indexed by name: a map of many fonts reads it once.
  const packages = new Map<string, Map<string, string>>()
  const findInPackage: PackageFontFinder = (module, name) => {
    let fonts = packages.get(module)
    if (fonts === undefined) {
      fonts = new Map()
      for (const file of appFilesOf(appRoot, `node_modules/${module}`, (file) => FONT_FILE.test(file), new Set())) {
        const named = path.posix.basename(file).replace(FONT_FILE, '')
        if (!fonts.has(named)) fonts.set(named, file)
      }
      packages.set(module, fonts)
    }
    return fonts.get(name) ?? null
  }
  const rnConfig = ['react-native.config.js', 'react-native.config.cjs'].map((file) => parseSource(appRoot, file)).find((source) => source !== null) ?? null
  if (rnConfig) {
    const literals: TS.StringLiteral[] = []
    stringLiteralsUnder(rnConfig, literals)
    for (const literal of literals) {
      const dir = repoPath(literal.text).replace(/\/+$/, '')
      if (dir === '' || !existsSync(path.join(appRoot, dir)) || FONT_FILE.test(dir)) continue
      for (const file of appFilesOf(appRoot, dir, (name) => FONT_FILE.test(name))) found.add(file)
    }
  }
  const named = new Set([...found].map((file) => path.posix.basename(file)))
  const native = [...appFilesOf(appRoot, 'android/app/src/main/assets/fonts', (name) => FONT_FILE.test(name)), ...appFilesOf(appRoot, 'ios', (name) => FONT_FILE.test(name))]
  const faces = facesOf(found, loaders, findInPackage)
  const loaded = new Set([...named, ...faces.map((face) => path.posix.basename(face.file))])
  const extra = native.filter((file) => !loaded.has(path.posix.basename(file)))
  const all = extra.length === 0 ? faces : facesOf(new Set([...faces.map((face) => face.file), ...extra]), loaders, findInPackage)
  // A path out of the app (`../../x.ttf` from a loader) or a link to a file outside it is never the app's font.
  return all.filter((face) => insideApp(appRoot, face.file))
}

/** The colours under the Tailwind config's `theme.extend.colors` (and `theme.colors`). */
export const tailwindColorsOf = (config: TS.SourceFile, relativePath: string): DeclaredColor[] => {
  const found: DeclaredColor[] = []
  const collect = (object: TS.ObjectLiteralExpression, prefix: string) => {
    for (const [name, value] of propertiesOf(object)) {
      const inner = tokenUnwrap(value)
      const full = name === 'DEFAULT' ? prefix : prefix ? `${prefix}-${name}` : name
      if (ts.isObjectLiteralExpression(inner)) collect(inner, full)
      else {
        const text = tokenStringOf(inner)
        if (text !== null && DECLARED_COLOR.test(text)) found.push({ name: full, value: text, file: relativePath })
      }
    }
  }
  const visit = (node: TS.Node): void => {
    if (ts.isPropertyAssignment(node) && nameOf(node.name) === 'colors' && ts.isObjectLiteralExpression(tokenUnwrap(node.initializer))) {
      collect(tokenUnwrap(node.initializer) as TS.ObjectLiteralExpression, '')
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(config)
  return found
}

const isExported = (statement: TS.VariableStatement): boolean => statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true

/** The stop colours of `[{ stopColor }, …]`, or null when it is not a stop list. */
const rampOf = (array: TS.ArrayLiteralExpression): string[] | null => {
  const stops: string[] = []
  for (const element of array.elements) {
    const object = tokenUnwrap(element)
    if (!ts.isObjectLiteralExpression(object)) return null
    const color = new Map(propertiesOf(object)).get('stopColor')
    const text = color ? tokenStringOf(color) : null
    if (text === null) return null
    stops.push(text)
  }
  return stops.length > 0 ? stops : null
}

/**
 * Every colour literal an exported constant declares, named by its path
 * (`Colors.dark.text`, `SURFACES[0]`), and the gradient stop lists among them
 * as ramps. Values that refer to another constant are left to that constant.
 */
export const colorConstantsOf = (file: TS.SourceFile, relativePath: string): { colors: DeclaredColor[]; ramps: DeclaredRamp[] } => {
  const colors: DeclaredColor[] = []
  const ramps: DeclaredRamp[] = []
  const collect = (node: TS.Expression, name: string): void => {
    const value = tokenUnwrap(node)
    if (ts.isArrayLiteralExpression(value)) {
      const ramp = rampOf(value)
      if (ramp) {
        ramps.push({ name, file: relativePath, stops: ramp })
        return
      }
      value.elements.forEach((element, index) => collect(element, `${name}[${index}]`))
      return
    }
    if (ts.isObjectLiteralExpression(value)) {
      for (const [key, inner] of propertiesOf(value)) collect(inner, `${name}.${key}`)
      return
    }
    const text = tokenStringOf(value)
    if (text !== null && DECLARED_COLOR.test(text)) colors.push({ name, value: text, file: relativePath })
  }
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement) || !isExported(statement)) continue
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.initializer) collect(declaration.initializer, declaration.name.text)
  }
  return { colors, ramps }
}

const parseSource = (appRoot: string, file: string): TS.SourceFile | null => {
  const full = path.join(appRoot, file)
  if (!existsSync(full)) return null
  return ts.createSourceFile(file, readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

/** The declared tokens of the app at `appRoot`, from the files the build config names. */
export const readDeclaredTokens = (appRoot: string, files: TokenFiles): DeclaredTokens => {
  const text = files.textStyles ? parseSource(appRoot, files.textStyles.file) : null
  const tailwind = files.tailwindConfig ? parseSource(appRoot, files.tailwindConfig) : null
  const constantsDir = files.constantsDir
  const constantFiles =
    constantsDir !== null && existsSync(path.join(appRoot, constantsDir))
      ? readdirSync(path.join(appRoot, constantsDir))
          .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))
          .sort()
          .map((name) => `${constantsDir}/${name}`)
      : []
  const constants = constantFiles.flatMap((file) => {
    const source = parseSource(appRoot, file)
    return source ? [colorConstantsOf(source, file)] : []
  })
  return {
    textStyles: text && files.textStyles ? textStylesOf(text, files.textStyles.file, files.textStyles.export) : [],
    fonts: appFontsOf(appRoot, files),
    tailwindColors: tailwind && files.tailwindConfig ? tailwindColorsOf(tailwind, files.tailwindConfig) : [],
    constantColors: constants.flatMap((c) => c.colors),
    ramps: constants.flatMap((c) => c.ramps),
  }
}
