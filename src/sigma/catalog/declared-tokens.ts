import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import type TS from 'typescript'
import type { TokenFiles } from '../config.ts'
import { ts } from '../ts-api.ts'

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

/** `./assets/…` or `../assets/…` → `assets/…`. */
const repoPath = (file: string): string => path.posix.normalize(file).replace(/^(\.\.\/)+|^\.\//, '')

/** Every string literal under `node`. */
const stringLiteralsUnder = (node: TS.Node, found: TS.StringLiteral[]): void => {
  if (ts.isStringLiteral(node)) found.push(node)
  ts.forEachChild(node, (child) => stringLiteralsUnder(child, found))
}

/**
 * The app's modules as the font search reads them: `resolve` gives the file `specifier` names from
 * `fromFile` (both relative to the app root), null when it is outside the app; `read` parses one,
 * null when it cannot be read. A file is resolved before it is read, so one already read is never
 * read again.
 */
export type FontModules = { resolve: (specifier: string, fromFile: string) => string | null; read: (file: string) => TS.SourceFile | null }

/** No module but the two files given. */
const NO_FONT_MODULES: FontModules = { resolve: () => null, read: () => null }

/** The module `specifier` names from `fromFile`, read; null when it resolves to nothing the app holds. */
const loadFontModule = (modules: FontModules, specifier: string, fromFile: string): TS.SourceFile | null => {
  const file = modules.resolve(specifier, fromFile)
  return file === null ? null : modules.read(file)
}

/** How many of the app's modules the search for loaded fonts reads at most, from the root layout; past it, it says so. */
const FONT_MODULES = 2000

/** `expr as const`, `expr satisfies T`, `(expr)`: the expression itself. */
const fontUnwrap = (node: TS.Expression): TS.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node) ? fontUnwrap(node.expression) : node

/** The string a literal is, or null. */
const literalTextOf = (node: TS.Expression): string | null => {
  const inner = fontUnwrap(node)
  return ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner) ? inner.text : null
}

/** The initializer of the top-level `const name = …` in `source`, or null. */
const constInitializerOf = (source: TS.SourceFile, name: string): TS.Expression | null => {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue
    for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) return declaration.initializer
  }
  return null
}

/** Where `name` is imported from in `source`: the module and the name it exports, or null. */
const importOf = (source: TS.SourceFile, name: string): { specifier: string; exported: string } | null => {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const bindings = statement.importClause?.namedBindings
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue
    for (const element of bindings.elements) if (element.name.text === name) return { specifier: statement.moduleSpecifier.text, exported: (element.propertyName ?? element.name).text }
  }
  return null
}

/** The strings a list holds, read without running the code: an array of literals, or a const bound to one, in this file or the one it is imported from. */
const staticListOf = (node: TS.Expression, source: TS.SourceFile, load: FontModules, depth = 0): string[] | null => {
  if (depth > 4) return null
  const inner = fontUnwrap(node)
  if (ts.isArrayLiteralExpression(inner)) {
    const texts = inner.elements.map((element) => literalTextOf(element))
    return texts.every((text) => text !== null) ? (texts as string[]) : null
  }
  if (!ts.isIdentifier(inner)) return null
  const local = constInitializerOf(source, inner.text)
  if (local !== null) return staticListOf(local, source, load, depth + 1)
  const imported = importOf(source, inner.text)
  const module = imported === null ? null : loadFontModule(load, imported.specifier, source.fileName)
  const exported = module === null || imported === null ? null : constInitializerOf(module, imported.exported)
  return module === null || exported === null ? null : staticListOf(exported, module, load, depth + 1)
}

/** What a string built from literals and `param` is, `param` being `value`: a template or a `+` chain; null when it reads anything else. */
const builtWith = (node: TS.Expression, param: string, value: string): string | null => {
  const inner = fontUnwrap(node)
  const text = literalTextOf(inner)
  if (text !== null) return text
  if (ts.isIdentifier(inner)) return inner.text === param ? value : null
  if (ts.isTemplateExpression(inner)) {
    let built = inner.head.text
    for (const span of inner.templateSpans) {
      const part = builtWith(span.expression, param, value)
      if (part === null) return null
      built += part + span.literal.text
    }
    return built
  }
  if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = builtWith(inner.left, param, value)
    const right = builtWith(inner.right, param, value)
    return left === null || right === null ? null : left + right
  }
  return null
}

/** The expression a one-parameter callback returns, and its parameter's name; null for any other callback. */
const mappedBy = (callback: TS.Expression): { param: string; body: TS.Expression } | null => {
  const inner = fontUnwrap(callback)
  if (!(ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) || inner.parameters.length !== 1) return null
  const param = inner.parameters[0]?.name
  if (param === undefined || !ts.isIdentifier(param)) return null
  if (!ts.isBlock(inner.body)) return { param: param.text, body: inner.body }
  const [only] = inner.body.statements
  return inner.body.statements.length === 1 && only !== undefined && ts.isReturnStatement(only) && only.expression ? { param: param.text, body: only.expression } : null
}

/** The font files `LIST.map((face) => `./…/${face}.ttf`)` names under `node`, its list read statically. */
const mappedFontsUnder = (node: TS.Node, source: TS.SourceFile, load: FontModules, found: string[]): void => {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'map' && node.arguments.length >= 1) {
    const mapped = mappedBy(node.arguments[0] as TS.Expression)
    const list = mapped === null ? null : staticListOf(node.expression.expression, source, load)
    if (mapped !== null && list !== null) {
      for (const value of list) {
        const built = builtWith(mapped.body, mapped.param, value)
        if (built !== null && FONT_FILE.test(built)) found.push(built)
      }
    }
  }
  ts.forEachChild(node, (child) => mappedFontsUnder(child, source, load, found))
}

/** A path a module names, from the module's folder, as a path from the app root; `repoPath`'s when it leaves the app. */
const fromModule = (source: TS.SourceFile, file: string): string => {
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(source.fileName), file))
  return joined.startsWith('..') ? repoPath(file) : joined
}

/**
 * The modules the root layout imports, itself first, and theirs in turn, as the app resolves them,
 * each read once: at most FONT_MODULES; `capped` when the search stopped there.
 */
const modulesFrom = (rootLayout: TS.SourceFile, load: FontModules): { modules: TS.SourceFile[]; capped: boolean } => {
  const seen = new Set<string>([rootLayout.fileName])
  const modules = [rootLayout]
  const queue = [rootLayout]
  let capped = false
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const statement of next.statements) {
      const specifier = (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : null
      const file = specifier === null ? null : load.resolve(specifier, next.fileName)
      if (file === null || seen.has(file)) continue
      if (seen.size >= FONT_MODULES) {
        capped = true
        continue
      }
      seen.add(file)
      const module = load.read(file)
      if (module === null) continue
      modules.push(module)
      queue.push(module)
    }
  }
  return { modules, capped }
}

/**
 * The fonts the app embeds: the `expo-font` plugin's list in the app config, as literals or a list
 * mapped to paths (read statically, imported or not), and the fonts the root layout, or a module it
 * imports, loads, with the extra names `useFonts` registers them under. `load` resolves an import as
 * the app does; without one, only the two files are read.
 */
export const fontFacesOf = (appConfig: TS.SourceFile, rootLayout: TS.SourceFile | null, load: FontModules = NO_FONT_MODULES, log: (line: string) => void = () => {}): DeclaredFontFace[] => {
  const literals: TS.StringLiteral[] = []
  stringLiteralsUnder(appConfig, literals)
  const mapped: string[] = []
  mappedFontsUnder(appConfig, appConfig, load, mapped)
  // A piece of a path (`".ttf"` in `name + ".ttf"`) names no file: a font file has a name before its extension.
  const files = new Set([...literals.map((literal) => literal.text), ...mapped].filter((text) => FONT_FILE.test(text) && path.posix.basename(text).replace(FONT_FILE, '') !== '').map(repoPath))

  const registered = new Map<string, string[]>()
  const visit = (source: TS.SourceFile, node: TS.Node): void => {
    if (ts.isPropertyAssignment(node)) {
      const name = nameOf(node.name)
      const requires: TS.StringLiteral[] = []
      stringLiteralsUnder(node.initializer, requires)
      const font = requires.find((literal) => FONT_FILE.test(literal.text))
      if (name !== null && font) {
        const file = fromModule(source, font.text)
        files.add(file)
        registered.set(file, [...(registered.get(file) ?? []), name])
        return
      }
    }
    ts.forEachChild(node, (child) => visit(source, child))
  }
  const searched = rootLayout === null ? { modules: [], capped: false } : modulesFrom(rootLayout, load)
  for (const module of searched.modules) visit(module, module)
  if (searched.capped) log(`the search for the fonts the root layout loads stopped at ${FONT_MODULES} modules: a font loaded past them is not listed`)

  return [...files].sort().map((file) => ({
    ...faceOf(file),
    registeredAs: registered.get(file) ?? [],
  }))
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

/** A path as the disk resolves it, links followed; the path itself when it does not exist. */
const realPathOf = (file: string): string => {
  try {
    return realpathSync(file)
  } catch {
    return path.resolve(file)
  }
}

/**
 * Resolves an import as the app does: its tsconfig's options, `extends` followed (`paths`, `@/…`),
 * and relative paths, to a source file inside the app root, never a package's. Only the options are
 * read: the config's file lists and globs are never expanded. Both sides of the check are the disk's
 * own paths, so a link into or out of the app is judged by where it leads.
 */
const fontModuleLoaderOf = (appRoot: string): FontModules => {
  const root = realPathOf(appRoot)
  const configFile = path.join(root, 'tsconfig.json')
  let options: TS.CompilerOptions = {}
  if (existsSync(configFile)) {
    const read = ts.readConfigFile(configFile, ts.sys.readFile)
    // A host that lists no directory: the options, and what `extends` brings, without the file globs.
    const optionsOnly: TS.ParseConfigHost = { useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames, fileExists: ts.sys.fileExists, readFile: ts.sys.readFile, readDirectory: () => [] }
    if (read.error === undefined) options = ts.parseJsonConfigFileContent(read.config, optionsOnly, root).options
  }
  const resolution: TS.CompilerOptions = { ...options, allowJs: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }
  return {
    resolve: (specifier, fromFile) => {
      const resolved = ts.resolveModuleName(specifier, path.join(root, fromFile), resolution, ts.sys).resolvedModule
      if (resolved === undefined || resolved.isExternalLibraryImport === true || /\.d\.[cm]?ts$/.test(resolved.resolvedFileName)) return null
      const relative = path.relative(root, realPathOf(resolved.resolvedFileName))
      if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep).includes('node_modules')) return null
      return relative.split(path.sep).join('/')
    },
    read: (file) => parseSource(root, file),
  }
}

/** The declared tokens of the app at `appRoot`, from the files the build config names. */
export const readDeclaredTokens = (appRoot: string, files: TokenFiles): DeclaredTokens => {
  const text = files.textStyles ? parseSource(appRoot, files.textStyles.file) : null
  const appConfig = files.appConfig ? parseSource(appRoot, files.appConfig) : null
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
    fonts: appConfig ? fontFacesOf(appConfig, files.rootLayout ? parseSource(appRoot, files.rootLayout) : null, fontModuleLoaderOf(appRoot), (line) => process.stderr.write(`sigma: ${line}\n`)) : [],
    tailwindColors: tailwind && files.tailwindConfig ? tailwindColorsOf(tailwind, files.tailwindConfig) : [],
    constantColors: constants.flatMap((c) => c.colors),
    ramps: constants.flatMap((c) => c.ramps),
  }
}
