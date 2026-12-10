// grimoire · tests for the tokens a project's code declares on purpose: its text variants, embedded fonts,
// Tailwind colours and colour constants, read from the files its build config names.
//   Run:  node tools/sigma/tests/declared-tokens.test.mjs   (needs npm ci --prefix tools/sigma: the compiler API)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FIXTURE_LAYOUT, HAS_DEPS, NEEDS_DEPS, sigma } from './support.mjs'

const ts = HAS_DEPS ? await sigma.loadTypeScript({ install: false }) : null

const source = (code, name = 'x.ts') => ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true)

const TYPOGRAPHY = `
  export const TextTypography = {
    "heading-1": { fontFamily: "Montserrat", fontSize: 21, lineHeight: 28, fontWeight: "600" },
    "body-2": { fontFamily: "Montserrat", fontSize: 10, fontWeight: "500", letterSpacing: -0.2 },
  } satisfies Record<string, TextStyle>;
`
const typographyOf = (file) => [
  { name: 'heading-1', file, style: { fontFamily: 'Montserrat', fontSize: 21, fontWeight: '600', lineHeight: 28, letterSpacing: null } },
  { name: 'body-2', file, style: { fontFamily: 'Montserrat', fontSize: 10, fontWeight: '500', lineHeight: null, letterSpacing: -0.2 } },
]

test("textStylesOf reads each Text variant's typography from the object the atom exports, as declared", { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(sigma.textStylesOf(source(TYPOGRAPHY), 'components/atoms/text/text.tsx', 'TextTypography'), typographyOf('components/atoms/text/text.tsx'))
})

test('textStylesOf reads the object the config names, and nothing from another', { skip: NEEDS_DEPS }, () => {
  const renamed = TYPOGRAPHY.replace('TextTypography', 'Variants')
  assert.deepEqual(
    [sigma.textStylesOf(source(renamed), 'ui/text.tsx', 'Variants'), sigma.textStylesOf(source(renamed), 'ui/text.tsx', 'TextTypography')],
    [typographyOf('ui/text.tsx'), []],
  )
})

test('fontFacesOf lists every font the app embeds, with its family, weight and slant from the file name, and the names it is also registered under', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    sigma.fontFacesOf(
      source(
        `module.exports = { plugins: [["expo-font", { fonts: [
            "./assets/fonts/SpaceMono-Regular.ttf",
            "./assets/fonts/Montserrat/Montserrat-Medium.ttf",
            "./assets/fonts/Montserrat/Montserrat-BlackItalic.ttf",
            "./assets/fonts/Montserrat/Montserrat-Black.ttf",
          ] }]] };`,
        'app.config.js',
      ),
      source(
        `const fontMap = {
            SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf") as string,
            MontSerratBlack: require("../assets/fonts/Montserrat/Montserrat-Black.ttf") as string,
          };`,
        'app/_layout.tsx',
      ),
    ),
    [
      { file: 'assets/fonts/Montserrat/Montserrat-Black.ttf', family: 'Montserrat', weight: 900, italic: false, registeredAs: ['MontSerratBlack'] },
      { file: 'assets/fonts/Montserrat/Montserrat-BlackItalic.ttf', family: 'Montserrat', weight: 900, italic: true, registeredAs: [] },
      { file: 'assets/fonts/Montserrat/Montserrat-Medium.ttf', family: 'Montserrat', weight: 500, italic: false, registeredAs: [] },
      { file: 'assets/fonts/SpaceMono-Regular.ttf', family: 'SpaceMono', weight: 400, italic: false, registeredAs: ['SpaceMono'] },
    ],
  )
})

test('tailwindColorsOf reads the colours the Tailwind config adds, nested names joined with a dash', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    sigma.tailwindColorsOf(
      source(`
          module.exports = { theme: { extend: { colors: {
            gold: "#FFD700",
            "level-gold": "#f0e2a6",
            brand: { DEFAULT: "#123456", soft: "#abcdef" },
          } } } } satisfies Config;
        `),
      'tailwind.config.ts',
    ),
    [
      { name: 'gold', value: '#FFD700', file: 'tailwind.config.ts' },
      { name: 'level-gold', value: '#f0e2a6', file: 'tailwind.config.ts' },
      { name: 'brand', value: '#123456', file: 'tailwind.config.ts' },
      { name: 'brand-soft', value: '#abcdef', file: 'tailwind.config.ts' },
    ],
  )
})

test('colorConstantsOf names every colour an exported constant declares, by its path, and reads gradient stop lists as ramps', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    sigma.colorConstantsOf(
      source(`
          const tint = "#111";
          export const ERROR_TEXT_COLOR = "#FF5A5A";
          export const SURFACES = ["#111111", "rgba(0, 0, 0, 0.5)"] as const;
          export const Colors = { dark: { text: "#ECEDEE", tint } };
          export const RAMP = [
            { offset: "0%", stopColor: "#EE99F7", stopOpacity: 1 },
            { offset: "50%", stopColor: "#AD70FF", stopOpacity: 0.73 },
          ];
          export const GRADIENT = { cx: "0", stops: [{ offset: "0%", stopColor: "#FFC5ED" }, { offset: "100%", stopColor: "#FBFF31" }] };
          export const LABEL = "hello";
        `),
      'constants/x.ts',
    ),
    {
      colors: [
        { name: 'ERROR_TEXT_COLOR', value: '#FF5A5A', file: 'constants/x.ts' },
        { name: 'SURFACES[0]', value: '#111111', file: 'constants/x.ts' },
        { name: 'SURFACES[1]', value: 'rgba(0, 0, 0, 0.5)', file: 'constants/x.ts' },
        { name: 'Colors.dark.text', value: '#ECEDEE', file: 'constants/x.ts' },
      ],
      ramps: [
        { name: 'RAMP', file: 'constants/x.ts', stops: ['#EE99F7', '#AD70FF'] },
        { name: 'GRADIENT.stops', file: 'constants/x.ts', stops: ['#FFC5ED', '#FBFF31'] },
      ],
    },
  )
})

/** An app whose token files sit where `files` says. */
const appWith = (files) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'declared-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

test('readDeclaredTokens reads each token file from where the build config says, the constants folder file by file in name order', { skip: NEEDS_DEPS }, () => {
  const root = appWith({
    'ui/typography.tsx': TYPOGRAPHY.replace('TextTypography', 'Variants'),
    'config/app.ts': 'export default { plugins: [["expo-font", { fonts: ["./static/fonts/Inter-Bold.ttf"] }]] };',
    'src/root.tsx': 'const fonts = { InterBold: require("../static/fonts/Inter-Bold.ttf") };',
    'styles/tw.ts': 'export default { theme: { colors: { ink: "#101010" } } };',
    'palette/b.ts': 'export const B = "#bbbbbb";',
    'palette/a.ts': 'export const A = "#aaaaaa";',
    'palette/a.test.ts': 'export const T = "#cccccc";',
  })
  const files = {
    ...FIXTURE_LAYOUT.tokens,
    textStyles: { file: 'ui/typography.tsx', export: 'Variants' },
    appConfig: 'config/app.ts',
    rootLayout: 'src/root.tsx',
    tailwindConfig: 'styles/tw.ts',
    constantsDir: 'palette',
  }
  assert.deepEqual(sigma.readDeclaredTokens(root, files), {
    textStyles: typographyOf('ui/typography.tsx'),
    fonts: [{ file: 'static/fonts/Inter-Bold.ttf', family: 'Inter', weight: 700, italic: false, registeredAs: ['InterBold'] }],
    tailwindColors: [{ name: 'ink', value: '#101010', file: 'styles/tw.ts' }],
    constantColors: [
      { name: 'A', value: '#aaaaaa', file: 'palette/a.ts' },
      { name: 'B', value: '#bbbbbb', file: 'palette/b.ts' },
    ],
    ramps: [],
  })
})

test('readDeclaredTokens reads nothing from a file the config leaves out (null) or the app does not have', { skip: NEEDS_DEPS }, () => {
  const root = appWith({ 'styles/tw.ts': 'export default { theme: { colors: { ink: "#101010" } } };' })
  const none = { textStyles: [], fonts: [], tailwindColors: [], constantColors: [], ramps: [] }
  assert.deepEqual(
    [
      sigma.readDeclaredTokens(root, { ...FIXTURE_LAYOUT.tokens, textStyles: null, appConfig: null, rootLayout: null, tailwindConfig: null, constantsDir: null }),
      sigma.readDeclaredTokens(root, FIXTURE_LAYOUT.tokens),
    ],
    [none, none],
  )
})

test('readDeclaredTokens finds the fonts a config maps from a static list, in the file or imported, and those a module the root layout imports loads', { skip: NEEDS_DEPS }, () => {
  const root = appWith({
    'app.config.ts': [
      'import { FACES } from "./config/fonts";',
      'const LOCAL = ["Brand-Regular", "Brand-BoldItalic"] as const;',
      'export default { plugins: [["expo-font", {',
      '  ios: { fonts: FACES.map((face) => `./assets/fonts/${face}.ttf`) },',
      '  android: { fonts: LOCAL.map(function (name) { return "./assets/fonts/" + name + ".otf"; }) },',
      '}]] };',
    ].join('\n'),
    'config/fonts.ts': 'export const FACES = ["Inter-Regular", "Inter-SemiBold"];',
    'app/_layout.tsx': 'import { useAppFonts } from "@/hooks/use-app-fonts";\n\nexport default function Root() {\n  useAppFonts();\n  return null;\n}\n',
    'hooks/use-app-fonts.ts': 'import { useFonts } from "expo-font";\n\nexport const useAppFonts = () => useFonts({ InterSemi: require("../assets/fonts/Inter-SemiBold.ttf"), Mono: require("../assets/fonts/Mono-Regular.ttf") });\n',
    'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }\n',
  })
  const files = { ...FIXTURE_LAYOUT.tokens, textStyles: null, appConfig: 'app.config.ts', rootLayout: 'app/_layout.tsx', tailwindConfig: null, constantsDir: null }
  assert.deepEqual(sigma.readDeclaredTokens(root, files).fonts, [
    { file: 'assets/fonts/Brand-BoldItalic.otf', family: 'Brand', weight: 700, italic: true, registeredAs: [] },
    { file: 'assets/fonts/Brand-Regular.otf', family: 'Brand', weight: 400, italic: false, registeredAs: [] },
    { file: 'assets/fonts/Inter-Regular.ttf', family: 'Inter', weight: 400, italic: false, registeredAs: [] },
    { file: 'assets/fonts/Inter-SemiBold.ttf', family: 'Inter', weight: 600, italic: false, registeredAs: ['InterSemi'] },
    { file: 'assets/fonts/Mono-Regular.ttf', family: 'Mono', weight: 400, italic: false, registeredAs: ['Mono'] },
  ])
  // A list Sigma cannot read statically, or a module outside the app, adds nothing and fails nothing.
  const unread = appWith({
    'app.config.ts': 'export default { plugins: [["expo-font", { fonts: names().map((face) => `./assets/fonts/${face}.ttf`) }]] };\n',
    'app/_layout.tsx': 'import { x } from "../../elsewhere";\nimport { y } from "expo-font";\n',
  })
  assert.deepEqual(sigma.readDeclaredTokens(unread, files).fonts, [])
})

test('the search for loaded fonts reads each module once, however many import it, and says so when it stops at its cap', { skip: NEEDS_DEPS }, () => {
  const config = source('export default { plugins: [["expo-font", { fonts: [] }]] };', 'app.config.ts')
  // The root layout imports a and b; both import c, which imports the root again; c loads a font.
  const files = {
    'a.ts': 'import "./c";',
    'b.ts': 'export * from "./c";',
    'c.ts': 'import "./_layout";\nexport const fonts = { Mono: require("./Mono-Regular.ttf") };',
  }
  const reads = []
  const modules = { resolve: (specifier) => `${specifier.replace('./', '')}.ts`, read: (file) => (reads.push(file), file in files ? source(files[file], file) : null) }
  const root = source('import "./a";\nimport "./b";', '_layout.ts')
  assert.deepEqual(sigma.fontFacesOf(config, root, modules).map((face) => [face.file, face.registeredAs]), [['Mono-Regular.ttf', ['Mono']]])
  assert.deepEqual(reads, ['a.ts', 'b.ts', 'c.ts'])
  // An import chain with no end: the search stops at its cap, and says so.
  const lines = []
  const chain = { resolve: (specifier) => `${specifier.replace('./', '')}.ts`, read: (file) => source(`import "./m${Number(file.replace(/\D/g, '')) + 1}";`, file) }
  sigma.fontFacesOf(config, source('import "./m1";', '_layout.ts'), chain, (line) => lines.push(line))
  assert.deepEqual(lines, ['the search for the fonts the root layout loads stopped at 2000 modules: a font loaded past them is not listed'])
})

test('readDeclaredTokens resolves the app as the disk does: through a link to its root, the same fonts', { skip: NEEDS_DEPS }, () => {
  const root = appWith({
    'app.config.ts': 'import { FACES } from "@/config/fonts";\nexport default { plugins: [["expo-font", { fonts: FACES.map((face) => `./assets/fonts/${face}.ttf`) }]] };\n',
    'config/fonts.ts': 'export const FACES = ["Inter-Regular"];',
    'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./*"] } }, "include": ["**/*"] }\n',
  })
  const link = path.join(mkdtempSync(path.join(os.tmpdir(), 'declared-link-')), 'app')
  symlinkSync(root, link)
  const files = { ...FIXTURE_LAYOUT.tokens, textStyles: null, appConfig: 'app.config.ts', rootLayout: null, tailwindConfig: null, constantsDir: null }
  const fonts = [{ file: 'assets/fonts/Inter-Regular.ttf', family: 'Inter', weight: 400, italic: false, registeredAs: [] }]
  assert.deepEqual(sigma.readDeclaredTokens(root, files).fonts, fonts)
  assert.deepEqual(sigma.readDeclaredTokens(link, files).fonts, fonts)
})
