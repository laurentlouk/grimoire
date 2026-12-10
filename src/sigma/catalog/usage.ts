import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { isStoryFile, isTestFile, type Project } from './project.ts'

/** What counts as importing a symbol. */
export type ImportOptions = {
  /**
   * False: a file whose only use of a named or default import is to export it again
   * (`import { X } from './x'; export { X }`) does not import it. It passes it on, and its
   * importers count instead. Default true: every import declaration counts.
   */
  reexports?: boolean
}

/** The alias symbol an import binds, resolved to the symbol it stands for. */
const resolved = (project: Project, symbol: TS.Symbol): TS.Symbol => (symbol.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(symbol) : symbol)

/** True for a wrapper that changes nothing a value is: parentheses, `as`, `satisfies`, a non-null `!`. */
const isWrapper = (node: TS.Node): boolean =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)

/** The outermost expression that is `node` in wrappers (`(X as T)!` for `X`). */
const unwrapped = (node: TS.Node): TS.Node => {
  let at = node
  while (isWrapper(at.parent)) at = at.parent
  return at
}

/**
 * True when the identifier is what an export passes on, as it is: an export specifier (`export { X }`)
 * or the whole expression of `export default X`, wrappers aside (`export default (X as T)`). A read
 * inside a larger expression (`export default memo(X)`, `export default () => <X />`) is a use.
 */
const passedOn = (identifier: TS.Identifier): boolean => {
  const node = unwrapped(identifier)
  const parent = node.parent
  return ts.isExportSpecifier(parent) || (ts.isExportAssignment(parent) && parent.expression === node)
}

/** The names a binding pattern takes out of an object; null when it keeps the rest (`...rest`) or is no object pattern. */
const pickedNames = (pattern: TS.BindingName): string[] | null => {
  if (!ts.isObjectBindingPattern(pattern)) return null
  const names: string[] = []
  for (const element of pattern.elements) {
    if (element.dotDotDotToken !== undefined) return null
    const key = element.propertyName ?? element.name
    if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) return null
    names.push(key.text)
  }
  return names
}

/**
 * What is read of a module value (the awaited `import()`, or the `require()` call): the names a
 * destructuring takes (`const { X } = …`) or the member read (`(…).X`); null when it is used
 * otherwise, and so all of it may be.
 */
const namesReadOf = (value: TS.Node): string[] | null => {
  const node = unwrapped(value)
  const parent = node.parent
  if (ts.isVariableDeclaration(parent) && parent.initializer === node) return pickedNames(parent.name)
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return [parent.name.text]
  if (ts.isElementAccessExpression(parent) && parent.expression === node && ts.isStringLiteralLike(parent.argumentExpression)) return [parent.argumentExpression.text]
  return null
}

/** What a `.then` reader takes of the module: its destructured parameter, or the members read of its parameter; null otherwise. */
const namesThenReads = (reader: TS.Expression | undefined): string[] | null => {
  if (reader === undefined || !(ts.isArrowFunction(reader) || ts.isFunctionExpression(reader))) return null
  const parameter = reader.parameters[0]
  if (parameter === undefined) return []
  if (!ts.isIdentifier(parameter.name)) return pickedNames(parameter.name)
  // `(module) => module.X`: each read of the parameter a member; any other read may use all of it.
  const name = parameter.name.text
  const names: string[] = []
  let whole = false
  const visit = (node: TS.Node): void => {
    if (ts.isIdentifier(node) && node.text === name) {
      const read = namesReadOf(node)
      if (read === null) whole = true
      else names.push(...read)
    }
    ts.forEachChild(node, visit)
  }
  visit(reader.body)
  return whole ? null : names
}

/** True when `call` is the whole body of a loader handed to `lazy(…)` / `React.lazy(…)`, which reads the module's default export. */
const isLazyLoader = (call: TS.CallExpression): boolean => {
  const body = unwrapped(call)
  const loader = body.parent
  if (!ts.isArrowFunction(loader) || loader.body !== body) return false
  const lazy = loader.parent
  if (!ts.isCallExpression(lazy) || lazy.arguments[0] !== loader) return false
  const callee = lazy.expression
  return (ts.isIdentifier(callee) && callee.text === 'lazy') || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'lazy')
}

/** The names an `import()` call's module is read for; null when all of it may be. */
const namesImportReads = (call: TS.CallExpression): string[] | null => {
  if (isLazyLoader(call)) return ['default']
  const node = unwrapped(call)
  const parent = node.parent
  if (ts.isAwaitExpression(parent)) return namesReadOf(parent)
  const then = parent.parent
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node && parent.name.text === 'then' && ts.isCallExpression(then) && then.expression === parent) return namesThenReads(then.arguments[0])
  return null
}

/** True when `require` here is a binding the project declares itself (a local function, a parameter): it loads no module. */
const isOwnRequire = (project: Project, callee: TS.Identifier): boolean =>
  (project.checker.getSymbolAtLocation(callee)?.declarations ?? []).some(
    (declaration) => !declaration.getSourceFile().isDeclarationFile && (ts.getCombinedModifierFlags(declaration as TS.Declaration) & ts.ModifierFlags.Ambient) === 0,
  )

/**
 * The symbols a call loads when it is `import('<literal>')` or `require('<literal>')`, resolved as a
 * static import is: what is read of the module when that is known (a destructuring, a member, a
 * `.then` reader; React.lazy's loader reads its default export), else every value it exports. None
 * for any other call, a path that is not a literal or resolves to no file of the project, and a
 * `require` the project declares itself.
 */
export const dynamicImportTargets = (project: Project, call: TS.CallExpression): TS.Symbol[] => {
  const isImport = call.expression.kind === ts.SyntaxKind.ImportKeyword
  const isRequire = ts.isIdentifier(call.expression) && call.expression.text === 'require' && !isOwnRequire(project, call.expression)
  const literal = call.arguments[0]
  if (!(isImport || isRequire) || call.arguments.length !== 1 || literal === undefined || !ts.isStringLiteralLike(literal)) return []
  const file = project.resolveModule(literal.text, call.getSourceFile().fileName)
  const module = file === null ? undefined : project.program.getSourceFile(file)
  const symbol = module === undefined ? undefined : project.checker.getSymbolAtLocation(module)
  if (symbol === undefined) return []
  const read = isImport ? namesImportReads(call) : namesReadOf(call)
  return project.checker.getExportsOfModule(symbol).flatMap((exported) => {
    if (read !== null && !read.includes(exported.name)) return []
    const target = resolved(project, exported)
    return target.flags & ts.SymbolFlags.Value ? [target] : []
  })
}

/**
 * The symbols a file imports (value imports only), resolved through barrels to where they are declared.
 * A namespace import (`import * as Ui`) imports each member the file reads through it (`Ui.Button`,
 * `<Ui.Button />`). `import('<literal>')` (as in `React.lazy`) and `require('<literal>')` import what
 * is read of the module (`dynamicImportTargets`). A path that is not a literal, and
 * `export { X } from`, import nothing.
 */
export const valueImports = (project: Project, file: string, options: ImportOptions = {}): Set<TS.Symbol> => {
  const source = project.source(file)
  const symbols = new Set<TS.Symbol>()
  const named: { local: TS.Symbol; text: string }[] = []
  const namespaces: { local: TS.Symbol; text: string }[] = []
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly) continue
    const names: TS.Identifier[] = []
    if (clause.name) names.push(clause.name)
    const bindings = clause.namedBindings
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) if (!element.isTypeOnly) names.push(element.name)
    }
    if (bindings && ts.isNamespaceImport(bindings)) {
      const local = project.checker.getSymbolAtLocation(bindings.name)
      if (local) namespaces.push({ local, text: bindings.name.text })
    }
    for (const name of names) {
      const local = project.checker.getSymbolAtLocation(name)
      if (local) named.push({ local, text: name.text })
    }
  }
  // Where each import is read: only the identifiers that spell one of their names are asked about.
  const wanted = new Set([...named, ...namespaces].map((entry) => entry.text))
  const reads = new Map<TS.Symbol, TS.Identifier[]>()
  const read = (symbol: TS.Symbol | undefined, identifier: TS.Identifier): void => {
    if (symbol) reads.set(symbol, [...(reads.get(symbol) ?? []), identifier])
  }
  const visit = (node: TS.Node): void => {
    if (ts.isImportDeclaration(node)) return
    // `export { X }` names the import it passes on through its local target, not its own symbol.
    if (ts.isExportSpecifier(node)) {
      const identifier = node.propertyName ?? node.name
      if (ts.isIdentifier(identifier) && wanted.has(identifier.text) && node.parent.parent.moduleSpecifier === undefined) read(project.checker.getExportSpecifierLocalTargetSymbol(node), identifier)
      return
    }
    if (ts.isIdentifier(node) && wanted.has(node.text)) read(project.checker.getSymbolAtLocation(node), node)
    if (ts.isCallExpression(node)) for (const target of dynamicImportTargets(project, node)) symbols.add(target)
    ts.forEachChild(node, visit)
  }
  visit(source)

  const passOn = options.reexports === false
  for (const { local } of named) {
    const at = reads.get(local) ?? []
    // Read only to be exported again: passed on, not used.
    if (passOn && at.length > 0 && at.every(passedOn)) continue
    symbols.add(resolved(project, local))
  }
  for (const { local } of namespaces) {
    for (const identifier of reads.get(local) ?? []) {
      const access = identifier.parent
      if (!access || !ts.isPropertyAccessExpression(access) || access.expression !== identifier) continue
      const member = project.checker.getSymbolAtLocation(access.name)
      if (member) symbols.add(resolved(project, member))
    }
  }
  return symbols
}

/** For every non-test, non-story file: the symbols it imports and uses (a re-export alone is no use). */
export const importsByFile = (project: Project): Map<string, Set<TS.Symbol>> => {
  const imports = new Map<string, Set<TS.Symbol>>()
  for (const file of project.files) {
    if (isTestFile(file) || isStoryFile(file)) continue
    imports.set(file, valueImports(project, file, { reexports: false }))
  }
  return imports
}
