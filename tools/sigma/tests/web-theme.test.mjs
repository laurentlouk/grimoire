// grimoire · tests for a web app's declared tokens: Tailwind 4's `@theme`, read with the project's
// own toolchain when it has one and parsed otherwise, and fluid values resolved per viewport.
//   Run:  node tools/sigma/tests/web-theme.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { FIXTURES, NEEDS_DEPS, sigma } from './support.mjs'

const WEB_APP = path.join(FIXTURES, 'web-app')

test('parseThemeTokens reads every @theme variable of a stylesheet, comments and line breaks dropped', () => {
  const css = `@import 'tailwindcss';
/* not a token: --color-nope: red; */
@theme {
  --color-ink: #111827;
  /* the hero */
  --text-hero: clamp(34px,
    min(6.1vw, 11svh), 118px);
  --text-hero--line-height: 1;
}
.not-theme { --color-x: blue; }
@theme inline {
  --font-display: "Inter", sans-serif;
}`
  assert.deepEqual(sigma.parseThemeTokens(css, 'src/styles/app.css'), [
    { name: '--color-ink', value: '#111827', file: 'src/styles/app.css' },
    { name: '--text-hero', value: 'clamp(34px, min(6.1vw, 11svh), 118px)', file: 'src/styles/app.css' },
    { name: '--text-hero--line-height', value: '1', file: 'src/styles/app.css' },
    { name: '--font-display', value: '"Inter", sans-serif', file: 'src/styles/app.css' },
  ])
})

test('evaluateCssLength resolves a length as the browser does at a viewport: clamp, min, max, calc, units, variables', () => {
  const at = (width, height, vars = {}) => ({ width, height, rem: 16, vars })
  assert.deepEqual(
    [
      sigma.evaluateCssLength('clamp(34px, min(6.1vw, 11svh), 118px)', at(390, 844)),
      sigma.evaluateCssLength('clamp(34px, min(6.1vw, 11svh), 118px)', at(1440, 900)),
      sigma.evaluateCssLength('clamp(34px, min(6.1vw, 11svh), 118px)', at(2560, 1440)),
      sigma.evaluateCssLength('calc(var(--text-brand) * 0.72)', at(1440, 900, { '--text-brand': 'clamp(40px, min(8.75vw, 15.5svh), 168px)' })),
      sigma.evaluateCssLength('max(1rem, 2vh - 4px)', at(390, 844)),
      sigma.evaluateCssLength('0.25rem', at(390, 844)),
      sigma.evaluateCssLength('1.1', at(390, 844)),
      sigma.evaluateCssLength('#111827', at(390, 844)),
    ],
    [34, 87.84, 118, 90.72, 16, 4, null, null],
  )
})

test('fluidTokens lists each declared value that depends on the viewport, resolved at every captured one', () => {
  const tokens = [
    { name: '--color-ink', value: '#111827', file: 'a.css' },
    { name: '--text-hero', value: 'clamp(34px, min(6.1vw, 11svh), 118px)', file: 'a.css' },
    { name: '--text-brand-forced', value: 'calc(var(--text-hero) * 0.5)', file: 'a.css' },
  ]
  assert.deepEqual(
    sigma.fluidTokens(tokens, [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ], 16),
    [
      { name: '--text-hero', formula: 'clamp(34px, min(6.1vw, 11svh), 118px)', file: 'a.css', values: [{ viewport: '390×844', px: 34 }, { viewport: '1440×900', px: 87.84 }] },
      { name: '--text-brand-forced', formula: 'calc(var(--text-hero) * 0.5)', file: 'a.css', values: [{ viewport: '390×844', px: 17 }, { viewport: '1440×900', px: 43.92 }] },
    ],
  )
})

test('loadWebToolchain parses @theme when the app has no Tailwind 4 toolchain, and names the palette and scales', { skip: NEEDS_DEPS }, async () => {
  const toolchain = await sigma.loadWebToolchain(WEB_APP, ['src/styles/app.css'])
  assert.equal(toolchain.themeSource, 'parsed')
  assert.deepEqual(toolchain.declared, [
    { name: '--color-ink', value: '#111827', file: 'src/styles/app.css' },
    { name: '--color-paper', value: '#fafafa', file: 'src/styles/app.css' },
    { name: '--text-hero', value: 'clamp(32px, 6vw, 72px)', file: 'src/styles/app.css' },
    { name: '--text-hero--line-height', value: '1.1', file: 'src/styles/app.css' },
  ])
  assert.equal(toolchain.palette['red-500'], '#ef4444')
  const scales = toolchain.scales(16)
  assert.deepEqual(
    { spacing: [2, 4, 6, 8, 52, 384].map((value) => scales.spacing.includes(value)), off: scales.spacing.includes(5), borderWidth: scales.borderWidth.slice(0, 4), fullRadius: scales.radius.includes(9999) },
    { spacing: [true, true, true, true, true, true], off: false, borderWidth: [1, 2, 3, 4], fullRadius: true },
  )
  assert.equal(toolchain.normalizeColor('oklch(0.5 0 0)'), sigma.parseCssColor('oklch(0.5 0 0)'))
})
