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

/** True when `node` sits in an export specifier (`export { X }`) or an export assignment (`export default X`). */
const inExport = (node: TS.Node): boolean => {
  for (let at: TS.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if (ts.isExportSpecifier(at) || ts.isExportAssignment(at)) return true
    if (ts.isStatement(at)) return false
  }
  return false
}

/**
 * The symbols a file imports (value imports only), resolved through barrels to where they are declared.
 * A namespace import (`import * as Ui`) imports each member the file reads through it (`Ui.Button`,
 * `<Ui.Button />`). Only static imports count: `require()`, `import()` (as in `React.lazy`) and
 * `export { X } from` do not.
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
  if (named.length === 0 && namespaces.length === 0) return symbols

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
    ts.forEachChild(node, visit)
  }
  visit(source)

  const passOn = options.reexports === false
  for (const { local } of named) {
    const at = reads.get(local) ?? []
    // Read only to be exported again: passed on, not used.
    if (passOn && at.length > 0 && at.every(inExport)) continue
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
