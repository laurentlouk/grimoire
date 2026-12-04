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

test('the collector says which renderer drew the page: a production build is told apart', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  commitPage(window, { bundleType: 0 })
  assert.deepEqual(collected(window).renderer, { bundleType: 0, version: '19.3.0' })
})

test('the collector reports no root when React never committed one', { skip: NEEDS_DEPS }, () => {
  const window = pageWithCollector(PAGE)
  assert.deepEqual(collected(window), { root: null, renderer: null })
})
