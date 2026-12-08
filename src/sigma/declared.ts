// ════════════════════════════════════════════════════════════════════════════
//  sigma · the states an app's code declares, read without a device
// ════════════════════════════════════════════════════════════════════════════
//
//  What a capture of the app would capture, as the gate needs it to tell a state a change adds from
//  one it removes (reach.ts `current`). Read from the code and the capture config alone:
//    • a React Native app: every story of its stories files, by Storybook's id (catalog/stories.ts
//      reads them as the board does), and, when its capture config captures its routes, the route
//      plan (drivers/rn/route-states.ts), the routes journalled as not captured included;
//    • a web app: the web plan (drivers/web/states.ts), the capture's own, the pages it journals as
//      not captured included (one that needs data, or a dynamic one no scenario fills).

import { findStories } from './catalog/stories.ts'
import { openProject } from './catalog/project.ts'
import { readAnyCaptureConfig, readBuildConfig } from './config.ts'
import { appDataForCapture } from './data/data-config.ts'
import { loadTypeScript } from './deps.ts'
import { routePlanOf } from './drivers/rn/route-states.ts'
import { webPlanOf } from './drivers/web/states.ts'
import type { HubApp } from './hub.ts'
import type { DeclaredState } from './reach.ts'
import { byCodePoint } from './types.ts'

/** The states the code of `app` declares, by id; none for an app with no capture config (nothing captures it). */
export async function declaredStates(app: HubApp, hubDir: string): Promise<DeclaredState[]> {
  if (app.captureConfig === null) return []
  const capture = readAnyCaptureConfig(app.captureConfig, hubDir)
  const sorted = (states: DeclaredState[]): DeclaredState[] => states.sort((a, b) => byCodePoint(a.id, b.id) || byCodePoint(a.file, b.file))
  if (capture.platform === 'web') {
    const found = appDataForCapture(hubDir, app.captureConfig)
    const { plan } = webPlanOf(app.root, capture.config, found === null ? null : { hub: hubDir, entries: found.data }, () => {})
    // A page the capture leaves out is journalled (quarantined, with why): a state of the board too.
    return sorted([...plan.states, ...plan.skipped].map((state): DeclaredState => ({ id: state.id, file: state.file, kind: 'route' })))
  }
  await loadTypeScript()
  const layout = readBuildConfig(app.buildConfig)
  const project = openProject(app.root, { skipAtRoot: layout.skipAtRoot, importAlias: layout.importAlias === '' ? null : layout.importAlias, storiesOnly: true })
  const stories = findStories(project).flatMap((file) => file.stories.map((story): DeclaredState => ({ id: story.storyId, file: file.file, kind: 'story' })))
  const routes = capture.config.routes
  if (routes === undefined) return sorted(stories)
  const { plan } = routePlanOf(app.root, routes)
  // A route journalled as not captured is a state of the board too (quarantined, with why).
  const planned = [...plan.states, ...plan.skipped.filter((route) => route.journal)]
  return sorted([...stories, ...planned.map((route): DeclaredState => ({ id: route.id, file: route.file, kind: 'route' }))])
}
