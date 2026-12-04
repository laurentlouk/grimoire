import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { isStoryFile, isTestFile, type Project } from './project.ts'

/** The symbols a file imports (value imports only), resolved through barrels to where they are declared. */
export const valueImports = (project: Project, file: string): Set<TS.Symbol> => {
  const symbols = new Set<TS.Symbol>()
  for (const statement of project.source(file).statements) {
    if (!ts.isImportDeclaration(statement)) continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly) continue
    const names: TS.Identifier[] = []
    if (clause.name) names.push(clause.name)
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) if (!element.isTypeOnly) names.push(element.name)
    }
    for (const name of names) {
      const symbol = project.checker.getSymbolAtLocation(name)
      if (!symbol) continue
      symbols.add(symbol.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(symbol) : symbol)
    }
  }
  return symbols
}

/** For every non-test, non-story file: the symbols it imports. */
export const importsByFile = (project: Project): Map<string, Set<TS.Symbol>> => {
  const imports = new Map<string, Set<TS.Symbol>>()
  for (const file of project.files) {
    if (isTestFile(file) || isStoryFile(file)) continue
    imports.set(file, valueImports(project, file))
  }
  return imports
}
