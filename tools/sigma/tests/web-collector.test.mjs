// grimoire · tests for the web collector: the script Chromium runs before the app's own, which
// hooks React the way React DevTools does and walks the fiber tree into raw host elements.
// The page here is jsdom and the fibers are built by hand, in the shape React 19 commits them.
//   Run:  node tools/sigma/tests/web-collector.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HAS_DEPS, NEEDS_DEPS, sigma } from './support.mjs'

const { JSDOM } = HAS_DEPS ? await import('jsdom') : {}

/** A page with the collector installed before anything else, as `addInitScript` puts it. */
const pageWithCollector = (html) => {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true })
  dom.window.eval(sigma.webCollectorScript())
  return dom.window
}

/** What the page's collector returns, as plain objects of this realm (the page's are jsdom's). */
const collected = (window) => JSON.parse(JSON.stringify(window.__SIGMA__.collect()))

const fiber = (tag, type, stateNode = null, extra = {}) => ({ tag, type, stateNode, child: null, sibling: null, return: null, ...extra })
const link = (parent, ...children) => {
  parent.child = children[0] ?? null
  children.forEach((child, index) => {
    child.return = parent
    child.sibling = children[index + 1] ?? null
  })
  return parent
}

/**
 * The fibers React 19 commits for a page: framework components above `<html>`, a server
 * component (`Page`) known only from `_debugInfo`, two instances of one client component
 * (`Button`), a forwardRef whose render is named (`Card`), and a hidden element.
 */
const commitPage = (window, { bundleType = 1 } = {}) => {
  const { document } = window
  const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const rendererId = hook.inject({ bundleType, version: '19.3.0', rendererPackageName: 'react-dom' })
  const $ = (selector) => document.querySelector(selector)
  const buttons = document.querySelectorAll('button')
  const pageInfo = { name: 'Page', env: 'Server' }
  function Router() {}
  function Button() {}
  const Card = { $$typeof: Symbol.for('react.forward_ref'), render: function Card() {} }
  const main = fiber(5, 'main', $('main'), { _debugInfo: [pageInfo] })
  const first = link(fiber(0, Button), link(fiber(5, 'button', buttons[0]), fiber(6, null, document.createTextNode('Go'))))
  const second = link(fiber(0, Button), fiber(5, 'button', buttons[1]))
  const card = link(fiber(11, Card), link(fiber(5, 'div', $('.card')), fiber(5, 'img', $('img'))))
  const hidden = fiber(5, 'p', $('p.hidden'))
  link(main, first, second, card, hidden)
  const body = link(fiber(27, 'body', document.body), main)
  const head = link(fiber(27, 'head', document.head), fiber(5, 'title', document.querySelector('title')))
  const html = link(fiber(27, 'html', document.documentElement, { _debugInfo: [{ name: 'RootLayout', env: 'Server' }] }), head, body)
  const root = { containerInfo: document, current: link(fiber(3, null), link(fiber(0, Router), html)) }
  hook.onCommitFiberRoot(rendererId, root)
  return root
}

const PAGE = `<!doctype html><html lang="en"><head><title>t</title></head><body>
<main><button class="btn primary" data-testid="go">Go</button><button class="btn">  Next
  step </button><div class="card" style="background-image: linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255))"><img src="/logo.png" alt=""></div>
<p class="hidden" style="display: none">hidden</p></main></body></html>`

test('the collector walks the document root into host elements, owners root-first with a key per instance', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  commitPage(window)
  const { root, renderer } = collected(window)
  assert.deepEqual(renderer, { bundleType: 1, version: '19.3.0' })
  const shape = (node) => ({ tag: node.tag, testID: node.testID, className: node.className, text: node.text, owners: node.owners.map((o) => o.name), src: node.src, children: node.children.map(shape) })
  assert.deepEqual(shape(root), {
    tag: 'html',
    testID: null,
    className: null,
    text: null,
    owners: ['Router', 'RootLayout'],
    src: null,
    children: [
      {
        tag: 'body',
        testID: null,
        className: null,
        text: null,
        owners: ['Router', 'RootLayout'],
        src: null,
        children: [
          {
            tag: 'main',
            testID: null,
            className: null,
            text: null,
            owners: ['Router', 'RootLayout', 'Page'],
            src: null,
            children: [
              { tag: 'button', testID: 'go', className: 'btn primary', text: 'Go', owners: ['Router', 'RootLayout', 'Page', 'Button'], src: null, children: [] },
              { tag: 'button', testID: null, className: 'btn', text: 'Next step', owners: ['Router', 'RootLayout', 'Page', 'Button'], src: null, children: [] },
              {
                tag: 'div',
                testID: null,
                className: 'card',
                text: null,
                owners: ['Router', 'RootLayout', 'Page', 'Card'],
                src: null,
                children: [{ tag: 'img', testID: null, className: null, text: null, owners: ['Router', 'RootLayout', 'Page', 'Card'], src: 'http://localhost/logo.png', children: [] }],
              },
            ],
          },
        ],
      },
    ],
  })
  const [go, next] = root.children[0].children[0].children
  assert.notEqual(go.owners[3].key, next.owners[3].key, 'two instances of Button have two keys')
  assert.deepEqual(go.owners.slice(0, 3), next.owners.slice(0, 3), 'what they share keeps its keys')
})

test('the collector reads the whitelisted computed styles of each element', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  commitPage(window)
  const card = collected(window).root.children[0].children[0].children[2]
  assert.equal(card.css['background-image'], 'linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255))')
  assert.deepEqual(Object.keys(card.css).sort(), [...sigma.WEB_CSS_PROPERTIES].sort())
})

test("the collector reads an svg element's computed paints, and its outline as its attributes write it", { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector('<!doctype html><html><head></head><body><svg viewBox="0 0 24 24"><path d="M18 6 6 18" stroke-width="2" class="line"></path></svg><p>text</p></body></html>')
  const { document } = window
  const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const rendererId = hook.inject({ bundleType: 1, version: '19.3.0', rendererPackageName: 'react-dom' })
  const svg = link(fiber(5, 'svg', document.querySelector('svg')), fiber(5, 'path', document.querySelector('path')))
  const html = link(fiber(27, 'html', document.documentElement), link(fiber(27, 'body', document.body), svg, fiber(5, 'p', document.querySelector('p'))))
  hook.onCommitFiberRoot(rendererId, { containerInfo: document, current: link(fiber(3, null), html) })
  const [icon, text] = collected(window).root.children[0].children
  assert.deepEqual([icon.outline, icon.children[0].outline, 'outline' in text], ['viewBox=0 0 24 24', 'd=M18 6 6 18', false])
  assert.deepEqual(Object.keys(icon.children[0].css).filter((property) => !sigma.WEB_CSS_PROPERTIES.includes(property)), ['fill', 'stroke', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stop-color', 'stop-opacity'], 'an svg element says what it paints with')
  assert.deepEqual(Object.keys(text.css).sort(), [...sigma.WEB_CSS_PROPERTIES].sort(), 'no other element does')
})

test('the collector says which renderer drew the page: a production build is told apart', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  commitPage(window, { bundleType: 0 })
  assert.deepEqual(collected(window).renderer, { bundleType: 0, version: '19.3.0' })
})

test("an app mounted in elements of a page it does not draw: the page's own elements, each root's fibers in its container, a portal's once", { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(`<!doctype html><html lang="fr"><head><title>t</title></head><body class="page">
<header>Static</header><div id="root"><main><button class="btn">Go</button></main></div><script>1</script><aside id="side"><p>Aside</p></aside><dialog open>Portal</dialog></body></html>`)
  const { document } = window
  const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const rendererId = hook.inject({ bundleType: 1, version: '19.3.0', rendererPackageName: 'react-dom' })
  const $ = (selector) => document.querySelector(selector)
  // React marks each element it made: the dialog is one, put in the body through a portal.
  $('dialog').__reactFiber$abc = {}
  const portal = link(fiber(4, null), fiber(5, 'dialog', $('dialog')))
  const main = link(fiber(5, 'main', $('main')), link(fiber(0, function Button() {}), fiber(5, 'button', $('button'))), portal)
  hook.onCommitFiberRoot(rendererId, { containerInfo: $('#root'), current: link(fiber(3, null), link(fiber(0, function App() {}), main)) })
  hook.onCommitFiberRoot(rendererId, { containerInfo: $('#side'), current: link(fiber(3, null), link(fiber(0, function Side() {}), fiber(5, 'p', $('p')))) })
  const { root, renderer } = collected(window)
  assert.deepEqual(renderer, { bundleType: 1, version: '19.3.0' })
  const shape = (node) => [node.tag, node.className, node.text, node.owners.map((o) => o.name), node.children.map(shape)]
  assert.deepEqual(shape(root), ['html', null, null, [], [
    ['body', 'page', null, [], [
      ['header', null, 'Static', [], []],
      ['div', null, null, [], [['main', null, null, ['App'], [['button', 'btn', 'Go', ['App', 'Button'], []], ['dialog', null, 'Portal', ['App'], []]]]]],
      ['aside', null, null, [], [['p', null, 'Aside', ['Side'], []]]],
    ]],
  ]])
})

test('the collector reports no root when React never committed one', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  assert.deepEqual(collected(window), { root: null, renderer: null })
})
