// grimoire graph · what guards a navigation: the conditions the code checks before it moves the user,
// and what sets it off. Read once per navigation site at index time (routes.mjs), kept with the site
// (route_refs.guard), and used by the user flows (flows.mjs): the draft writes each step's conditions
// and trigger, and the check says when a step the code guards states no condition.
//
//   { when: [code…], on: text, by: 'user' | 'app' }
//   when   the conditions, outermost first, as the code writes them: an `if` around the site (`!cond`
//          in its `else`), a ternary's branch, `cond && <Link/>`, `a || go()` (`!a`), a `switch` case,
//          a `catch` ("on error"), and each early exit before it in its block (`if (!user) return`
//          → `user`)
//   on     what sets it off: a JSX event (`onPress of <Button "Continue">`), found through the handler
//          the event names when the site sits in it (`onPress={submit}`); an effect ("the screen
//          loads"), a timer, a listener; else the function holding it
//   by     user for an event the user makes, app for the rest
// Text is code, collapsed to one line and cut. A string literal is kept only when it is a short word
// (`'admin'`, `'ios'`): any other (a URL, a message, a token) reads "…", so no value is stored.
// JavaScript and TypeScript only: the frameworks that navigate between screens.

const MAX_TEXT = 80, MAX_WHEN = 4, MAX_LABEL = 40
const WORD = /^[\w .:@/-]{1,24}$/
const EFFECTS = /^(useEffect|useLayoutEffect|useFocusEffect|useIsomorphicLayoutEffect)$/
const EVENT_ATTR = /^on[A-Z]\w*$/
const FUNCS = new Set(['arrow_function', 'function_expression', 'function_declaration', 'function', 'method_definition', 'generator_function_declaration'])
const LABEL_ATTRS = ['title', 'label', 'accessibilityLabel', 'aria-label', 'testID', 'data-testid']

const field = (n, f) => (n ? n.childForFieldName(f) : null)
const same = (a, b) => !!a && !!b && a.id === b.id

// a string's content, kept when it is a short word, "…" otherwise
const mask = (t) => t.replace(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g, (m, q, body) => (q !== '`' && WORD.test(body) ? m : `${q}…${q}`))
export function codeText(n) {
  let t = mask(String(n?.text ?? '')).replace(/\s+/g, ' ').trim()
  if (t.startsWith('(') && t.endsWith(')') && n?.type === 'parenthesized_expression') t = t.slice(1, -1).trim()
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT - 1)}…` : t
}
const neg = (t) => (/^!\(.*\)$/.test(t) ? t.slice(2, -1) : /^![\w$.?()[\]'"]+$/.test(t) && !/^!!/.test(t) ? t.slice(1) : /^[\w$.?()[\]'"]+$/.test(t) ? `!${t}` : `!(${t})`)

// a statement that leaves its block: return, throw, or a block ending in one
const exits = (s) => {
  if (!s) return false
  if (/^(return_statement|throw_statement)$/.test(s.type)) return true
  if (s.type === 'statement_block') { const last = s.namedChildren[s.namedChildren.length - 1]; return exits(last) }
  return false
}

// what the user sees on an element: a label attribute, else its text, else its tag
function elementLabel(el) {
  if (!el) return null
  const open = el.type === 'jsx_element' ? field(el, 'open_tag') || el.namedChildren[0] : el
  const tag = field(open, 'name')?.text || 'element'
  for (const a of open ? open.namedChildren : []) {
    if (a.type !== 'jsx_attribute') continue
    const name = a.namedChildren[0]?.text, v = a.namedChildren[1]
    if (LABEL_ATTRS.includes(name) && v && /^string/.test(v.type)) { const s = v.text.slice(1, -1); if (s) return `<${tag} "${s.slice(0, MAX_LABEL)}">` }
  }
  const body = el.type === 'jsx_element' ? el : open?.parent?.type === 'jsx_element' ? open.parent : null
  if (body) {
    const text = body.namedChildren.filter((c) => c.type === 'jsx_text').map((c) => c.text.trim()).filter(Boolean).join(' ')
    if (text) return `<${tag} "${text.slice(0, MAX_LABEL)}">`
    // `{t('auth:continue')}`: the key is what a translator shows
    const key = body.namedChildren.find((c) => c.type === 'jsx_expression' && /^\{\s*t\(\s*['"][^'"]+['"]/.test(c.text))
    if (key) return `<${tag} ${key.text.replace(/\s+/g, '').slice(1, -1).slice(0, MAX_LABEL)}>`
  }
  return `<${tag}>`
}

// the name of a function node: its declaration's, or the variable or property it is assigned to
function fnName(f) {
  const own = field(f, 'name')
  if (own) return own.text
  const p = f.parent
  if (p?.type === 'variable_declarator') return field(p, 'name')?.text || null
  if (p?.type === 'pair') return field(p, 'key')?.text || null
  if (p?.type === 'arguments' && p.parent?.type === 'call_expression' && /^(useCallback|useMemo)$/.test(field(p.parent, 'function')?.text || '')) {
    const d = p.parent.parent
    return d?.type === 'variable_declarator' ? field(d, 'name')?.text || null : null
  }
  return null
}

// the JSX event attribute naming a handler (`onPress={submit}`, `onPress={() => submit()}`), first in the file
function eventFor(root, name) {
  if (!name || !root) return null
  const stack = [root]
  while (stack.length) {
    const n = stack.pop()
    if (n.type === 'jsx_attribute') {
      const attr = n.namedChildren[0]?.text, v = n.namedChildren[1]
      if (EVENT_ATTR.test(attr || '') && v && new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(v.text)) return `${attr} of ${elementLabel(n.parent)}`
    }
    for (let i = n.namedChildCount - 1; i >= 0; i--) stack.push(n.namedChild(i))
  }
  return null
}

export function navGuard(node) {
  if (!node) return null
  const when = []
  let on = null, by = null, holder = null
  let x = node
  for (let depth = 0; x.parent && depth < 80; depth++) {
    const p = x.parent
    if (p.type === 'if_statement') {
      const c = field(p, 'condition')
      if (same(x, field(p, 'consequence'))) when.push(codeText(c))
      else if (same(x, field(p, 'alternative')) || x.type === 'else_clause') when.push(neg(codeText(c)))
    }
    else if (p.type === 'ternary_expression') {
      const c = field(p, 'condition')
      if (same(x, field(p, 'consequence'))) when.push(codeText(c))
      else if (same(x, field(p, 'alternative'))) when.push(neg(codeText(c)))
    }
    else if (p.type === 'binary_expression' && same(x, field(p, 'right'))) {
      const op = field(p, 'operator')?.type
      if (op === '&&') when.push(codeText(field(p, 'left')))
      else if (op === '||') when.push(neg(codeText(field(p, 'left'))))
    }
    else if (p.type === 'switch_case') {
      const sw = p.parent?.parent
      when.push(`${codeText(field(sw, 'value'))} is ${codeText(field(p, 'value'))}`)
    }
    else if (p.type === 'switch_default') when.push(`${codeText(field(p.parent?.parent, 'value'))} is none of its cases`)
    else if (p.type === 'catch_clause') when.push('on error')
    else if (p.type === 'statement_block' || p.type === 'program') {
      // an early exit before the site in its block: `if (!user) return` means the site runs with `user`
      const early = []
      for (let s = x.previousNamedSibling; s && early.length < 3; s = s.previousNamedSibling) {
        if (s.type === 'if_statement' && !field(s, 'alternative') && exits(field(s, 'consequence'))) early.push(neg(codeText(field(s, 'condition'))))
      }
      when.push(...early)
    }
    else if (p.type === 'jsx_attribute' && !on) {
      const attr = p.namedChildren[0]?.text
      if (EVENT_ATTR.test(attr || '')) { on = `${attr} of ${elementLabel(p.parent)}`; by = 'user' }
      // the site is an element's `href`: a link the user presses, or a redirect the app renders
      else if (attr === 'href') {
        const open = p.parent, tag = field(open, 'name')?.text || ''
        if (/Redirect$/.test(tag)) { on = `<${tag}> renders`; by = 'app' }
        else { on = `press of ${elementLabel(open?.parent?.type === 'jsx_element' ? open.parent : open)}`; by = 'user' }
      }
    }
    else if (p.type === 'arguments' && p.parent?.type === 'call_expression' && !on) {
      const callee = field(p.parent, 'function'), name = callee?.type === 'member_expression' ? field(callee, 'property')?.text : callee?.text
      if (EFFECTS.test(name || '')) { on = 'the screen loads'; by = 'app' }
      else if (/^(setTimeout|setInterval|requestAnimationFrame)$/.test(name || '')) { on = 'after a delay'; by = 'app' }
      else if (/^(addEventListener|addListener|on|subscribe)$|Listener$/.test(name || '')) { on = `on ${codeText(callee).slice(0, MAX_LABEL)}`; by = 'app' }
    }
    if (FUNCS.has(p.type) && !holder) holder = p
    x = p
  }
  if (!on && holder) {
    const name = fnName(holder)
    const ev = eventFor(x, name)
    if (ev) { on = ev; by = 'user' }
    else if (name) { on = /^[A-Z]/.test(name) ? `${name} renders` : `${name}()`; by = 'app' }
  }
  // a redirect rendered in JSX (`<Redirect href>`) is the app's
  if (!by) by = 'app'
  const seen = new Set()
  const list = when.reverse().filter((w) => w && !seen.has(w) && seen.add(w)).slice(0, MAX_WHEN)
  return { when: list, on: on || null, by }
}
