// grimoire · tests for the reach by name (spec 2026-12-12-sigma-atomic-update D4): which files' code shows
// a change, following the names it touches and not the files alone.
//   Run:  node tools/sigma/tests/reach-names.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, sigma } from './support.mjs'

const APP = {
  'components/button/button.tsx': `import { View } from "react-native";
import { COLORS } from "@/constants/colors";
import { cn } from "@/utils/cn";

const VARIANTS = { primary: COLORS.brand, secondary: COLORS.warm };

/** The app's button. */
export const Button = ({ variant }) => <View className={cn("p-2")} style={{ backgroundColor: VARIANTS[variant] }} />;
Button.displayName = "Button";

export const LinkButton = () => <View />;

export type ButtonProps = { variant: string };
`,
  'components/button/index.ts': 'export * from "./button";\nexport { Chip } from "./chip";\n',
  'components/button/chip.tsx': 'import { View } from "react-native";\nexport const Chip = () => <View />;\n',
  'components/index.ts': 'export * from "./button";\nexport { Card as Panel } from "./card";\n',
  'components/card.tsx': 'import { Button } from "@/components/button";\nexport const Card = () => <Button variant="primary" />;\nexport const Plain = () => null;\n',
  'constants/colors.ts': 'export const COLORS = { brand: "#1b17fc", warm: "#ff8a65" };\nexport const LIMIT = 3;\n',
  'utils/cn.ts': 'export const cn = (...names) => names.join(" ");\n',
  'utils/theme.ts': 'import { cssInterop } from "nativewind";\nimport { Svg } from "react-native-svg";\nexport const ICON = { className: "style" };\ncssInterop(Svg, ICON);\n',
  'global.css': ':root { --brand: #1b17fc }\n',
  'screens/home.tsx': 'import "../global.css";\nimport { Button } from "@/components";\nexport const Home = () => <Button variant="primary" />;\n',
  'screens/links.tsx': 'import { LinkButton } from "@/components/button";\nexport const Links = () => <LinkButton />;\n',
  'screens/panel.tsx': 'import * as Ui from "@/components";\nexport const Screen = () => <Ui.Panel />;\n',
  'screens/lazy.tsx': 'const { Chip } = require("../components/button/chip");\nexport const Lazy = () => <Chip />;\n',
  'screens/icon.tsx': 'import { ICON } from "../utils/theme";\nexport const Icon = () => ICON;\n',
  'screens/empty.tsx': 'import type { ButtonProps } from "@/components/button";\nexport const Empty = (_: ButtonProps) => null;\n',
}

/** The app written, then changed: every file whose code shows each changed one, sorted. */
const shown = (changes, app = APP) => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-names-'))
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  for (const [file, text] of Object.entries(app)) put(file, text)
  writeFileSync(path.join(root, 'tsconfig.json'), '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }')
  const before = new Map()
  for (const [file, next] of Object.entries(changes)) {
    if (app[file] !== undefined) before.set(file, app[file])
    const text = typeof next === 'function' ? next(app[file]) : next
    if (text === null) rmSync(path.join(root, file))
    else {
      assert.notEqual(text, app[file], `${file} changes`)
      put(file, text)
    }
  }
  const graph = sigma.buildImportGraph(root, { importAlias: '@/', skipAtRoot: [], before })
  const found = sigma.showingFiles(root, graph, Object.keys(changes), before)
  rmSync(root, { recursive: true, force: true })
  return Object.fromEntries([...found].map(([file, files]) => [file, [...files].sort()]))
}

const BUTTON = 'components/button/button.tsx'
const USERS = [BUTTON, 'components/button/index.ts', 'components/card.tsx', 'components/index.ts', 'screens/home.tsx', 'screens/panel.tsx']

test("a component's edit reaches what takes its name, through every index, and not what takes its neighbour", { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(shown({ [BUTTON]: (text) => text.replace('"p-2"', '"p-3"') })[BUTTON], USERS)
  assert.deepEqual(shown({ [BUTTON]: (text) => text.replace('secondary: COLORS.warm', 'secondary: COLORS.brand') })[BUTTON], USERS, 'a constant it reads')
  assert.deepEqual(shown({ [BUTTON]: (text) => text.replace('displayName = "Button"', 'displayName = "Cta"') })[BUTTON], USERS, 'what is set on it')
  assert.deepEqual(shown({ [BUTTON]: (text) => text.replace('LinkButton = () => <View />', 'LinkButton = () => <View focusable />') })[BUTTON], [BUTTON, 'components/button/index.ts', 'components/index.ts', 'screens/links.tsx', 'screens/panel.tsx'], 'the neighbour: a module taken whole takes it too')
})

test('a comment, a type and formatting around the statements touch nothing', { skip: NEEDS_DEPS }, () => {
  for (const edit of [(text) => text.replace("The app's button.", 'The button.'), (text) => text.replace('variant: string };', 'variant: string; wide?: boolean };'), (text) => `\n\n${text}`]) assert.deepEqual(shown({ [BUTTON]: edit })[BUTTON], [])
})

test('a value is followed through the constants that read it, and an export nothing takes reaches its index alone', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(shown({ 'constants/colors.ts': (text) => text.replace('#1b17fc', '#0000ff') })['constants/colors.ts'], ['constants/colors.ts', ...USERS].sort())
  assert.deepEqual(shown({ 'constants/colors.ts': (text) => text.replace('LIMIT = 3', 'LIMIT = 4') })['constants/colors.ts'], ['constants/colors.ts'])
  assert.deepEqual(shown({ 'components/card.tsx': (text) => text.replace('Plain = () => null', 'Plain = () => 1') })['components/card.tsx'], ['components/card.tsx'])
})

test('a require, a deleted file and an export renamed in an index are followed too', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(shown({ 'components/button/chip.tsx': (text) => text.replace('<View />', '<View focusable />') })['components/button/chip.tsx'], ['components/button/chip.tsx', 'components/button/index.ts', 'components/index.ts', 'screens/lazy.tsx', 'screens/panel.tsx'])
  assert.deepEqual(shown({ 'components/card.tsx': null })['components/card.tsx'], ['components/card.tsx', 'components/index.ts', 'screens/panel.tsx'])
  assert.deepEqual(shown({ 'components/index.ts': (text) => text.replace('Card as Panel', 'Card as Sheet') })['components/index.ts'], ['components/index.ts', 'screens/panel.tsx'])
})

test('what runs when a file loads reaches every file that loads it: a stylesheet, a styled component, an effect', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(shown({ 'global.css': ':root { --brand: #0000ff }\n' })['global.css'], ['global.css', 'screens/home.tsx'])
  assert.deepEqual(shown({ 'utils/theme.ts': (text) => text.replace('"style"', '"color"') })['utils/theme.ts'], ['screens/icon.tsx', 'utils/theme.ts'])
  assert.deepEqual(shown({ 'components/card.tsx': (text) => `${text}register(Card);\n` })['components/card.tsx'], ['components/card.tsx', 'components/index.ts', 'screens/home.tsx', 'screens/panel.tsx'])
})

test('a file that does not read counts whole: every file the import graph ties to it shows it, a type import too', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(shown({ 'utils/cn.ts': 'export const cn = (\n' })['utils/cn.ts'], ['utils/cn.ts', ...USERS, 'screens/links.tsx', 'screens/empty.tsx'].sort())
})
