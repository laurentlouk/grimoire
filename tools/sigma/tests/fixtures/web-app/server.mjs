// The fixture web app's "dev server": a stand-in for `next dev` that the web driver's tests start
// and stop. It serves each page of src/app as plain HTML, plus a small script playing React's part:
// it builds the fibers React 19 would commit for the page (host elements, a client component per
// `data-owner`, a server component per `data-server`, in `_debugInfo`) and hands the root to
// `__REACT_DEVTOOLS_GLOBAL_HOOK__`, as react-dom does. FIXTURE_BUNDLE_TYPE=0 plays a production build.
// It serves public/ too: the about page's font (a box per letter, made by public/fonts/make-fixture-font.py) and logo.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const bundleType = Number(process.env.FIXTURE_BUNDLE_TYPE ?? '1')

const renderer = `
(() => {
  const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  if (!hook) return
  const id = hook.inject({ bundleType: ${bundleType}, version: '19.0.0', rendererPackageName: 'react-dom' })
  const component = (name) => { const fn = function () {}; Object.defineProperty(fn, 'name', { value: name }); return fn }
  const types = new Map()
  const typeOf = (name) => types.get(name) ?? types.set(name, component(name)).get(name)
  const fiberOf = (element) => {
    const host = { tag: element.localName === 'html' || element.localName === 'head' || element.localName === 'body' ? 27 : 5, type: element.localName, stateNode: element, child: null, sibling: null }
    if (element.dataset.server) host._debugInfo = [{ name: element.dataset.server, env: 'Server' }]
    let previous = null
    for (const child of element.children) {
      const fiber = fiberOf(child)
      if (previous) previous.sibling = fiber
      else host.child = fiber
      previous = fiber
    }
    if (!element.dataset.owner) return host
    return { tag: 0, type: typeOf(element.dataset.owner), stateNode: null, child: host, sibling: null }
  }
  const commit = () => hook.onCommitFiberRoot(id, { containerInfo: document, current: { tag: 3, type: null, stateNode: null, child: fiberOf(document.documentElement), sibling: null } })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', commit)
  else commit()
})()
`

const page = (lang, body) => `<!doctype html>
<html lang="${lang}" data-server="Layout"><head><meta charset="utf-8"><title>fixture</title>
<style>
  @font-face { font-family: 'Fixture'; src: url('/fonts/fixture.ttf') format('truetype'); font-weight: 400; font-style: normal; }
  body { margin: 0; font-family: Arial, sans-serif; background: #fafafa; color: #111827; }
  .container { margin: 0 auto; max-width: 672px; padding: 24px; }
  h1 { font-size: clamp(32px, 6vw, 72px); line-height: 1.1; margin: 0 0 16px; }
  button { border: 0; border-radius: 8px; padding: 8px 16px; font: inherit; }
  .primary { background: #111827; color: #fafafa; }
  .quiet { background: transparent; color: #111827; }
  .band { height: 24px; background-image: linear-gradient(90deg, #111827, #fafafa); }
  .brand { font-family: 'Fixture', Arial, sans-serif; margin: 8px 0; }
</style>
<script>${renderer}</script></head>
<body>${body}</body></html>`

const PAGES = {
  about: (lang) =>
    page(
      lang,
      `<main data-server="About"><div class="container" data-owner="Container">
  <h1 data-server="Heading">${lang === 'fr' ? 'À propos' : 'About us'}</h1>
  <div class="band"></div>
  <p class="brand" data-testid="brand"><img src="/images/logo.svg" alt="" width="24" height="24"> odyyy</p>
  <button class="primary" data-owner="Button" data-testid="join">${lang === 'fr' ? 'Rejoindre' : 'Join'}</button>
  <button class="quiet" data-owner="Button">${lang === 'fr' ? 'Plus tard' : 'Later'}</button>
</div></main>`,
    ),
  terms: () =>
    page(
      'en',
      `<main data-server="Terms">
  <h1 data-server="Heading">Terms</h1>
  <button class="primary" data-owner="Button">Accept</button>
  <img src="http://analytics.invalid/pixel.gif" alt="" width="1" height="1">
</main>`,
    ),
  home: (lang) => page(lang, `<main data-server="Home"><canvas></canvas></main>`),
}

const server = createServer((request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname
  const send = (status, html) => {
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
    response.end(html)
  }
  const file = { '/fonts/fixture.ttf': 'font/ttf', '/images/logo.svg': 'image/svg+xml' }[path]
  if (file !== undefined) {
    response.writeHead(200, { 'content-type': file })
    return response.end(readFileSync(new URL(`./public${path}`, import.meta.url)))
  }
  const about = /^\/(en|fr)\/about$/.exec(path)
  if (about) return send(200, PAGES.about(about[1]))
  if (path === '/terms') return send(200, PAGES.terms())
  if (/^\/(en|fr)\/old$/.test(path)) {
    response.writeHead(307, { location: '/en' })
    return response.end()
  }
  if (path === '/en' || path === '/fr' || path === '/') return send(200, PAGES.home(path === '/fr' ? 'fr' : 'en'))
  return send(404, page('en', '<p>not found</p>'))
})

server.listen(Number(process.env.PORT), '127.0.0.1', () => process.stdout.write(`ready on ${process.env.PORT}\n`))
// FIXTURE_CLOSE_MS plays a server slow to close, as `next dev` is: it still listens that long after the signal.
const closeAfter = Number(process.env.FIXTURE_CLOSE_MS ?? '0')
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => setTimeout(() => server.close(() => process.exit(0)), closeAfter))
