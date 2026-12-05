import { existsSync, readdirSync, readFileSync } from 'node:fs'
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

  const registered = new Map<string, string[]>()
  const visit = (node: TS.Node): void => {
    if (ts.isPropertyAssignment(node)) {
      const name = nameOf(node.name)
      const requires: TS.StringLiteral[] = []
      stringLiteralsUnder(node.initializer, requires)
      const font = requires.find((literal) => FONT_FILE.test(literal.text))
      if (name !== null && font) {
        const file = repoPath(font.text)
        files.add(file)
        registered.set(file, [...(registered.get(file) ?? []), name])
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  if (rootLayout) visit(rootLayout)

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
    fonts: appConfig ? fontFacesOf(appConfig, files.rootLayout ? parseSource(appRoot, files.rootLayout) : null) : [],
    tailwindColors: tailwind && files.tailwindConfig ? tailwindColorsOf(tailwind, files.tailwindConfig) : [],
    constantColors: constants.flatMap((c) => c.colors),
    ramps: constants.flatMap((c) => c.ramps),
  }
}
