// grimoire · tests for the project's toolchain as Sigma loads it from the app root: Tailwind's default
// palette and scales, and React Native's colour parser.
//   Run:  node tools/sigma/tests/toolchain.test.mjs   (needs npm ci --prefix tools/sigma: the fixture app resolves its toolchain there)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NEEDS_DEPS, sigma, toolchain } from './support.mjs'

test("the palette flattens Tailwind's default colours to `name-shade` → hex, its keywords and deprecated aliases left out", { skip: NEEDS_DEPS }, () => {
  const { palette } = toolchain()
  assert.deepEqual(
    [palette['gray-800'], palette['red-500'], palette.white, palette.black, palette.transparent, palette['lightBlue-500']],
    ['#1f2937', '#ef4444', '#fff', '#000', undefined, undefined],
  )
})

test("the scales turn Tailwind's spacing, radius and border width scales into points at a 14 pt rem", { skip: NEEDS_DEPS }, () => {
  const scales = toolchain().scales(14)
  assert.deepEqual(
    [scales.spacing.slice(0, 8), scales.radius, scales.borderWidth],
    [
      [0, 1, 1.75, 3.5, 5.25, 7, 8.75, 10.5],
      [0, 1.75, 3.5, 5.25, 7, 10.5, 14, 21, 9999],
      [0, 1, 2, 4, 8],
    ],
  )
})

test("the colour parser is the app's own React Native one", { skip: NEEDS_DEPS }, () => {
  const { normalizeColor } = toolchain()
  assert.deepEqual([normalizeColor('#fff'), normalizeColor('tomato'), normalizeColor('nope')], [0xffffffff, 0xff6347ff, null])
})

test('paletteOf keeps shades and hex keywords, and leaves out keywords and deprecated aliases', () => {
  assert.deepEqual(
    sigma.paletteOf({ inherit: 'inherit', white: '#fff', red: { 50: '#fef2f2', 500: '#ef4444' }, lightBlue: { 500: '#0ea5e9' } }),
    { white: '#fff', 'red-50': '#fef2f2', 'red-500': '#ef4444' },
  )
})

test('scalesOf reads rem and px values in points, sorted and unique, and skips the rest', () => {
  assert.deepEqual(
    sigma.scalesOf({ spacing: { px: '1px', 0: '0px', 1: '0.25rem', 2: '0.5rem', auto: 'auto' }, borderRadius: { full: '9999px', md: '0.375rem', lg: '0.5rem' } }, 16),
    { spacing: [0, 1, 4, 8], radius: [6, 8, 9999], borderWidth: [] },
  )
})

test('loadToolchain names the module an app root cannot resolve', () => {
  assert.throws(() => sigma.loadToolchain('/nonexistent-app-root'), /the app at \/nonexistent-app-root does not resolve @react-native\/normalize-colors \(install its dependencies\)/)
})
