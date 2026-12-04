import path from 'node:path'
import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { isStoryFile, isTestFile, type Project } from './project.ts'
import type { CatalogLevel, PropEntry } from './types.ts'

/** Where the component library is: its folder (`components`) and its level folders, in order. */
export type ComponentLayout = { dir: string; levels: readonly string[] }

/** A component found in the source, before stories and usage are joined. */
export type FoundComponent = {
  /** The symbol the declaration resolves to: the key every import resolves to. */
  symbol: TS.Symbol
  file: string
  exportName: string
  /** Name as declared (`SvgLock`), before the barrel renames it. */
  declaredName: string
  level: CatalogLevel
  group: string
  description: string | null
  props: PropEntry[]
  inheritsExternalProps: boolean
}

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim()

const isExternal = (declaration: TS.Declaration): boolean =>
  declaration.getSourceFile().fileName.includes('/node_modules/') || declaration.getSourceFile().hasNoDefaultLib

/** A file's level (its folder under the library, `other` for a file directly in it) and group (the folders below the level). */
const placeOf = (file: string, layout: ComponentLayout): { level: CatalogLevel; group: string } => {
  const [level, ...rest] = file.slice(layout.dir.length + 1).split('/')
  if (rest.length > 0 && layout.levels.includes(level ?? '')) {
    return { level: level as CatalogLevel, group: rest.slice(0, -1).join('/') }
  }
  return { level: 'other', group: '' }
}

/** The function a component is declared with, through `memo(forwardRef(...))` wrappers. */
const functionOf = (node: TS.Node | undefined): TS.FunctionLikeDeclaration | null => {
  if (!node) return null
  if (ts.isVariableDeclaration(node)) return functionOf(node.initializer)
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return node
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return functionOf(node.expression)
  if (ts.isCallExpression(node)) {
    for (const argument of node.arguments) {
      const found = functionOf(argument)
      if (found) return found
    }
  }
  return null
}

/** `{ size = 12, tone: color = "red" }` in the first parameter, or `const { x = 1 } = props` in the body. */
const defaultsOf = (fn: TS.FunctionLikeDeclaration): Map<string, string> => {
  const defaults = new Map<string, string>()
  const read = (pattern: TS.ObjectBindingPattern) => {
    for (const element of pattern.elements) {
      if (!element.initializer || element.dotDotDotToken) continue
      const key = element.propertyName ? element.propertyName.getText() : element.name.getText()
      defaults.set(key, squash(element.initializer.getText()))
    }
  }
  const first = fn.parameters[0]
  if (!first) return defaults
  if (ts.isObjectBindingPattern(first.name)) read(first.name)
  else if (ts.isIdentifier(first.name) && fn.body && ts.isBlock(fn.body)) {
    const propsName = first.name.text
    for (const statement of fn.body.statements) {
      if (!ts.isVariableStatement(statement)) continue
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isObjectBindingPattern(declaration.name) &&
          declaration.initializer &&
          ts.isIdentifier(declaration.initializer) &&
          declaration.initializer.text === propsName
        )
          read(declaration.name)
      }
    }
  }
  return defaults
}

const docOf = (symbol: TS.Symbol, checker: TS.TypeChecker): string | null => {
  const text = ts.displayPartsToString(symbol.getDocumentationComment(checker))
  return text.trim() === '' ? null : text.trim()
}

const propsOf = (
  propsType: TS.Type,
  defaults: Map<string, string>,
  checker: TS.TypeChecker,
  at: TS.Node,
): { props: PropEntry[]; inheritsExternalProps: boolean } => {
  const props: PropEntry[] = []
  let inheritsExternalProps = false
  for (const prop of checker.getPropertiesOfType(propsType)) {
    const declarations = prop.declarations ?? []
    if (declarations.length > 0 && declarations.every(isExternal) && !defaults.has(prop.name)) {
      inheritsExternalProps = true
      continue
    }
    const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0
    const declared = declarations.find(
      (declaration): declaration is TS.PropertySignature => ts.isPropertySignature(declaration) && declaration.type !== undefined,
    )
    const type = declared?.type
      ? squash(declared.type.getText())
      : checker.typeToString(checker.getTypeOfSymbolAtLocation(prop, at), at, ts.TypeFormatFlags.NoTruncation).replace(optional ? / \| undefined$/ : /$^/, '')
    props.push({
      name: prop.name,
      type,
      optional,
      default: defaults.get(prop.name) ?? null,
      description: docOf(prop, checker),
    })
  }
  return { props, inheritsExternalProps }
}

const RETURNS_UI = /Element|ReactNode|ReactElement|ReactPortal|\bnull\b/

/** Every component exported by a `.tsx` file of the library, found by what the compiler says about the export. */
export const findComponents = (project: Project, layout: ComponentLayout): FoundComponent[] => {
  const { checker } = project
  const found: FoundComponent[] = []
  for (const file of project.files) {
    if (!file.startsWith(`${layout.dir}/`) || !file.endsWith('.tsx') || isTestFile(file) || isStoryFile(file)) continue
    const source = project.source(file)
    const moduleSymbol = checker.getSymbolAtLocation(source)
    if (!moduleSymbol) continue
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
      const declaration = symbol.declarations?.[0]
      if (!declaration || declaration.getSourceFile() !== source) continue
      if (found.some((other) => other.symbol === symbol)) continue
      const declaredName = exported.name === 'default' ? ((declaration as TS.NamedDeclaration).name?.getText() ?? '') : exported.name
      if (!/^[A-Z]/.test(declaredName)) continue
      const signature = checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures()[0]
      if (!signature || signature.parameters.length > 2) continue
      if (!RETURNS_UI.test(checker.typeToString(signature.getReturnType()))) continue
      const fn = functionOf(declaration)
      const propsParameter = signature.parameters[0]
      const { props, inheritsExternalProps } = propsParameter
        ? propsOf(checker.getTypeOfSymbolAtLocation(propsParameter, declaration), fn ? defaultsOf(fn) : new Map(), checker, declaration)
        : { props: [], inheritsExternalProps: false }
      found.push({
        symbol,
        file,
        exportName: exported.name,
        declaredName,
        description: docOf(symbol, checker),
        props,
        inheritsExternalProps,
        ...placeOf(file, layout),
      })
    }
  }
  return found
}

/** The statement or declaration a component is written in: what its body is read from. */
export const declarationNode = (component: FoundComponent): TS.Node => {
  const declaration = component.symbol.declarations?.[0] as TS.Declaration
  return ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration
}

/** The name a directory's `index.ts` exports `symbol` under, when it does. */
export const barrelNameOf = (project: Project, file: string, symbol: TS.Symbol): { from: string; name: string } | null => {
  const dir = path.posix.dirname(file)
  for (const index of ['index.ts', 'index.tsx']) {
    const barrel = path.posix.join(dir, index)
    if (barrel === file || !project.files.includes(barrel)) continue
    const barrelSymbol = project.checker.getSymbolAtLocation(project.source(barrel))
    if (!barrelSymbol) continue
    for (const exported of project.checker.getExportsOfModule(barrelSymbol)) {
      const target = exported.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(exported) : exported
      if (target === symbol) return { from: dir, name: exported.name }
    }
  }
  return null
}
