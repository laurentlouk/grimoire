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

/**
 * True when the identifier is what an export passes on, as it is: an export specifier (`export { X }`)
 * or the whole expression of `export default X`. A read inside a larger expression
 * (`export default memo(X)`, `export default () => <X />`) is a use.
 */
const passedOn = (identifier: TS.Identifier): boolean => {
  let node: TS.Node = identifier
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent
  const parent = node.parent
  return ts.isExportSpecifier(parent) || (ts.isExportAssignment(parent) && parent.expression === node)
}

/**
 * The symbols a call loads when it is `import('<literal>')` or `require('<literal>')`: every value the
 * module exports, resolved as a static import is. None for any other call, or a path that is not a
 * literal or does not resolve to a file of the project.
 */
export const dynamicImportTargets = (project: Project, call: TS.CallExpression): TS.Symbol[] => {
  const isLoad = call.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(call.expression) && call.expression.text === 'require')
  const literal = call.arguments[0]
  if (!isLoad || call.arguments.length !== 1 || literal === undefined || !ts.isStringLiteralLike(literal)) return []
  const from = call.getSourceFile().fileName
  const found = ts.resolveModuleName(literal.text, from, project.program.getCompilerOptions(), ts.sys).resolvedModule
  const module = found === undefined ? undefined : project.program.getSourceFile(found.resolvedFileName)
  const symbol = module === undefined ? undefined : project.checker.getSymbolAtLocation(module)
  if (symbol === undefined) return []
  return project.checker.getExportsOfModule(symbol).flatMap((exported) => {
    const target = resolved(project, exported)
    return target.flags & ts.SymbolFlags.Value ? [target] : []
  })
}

/**
 * The symbols a file imports (value imports only), resolved through barrels to where they are declared.
 * A namespace import (`import * as Ui`) imports each member the file reads through it (`Ui.Button`,
 * `<Ui.Button />`). `import('<literal>')` (as in `React.lazy`) and `require('<literal>')` import every
 * value the module exports. A path that is not a literal, and `export { X } from`, import nothing.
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
