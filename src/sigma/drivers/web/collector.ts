// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the collector Chromium runs before the app's own scripts
// ════════════════════════════════════════════════════════════════════════════
//
//  Installed with Playwright's `addInitScript`, so it is there before React loads. It puts up a
//  minimal `__REACT_DEVTOOLS_GLOBAL_HOOK__`, as React DevTools and react-scan do: React hands it
//  each renderer (`inject`, with its `bundleType`: 1 in a development build, 0 in production) and
//  each root it commits (`onCommitFiberRoot`). On `__SIGMA__.collect()` it walks the fibers of the
//  root drawn into the document into raw host elements: each element's tag, test id, classes,
//  own text, a whitelist of computed styles, its box in document coordinates, an image's source,
//  and the components that own it, root first, each with a key per instance.
//
//  The owners come from two places. A client component is a fiber of its own. A server component
//  never reaches the browser as a fiber: React 19 keeps it in the `_debugInfo` of the fibers it
//  rendered, in a development build. Both are read, so a page's server components own its
//  elements too.
//
//  React draws the whole document in some apps (Next), and only what is inside an element of it in
//  others (Vite's `#root`). There, the page's own elements come from the DOM, down to each element
//  React draws in, whose content is that root's fibers.
//
//  The script is this file's `installSigmaCollector`, sent as its source: it uses nothing from
//  outside its own body. What it returns is mapped to the tree contract in Node (tree.ts).

/** The computed styles the collector reads from every element, as CSS names them. */
export const WEB_CSS_PROPERTIES = [
  'display',
  'visibility',
  'opacity',
  'overflow-x',
  'overflow-y',
  'color',
  'background-color',
  'background-image',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'row-gap',
  'column-gap',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'box-shadow',
  '-webkit-font-smoothing',
  'text-align',
  'text-transform',
  'text-decoration-line',
  'text-shadow',
  'transform',
  'rotate',
  'scale',
  'filter',
  'backdrop-filter',
  'mix-blend-mode',
  'clip-path',
  'object-fit',
  'background-size',
]

/** One owner of an element: a component's name, and a key shared by every element one instance of it renders. */
export type RawOwner = { name: string; key: number }

/** One host element, as the collector reads it in the page. */
export type RawWebNode = {
  tag: string
  testID: string | null
  className: string | null
  /** The whitelisted computed styles (`WEB_CSS_PROPERTIES`), as the browser serialises them. */
  css: Record<string, string>
  /** The element's own text (its text nodes, not its children's), whitespace collapsed; null for none. */
  text: string | null
  owners: RawOwner[]
  /** CSS pixels, document coordinates (the page scrolled to its top). */
  box: { x: number; y: number; width: number; height: number }
  /** An image's `currentSrc`; null for any other element. */
  src: string | null
  /** An svg element's outline, as its attributes write it; absent on any other. What it paints with (`fill`, `stroke`, `stop-color`…) is computed, in `css`. */
  outline?: string
  children: RawWebNode[]
}

export type RawCollection = {
  /** The `<html>` element, of the document's root or of the page a root is mounted in; null when React committed none. */
  root: RawWebNode | null
  /** The renderer that drew it: `bundleType` 1 in a development build, 0 in production. */
  renderer: { bundleType: number; version: string } | null
}

/** The slice of the page's globals the collector touches (Sigma's sources have no DOM types). */
type ElementLike = {
  localName: string
  namespaceURI?: string | null
  getAttribute(name: string): string | null
  getBoundingClientRect(): { x: number; y: number; width: number; height: number }
  childNodes: ArrayLike<{ nodeType: number; nodeValue: string | null }>
  children: ArrayLike<ElementLike>
  currentSrc?: string
  src?: string
}
type FiberLike = {
  tag: number
  type: unknown
  stateNode: unknown
  child: FiberLike | null
  sibling: FiberLike | null
  _debugInfo?: unknown
}
type RootLike = { containerInfo?: unknown; current: FiberLike }
type Renderer = { bundleType?: unknown; version?: unknown }
type PageGlobal = {
  document: { documentElement: ElementLike }
  scrollX: number
  scrollY: number
  getComputedStyle(element: ElementLike): { getPropertyValue(name: string): string }
  __REACT_DEVTOOLS_GLOBAL_HOOK__?: Record<string, unknown>
  __SIGMA__?: { collect(): RawCollection }
}

/** The collector itself: runs in the page, before the app's scripts. Self-contained by design. */
export function installSigmaCollector(page: PageGlobal, properties: string[]): void {
  const renderers = new Map<number, Renderer>()
  /** Each committed root, with the renderer that committed it. */
  const roots = new Map<RootLike, number>()
  let lastRendererId = 0
  const existing = page.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const hook: Record<string, unknown> = existing ?? {}
  const previousInject = typeof hook['inject'] === 'function' ? (hook['inject'] as (renderer: Renderer) => number) : null
  const previousCommit = typeof hook['onCommitFiberRoot'] === 'function' ? (hook['onCommitFiberRoot'] as (id: number, root: RootLike, ...rest: unknown[]) => void) : null
  hook['supportsFiber'] = true
  hook['renderers'] ??= renderers
  hook['inject'] = (renderer: Renderer): number => {
    const id = previousInject ? previousInject(renderer) : ++lastRendererId
    renderers.set(id, renderer)
    return id
  }
  hook['onCommitFiberRoot'] = (id: number, root: RootLike, ...rest: unknown[]): void => {
    roots.set(root, id)
    if (previousCommit) previousCommit(id, root, ...rest)
  }
  hook['onCommitFiberUnmount'] ??= () => undefined
  hook['onPostCommitFiberRoot'] ??= () => undefined
  hook['checkDCE'] ??= () => undefined
  page.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook

  const HOST = 5
  const HOST_SINGLETON = 27
  const COMPOSITE = [0, 1, 11, 14, 15]
  // What places and outlines an svg's elements, as their attributes write it; a `use`'s address names what it draws.
  const SVG_OUTLINE = ['viewBox', 'preserveAspectRatio', 'd', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr', 'width', 'height', 'transform', 'offset', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'href', 'xlink:href']
  // What they paint with, which a class may give as an attribute does: computed.
  const SVG_PAINT = ['fill', 'stroke', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stop-color', 'stop-opacity']
  const SKIPPED_TAGS = ['head', 'script', 'style', 'link', 'meta', 'title', 'noscript', 'template', 'base']

  const nameOf = (type: unknown): string | null => {
    if (typeof type === 'function') {
      const named = type as { displayName?: unknown; name?: unknown }
      if (typeof named.displayName === 'string' && named.displayName) return named.displayName
      return typeof named.name === 'string' && named.name ? named.name : null
    }
    if (typeof type === 'object' && type !== null) {
      const named = type as { displayName?: unknown; render?: unknown; type?: unknown }
      if (typeof named.displayName === 'string' && named.displayName) return named.displayName
      return nameOf(named.render) ?? nameOf(named.type)
    }
    return null
  }

  const collect = (): RawCollection => {
    const keys = new WeakMap<object, number>()
    let nextKey = 1
    const keyOf = (thing: object): number => {
      let key = keys.get(thing)
      if (key === undefined) {
        key = nextKey++
        keys.set(thing, key)
      }
      return key
    }
    const withOwner = (owners: RawOwner[], name: string, key: number): RawOwner[] => {
      const last = owners[owners.length - 1]
      return last !== undefined && last.name === name && last.key === key ? owners : [...owners, { name, key }]
    }
    const round = (value: number): number => Math.round(value * 1000) / 1000
    const ownText = (element: ElementLike): string | null => {
      let text = ''
      for (const child of Array.from(element.childNodes)) if (child.nodeType === 3) text += child.nodeValue ?? ''
      const squashed = text.replace(/\s+/g, ' ').trim()
      return squashed === '' ? null : squashed
    }

    /** The element as the page draws it, its children to come; null for one that draws nothing. */
    const nodeOf = (element: ElementLike, owners: RawOwner[]): RawWebNode | null => {
      if (SKIPPED_TAGS.includes(element.localName)) return null
      const computed = page.getComputedStyle(element)
      if (computed.getPropertyValue('display') === 'none') return null
      const css: Record<string, string> = {}
      for (const property of properties) css[property] = computed.getPropertyValue(property)
      const isSvg = element.namespaceURI === 'http://www.w3.org/2000/svg'
      if (isSvg) for (const property of SVG_PAINT) css[property] = computed.getPropertyValue(property)
      const rect = element.getBoundingClientRect()
      return {
        tag: element.localName,
        testID: element.getAttribute('data-testid'),
        className: element.getAttribute('class'),
        css,
        text: ownText(element),
        owners,
        box: { x: round(rect.x + page.scrollX), y: round(rect.y + page.scrollY), width: round(rect.width), height: round(rect.height) },
        src: element.localName === 'img' ? element.currentSrc || element.src || null : null,
        ...(isSvg ? { outline: SVG_OUTLINE.flatMap((name) => (element.getAttribute(name) === null ? [] : [`${name}=${element.getAttribute(name)}`])).join(' ') } : {}),
        children: [],
      }
    }

    const walk = (first: FiberLike | null, owners: RawOwner[], out: RawWebNode[]): void => {
      for (let fiber = first; fiber; fiber = fiber.sibling) visit(fiber, owners, out)
    }
    const visit = (fiber: FiberLike, inherited: RawOwner[], out: RawWebNode[]): void => {
      let owners = inherited
      const infos = Array.isArray(fiber._debugInfo) ? (fiber._debugInfo as unknown[]) : []
      for (const info of infos) {
        const name = typeof info === 'object' && info !== null ? (info as { name?: unknown }).name : undefined
        if (typeof name === 'string' && name !== '') owners = withOwner(owners, name, keyOf(info as object))
      }
      if (COMPOSITE.includes(fiber.tag)) {
        const name = nameOf(fiber.type)
        if (name !== null) owners = withOwner(owners, name, keyOf(fiber))
      }
      if (fiber.tag === HOST || fiber.tag === HOST_SINGLETON) {
        const element = fiber.stateNode as ElementLike | null
        const node = element === null ? null : nodeOf(element, owners)
        if (node === null) return
        out.push(node)
        walk(fiber.child, owners, node.children)
        return
      }
      walk(fiber.child, owners, out)
    }

    /** The page's own elements: from the DOM, down to each element a root draws in. One React made elsewhere (a portal's) is its root's. */
    const drawnIn = (element: ElementLike, rootIn: ReadonlyMap<unknown, RootLike>, reached: RootLike[]): RawWebNode | null => {
      if (Object.keys(element).some((key) => key.startsWith('__reactFiber$'))) return null
      const node = nodeOf(element, [])
      if (node === null) return null
      const root = rootIn.get(element)
      if (root !== undefined) {
        reached.push(root)
        walk(root.current.child, [], node.children)
        return node
      }
      for (const child of Array.from(element.children)) {
        const inner = drawnIn(child, rootIn, reached)
        if (inner !== null) node.children.push(inner)
      }
      return node
    }

    const committed = [...roots.keys()].filter((root) => root.current.child !== null)
    const documentRoot = committed.find((root) => root.containerInfo === page.document)
    let html: RawWebNode | null = null
    let drawer = documentRoot
    if (documentRoot !== undefined) {
      const found: RawWebNode[] = []
      walk(documentRoot.current.child, [], found)
      html = found.find((node) => node.tag === 'html') ?? found[0] ?? null
    } else {
      const reached: RootLike[] = []
      const whole = drawnIn(page.document.documentElement, new Map(committed.map((root) => [root.containerInfo, root])), reached)
      drawer = reached[0]
      if (drawer !== undefined) html = whole
    }
    if (drawer === undefined) return { root: null, renderer: null }
    const renderer = renderers.get(roots.get(drawer) as number)
    return {
      root: html,
      renderer: renderer === undefined ? null : { bundleType: typeof renderer.bundleType === 'number' ? renderer.bundleType : -1, version: typeof renderer.version === 'string' ? renderer.version : '' },
    }
  }

  page.__SIGMA__ = { collect }
}

/** The script `addInitScript` installs: the collector, run on the page's window. */
export const webCollectorScript = (): string => `(${installSigmaCollector.toString()})(window, ${JSON.stringify(WEB_CSS_PROPERTIES)});`
