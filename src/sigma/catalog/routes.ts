import type TS from 'typescript'
import { ts } from '../ts-api.ts'
import { isStoryFile, isTestFile, type Project } from './project.ts'
import type { ScreenPresentation } from './types.ts'

const PRESENTATIONS: ScreenPresentation[] = [
  'modal',
  'transparentModal',
  'containedModal',
  'containedTransparentModal',
  'fullScreenModal',
  'formSheet',
  'pageSheet',
]

const routeStem = (file: string): string => file.replace(/\.tsx?$/, '')

/** A route file's path segments below the routes folder `dir`, extension dropped. */
const routeSegments = (file: string, dir: string): string[] =>
  routeStem(file)
    .slice(dir.length + 1)
    .split('/')
const baseName = (file: string): string => file.split('/').pop() ?? file
const isGroup = (segment: string): boolean => /^\(.+\)$/.test(segment)

/**
 * Whether a file of the routes folder `dir` is a screen. A file-based router
 * (expo-router) serves every file of it as a route except layouts (`_layout`),
 * the `+` files (`+not-found`, `+html`, `+native-intent`, …) and what is not
 * source of the app (tests).
 */
export const isRouteFile = (file: string, dir: string): boolean =>
  file.startsWith(`${dir}/`) && !isTestFile(file) && !isStoryFile(file) && !baseName(file).startsWith('_layout') && !baseName(file).startsWith('+')

/** `app/(app)/chat/[id].tsx` → `/chat/[id]` (routes folder `app`): groups and a trailing `index` are no path segment. */
export const routePathOf = (file: string, dir: string): string => {
  const segments = routeSegments(file, dir).filter((segment) => !isGroup(segment))
  if (segments[segments.length - 1] === 'index') segments.pop()
  return `/${segments.join('/')}`
}

/**
 * The folder or group a route lives in, below the app's root group:
 * `app/(app)/(tabs)/chat.tsx` → `tabs`, `app/auth/login.tsx` → `auth`. A route
 * with no folder of its own (`app/(app)/guild.tsx`) is `standalone`.
 */
export const areaCandidateOf = (file: string, dir: string): string => {
  const segments = routeSegments(file, dir)
  const rest = isGroup(segments[0] ?? '') ? segments.slice(1) : segments
  const first = rest.length > 1 ? (rest[0] as string) : 'standalone'
  return isGroup(first) ? first.slice(1, -1) : first
}

/** The groups a route sits in, below the app's root group: no path segment, but they tell routes of one path apart. */
export const groupsOf = (file: string, dir: string): string[] => {
  const folders = routeSegments(file, dir).slice(0, -1)
  return (isGroup(folders[0] ?? '') ? folders.slice(1) : folders).filter(isGroup).map((group) => group.slice(1, -1))
}

type Registration = { dir: string; name: string; presentation: string | null }

const routeStringOf = (node: TS.Node | undefined): string | null =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null

/** The `<Stack.Screen name="…" options={{ presentation: "…" }} />` elements of a layout. */
const registrationsOf = (project: Project, layout: string): Registration[] => {
  const dir = layout.split('/').slice(0, -1).join('/')
  const found: Registration[] = []
  const visit = (node: TS.Node): void => {
    const element = ts.isJsxSelfClosingElement(node) ? node : ts.isJsxOpeningElement(node) ? node : null
    if (element && element.tagName.getText().endsWith('.Screen')) {
      let name: string | null = null
      let presentation: string | null = null
      for (const attribute of element.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue
        const initializer = attribute.initializer
        const expression = initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer
        if (attribute.name.getText() === 'name') name = routeStringOf(expression)
        if (attribute.name.getText() === 'options' && expression && ts.isObjectLiteralExpression(expression)) {
          for (const property of expression.properties) {
            if (ts.isPropertyAssignment(property) && property.name.getText() === 'presentation') presentation = routeStringOf(property.initializer)
          }
        }
      }
      if (name !== null) found.push({ dir, name, presentation })
    }
    ts.forEachChild(node, visit)
  }
  visit(project.source(layout))
  return found
}

/**
 * Per route file, the modal or sheet presentation its layouts give it. A layout
 * names a route or a whole folder (`name="(picker-modal)"`); the outermost
 * layout that presents the route as a modal decides.
 */
export const presentationsOf = (project: Project, routes: string[], dir: string): Map<string, ScreenPresentation> => {
  const registrations = project.files
    .filter((file) => file.startsWith(`${dir}/`) && baseName(file).startsWith('_layout'))
    .flatMap((layout) => registrationsOf(project, layout))
  const presentations = new Map<string, ScreenPresentation>()
  for (const route of routes) {
    const matching = registrations.filter((r) => route.startsWith(`${r.dir}/`) && registers(r, route)).sort((a, b) => a.dir.length - b.dir.length)
    const modal = matching.find((r) => (PRESENTATIONS as string[]).includes(r.presentation ?? ''))
    if (modal) presentations.set(route, modal.presentation as ScreenPresentation)
  }
  return presentations
}

/** Whether a layout's `<Screen name>` stands for the route: the file itself, its `index`, or a folder above it. */
const registers = (registration: Registration, route: string): boolean => {
  const relative = routeStem(route.slice(registration.dir.length + 1))
  return relative === registration.name || relative === `${registration.name}/index` || relative.startsWith(`${registration.name}/`)
}
