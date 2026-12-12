// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · the app's Design System: tokens, components, fonts, images
// ════════════════════════════════════════════════════════════════════════════
//
//  The files of a Design System kept in files (the type's `format.md`), under `system/project/`:
//    design-system.json   the index, `"editing": "code"`: synced from code, read-only on its page
//    tokens.json          the catalog's look as LIST families (never a name-to-value map)
//    tokens.css           compiled from it, as `/design-sync` writes it: the canvas links it
//    README.md            what the system is and where it comes from, and the code-improvement
//                         report (improve.ts): each flag, listed
//    components/bundle.js one classic script, `window.<Namespace>`: each component by name, which
//                         renders what it is given. The code draws no component (issue #283)
//    components/<Comp>/   README.md (guidelines, and the report's flags on it) and preview.html
//                         (`@dsCard group=<level>/<folder>`): a frame per captured story, the size
//                         the story shows the component at, each drawn by a model from its brief
//                         (brief.ts) or still "to draw" (frames.ts)
//    components/Cover/    the cover: the palette as blocks and the name
//    fonts/, assets/Images/  the app's embedded fonts and bundled images, copied once each
//    assets/cdn/             the images the app loads from its asset CDN, one file per content

import type { ComponentEntry } from '../catalog/types.ts'
import type { ColorToken, ScaleToken, TextStyleToken, TokenInventory } from '../catalog/token-inventory.ts'
import { improvementsSection, type Improvement } from './improve.ts'
import { canvasEscape, fontStack } from './style.ts'
import { COVER_FOLDER } from './types.ts'

/** One component of the system: its design name, its catalog entry, its drawn stories and why the others are not drawn. */
export type SystemComponent = {
  name: string
  entry: ComponentEntry
  /** Its folder in the system's groups: `atoms/pill`. */
  group: string
  /**
   * Its captured stories: each its frame in the preview (a model's drawing kept, or one to draw,
   * frames.ts) and the frame's size in points.
   */
  variants: { name: string; storyId: string; frame: string; width: number; height: number }[]
  /** Whether its reference story (the one named Default, else the first that shows it) shows a box of its own with a style (improve.ts `styledBoxOf`). */
  styled: boolean
  /** What that story renders, as the code-improvement report compares it (improve.ts `renderedLookOf`); null when none shows it. */
  look: string | null
  /** Stories not captured, each with why. */
  missing: { name: string; why: string }[]
  source: string | null
}

export type SystemFont = { family: string; file: string; weight: number; italic: boolean }

export type SystemInput = {
  app: string
  title: string
  namespace: string
  commit: string
  platform: string
  at: string
  tokens: TokenInventory
  components: SystemComponent[]
  /** Copied fonts, `file` their path in the system (`fonts/Inter-Regular.ttf`), with their bytes. */
  fonts: (SystemFont & { bytes: Buffer })[]
  /** Fonts not copied, and why. */
  fontsLeftOut: string[]
  /** Copied bundled images: their name under `assets/Images/`, with their bytes. */
  images: { name: string; bytes: Buffer }[]
  /** Copied asset CDN images: their name under `assets/cdn/` (`<sha256-16>.png`, one per content), with their bytes. */
  cdn: { name: string; bytes: Buffer }[]
  /** The code-improvement report's flags (improve.ts), each on the components it names. */
  improvements: Improvement[]
}

/** A token name as the page reads one: `[A-Za-z0-9][A-Za-z0-9_.-]{0,63}`. */
const dcTokenName = (text: string): string => {
  const name = text.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 64)
  return name === '' ? 'token' : name
}

/** Names unique across the families that share one namespace: a second `brand` becomes `brand-2`. */
const dcUniqueNames = (): ((wanted: string) => string) => {
  const taken = new Set<string>()
  return (wanted) => {
    let name = dcTokenName(wanted)
    for (let suffix = 2; taken.has(name); suffix++) name = `${dcTokenName(wanted).slice(0, 60)}-${suffix}`
    taken.add(name)
    return name
  }
}

const dcPlural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

/** Where a token is drawn: in how many components. */
const dcDrawnIn = (components: readonly string[]): string => (components.length === 0 ? 'Written in the source only.' : `Drawn in ${dcPlural(components.length, 'component')}.`)

/** `#rrggbbff` → `#rrggbb`. */
const dcHex = (id: string): string => (id.endsWith('ff') && id.length === 9 ? id.slice(0, 7) : id)

/** A family's key in `type.families`: its name, lower case. */
const dcFamilyKey = (family: string): string => dcTokenName(family.toLowerCase())

type ColorEntry = { name: string; value: string; usage: string }
type StyleEntry = { name: string; family: string; fontSize: string; lineHeight?: string; fontWeight: number; letterSpacing?: string; sample?: string; usage: string }
type ScaleEntry = { name: string; value: string; usage: string }
type TokenTables = {
  colors: ColorEntry[]
  styles: StyleEntry[]
  families: [string, string][]
  spacing: ScaleEntry[]
  radius: ScaleEntry[]
  borderWidth: ScaleEntry[]
}

/** The catalog's look as the token families of `tokens.json`, each name unique. */
function tokenTables(input: Pick<SystemInput, 'tokens' | 'fonts'>): TokenTables {
  const unique = dcUniqueNames()
  const colors = input.tokens.colors.map((token: ColorToken) => ({
    name: unique(token.names[0]?.name ?? `color-${dcHex(token.id).slice(1)}`),
    value: dcHex(token.id),
    usage: `${token.roles.length === 0 ? 'Colour' : token.roles.map((role, index) => (index === 0 ? role[0]?.toUpperCase() + role.slice(1) : role)).join(', ')}. ${dcDrawnIn(token.use.components)}`,
  }))
  const families = new Map<string, string>([['system', 'system-ui, sans-serif']])
  for (const font of input.fonts) families.set(dcFamilyKey(font.family), fontStack(font.family))
  const familyOf = (fontFamily: string | null): string => {
    if (fontFamily === null) return 'system'
    const face = input.fonts.find((font) => font.family === fontFamily || font.file.replace(/^.*\//, '').replace(/\.[^.]+$/, '') === fontFamily)
    const family = face?.family ?? fontFamily
    const key = dcFamilyKey(family)
    if (!families.has(key)) families.set(key, fontStack(family))
    return key
  }
  const styleNames = dcUniqueNames()
  const styles = input.tokens.textStyles.map((token: TextStyleToken): StyleEntry => {
    const { style } = token
    const weight = Number.parseInt(style.fontWeight, 10) || 400
    return {
      name: styleNames(token.names[0]?.name ?? `text-${style.fontSize}-${weight}`),
      family: familyOf(style.fontFamily),
      fontSize: `${style.fontSize}px`,
      ...(style.lineHeight === null ? {} : { lineHeight: `${style.lineHeight}px` }),
      fontWeight: weight,
      ...(style.letterSpacing === null ? {} : { letterSpacing: `${style.letterSpacing}px` }),
      ...(token.sample === null ? {} : { sample: token.sample.slice(0, 200) }),
      usage: dcDrawnIn(token.use.components),
    }
  })
  const scale = (tokens: readonly ScaleToken[], prefix: string): ScaleEntry[] =>
    tokens.map((token) => ({ name: unique(`${prefix}-${token.value}`), value: `${token.value}px`, usage: `${token.onScale ? 'On the scale.' : 'Off the scale.'} ${dcDrawnIn(token.use.components)}` }))
  return {
    colors,
    styles,
    families: [...families],
    spacing: scale(input.tokens.spacing, 'space'),
    radius: scale(input.tokens.radii, 'radius'),
    borderWidth: scale(input.tokens.borderWidths, 'border'),
  }
}

/** `tokens.json`: every family a list, as the page reads it. */
function tokensJson(input: SystemInput, tables: TokenTables): string {
  const value = {
    name: input.title,
    version: 1,
    meta: { source: 'sigma', app: input.app, commit: input.commit, platform: input.platform, synced: input.at },
    color: { themes: [{ id: 'light', name: 'Light' }], tokens: tables.colors },
    type: {
      fonts: input.fonts.map((font) => ({ family: font.family, file: font.file, weight: String(font.weight), style: font.italic ? 'italic' : 'normal' })),
      families: Object.fromEntries(tables.families),
      groups: tables.styles.length === 0 ? [] : [{ name: 'Text', family: tables.styles[0]?.family ?? 'system', styles: tables.styles }],
    },
    spacing: { tokens: tables.spacing },
    radius: { tokens: tables.radius },
    borderWidth: { tokens: tables.borderWidth },
  }
  return `${JSON.stringify(value, null, 2)}\n`
}

/** A name as a CSS identifier: `.` escaped, as the page compiles it. */
const dcCssName = (name: string): string => name.replace(/\./g, '\\.')

/** A font family as a quoted CSS name: no quote, backslash or character that would end the rule. */
const dcFamilyName = (family: string): string => family.replace(/['"\\;{}<>\n\r]/g, '')

/** `tokens.css`, compiled from `tokens.json` as the page compiles it; line 1 says so. */
function tokensCss(input: Pick<SystemInput, 'title' | 'fonts'>, tables: TokenTables): string {
  const lines = [`/* ${input.title} — generated from tokens.json */`, ':root, [data-theme="light"] {', ...tables.colors.map((token) => `  --${dcCssName(token.name)}: ${token.value};`), '}', ':root {']
  for (const token of [...tables.spacing, ...tables.radius, ...tables.borderWidth]) lines.push(`  --${dcCssName(token.name)}: ${token.value};`)
  for (const [key, stack] of tables.families) lines.push(`  --font-${dcCssName(key)}: ${stack};`)
  lines.push('}')
  for (const style of tables.styles) {
    const parts = [`font-family: var(--font-${dcCssName(style.family)})`, `font-size: ${style.fontSize}`, ...(style.lineHeight === undefined ? [] : [`line-height: ${style.lineHeight}`]), `font-weight: ${style.fontWeight}`, ...(style.letterSpacing === undefined ? [] : [`letter-spacing: ${style.letterSpacing}`])]
    lines.push(`.${dcCssName(style.name)} { ${parts.join('; ')}; }`)
  }
  for (const font of input.fonts) lines.push(`@font-face { font-family: '${dcFamilyName(font.family)}'; src: url('${font.file}'); font-weight: ${font.weight}; font-style: ${font.italic ? 'italic' : 'normal'}; }`)
  return `${lines.join('\n')}\n`
}

/** `components/bundle.js`: one classic script that names each component and assigns `window.<namespace>`. The code draws none: each renders what it is given. */
function bundleJs(input: SystemInput): string {
  const header = { format: 4, namespace: input.namespace, components: input.components.map((component) => ({ name: component.name })) }
  return `/* @ds-bundle: ${JSON.stringify(header)} */
(function () {
  // Sigma draws no component in code: a model draws each preview from its brief. A component placed
  // on a canvas renders the elements it is given.
  function component(name) {
    var drawn = function (props) {
      return window.React.createElement.apply(null, [window.React.Fragment, null].concat(window.React.Children.toArray(props.children)));
    };
    drawn.displayName = name;
    return drawn;
  }
  window.${input.namespace} = {
${input.components.map((component) => `    ${component.name}: component(${JSON.stringify(component.name)})`).join(',\n')}
  };
})();
`
}

/** A component's guidelines: the first sentence is its summary. */
function componentReadme(component: SystemComponent, improvements: readonly Improvement[]): string {
  const { entry } = component
  const summary = entry.description?.trim() || `${component.name}, from ${entry.file}.`
  const importLine = entry.import.named === null ? `import ${entry.name} from '${entry.import.from}'` : `import { ${entry.import.named} } from '${entry.import.from}'`
  const lines = [
    `# ${component.name}`,
    '',
    summary,
    '',
    `- Source: \`${component.source ?? entry.file}\``,
    `- Folder: \`${component.group}\``,
    `- Import: \`${importLine}\``,
    `- Stories: ${[...component.variants.map((variant) => variant.name), ...component.missing.map((missing) => `${missing.name} (not drawn: ${missing.why})`)].join('; ') || 'none'}`,
  ]
  if (entry.props.length > 0 || entry.inheritsExternalProps) {
    lines.push('', '## Props', '')
    for (const prop of entry.props) lines.push(`- \`${prop.name}${prop.optional ? '?' : ''}\`: \`${prop.type}\`${prop.default === null ? '' : `, default \`${prop.default}\``}${prop.description === null ? '' : `. ${prop.description}`}`)
    if (entry.inheritsExternalProps) lines.push('- It also takes the props of the library type its props extend.')
  }
  lines.push(...improvementsSection(improvements.filter((improvement) => improvement.components.includes(component.name))))
  return `${lines.join('\n')}\n`
}

/** A component's card: each captured story's frame under its name, the system's stylesheet linked; a frame is a model's drawing, or one to draw. */
function componentPreview(component: SystemComponent): string {
  const group = canvasEscape(component.group)
  if (component.variants.length === 0) {
    return `<!-- @dsCard group="${group}" height=80 -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${canvasEscape(component.name)}</title>
</head>
<body style="margin: 0">
<p style="margin: 0; padding: 16px; font: 13px/1.4 system-ui, sans-serif; color: #555555">No captured story: Sigma draws a component from its stories.</p>
</body>
</html>
`
  }
  const height = Math.min(4000, Math.max(40, Math.ceil(16 + component.variants.reduce((sum, variant) => sum + 18 + 6 + variant.height, 0) + 16 * (component.variants.length - 1) + 16)))
  const stories = component.variants.map(
    (variant) => `<div style="display: flex; flex-direction: column; gap: 6px">
<div style="font: 12px system-ui, sans-serif; color: #555555">${canvasEscape(variant.name)}</div>
${variant.frame}
</div>`,
  )
  return `<!-- @dsCard group="${group}" height=${height} -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${canvasEscape(component.name)}</title>
<link rel="stylesheet" href="../../tokens.css">
</head>
<body style="margin: 0">
<div style="display: flex; flex-direction: column; align-items: flex-start; gap: 16px; padding: 16px">
${stories.join('\n')}
</div>
</body>
</html>
`
}

/** The cover: the palette as unequal bands right of the name, a dot grid over them, the name. */
function coverHtml(input: SystemInput, tables: TokenTables): string {
  const byUse = [...input.tokens.colors].map((token, index) => ({ token, name: tables.colors[index]?.name ?? '' })).sort((a, b) => b.token.use.components.length - a.token.use.components.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const picked = byUse.slice(0, 4)
  const weights = [5, 3, 2, 2].slice(0, Math.max(1, picked.length))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let x = 480
  const bands = weights.map((weight, index) => {
    const width = index === weights.length - 1 ? 960 - x : Math.round((480 * weight) / total)
    const band = `<rect class="b${index + 1}" x="${x}" y="0" width="${width}" height="288"></rect>`
    x += width
    return band
  })
  const fills = picked.length === 0 ? ['.b1{fill:#d9d9d9}', '.dot{fill:#8a8a8a}'] : [...picked.map((entry, index) => `.b${index + 1}{fill:var(--${dcCssName(entry.name)})}`), picked.length > 1 ? `.dot{fill:var(--${dcCssName(picked[1]?.name ?? '')})}` : '.dot{fill:#8a8a8a}']
  const dots: string[] = []
  for (let row = 0; row < 4; row++) for (let column = 0; column < 6; column++) dots.push(`<circle class="dot" cx="${504 + column * 24}" cy="${200 + row * 24}" r="3"></circle>`)
  const size = Math.max(64, Math.min(120, Math.floor(440 / (0.6 * Math.max(1, ...input.title.split(' ').map((part) => part.length))))))
  return `<!-- @dsCard height=288 -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${canvasEscape(input.title)}</title>
<style>
body{margin:0}
.cover{position:relative;width:960px;height:288px;background:#ffffff;overflow:hidden;font-family:system-ui,sans-serif}
${fills.join('\n')}
</style>
</head>
<body>
<div class="cover">
<svg width="960" height="288" viewBox="0 0 960 288" aria-hidden="true">
<!--
blocks: the ${picked.length === 0 ? 'neutral grey (the captures draw no colour)' : `${dcPlural(picked.length, 'colour')} the most components draw: ${picked.map((entry) => entry.name).join(', ')}`}, full height
arrangement: a strip of unequal bands, 5:3:2:2, from x = 480 to the right edge
pattern: a dot grid in the second colour over the first band, the row for a generated, code-first system: Sigma draws it from the code
steps: a 24px pitch, 3px dots, no radius
-->
${bands.join('\n')}
${dots.join('\n')}
</svg>
<div style="position:absolute;left:40px;bottom:40px;max-width:440px">
<h1 style="margin:0;font-size:${size}px;line-height:0.95;color:#111111">${canvasEscape(input.title)}</h1>
<p style="margin:8px 0 0;font-size:13px;color:#555555">Generated by Sigma from the code: read-only.</p>
</div>
</div>
</body>
</html>
`
}

/** The system's README: what it is, where it comes from, what it holds, what it left out, and what the code could improve. */
function systemReadme(input: SystemInput, tables: TokenTables): string {
  const groups = new Map<string, string[]>()
  for (const component of input.components) groups.set(component.group, [...(groups.get(component.group) ?? []), component.name])
  const undrawn = input.components.filter((component) => component.variants.length === 0).map((component) => component.name)
  const lines = [
    `# ${input.title}`,
    '',
    `The components of ${input.app}, generated by Sigma from its code at ${input.commit.slice(0, 7)}. It is synced from code: change the code, then run \`sigma update\`.`,
    '',
    '## Components',
    '',
    'Grouped by the code\'s own folders, level first.',
    '',
    ...[...groups].map(([group, names]) => `- ${group}: ${names.join(', ')}`),
    '',
    '## Tokens',
    '',
    `${dcPlural(tables.colors.length, 'colour')}, ${dcPlural(tables.styles.length, 'text style')}, ${dcPlural(input.fonts.length, 'font')}, ${dcPlural(tables.spacing.length, 'spacing step')}, ${dcPlural(tables.radius.length, 'radius', 'radii')} and ${dcPlural(tables.borderWidth.length, 'border width')}, as the captures on ${input.platform} draw them. A token the code names keeps its name.`,
  ]
  const notSynced = [...input.fontsLeftOut, ...(undrawn.length === 0 ? [] : [`Components with no captured story, shown as a note: ${undrawn.join(', ')}.`])]
  if (notSynced.length > 0) lines.push('', '## Not synced', '', ...notSynced.map((line) => `- ${line}`))
  lines.push(...improvementsSection(input.improvements))
  return `${lines.join('\n')}\n`
}

/** The index, written with the rest: `"editing": "code"` keeps its page read-only. */
function systemIndex(input: SystemInput): string {
  const images = input.images.map((image) => image.name)
  const cdn = input.cdn.map((image) => image.name)
  const value = {
    v: 3,
    layout: 'files',
    createdOnFiles: { v: 1, at: input.at },
    title: input.title,
    namespace: input.namespace,
    libraries: [
      { name: 'react', version: '18' },
      { name: 'react-dom', version: '18' },
    ],
    sections: {},
    groups: [...(images.length === 0 ? [] : ['Images']), ...(cdn.length === 0 ? [] : ['cdn'])],
    assetGroups: {
      ...(images.length === 0 ? {} : { Images: { name: 'Images', tile: 'm', order: images, files: {} } }),
      ...(cdn.length === 0 ? {} : { cdn: { name: 'cdn', tile: 'm', order: cdn, files: {} } }),
    },
    blobs: {},
    docs: { readme: 'project/README.md', sections: [] },
    editing: 'code',
    lastChange: { by: 'Sigma', at: input.at, via: `sigma init · ${input.app}@${input.commit.slice(0, 7)}`, note: `Generated from the code of ${input.app} at ${input.commit.slice(0, 7)}.` },
  }
  return `${JSON.stringify(value, null, 2)}\n`
}

/** The system's `tokens.css`, from the app's look alone: what the writer reads its tokens from before any component is written. */
export const systemTokensCss = (input: Pick<SystemInput, 'title' | 'tokens' | 'fonts'>): string => tokensCss(input, tokenTables(input))

/** Every file of the system, its path under `system/project/`. */
export function systemFiles(input: SystemInput): { path: string; bytes: Buffer }[] {
  const tables = tokenTables(input)
  const text = (path: string, content: string): { path: string; bytes: Buffer } => ({ path, bytes: Buffer.from(content) })
  const files = [
    text('design-system.json', systemIndex(input)),
    text('README.md', systemReadme(input, tables)),
    text('tokens.json', tokensJson(input, tables)),
    text('tokens.css', tokensCss(input, tables)),
    text('components/bundle.js', bundleJs(input)),
    ...input.components.flatMap((component) => [text(`components/${component.name}/README.md`, componentReadme(component, input.improvements)), text(`components/${component.name}/preview.html`, componentPreview(component))]),
    text(`components/${COVER_FOLDER}/preview.html`, coverHtml(input, tables)),
    // A file once, however many faces name it.
    ...[...new Map(input.fonts.map((font) => [font.file, font.bytes])).entries()].map(([file, bytes]) => ({ path: file, bytes })),
    ...input.images.map((image) => ({ path: `assets/Images/${image.name}`, bytes: image.bytes })),
  ]
  if (input.images.length > 0) files.push(text('assets/Images/README.md', `# Images\n\nThe app's bundled images, copied as they are. An artboard paints them as its elements' backgrounds.\n`))
  files.push(...input.cdn.map((image) => ({ path: `assets/cdn/${image.name}`, bytes: image.bytes })))
  if (input.cdn.length > 0) files.push(text('assets/cdn/README.md', `# cdn\n\nThe images the app loads from its asset CDN, copied once each and named by their content's hash: a canvas loads no image from another host. An artboard draws them as its elements' images.\n`))
  return files
}
