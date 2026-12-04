// grimoire · tests for `sigma build`'s routes and story ids: which files of the routes folder are
// screens, their URL path, area and groups, and Storybook's story ids.
//   Run:  node tools/sigma/tests/routes.test.mjs
// Pure functions over paths and names: no project is read, no dependency needed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { areaCandidateOf, groupsOf, isRouteFile, routePathOf, storyId, storyNameFromExport } = sigma

for (const [file, expected] of [
  ['app/(app)/orbit.tsx', true],
  ['app/auth/login.tsx', true],
  ['app/(app)/chat/[id].tsx', true],
  ['app/(app)/_layout.tsx', false],
  ['app/_layout.tsx', false],
  ['app/+not-found.tsx', false],
  ['app/+html.tsx', false],
  ['app/+native-intent.tsx', false],
  ['app/(app)/__tests__/orbit.test.tsx', false],
  ['app/(app)/orbit.test.tsx', false],
  ['components/atoms/pill/pill.tsx', false],
]) {
  test(`isRouteFile: ${file} → ${expected}`, () => {
    assert.equal(isRouteFile(file, 'app'), expected)
  })
}

test('isRouteFile: the routes folder is the one the config names', () => {
  assert.equal(isRouteFile('src/routes/home.tsx', 'src/routes'), true)
  assert.equal(isRouteFile('app/home.tsx', 'src/routes'), false)
})

for (const [file, expected] of [
  ['app/(app)/(tabs)/index.tsx', '/'],
  ['app/(app)/(tabs)/chat.tsx', '/chat'],
  ['app/(app)/(address-picker-modal)/address-picker.tsx', '/address-picker'],
  ['app/(app)/admin/index.tsx', '/admin'],
  ['app/(app)/admin/reports/[id].tsx', '/admin/reports/[id]'],
  ['app/(app)/chat/direct/[userId].tsx', '/chat/direct/[userId]'],
  ['app/account-suspended.tsx', '/account-suspended'],
  ['app/auth/index.tsx', '/auth'],
]) {
  test(`routePathOf: ${file} → ${expected}`, () => {
    assert.equal(routePathOf(file, 'app'), expected)
  })
}

test('routePathOf: a routes folder of two segments is no path segment', () => {
  assert.equal(routePathOf('src/routes/(app)/chat/[id].tsx', 'src/routes'), '/chat/[id]')
})

for (const [file, expected] of [
  ['app/(app)/(tabs)/chat.tsx', 'tabs'],
  ['app/(app)/(menu)/rules.tsx', 'menu'],
  ['app/(app)/admin/entitlements/premium.tsx', 'admin'],
  ['app/auth/login.tsx', 'auth'],
  ['app/(app)/orbit.tsx', 'standalone'],
  ['app/priming.tsx', 'standalone'],
  ['app/(app)/(address-picker-modal)/address-picker.tsx', 'address-picker-modal'],
]) {
  test(`areaCandidateOf: ${file} → ${expected}`, () => {
    assert.equal(areaCandidateOf(file, 'app'), expected)
  })
}

for (const [file, expected] of [
  ['app/(app)/(tabs)/chat.tsx', ['tabs']],
  ['app/(app)/(edit-orbit)/[id].tsx', ['edit-orbit']],
  ['app/(app)/admin/reports/[id].tsx', []],
  ['app/(app)/orbit.tsx', []],
  ['app/auth/login.tsx', []],
]) {
  test(`groupsOf: ${file} → ${JSON.stringify(expected)}`, () => {
    assert.deepEqual(groupsOf(file, 'app'), expected)
  })
}

for (const [title, exportName, id] of [
  ['Atoms/Pill', 'Time', 'atoms-pill--time'],
  ['Atoms/Pill', 'XP', 'atoms-pill--xp'],
  ['Molecules/AchievementToggleTabs', 'TrophiesSelected', 'molecules-achievementtoggletabs--trophies-selected'],
  ['Screens/OrbitDetail/Locked', 'Locked', 'screens-orbitdetail-locked--locked'],
  ['Molecules/Card', 'MyOrbitsPublic', 'molecules-card--my-orbits-public'],
  ['Atoms/Level', 'Step2Done', 'atoms-level--step-2-done'],
  ['Atoms/Text', 'XPValue', 'atoms-text--xp-value'],
]) {
  test(`storyId: ${title} / ${exportName} is ${id}`, () => {
    assert.equal(storyId(title, exportName), id)
  })
}

test('storyNameFromExport spells an export name out as words', () => {
  assert.equal(storyNameFromExport('TranslatedDefaults'), 'Translated Defaults')
})
