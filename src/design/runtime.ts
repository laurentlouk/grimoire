// ════════════════════════════════════════════════════════════════════════════
//  design · the runtime: grimoire's own `support.js`, which draws an artboard in a browser, offline
// ════════════════════════════════════════════════════════════════════════════
//
//  A `.dc.html` artboard loads `./support.js` first, and the Claude Design viewer serves its runtime
//  there. Grimoire never loads that runtime (spec 2026-12-09 D5: build our own). This file is
//  grimoire's, written from the format's documented syntax (the Design type's reference/format.md,
//  "Quick syntax card"), and it is the `support.js` both offline renderers serve:
//    - `design.mjs render` (render.ts), one PNG per artboard;
//    - `sigma compare-artboard` (src/sigma/canvas/artboard-compare.ts), a drawn frame against a screenshot.
//
//  What it draws, once the document is parsed, in the `<x-dc>` root, in place:
//    - holes: `{{ path }}`, a dotted lookup into the scope (renderVals()'s values, a loop's item and
//      `$index`), or a literal (`{{ true }}`, `{{ 3 }}`, `{{ 'x' }}`); a path that names nothing is empty;
//    - attributes: `x="{{ path }}"` takes the raw value (false and null drop the attribute, a style
//      object is applied, a ref is set), `x="a {{p}} b"` a string; `className` and `htmlFor` map to
//      `class` and `for`;
//    - `<sc-if value="{{ cond }}">` and `<sc-for list="{{ items }}" as="item">` with `{{ $index }}`;
//      `<sc-if>` reads as false a falsy value, an empty array, and the strings "false", "0" and ""
//      (so a literal `value="false"` or `value="0"` hides its children); anything else reads as true;
//    - `<dc-import name="Card" …>`: the sibling `Card.dc.html`, each other attribute a prop (kebab to
//      camel), its own script and helmet; an import of itself, or deeper than DC_DEPTH, fails;
//    - `<x-import component-from-global-scope="Ns.Name" …>`: a design system's component, which its
//      bundle (`ds/<folder>/components/bundle.js`) put on `window`, drawn through a small React-shaped
//      shim (createElement, Fragment, Children, the hooks at their first value);
//    - `DCLogic`: `this.props` at their `data-props` defaults (an import's: what its importer passes),
//      `this.state` at its initial value, then `renderVals()`;
//    - handlers (`onClick="{{ pick }}"`) are bound with addEventListener, and nothing ever fires them.
//  `<helmet>`'s children go to the document's head. The `<x-dc>` root stays, as `display: contents`.
//
//  An artboard's script is code, as the format makes it: the runtime runs it in the page, which both
//  renderers keep offline, with every address outside the design folder refused.
//
//  It refuses, so a render shows a card, never a guess:
//    - a tag the format does not name, in the template: one the browser does not know, or a custom
//      tag no script defined (spec D5: "The Design format changes");
//    - a script error: the artboard's script, a bundle's, or one thrown while it draws.
//  Its verdict is `window.__dcRender`: `{ ok: true, used }`, or `{ ok: false, kind, error }`, where
//  kind is `unknown-tag` or `script-error`; `used` counts what it drew (`sc-for`, `x-import`, …).

/**
 * The runtime itself. It runs in the page, not in Node: it reads nothing outside its own body, so its
 * source is the script (`DESIGN_RUNTIME`). `win` is the page's window.
 */
function dcRuntime(win: any): void {
  if (win.__dcRuntime) return
  win.__dcRuntime = true
  const doc = win.document
  const errors: string[] = []
  win.__dcErrors = errors
  win.addEventListener('error', (event: any) => {
    errors.push(String(event && event.error && event.error.message ? event.error.message : (event && event.message) || 'a script failed'))
  })
  win.addEventListener('unhandledrejection', (event: any) => {
    errors.push(String(event && event.reason && event.reason.message ? event.reason.message : (event && event.reason) || 'a promise failed'))
  })

  /** An error the runtime raises on purpose: its kind is what render.json names. */
  class DcFault extends Error {
    kind: string
    constructor(kind: string, message: string) {
      super(message)
      this.kind = kind
    }
  }

  // ── DCLogic: props, state and renderVals, as the format's logic class gets them ──
  class DCLogic {
    props: any
    state: any
    constructor(props: any) {
      this.props = props || {}
      if (this.state === undefined) this.state = {}
    }
    setState(patch: any): void {
      const next = typeof patch === 'function' ? patch(this.state, this.props) : patch
      this.state = Object.assign({}, this.state, next)
    }
    forceUpdate(): void {}
    renderVals(): any {
      return {}
    }
  }
  if (!win.DCLogic) win.DCLogic = DCLogic

  // ── a React-shaped shim, for a design system's bundle: elements, children, hooks at their first value ──
  const FRAGMENT = { dcFragment: true }
  const isElement = (value: any): boolean => !!value && typeof value === 'object' && value.dcElement === true
  const flatten = (list: any[], out: any[]): any[] => {
    for (const item of list) {
      if (Array.isArray(item)) flatten(item, out)
      else if (item !== null && item !== undefined && item !== false && item !== true) out.push(item)
    }
    return out
  }
  class Component {
    props: any
    state: any
    isReactComponent = true
    constructor(props: any) {
      this.props = props || {}
      this.state = {}
    }
    setState(patch: any): void {
      const next = typeof patch === 'function' ? patch(this.state, this.props) : patch
      this.state = Object.assign({}, this.state, next)
    }
    forceUpdate(): void {}
  }
  const React = {
    Fragment: FRAGMENT,
    Component,
    PureComponent: Component,
    createElement(type: any, props: any, ...children: any[]): any {
      const all = Object.assign({}, props || {})
      if (children.length === 1) all.children = children[0]
      else if (children.length > 1) all.children = children
      return { dcElement: true, type, props: all, key: all.key === undefined ? null : all.key }
    },
    isValidElement: isElement,
    cloneElement(element: any, props: any, ...children: any[]): any {
      const all = Object.assign({}, element.props, props || {})
      if (children.length === 1) all.children = children[0]
      else if (children.length > 1) all.children = children
      return { dcElement: true, type: element.type, props: all, key: element.key }
    },
    Children: {
      toArray: (children: any): any[] => flatten([children], []),
      map: (children: any, fn: any): any[] => flatten([children], []).map(fn),
      forEach: (children: any, fn: any): void => flatten([children], []).forEach(fn),
      count: (children: any): number => flatten([children], []).length,
      only: (children: any): any => flatten([children], [])[0],
    },
    createContext(value: any): any {
      const context: any = { dcDefault: value }
      context.Provider = (props: any) => props.children
      context.Consumer = (props: any) => (typeof props.children === 'function' ? props.children(value) : null)
      return context
    },
    useContext: (context: any): any => (context ? context.dcDefault : undefined),
    useState: (initial: any): any[] => [typeof initial === 'function' ? initial() : initial, () => {}],
    useReducer: (_reducer: any, initial: any, init?: any): any[] => [init ? init(initial) : initial, () => {}],
    useMemo: (make: any): any => make(),
    useCallback: (fn: any): any => fn,
    useRef: (value: any): any => ({ current: value === undefined ? null : value }),
    useEffect: (): void => {},
    useLayoutEffect: (): void => {},
    useId: (): string => 'dc-id',
    forwardRef: (render: any): any => (props: any) => render(props, null),
    memo: (component: any): any => component,
  }
  if (!win.React) win.React = React

  // ── the scope and its holes ──
  const HOLE = /\{\{\s*([^}]*?)\s*\}\}/g
  const WHOLE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/
  const lookup = (expr: string, scope: any): any => {
    if (expr === 'true') return true
    if (expr === 'false') return false
    if (expr === 'null') return null
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr)
    const quoted = /^'([^']*)'$|^"([^"]*)"$/.exec(expr)
    if (quoted) return quoted[1] !== undefined ? quoted[1] : quoted[2]
    let value = scope
    for (const part of expr.split('.')) {
      if (value === null || value === undefined) return undefined
      value = value[part.trim()]
    }
    return value
  }
  const asText = (value: any): string => (value === null || value === undefined || value === false || value === true ? '' : String(value))
  const fill = (text: string, scope: any): string => text.replace(HOLE, (_all: string, expr: string) => asText(lookup(expr, scope)))
  const camel = (name: string): string => name.replace(/-([a-z0-9])/g, (_all: string, ch: string) => ch.toUpperCase())

  // ── the tags the template may hold ──
  const OWN = ['x-dc', 'helmet', 'sc-if', 'sc-for', 'dc-import', 'x-import']
  const unknownTag = (el: any): boolean => {
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false
    const name = String(el.localName)
    if (OWN.includes(name)) return false
    if (name.includes('-')) return !(win.customElements && win.customElements.get(name))
    return el instanceof win.HTMLUnknownElement
  }
  const checkTags = (root: any): void => {
    const all = [root, ...root.querySelectorAll('*')]
    for (const el of all) if (unknownTag(el)) throw new DcFault('unknown-tag', `<${el.localName}> is not a tag of the format: the artboard cannot be drawn offline`)
    for (const template of root.querySelectorAll('template')) checkTags(template.content)
  }

  // ── attributes ──
  const setRaw = (el: any, name: string, value: any): void => {
    if (/^on[a-z]/.test(name)) {
      // a handler: bound, never fired (spec D5)
      if (typeof value === 'function') el.addEventListener(name.slice(2), value)
      return
    }
    if (name === 'ref') {
      if (typeof value === 'function') value(el)
      else if (value && typeof value === 'object') value.current = el
      return
    }
    if (name === 'style' && value && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        const css = /^--/.test(key) ? key : key.replace(/[A-Z]/g, (ch: string) => `-${ch.toLowerCase()}`)
        el.style.setProperty(css, typeof value[key] === 'number' && !/^(opacity|z-index|flex|flex-grow|flex-shrink|font-weight|line-height|order)$/.test(css) ? `${value[key]}px` : String(value[key]))
      }
      return
    }
    if (value === false || value === null || value === undefined || typeof value === 'function' || typeof value === 'object') return
    el.setAttribute(name, value === true ? '' : String(value))
  }
  const ATTR_NAME: Record<string, string> = { classname: 'class', htmlfor: 'for' }
  const attributes = (el: any, scope: any): void => {
    for (const attr of [...el.attributes]) {
      const name = ATTR_NAME[attr.name] || attr.name
      const whole = WHOLE.exec(attr.value)
      if (name !== attr.name) el.removeAttribute(attr.name)
      if (whole) {
        el.removeAttribute(name)
        setRaw(el, name, lookup(whole[1] as string, scope))
      } else if (attr.value.includes('{{')) el.setAttribute(name, fill(attr.value, scope))
      else if (name !== attr.name) el.setAttribute(name, attr.value)
    }
  }
  /** The props an element's attributes give: kebab to camel, a whole hole its raw value. `skip`: names that are not props. */
  const propsOf = (el: any, scope: any, skip: string[]): any => {
    const props: any = {}
    for (const attr of [...el.attributes]) {
      if (skip.includes(attr.name) || attr.name.startsWith('hint-')) continue
      const whole = WHOLE.exec(attr.value)
      props[camel(ATTR_NAME[attr.name] === 'class' ? 'className' : attr.name)] = whole ? lookup(whole[1] as string, scope) : attr.value.includes('{{') ? fill(attr.value, scope) : attr.value
    }
    return props
  }

  // ── the logic class of a file ──
  const logicOf = (script: any, props: any, where: string): any => {
    if (!script) return {}
    let Made: any
    try {
      Made = new Function('DCLogic', 'React', `${script.textContent}\n;return typeof Component === 'undefined' ? null : Component;`)(win.DCLogic, win.React)
    } catch (error: any) {
      throw new DcFault('script-error', `${where}: its script fails: ${error && error.message ? error.message : String(error)}`)
    }
    if (typeof Made !== 'function') throw new DcFault('script-error', `${where}: its script defines no class Component`)
    try {
      const logic = new Made(props)
      if (logic.state === undefined || logic.state === null) logic.state = {}
      const values = typeof logic.renderVals === 'function' ? logic.renderVals() : {}
      return values && typeof values === 'object' ? values : {}
    } catch (error: any) {
      throw new DcFault('script-error', `${where}: renderVals fails: ${error && error.message ? error.message : String(error)}`)
    }
  }
  const defaultsOf = (script: any, where: string): any => {
    const raw = script ? script.getAttribute('data-props') : null
    if (!raw) return {}
    let declared: any
    try {
      declared = JSON.parse(raw)
    } catch (error: any) {
      throw new DcFault('script-error', `${where}: data-props is not JSON: ${error.message}`)
    }
    const props: any = {}
    for (const key of Object.keys(declared || {})) {
      if (key.startsWith('$')) continue
      const entry = declared[key]
      if (entry && typeof entry === 'object' && 'default' in entry) props[key] = entry.default
    }
    return props
  }

  // ── a design system's component, drawn from the shim's elements ──
  const SVG = 'http://www.w3.org/2000/svg'
  const toNodes = (value: any, svg: boolean, depth: number): any[] => {
    if (depth > 200) throw new DcFault('script-error', 'a component draws itself without end')
    if (value === null || value === undefined || value === false || value === true) return []
    if (Array.isArray(value)) return value.flatMap((item: any) => toNodes(item, svg, depth))
    if (typeof value === 'string' || typeof value === 'number') return [doc.createTextNode(String(value))]
    if (value instanceof win.Node) return [value]
    if (!isElement(value)) return []
    const { type, props } = value
    if (type === FRAGMENT) return toNodes(props.children, svg, depth + 1)
    if (typeof type === 'function') {
      const drawn = type.prototype && (type.prototype.isReactComponent || typeof type.prototype.render === 'function') ? new type(props).render() : type(props)
      return toNodes(drawn, svg, depth + 1)
    }
    if (type && typeof type === 'object' && typeof type.Provider !== 'undefined') return toNodes(props.children, svg, depth + 1)
    const inSvg = svg || type === 'svg'
    const el = inSvg ? doc.createElementNS(SVG, type) : doc.createElement(type)
    for (const key of Object.keys(props)) {
      if (key === 'children' || key === 'key') continue
      if (key === 'dangerouslySetInnerHTML') {
        el.innerHTML = props[key] && props[key].__html ? props[key].__html : ''
        continue
      }
      const name = key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : /^on[A-Z]/.test(key) ? key.toLowerCase() : key
      setRaw(el, name, props[key])
    }
    for (const child of toNodes(props.children, inSvg && type !== 'foreignObject', depth + 1)) el.appendChild(child)
    return [el]
  }

  // ── the template, drawn in place ──
  const used: Record<string, number> = {}
  const count = (name: string): void => {
    used[name] = (used[name] || 0) + 1
  }
  const helmets = new Set<string>()
  const toHead = (helmet: any, scope: any): void => {
    for (const child of [...helmet.childNodes]) {
      if (child.nodeType === 3 && child.nodeValue.trim() === '') continue
      if (child.nodeType === 1) {
        const text = child.textContent
        if (text && text.includes('{{') && child.localName === 'style') child.textContent = fill(text, scope)
      }
      doc.head.appendChild(doc.importNode(child, true))
    }
    helmet.remove()
  }
  const DC_DEPTH = 8
  const fileUrl = (name: string, base: string): string => new win.URL(`${name}.dc.html`, base).href
  const readFile = (url: string): string => {
    const request = new win.XMLHttpRequest()
    try {
      request.open('GET', url, false)
      request.send(null)
    } catch (error: any) {
      throw new DcFault('script-error', `${url} cannot be read: ${error && error.message ? error.message : String(error)}`)
    }
    if ((request.status !== 0 && request.status !== 200) || !request.responseText) throw new DcFault('script-error', `${url} cannot be read: no such sibling file`)
    return request.responseText
  }
  const importOf = (el: any, scope: any, base: string, chain: string[]): any[] => {
    count('dc-import')
    const name = el.getAttribute('name')
    if (!name || !/^[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/.test(name)) throw new DcFault('script-error', `<dc-import> needs a name: the sibling file it mounts`)
    const url = fileUrl(name, base)
    if (chain.includes(url) || chain.length >= DC_DEPTH) throw new DcFault('script-error', `<dc-import name="${name}"> mounts itself, or is nested past ${DC_DEPTH} files`)
    const parsed = new win.DOMParser().parseFromString(readFile(url), 'text/html')
    const root = parsed.querySelector('x-dc')
    if (!root) throw new DcFault('script-error', `${name}.dc.html has no <x-dc>`)
    checkTags(root)
    const script = parsed.querySelector('script[data-dc-script]')
    const values = logicOf(script, propsOf(el, scope, ['name']), `${name}.dc.html`)
    const fragment = doc.createDocumentFragment()
    for (const child of [...root.childNodes]) fragment.appendChild(doc.importNode(child, true))
    for (const helmet of [...fragment.querySelectorAll('helmet')]) {
      if (helmets.has(url)) helmet.remove()
      else toHead(helmet, values)
    }
    helmets.add(url)
    draw(fragment, values, url, [...chain, url])
    return [...fragment.childNodes]
  }
  const globalImport = (el: any, scope: any, base: string, chain: string[]): any[] => {
    count('x-import')
    const path = el.getAttribute('component-from-global-scope') || ''
    let made: any = win
    for (const part of path.split('.')) made = made && part ? made[part] : undefined
    if (typeof made !== 'function') throw new DcFault('script-error', `<x-import component-from-global-scope="${path}">: no such component on the page: its system's bundle is not linked, or does not define it`)
    const holder = doc.createDocumentFragment()
    for (const child of [...el.childNodes]) holder.appendChild(child)
    draw(holder, scope, base, chain)
    const children = [...holder.childNodes].filter((node: any) => !(node.nodeType === 3 && node.nodeValue.trim() === '') && node.nodeType !== 8)
    const props = propsOf(el, scope, ['component-from-global-scope'])
    props.children = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
    try {
      return toNodes(win.React.createElement(made, props), false, 0)
    } catch (error: any) {
      if (error instanceof DcFault) throw error
      throw new DcFault('script-error', `<x-import component-from-global-scope="${path}"> fails: ${error && error.message ? error.message : String(error)}`)
    }
  }
  /**
   * Whether `<sc-if>` draws its children: a falsy value does not (false, null, undefined, 0, ""),
   * nor an empty array, nor the strings "false" and "0", which is what a literal `value="false"` or
   * `value="0"` reads as. Anything else does.
   */
  const shows = (value: any): boolean => {
    if (Array.isArray(value)) return value.length > 0
    if (typeof value === 'string') return value !== '' && value !== 'false' && value !== '0'
    return Boolean(value)
  }
  /** Draws the children of `parent` in place, with `scope`; `base` is the file the markup came from. */
  const draw = (parent: any, scope: any, base: string, chain: string[]): void => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) {
        if (node.nodeValue.includes('{{')) node.nodeValue = fill(node.nodeValue, scope)
        continue
      }
      if (node.nodeType !== 1) continue
      const name = node.localName
      let made: any[] | null = null
      if (name === 'sc-if') {
        count('sc-if')
        const at = node.getAttribute('value') || ''
        const whole = WHOLE.exec(at)
        const value = whole ? lookup(whole[1] as string, scope) : at
        made = []
        if (shows(value)) {
          draw(node, scope, base, chain)
          made = [...node.childNodes]
        }
      } else if (name === 'sc-for') {
        count('sc-for')
        const at = node.getAttribute('list') || ''
        const whole = WHOLE.exec(at)
        const list = whole ? lookup(whole[1] as string, scope) : null
        const as = node.getAttribute('as') || 'item'
        made = []
        if (Array.isArray(list)) {
          list.forEach((item: any, index: number) => {
            const copy = doc.createDocumentFragment()
            for (const child of node.childNodes) copy.appendChild(child.cloneNode(true))
            draw(copy, Object.assign(Object.create(scope), { [as]: item, $index: index }), base, chain)
            ;(made as any[]).push(...copy.childNodes)
          })
        }
      } else if (name === 'dc-import') made = importOf(node, scope, base, chain)
      else if (name === 'x-import') made = globalImport(node, scope, base, chain)
      else if (name === 'helmet') {
        toHead(node, scope)
        continue
      }
      if (made !== null) {
        node.replaceWith(...made)
        continue
      }
      attributes(node, scope)
      if (name === 'template') draw(node.content, scope, base, chain)
      draw(node, scope, base, chain)
    }
  }

  const run = (): void => {
    const root = doc.querySelector('x-dc')
    if (!root) {
      win.__dcRender = { ok: true, used, root: false }
      return
    }
    try {
      if (errors.length > 0) throw new DcFault('script-error', errors[0] as string)
      checkTags(root)
      const script = doc.querySelector('script[data-dc-script]')
      const values = logicOf(script, defaultsOf(script, 'the artboard'), 'the artboard')
      draw(root, values, doc.baseURI, [doc.baseURI.split('#')[0]])
      root.style.display = 'contents'
      win.__dcRender = errors.length > 0 ? { ok: false, kind: 'script-error', error: errors[0] } : { ok: true, used, root: true }
    } catch (error: any) {
      win.__dcRender = { ok: false, kind: error instanceof DcFault ? error.kind : 'script-error', error: error && error.message ? error.message : String(error) }
    }
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', run, { once: true })
  else run()
}

/** The runtime as the script a page loads: what `./support.js` serves. */
export const DESIGN_RUNTIME = `// grimoire's design runtime: support.js for an artboard drawn offline (src/design/runtime.ts).\n(${dcRuntime.toString()})(window);\n`
