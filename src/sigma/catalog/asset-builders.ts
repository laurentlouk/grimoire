import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import type { BuilderFacts } from './assets.ts'
import { isStoryFile, isTestFile, type Project } from './project.ts'
import type { AssetKeySource, AssetSnapshot } from './types.ts'

/**
 * The code that builds asset CDN addresses is the project's own: which
 * functions build them, and from which keys. A project names it in a module of
 * its own (the build config's `assets.builders`), which exports
 * `assetBuilders(input)`: for each builder, where it is declared and every
 * address it can build. The board then finds, from the code, the line it is
 * declared on, the files that call it and the components around it.
 */
export type AssetBuilderSpec = {
  id: string
  /** The function or constant that builds the addresses. */
  symbol: string
  /** Repo-relative file that declares `symbol`. */
  file: string
  keys: AssetKeySource
  /** Every address it can build. */
  urls: string[]
}

/** What a project's builders module is given. */
export type AssetBuildersInput = {
  /** The app root. */
  root: string
  snapshot: AssetSnapshot
  /** `https://<the CDN host>`. */
  origin: string
  /** The members of `type <name> = A | B | …` in `file`, in source order, as the compiler resolves them. */
  unionLiterals(file: string, name: string): (string | number)[]
}

export type AssetBuilders = (input: AssetBuildersInput) => AssetBuilderSpec[]

/** The members of `type <name> = A | B | …` in `file`, in the order the source lists them. */
export const unionLiterals = (project: Project, file: string, name: string): (string | number)[] => {
  const alias = project
    .source(file)
    .statements.find((statement): statement is TS.TypeAliasDeclaration => ts.isTypeAliasDeclaration(statement) && statement.name.text === name)
  if (!alias) throw new Error(`${file} has no type alias ${name}`)
  const type = project.checker.getTypeAtLocation(alias.name)
  const members = type.isUnion() ? type.types : [type]
  return members.map((member) => {
    if (!member.isLiteral()) {
      throw new Error(`${file}: ${name} has a member that is not a literal`)
    }
    return member.value as string | number
  })
}

/** 1-based line of the function or constant `symbol` is declared as in `file`. */
const declarationLine = (project: Project, file: string, symbol: string): number => {
  const source = project.source(file)
  for (const statement of source.statements) {
    const declared =
      ts.isFunctionDeclaration(statement) && statement.name?.text === symbol
        ? statement
        : ts.isVariableStatement(statement)
          ? statement.declarationList.declarations.find((d) => ts.isIdentifier(d.name) && d.name.text === symbol)
          : undefined
    if (declared) {
      return source.getLineAndCharacterOfPosition(declared.getStart(source)).line + 1
    }
  }
  throw new Error(`${file} does not declare ${symbol}`)
}

/** The importers of `file`: every non-test, non-story file with a value import declared there. */
const importersOf = (project: Project, file: string): string[] => {
  const target = path.join(project.root, file)
  const importers: string[] = []
  for (const candidate of project.files) {
    if (candidate === file || isTestFile(candidate) || isStoryFile(candidate)) continue
    for (const statement of project.source(candidate).statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue
      const names = statement.importClause?.namedBindings
      const bindings = [
        statement.importClause?.name,
        ...(names && ts.isNamedImports(names) ? names.elements.filter((e) => !e.isTypeOnly).map((e) => e.name) : []),
      ]
      const declaredHere = bindings.some((binding) => {
        if (!binding) return false
        const symbol = project.checker.getSymbolAtLocation(binding)
        const resolved = symbol && symbol.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(symbol) : symbol
        return resolved?.declarations?.some((d) => d.getSourceFile().fileName === target) === true
      })
      if (declaredHere) {
        importers.push(candidate)
        break
      }
    }
  }
  return importers.sort()
}

/** Each builder the project names, with what the code says around it: its line, its callers, the components there. */
export const assetBuilderFacts = (input: {
  project: Project
  snapshot: AssetSnapshot
  entries: readonly { id: string; file: string }[]
  builders: AssetBuilders
}): BuilderFacts[] => {
  const { project } = input
  const specs = input.builders({
    root: project.root,
    snapshot: input.snapshot,
    origin: `https://${input.snapshot.host}`,
    unionLiterals: (file, name) => unionLiterals(project, file, name),
  })
  return specs.map((spec) => {
    const calledFrom = importersOf(project, spec.file)
    const files = new Set([spec.file, ...calledFrom])
    return {
      id: spec.id,
      symbol: spec.symbol,
      file: spec.file,
      line: declarationLine(project, spec.file, spec.symbol),
      keys: spec.keys,
      urls: [...new Set(spec.urls)],
      calledFrom,
      componentIds: input.entries
        .filter((entry) => files.has(entry.file))
        .map((entry) => entry.id)
        .sort(),
    }
  })
}

/** The `assetBuilders` function a project's module exports (an ES module, `.mjs` or `.js`). */
export const loadAssetBuilders = async (file: string): Promise<AssetBuilders> => {
  const loaded = (await import(pathToFileURL(path.resolve(file)).href)) as { assetBuilders?: unknown }
  if (typeof loaded.assetBuilders !== 'function') throw new Error(`${file} exports no function assetBuilders(input)`)
  return loaded.assetBuilders as AssetBuilders
}
