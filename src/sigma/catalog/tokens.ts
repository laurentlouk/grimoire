import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { byCodePoint } from '../types.ts'
import type { TokenUsage } from './types.ts'

const CLASS_HELPERS = new Set(['cn', 'clsx', 'twMerge', 'classNames', 'cva'])
const CLASS_TOKEN = /^[!\-a-zA-Z0-9[][\w\-:/.[\]%#()!,@&>*=+'"]*$/
const COLOR = /^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla)\(.*\))$/i
const STYLE_ATTRIBUTE = /^(style|[a-zA-Z]+Style)$/
const CLASS_ATTRIBUTE = /^(className|[a-zA-Z]+ClassName)$/

const isStringy = (node: TS.Node): node is TS.StringLiteral | TS.NoSubstitutionTemplateLiteral | TS.TemplateHead | TS.TemplateMiddle | TS.TemplateTail =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)

/** An equality operator: the strings it compares are no class. */
const isComparison = (kind: TS.SyntaxKind): boolean =>
  kind === ts.SyntaxKind.EqualsEqualsToken ||
  kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
  kind === ts.SyntaxKind.ExclamationEqualsToken ||
  kind === ts.SyntaxKind.ExclamationEqualsEqualsToken

/** Every string (and template fragment) under `node`. */
const stringsUnder = (node: TS.Node, into: string[]): void => {
  // `variant === "XP" && "font-bold"`: the compared string is no class.
  if (ts.isBinaryExpression(node) && isComparison(node.operatorToken.kind)) return
  if (isStringy(node)) into.push(node.text)
  ts.forEachChild(node, (child) => stringsUnder(child, into))
}

const addClasses = (texts: string[], into: Set<string>): void => {
  for (const text of texts)
    for (const token of text.split(/\s+/)) {
      if (CLASS_TOKEN.test(token) && !/[-:]$/.test(token)) into.add(token)
    }
}

const literalValue = (node: TS.Expression): string | null => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return node.text
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) return `-${node.operand.text}`
  if (node.kind === ts.SyntaxKind.TrueKeyword) return 'true'
  if (node.kind === ts.SyntaxKind.FalseKeyword) return 'false'
  return null
}

/** Properties with a literal value in a style object, nested objects as `parent.child`. */
const styleLiterals = (object: TS.ObjectLiteralExpression, prefix: string, into: Map<string, { property: string; value: string }>): void => {
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) continue
    if (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)) continue
    const name = `${prefix}${property.name.text}`
    if (ts.isObjectLiteralExpression(property.initializer)) {
      styleLiterals(property.initializer, `${name}.`, into)
      continue
    }
    const value = literalValue(property.initializer)
    if (value !== null) into.set(`${name}\0${value}`, { property: name, value })
  }
}

/** Style objects under a `style` attribute: the literal, or the literals inside an array / conditional. */
const styleObjectsUnder = (node: TS.Node, found: TS.ObjectLiteralExpression[]): void => {
  if (ts.isObjectLiteralExpression(node)) {
    found.push(node)
    return
  }
  ts.forEachChild(node, (child) => styleObjectsUnder(child, found))
}

/** What a file's source says about its look: class names, literal style values, colour literals. */
export const tokensOf = (source: TS.SourceFile): TokenUsage => {
  const classes = new Set<string>()
  const styles = new Map<string, { property: string; value: string }>()
  const colors = new Set<string>()
  const objects: TS.ObjectLiteralExpression[] = []

  const visit = (node: TS.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isStringLiteral(node) && COLOR.test(node.text)) {
      colors.add(/^#/.test(node.text) ? node.text.toLowerCase() : node.text)
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText()
      if (CLASS_ATTRIBUTE.test(name)) {
        const texts: string[] = []
        stringsUnder(node.initializer, texts)
        addClasses(texts, classes)
      } else if (STYLE_ATTRIBUTE.test(name)) {
        styleObjectsUnder(node.initializer, objects)
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : null
      if (callee && CLASS_HELPERS.has(callee)) {
        const texts: string[] = []
        for (const argument of node.arguments) stringsUnder(argument, texts)
        addClasses(texts, classes)
      }
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.getText() === 'StyleSheet.create') {
        const argument = node.arguments[0]
        if (argument && ts.isObjectLiteralExpression(argument)) {
          for (const entry of argument.properties)
            if (ts.isPropertyAssignment(entry) && ts.isObjectLiteralExpression(entry.initializer)) objects.push(entry.initializer)
        }
      }
    }
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && CLASS_ATTRIBUTE.test(node.name.text)) {
      const texts: string[] = []
      stringsUnder(node.initializer, texts)
      addClasses(texts, classes)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  for (const object of objects) styleLiterals(object, '', styles)

  return {
    classes: [...classes].sort(byCodePoint),
    styles: [...styles.values()].sort((a, b) => byCodePoint(a.property, b.property) || byCodePoint(a.value, b.value)),
    colors: [...colors].sort(byCodePoint),
  }
}
