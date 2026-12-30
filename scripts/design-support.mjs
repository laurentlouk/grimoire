// grimoire · what the tests of `design.mjs match` share: a file written with its folders, a PNG's size, and
// a design folder with the pictures a render of it left. Used by design-match.test.mjs and design-match-render.test.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** An artboard with nothing on it. */
export const PAGE = '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc></x-dc></body></html>\n'

/** Writes text, bytes, or a value as JSON, and the folders above it. */
export const put = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)) }
/** The width and height a PNG says it has. */
export const sizeOf = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)]

/**
 * A design folder of `boards` ({ Name: { role, state, route, ignore?, w?, h? } }) in `root`, and beside it
 * the render that drew `pictures` ({ Name: PNG }, null for one that could not be drawn).
 */
export function writeDesign(root, boards, pictures) {
  const folder = join(root, 'topic.design')
  const render = join(root, 'render')
  const names = Object.keys(boards)
  put(join(folder, 'canvas.json'), { v: 3, boards: Object.fromEntries(names.map((name, i) => [`${name}.dc.html`, { x: i * 300, y: 0, w: boards[name].w ?? 200, h: boards[name].h ?? 300, title: name }])), order: names.map((name) => `${name}.dc.html`), pages: [], notes: {} })
  put(join(folder, 'design.json'), { schema: 1, spec: null, canvas: null, assets: {}, boards: Object.fromEntries(names.map((name) => { const { w, h, ...meta } = boards[name]; return [`${name}.dc.html`, { state: null, route: null, ...meta }] })) })
  for (const name of names) put(join(folder, `${name}.dc.html`), PAGE)
  put(join(render, 'render.json'), { schema: 1, folder, chrome: null, artboards: names.map((name) => {
    const picture = pictures[name]
    if (picture !== null) put(join(render, `${name}.png`), picture)
    return { file: `${name}.dc.html`, title: name, w: boards[name].w ?? 200, h: boards[name].h ?? 300, page: false, png: picture === null ? null : `${name}.png`, size: null, cause: picture === null ? { kind: 'script-error', text: 'Total is not defined' } : null, fallbacks: [] }
  }) })
  return { folder, render }
}
