// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a change reaches, name by name: which states can show it
// ════════════════════════════════════════════════════════════════════════════
//
//  reach.ts follows files: a file that imports a folder's index reaches everything the index exports,
//  so one button's edit reaches most of an app, and a new component in an index reaches all of it. An
//  update of the canvas (canvas/update.ts) captures each state it selects, so it follows names instead
//  (spec 2026-12-12-sigma-atomic-update D4):
//    • of a changed file, only the top-level declarations whose text differs are touched, and those
//      that mention one; a comment, a type or an untouched neighbour touches nothing;
//    • of a file that imports it, only the declarations that mention a touched name it imports; an
//      index passes a touched name on to what takes that name from it, and to nothing else;
//    • a statement that runs when its file loads (a call, an `if`) and is touched reaches every file
//      that loads it, whatever it takes, as reach.ts says. So does NativeWind's `cssInterop` and
//      `remapProps`, which change a component for the whole app.
//  It reads each file alone, with the compiler's parser and no types. What it cannot read counts as
//  touched whole. A name is matched by its text (`props.Button` mentions `Button`), which only ever
//  reaches more. It never reaches a file that reach.ts does not.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type TS from 'typescript'
import type { ImportGraph } from './reach.ts'
import { ts } from './ts-api.ts'

/** One top-level statement that declares or runs something. */
type Part = {
  /** The names it declares in its file. */
  names: string[]
  /** Every identifier it mentions. */
  uses: ReadonlySet<string>
  /** The specifiers of its `require('…')` and `import('…')`. */
  loads: string[]
  /** It runs for others to see when its file loads: touched, every file that loads this one is. */
  effect: boolean
  text: string
}

/** A name a file imports: its local name, what it is there (`*`: the module whole). */
type Binding = { local: string; from: string; name: string }

/** A name a file exports from another: `name: '*'` and `as: null` for `export * from`. */
type Passed = { from: string; name: string; as: string | null }

type ModuleParts = { parts: Part[]; imports: Binding[]; passes: Passed[]; exports: { local: string; as: string }[]; runs: string[] }

/** The local name of `export default <expression>`, which no identifier spells. */
const DEFAULT_LOCAL = '(default)'

const GLOBAL_STYLERS = new Set(['cssInterop', 'remapProps'])

const MODULE_SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/

/** The names a declaration binds (`const { a, b: [c] } = …`). */
const boundNames = (name: TS.BindingName): string[] => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundNames(element.name) : [])))

/** A file's text as its parts; null when it does not parse. */
function modulePartsOf(file: string, text: string): ModuleParts | null {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.(?:tsx|jsx|js)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  if (((source as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).length > 0) return null
  const module: ModuleParts = { parts: [], imports: [], passes: [], exports: [], runs: [] }
  const exported = (statement: TS.Statement): { is: boolean; asDefault: boolean } => {
    const flags = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []).map((modifier) => modifier.kind) : []
    return { is: flags.includes(ts.SyntaxKind.ExportKeyword), asDefault: flags.includes(ts.SyntaxKind.DefaultKeyword) }
  }
  const add = (statement: TS.Statement, names: string[], runs: boolean): void => {
    const uses = new Set<string>()
    const loads: string[] = []
    let styles = false
    const visit = (node: TS.Node): void => {
      if (ts.isIdentifier(node)) uses.add(node.text)
      if (ts.isCallExpression(node)) {
        const [first] = node.arguments
        if (first !== undefined && ts.isStringLiteralLike(first) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) loads.push(first.text)
        if (ts.isIdentifier(node.expression) && GLOBAL_STYLERS.has(node.expression.text)) styles = true
      }
      ts.forEachChild(node, visit)
    }
    visit(statement)
    module.parts.push({ names, uses, loads, effect: runs || styles, text: statement.getText(source) })
  }
  for (const statement of source.statements) {
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || statement.kind === ts.SyntaxKind.EmptyStatement) continue
    if (ts.isImportDeclaration(statement)) {
      const from = (statement.moduleSpecifier as TS.StringLiteral).text
      const clause = statement.importClause
      if (clause === undefined) module.runs.push(from)
      else if (!clause.isTypeOnly) {
        if (clause.name !== undefined) module.imports.push({ local: clause.name.text, from, name: 'default' })
        const bindings = clause.namedBindings
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) module.imports.push({ local: bindings.name.text, from, name: '*' })
        if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) if (!element.isTypeOnly) module.imports.push({ local: element.name.text, from, name: (element.propertyName ?? element.name).text })
      }
      continue
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue
      const from = statement.moduleSpecifier === undefined ? null : (statement.moduleSpecifier as TS.StringLiteral).text
      const clause = statement.exportClause
      if (clause === undefined) module.passes.push({ from: from ?? '', name: '*', as: null })
      else if (ts.isNamespaceExport(clause)) module.passes.push({ from: from ?? '', name: '*', as: clause.name.text })
      else
        for (const element of clause.elements) {
          if (element.isTypeOnly) continue
          const name = (element.propertyName ?? element.name).text
          if (from === null) module.exports.push({ local: name, as: element.name.text })
          else module.passes.push({ from, name, as: element.name.text })
        }
      continue
    }
    if (ts.isExportAssignment(statement)) {
      add(statement, [DEFAULT_LOCAL], false)
      module.exports.push({ local: DEFAULT_LOCAL, as: 'default' })
      continue
    }
    const { is, asDefault } = exported(statement)
    const names = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.flatMap((declaration) => boundNames(declaration.name))
      : ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
        ? [statement.name?.text ?? DEFAULT_LOCAL]
        : ts.isEnumDeclaration(statement)
          ? [statement.name.text]
          : null
    if (names !== null) {
      add(statement, names, false)
      if (is) for (const name of names) module.exports.push({ local: name, as: asDefault ? 'default' : name })
      continue
    }
    // `Button.displayName = …`, `Card.Title = Title`: part of what it is set on, when this file declares that.
    const set = ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression) && statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(statement.expression.left) && ts.isIdentifier(statement.expression.left.expression) ? statement.expression.left.expression.text : null
    add(statement, set === null ? [] : [set], set === null)
  }
  const declared = new Set(module.parts.filter((part) => !part.effect).flatMap((part) => part.names))
  return { ...module, parts: module.parts.map((part) => (part.names.length > 0 && part.names.every((name) => declared.has(name)) ? part : { ...part, effect: true })) }
}

/** What a change touches of a file: names it declares or imports, names it exports, every export (`any`), or every file that loads it (`runs`). */
type Touched = { locals: Set<string>; exported: Set<string>; any: boolean; runs: boolean }

const isTouched = (touched: Touched): boolean => touched.any || touched.runs || touched.locals.size + touched.exported.size > 0

/**
 * For each changed file of `root`, every file whose code shows the change: the file itself when it
 * does, and each one that takes a touched name from one it already holds. `graph`: the app's import
 * graph, read with the same `before` (the text each changed file had before the change).
 */
export function showingFiles(root: string, graph: ImportGraph, changed: readonly string[], before: ReadonlyMap<string, string>): Map<string, Set<string>> {
  const read = new Map<string, ModuleParts | null>()
  const nowOf = (file: string): string | null => {
    try {
      return readFileSync(path.join(root, file), 'utf8')
    } catch {
      return null
    }
  }
  /** The file as it is, or as it was when the change removed it. */
  const moduleOf = (file: string): ModuleParts | null => {
    if (!read.has(file)) {
      const text = MODULE_SOURCE.test(file) ? (nowOf(file) ?? before.get(file) ?? null) : null
      read.set(file, text === null ? null : modulePartsOf(file, text))
    }
    return read.get(file) ?? null
  }
  const importers = new Map<string, string[]>()
  for (const [file, targets] of graph.imports) for (const target of targets) importers.set(target, [...(importers.get(target) ?? []), file])

  /** The names a file exports, those it passes on included; null when one cannot be known. */
  const exportsOf = (file: string, seen: ReadonlySet<string> = new Set()): Set<string> | null => {
    const module = moduleOf(file)
    if (module === null) return null
    const names = new Set(module.exports.map((entry) => entry.as))
    for (const passed of module.passes) {
      if (passed.as !== null) names.add(passed.as)
      else
        for (const target of graph.resolve(file, passed.from)) {
          if (seen.has(target)) continue
          const through = exportsOf(target, new Set([...seen, file]))
          if (through === null) return null
          for (const name of through) if (name !== 'default') names.add(name)
        }
    }
    return names
  }

  /** What the change itself touches of a changed file: what differs between its two texts. */
  const firstTouch = (file: string): Touched => {
    const none: Touched = { locals: new Set(), exported: new Set(), any: false, runs: false }
    if (!MODULE_SOURCE.test(file)) return { ...none, any: true }
    const then = before.get(file)
    const now = nowOf(file)
    const is = now === null ? null : modulePartsOf(file, now)
    const was = then === undefined ? null : modulePartsOf(file, then)
    // Added or removed, every declaration is touched; unreadable, the file is, whole.
    if ((now !== null && is === null) || (then !== undefined && was === null)) return { ...none, any: true, runs: true }
    const touched = none
    const differ = <T>(of: (module: ModuleParts) => T[], key: (entry: T) => string): T[] => {
      const [a, b] = [was === null ? [] : of(was), is === null ? [] : of(is)]
      const [inA, inB] = [new Set(a.map(key)), new Set(b.map(key))]
      return [...a.filter((entry) => !inB.has(key(entry))), ...b.filter((entry) => !inA.has(key(entry)))]
    }
    for (const part of differ((module) => module.parts, (part) => `${part.names.join(',')}\n${part.text}`)) {
      if (part.effect) touched.runs = true
      for (const name of part.names) touched.locals.add(name)
    }
    for (const binding of differ((module) => module.imports, (entry) => JSON.stringify([entry.local, entry.from, entry.name]))) touched.locals.add(binding.local)
    for (const entry of differ((module) => module.exports, (entry) => JSON.stringify([entry.local, entry.as]))) touched.exported.add(entry.as)
    for (const passed of differ((module) => module.passes, (entry) => JSON.stringify([entry.from, entry.name, entry.as]))) {
      if (passed.as !== null) touched.exported.add(passed.as)
      else
        for (const target of graph.resolve(file, passed.from)) {
          const names = exportsOf(target, new Set([file]))
          if (names === null) touched.any = true
          else for (const name of names) if (name !== 'default') touched.exported.add(name)
        }
    }
    if (differ((module) => module.runs.map((from) => ({ from })), (entry) => entry.from).length > 0) touched.runs = true
    return touched
  }

  /** Adds to a file's touch what its own statements carry on from it. */
  const spread = (file: string, touched: Touched, loadsTouched: (specifier: string) => boolean): void => {
    const module = moduleOf(file)
    if (module === null) {
      touched.any = true
      return
    }
    const done = new Set<Part>()
    for (let grew = true; grew; ) {
      grew = false
      for (const part of module.parts) {
        if (done.has(part)) continue
        if (!part.names.some((name) => touched.locals.has(name)) && ![...touched.locals].some((name) => part.uses.has(name)) && !part.loads.some(loadsTouched)) continue
        done.add(part)
        grew = true
        if (part.effect) touched.runs = true
        for (const name of part.names) touched.locals.add(name)
      }
    }
    for (const entry of module.exports) if (touched.locals.has(entry.local)) touched.exported.add(entry.as)
  }

  const found = new Map<string, Set<string>>()
  for (const start of changed) {
    const touches = new Map<string, Touched>()
    const first = firstTouch(start)
    spread(start, first, () => false)
    if (!MODULE_SOURCE.test(start)) first.any = true
    touches.set(start, first)
    const queue = isTouched(first) ? [start] : []
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const from = touches.get(file) as Touched
      const takes = (name: string): boolean => from.any || from.runs || (name === '*' ? from.exported.size > 0 : from.exported.has(name))
      for (const importer of importers.get(file) ?? []) {
        const module = moduleOf(importer)
        const touched = touches.get(importer) ?? { locals: new Set<string>(), exported: new Set<string>(), any: false, runs: false }
        const size = (): string => `${touched.locals.size} ${touched.exported.size} ${touched.any} ${touched.runs}`
        const was = size()
        const isThis = (specifier: string): boolean => graph.resolve(importer, specifier).includes(file as string)
        if (module === null) touched.any = true
        else {
          if (from.runs) touched.runs = true
          // A stylesheet, or any file loaded for what it does: no name is taken from it.
          if (!MODULE_SOURCE.test(file) && module.runs.some(isThis)) touched.runs = true
          for (const binding of module.imports) if (isThis(binding.from) && takes(binding.name)) touched.locals.add(binding.local)
          for (const passed of module.passes) {
            if (!isThis(passed.from)) continue
            if (passed.as !== null) {
              if (takes(passed.name)) touched.exported.add(passed.as)
            } else if (from.any) touched.any = true
            else for (const name of from.exported) if (name !== 'default') touched.exported.add(name)
          }
          spread(importer, touched, (specifier) => isThis(specifier) && takes('*'))
        }
        touches.set(importer, touched)
        if (isTouched(touched) && size() !== was) queue.push(importer)
      }
    }
    found.set(start, new Set([...touches].filter(([, touched]) => isTouched(touched)).map(([file]) => file)))
  }
  return found
}
