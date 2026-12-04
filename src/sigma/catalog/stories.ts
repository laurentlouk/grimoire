import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { isStoryFile, type Project } from './project.ts'
import { storyId, storyNameFromExport } from './story-id.ts'

export type FoundStory = {
  storyId: string
  exportName: string
  name: string
  /** Meta args, then the story's own, as source text. */
  args: Record<string, string>
}

export type FoundStoryFile = {
  file: string
  /** `title` of the default export, or null when it has none. */
  title: string | null
  /** The symbol `component` of the meta resolves to, or null when it has none. */
  component: TS.Symbol | null
  /** Name `component` is written with, when it does not resolve to a declaration (a stale import). */
  unresolvedComponent: string | null
  stories: FoundStory[]
}

const storyUnwrap = (node: TS.Expression | undefined): TS.Expression | undefined => {
  let current = node
  while (current && (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current))) current = current.expression
  return current
}

const propertyName = (property: TS.ObjectLiteralElementLike): string | null =>
  property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : null

const objectProperty = (object: TS.ObjectLiteralExpression, name: string): TS.Expression | undefined => {
  for (const property of object.properties) {
    if (propertyName(property) !== name) continue
    if (ts.isPropertyAssignment(property)) return property.initializer
    if (ts.isShorthandPropertyAssignment(property)) return property.name
  }
  return undefined
}

const argsOf = (object: TS.ObjectLiteralExpression): Record<string, string> => {
  const args: Record<string, string> = {}
  const literal = storyUnwrap(objectProperty(object, 'args'))
  if (!literal || !ts.isObjectLiteralExpression(literal)) return args
  for (const property of literal.properties) {
    const name = propertyName(property)
    if (name === null) continue
    args[name] = ts.isShorthandPropertyAssignment(property)
      ? property.name.text
      : ts.isPropertyAssignment(property)
        ? property.initializer.getText().replace(/\s+/g, ' ').trim()
        : '(method)'
  }
  return args
}

const storyStringOf = (node: TS.Expression | undefined): string | null =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null

const aliasTarget = (checker: TS.TypeChecker, symbol: TS.Symbol): TS.Symbol => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol)

/** The object literal a default export stands for, through `const meta = {...}; export default meta`. */
const metaObject = (checker: TS.TypeChecker, source: TS.SourceFile): TS.ObjectLiteralExpression | null => {
  for (const statement of source.statements) {
    if (!ts.isExportAssignment(statement) || statement.isExportEquals) continue
    let expression = storyUnwrap(statement.expression)
    if (expression && ts.isIdentifier(expression)) {
      const declaration = checker.getSymbolAtLocation(expression)?.valueDeclaration
      expression = declaration && ts.isVariableDeclaration(declaration) ? storyUnwrap(declaration.initializer) : undefined
    }
    return expression && ts.isObjectLiteralExpression(expression) ? expression : null
  }
  return null
}

/** Reads every `*.stories.tsx` file: its title, the component its meta names, and its stories. */
export const findStories = (project: Project): FoundStoryFile[] => {
  const { checker } = project
  return project.files.filter(isStoryFile).map((file) => {
    const source = project.source(file)
    const meta = metaObject(checker, source)
    const title = meta ? storyStringOf(objectProperty(meta, 'title')) : null
    const componentNode = meta ? storyUnwrap(objectProperty(meta, 'component')) : undefined
    const componentSymbol = componentNode
      ? checker.getSymbolAtLocation(ts.isPropertyAccessExpression(componentNode) ? componentNode.name : componentNode)
      : undefined
    const resolved = componentSymbol ? aliasTarget(checker, componentSymbol) : null
    const metaArgs = meta ? argsOf(meta) : {}
    const stories: FoundStory[] = []
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue
        const exportName = declaration.name.text
        const object = storyUnwrap(declaration.initializer)
        const literal = object && ts.isObjectLiteralExpression(object) ? object : null
        stories.push({
          storyId: storyId(title ?? '', exportName),
          exportName,
          name: (literal && storyStringOf(objectProperty(literal, 'name'))) ?? storyNameFromExport(exportName),
          args: { ...metaArgs, ...(literal ? argsOf(literal) : {}) },
        })
      }
    }
    return {
      file,
      title,
      component: resolved?.declarations ? resolved : null,
      unresolvedComponent: componentNode && !resolved?.declarations ? componentNode.getText() : null,
      stories,
    }
  })
}
