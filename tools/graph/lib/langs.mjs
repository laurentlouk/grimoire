// grimoire graph · language specs. One entry per tree-sitter grammar we extract relations from.
//
// A spec says, for its grammar, which node types are:
//   defs     definitions → a node in the graph. value: kind string, or (node) => kind | null
//            (null = not a definition here). The def's name comes from `name(node)` or the
//            generic nameOf().
//   scopes   blocks that attach their children to a type defined elsewhere (Rust `impl T`,
//            Swift `extension T`, Go method receivers, C++ `T::m`): (node) => { type, super? }
//   calls    call sites → a CALLS ref. value: [field holding the callee (null = the call node
//            itself carries name + receiver fields), ref kind]; `callee(node)` overrides both
//            (null: the default; an object with no name: this node calls nothing)
//   imports  (node, file) => [{ source, names: [local names], alias? }]
//   supers   (defNode) => [{ name, kind: 'extends' | 'implements' }]
//   name     (defNode, file) => the definition's name, when nameOf() is not it
//   isTest   (defNode, name) => bool, on top of the file-path test heuristic
//   container  (defNode) => type name | null: the type a definition attaches to that no enclosing
//            block names (JavaScript `X.prototype.y = function`)
//   tokenCalls  node type → (node) => [{ name, qual }]: calls the syntax holds no call node for
//            (in unparsed token trees, a wrapper's wrapped component)
//   members  node type → (node) => { names, owns? } | null: definitions a framework declares by a call
//            in a class or module body (Ruby `scope :active, -> {…}`, `has_many :comments`,
//            `delegate :x, to: :y`, `attr_reader :a`, `define_method :x`): each name a method of the
//            enclosing type; `owns` when the call's block or lambda is that one method's body
//   valueRefs  node type → (node) => [{ name, qual }]: names a construct passes as a value that the
//            generic value positions (extract.mjs) do not see (Ruby `method(:x)`, a callback symbol)
//   bareValues  false where a bare identifier in a value position is as likely a call or a local as a
//            function (Ruby): only valueRefs and qualified values count there
//   via      (defNode, kind) => 'framework' | null: a definition only syntax may link (a router's procedure)
//   alias    (node) => { name, qual } | null: `export const X = Y` (or `= Y.Z`) at module level, X another name for Y
//   import names are local names, or `local=original` when aliased (`import { a as b }` → `b=a`).
// Anything a spec does not name is walked through, never extracted. Files in a language with no
// spec (or none of these) still become file nodes, so path search covers them.

const text = (n) => (n ? n.text : '')
const field = (n, f) => n.childForFieldName(f)
const named = (n) => (n.namedChildren ? n.namedChildren.slice() : Array.from({ length: n.namedChildCount }, (_, i) => n.namedChild(i))) // one call: namedChild(i) walks the children before i
const kids = (n, ...types) => named(n).filter((c) => types.includes(c.type))
const deep = (n, types, out = []) => { for (const c of named(n)) { if (types.includes(c.type)) out.push(c); else deep(c, types, out) } return out }
const unquote = (s) => s.replace(/^[`'"<]+|[`'">]+$/g, '')
const hasKeyword = (n, kw) => { for (const c of n.children) if (!c.isNamed && c.type === kw) return true; return false }
const prevSibling = (n) => n.previousNamedSibling
const LEAF = /^(identifier|simple_identifier|type_identifier|field_identifier|property_identifier|constant|name|namespace_identifier|package_identifier|scoped_type_identifier|private_property_identifier)$/

// The identifier a definition is known by: its `name` field, else the first identifier-like child.
export function nameOf(n) {
  const f = field(n, 'name')
  if (f) return lastSegment(f)
  const c = named(n).find((c) => LEAF.test(c.type))
  return c ? lastSegment(c) : null
}

// Last identifier of a (possibly qualified) name node: `a::b::C` → C, `pkg.Mod` → Mod.
export function lastSegment(n) {
  if (!n) return null
  if (/^(generic_type|generic_name|parameterized_type|template_type)$/.test(n.type)) return lastSegment(field(n, 'type') || field(n, 'name') || n.namedChild(0)) // Foo<W> → Foo, not W
  if (n.namedChildCount === 0) return n.text.replace(/<.*$/, '').split(/::|\.|\\/).pop() || null
  const f = field(n, 'name') || field(n, 'field') || field(n, 'property')
  if (f) return lastSegment(f)
  const leaves = named(n).filter((c) => LEAF.test(c.type) || c.namedChildCount > 0)
  return leaves.length ? lastSegment(leaves[leaves.length - 1]) : n.text
}

// A literal may hold a secret (a token, a password in SQL), a comment anything: the graph keeps
// neither. `bare(node, to)` is the node's source up to `to`, each string, template, character or
// regex literal in it shown as `…` between its delimiters (`'…'`, `r#"…"#`, `f"…"`, `"""…"""`,
// `/…/`; a heredoc, `%q(…)` or `?c` as `…` alone) and each comment dropped. A literal that runs past
// `to` ends the text.
const LITERAL = new Set([
  'string', 'template_string', 'template_literal_type', 'regex', 'jsx_text', // JavaScript, TypeScript, Python, Ruby, PHP (JSX text is a literal too)
  'string_literal', 'raw_string_literal', 'char_literal', 'character_literal', // Rust, Java, Kotlin, C, C++, C#
  'interpreted_string_literal', 'rune_literal', // Go
  'verbatim_string_literal', 'interpolated_string_expression', // C#
  'character', 'string_array', 'delimited_symbol', 'subshell', 'heredoc_body', // Ruby
  'encapsed_string', 'heredoc', 'nowdoc', // PHP
  'line_string_literal', 'multi_line_string_literal', 'regex_literal', // Swift
])
const hide = (n) => {
  const m = /heredoc|nowdoc/.test(n.type) ? null : /^(\w{0,3}|[@$]{0,2})(#*)(['"`/])(\3\3)?/.exec(n.text)
  return m ? `${m[0]}…${m[3]}${m[4] || ''}${m[2]}` : '…'
}
export function bare(n, to = n.endIndex) {
  if (LITERAL.has(n.type)) return hide(n)
  const src = n.text, from = n.startIndex, out = []
  let at = from
  const visit = (p) => {
    for (const c of p.namedChildren) {
      if (c.startIndex >= to) return false
      if (LITERAL.has(c.type)) { out.push(src.slice(at - from, c.startIndex - from), hide(c)); at = c.endIndex }
      else if (/comment$/.test(c.type)) { out.push(src.slice(at - from, c.startIndex - from)); at = c.endIndex; while (at < to && /[ \t]/.test(src[at - from])) at++ }
      else if (visit(c) === false) return false
    }
  }
  visit(n)
  if (at < to) out.push(src.slice(at - from, to - from))
  return out.join('')
}

// What a call site calls: { name, qual } where qual is the receiver / scope text ('' for a bare call).
const NAME_FIELDS = ['name', 'field', 'property', 'attribute', 'method', 'suffix']
const RECV_FIELDS = ['object', 'value', 'operand', 'receiver', 'scope', 'argument', 'path', 'expression', 'target']
export function calleeOf(n) {
  if (!n || LITERAL.has(n.type)) return null // `handlers['…'](x)` calls by a value, never by a name
  if (n.namedChildCount === 0) return { name: n.text.split(/::|\.|\\|->/).pop(), qual: '' }
  if (/generic|template/.test(n.type)) return calleeOf(field(n, 'function') || field(n, 'name') || n.namedChild(0))
  for (const f of NAME_FIELDS) {
    const c = field(n, f)
    if (!c) continue
    const inner = calleeOf(c)
    if (!inner) return null
    const r = RECV_FIELDS.map((rf) => field(n, rf)).find(Boolean)
    return { name: inner.name, qual: r ? bare(r) : inner.qual }
  }
  const ch = named(n)
  if (ch.length === 0) return null
  const last = calleeOf(ch[ch.length - 1])
  if (!last) return null
  return { name: last.name, qual: ch.length > 1 ? ch.slice(0, -1).map((c) => bare(c)).join('.') : last.qual }
}

// ───────────────────────── JavaScript / TypeScript / TSX ─────────────────────────
const FN_VALUE = /^(arrow_function|function_expression|function|generator_function)$/
const fnValue = (n) => { const v = field(n, 'value'); return v && FN_VALUE.test(v.type) }
// `exports.x = function`, `module.exports.x = …`, `obj.x = () => …`, `X.prototype.y = function`: a
// function defined by assignment to a member (CommonJS modules, prototypes, mixins). Its container:
// `X` for a prototype member, the object's name for `obj.x`, none for an export.
const assignedFn = (n) => { const l = field(n, 'left'), r = field(n, 'right'); return !!(l && r && l.type === 'member_expression' && FN_VALUE.test(r.type) && field(l, 'property')) }
const assignedOwner = (n) => {
  const o = field(field(n, 'left'), 'object')
  if (!o) return null
  if (o.type === 'member_expression' && text(field(o, 'property')) === 'prototype') { const t = field(o, 'object'); return t && t.type === 'identifier' ? t.text : null }
  if (o.type === 'identifier') return o.text === 'exports' || o.text === 'module' ? null : o.text
  if (o.type === 'member_expression' && o.text === 'module.exports') return null
  return null
}
const jsImports = (n) => {
  const src = field(n, 'source')
  if (!src) return []
  const names = []
  for (const s of deep(n, ['import_specifier', 'export_specifier'])) names.push(field(s, 'alias') ? `${text(field(s, 'alias'))}=${text(field(s, 'name'))}` : text(field(s, 'name')))
  for (const c of deep(n, ['import_clause'])) for (const id of kids(c, 'identifier')) names.push(id.text)
  const ns = deep(n, ['namespace_import'])[0]
  return [{ source: unquote(src.text), names, alias: ns ? text(kids(ns, 'identifier')[0]) : null }]
}
const jsSupers = (n) => {
  const out = []
  for (const h of kids(n, 'class_heritage')) {
    for (const e of kids(h, 'extends_clause')) for (const v of named(e)) if (!/arguments/.test(v.type)) out.push({ name: lastSegment(v), kind: 'extends' })
    for (const i of kids(h, 'implements_clause')) for (const v of named(i)) out.push({ name: lastSegment(v), kind: 'implements' })
  }
  for (const e of kids(n, 'extends_type_clause', 'extends_clause')) for (const v of named(e)) out.push({ name: lastSegment(v), kind: 'extends' })
  return out
}
// A function made by a call: `const Text = forwardRef(function Text(…) {…})`, `memo(…)`,
// `React.memo(…)`, `styled.View\`…\``, `styled(View)`, `withX(Component)`, `connect(…)(Component)`,
// `create<State>()((set) => …)`, `debounce(() => …)`. At module level the value is a call whose callee
// is a known wrapper (a `withX` given a component), or a plain function (`debounce`, not a member
// chain, `t.procedure.use(…)`) whose first or last argument is a function (or such a call); deeper, only
// a component wrapper counts. What the call returns is taken to be a function of the variable's name.
// Not a value built from a callback: an array method (`list.map(…)`), a timer, a hook that returns a
// value (`useMemo`), a table or a context built with a callback (`pgTable('t', {…}, (t) => …)`,
// `createContext(() => {})`), a schema refined by one (`z.object({…}).refine(…)`).
const WRAPPER = /^(forwardRef|memo|observer|lazy|styled|connect|compose|create\w*Component)$/
const COMPONENT_WRAPPER = /^(forwardRef|memo|observer|styled|create\w*Component)$/
const same = (a, b) => !!a && !!b && a.id === b.id
const NOT_WRAPPER = /^(setTimeout|setInterval|setImmediate|requestAnimationFrame|queueMicrotask|Promise|describe|it|test|use(?!\w*(Callback|Event)$)[A-Z]\w*|\w*Table|createContext|refine|superRefine|transform|use)$/
// a plain function, or a curried call of one (`create<State>()(…)`): no member chain
const plainCallee = (f) => !!f && (f.type === 'identifier' || (f.type === 'call_expression' && plainCallee(field(f, 'function'))))
const unwrapValue = (v) => { while (v && /^(satisfies_expression|as_expression|parenthesized_expression|non_null_expression)$/.test(v.type)) v = v.namedChild(0); return v }
const calleeHead = (f) => { // the name a callee is known by: `styled` in `styled.View` / `styled(View)`, `memo` in `React.memo`
  if (!f) return null
  if (f.type === 'call_expression') return calleeHead(field(f, 'function'))
  if (f.type === 'member_expression') { const o = field(f, 'object'); return o && /^styled\b/.test(o.text) ? 'styled' : text(field(f, 'property')) }
  return f.type === 'identifier' ? f.text : null
}
const wrapsFn = (call, depth = 0) => {
  if (!call || call.type !== 'call_expression' || depth > 4) return false
  const f = field(call, 'function'), head = calleeHead(f)
  if (head && NOT_WRAPPER.test(head)) return false
  if (f && f.type === 'member_expression' && COMMON_METHODS.js.has(text(field(f, 'property')))) return false
  if (head && WRAPPER.test(head)) return true
  const args = field(call, 'arguments')
  const list = args && args.type === 'arguments' ? named(args) : []
  if (head && /^with[A-Z]/.test(head) && list.some((a) => a.type === 'identifier' && /^\p{Lu}/u.test(a.text))) return true // an HOC, not `withTiming(1)`
  if (!plainCallee(f)) return false
  const ends = [list[0], list[list.length - 1]].filter(Boolean).map(unwrapValue)
  return ends.some((a) => FN_VALUE.test(a.type) || wrapsFn(a, depth + 1)) || (f && f.type === 'call_expression' && wrapsFn(f, depth + 1))
}
const atModuleLevel = (decl) => { const d = decl.parent, p = d && d.parent; return !!p && /^(lexical_declaration|variable_declaration)$/.test(d.type) && (p.type === 'program' || p.type === 'export_statement') }
// a known wrapper defines a component at any depth (`const View = memo(…)` inside a test); any other
// call with a function argument only at module level
const knownWrap = (v) => !!v && v.type === 'call_expression' && COMPONENT_WRAPPER.test(calleeHead(field(v, 'function')) || '')
const wrappedFn = (n) => field(n, 'name')?.type === 'identifier' && (atModuleLevel(n) ? wrapsFn(unwrapValue(field(n, 'value'))) : knownWrap(unwrapValue(field(n, 'value'))))
// A router of procedures: `createTRPCRouter({ … })`, `router({ … })`, `t.router({ … })`, or an object
// literal `satisfies TRPCRouterRecord`. The router is an object definition; each of its keys a member.
const ROUTER_CALL = /^(createTRPCRouter|createRouter|router|mergeRouters)$/
const routerObject = (v) => {
  v = unwrapValue(v)
  if (!v) return null
  if (v.type === 'call_expression') { const f = field(v, 'function'), a = field(v, 'arguments'); const first = a && named(a)[0]; return f && ROUTER_CALL.test(lastSegment(f) || '') && first && first.type === 'object' ? first : null }
  return null
}
const routerOf = (decl) => {
  const v = field(decl, 'value')
  if (!v || !atModuleLevel(decl) || field(decl, 'name')?.type !== 'identifier') return null
  if (v.type === 'satisfies_expression' && /Router/.test(text(v.namedChild(1)))) { const o = unwrapValue(v.namedChild(0)); return o && o.type === 'object' ? o : null }
  return routerObject(v)
}
// one answer per object literal (its pairs ask the same question): the last tree's, by node id
let routerObjects = { tree: null, of: new Map() }
const routerPair = (n) => {
  const o = n.parent
  if (!o || o.type !== 'object') return false
  if (routerObjects.tree !== o.tree) routerObjects = { tree: o.tree, of: new Map() }
  if (routerObjects.of.has(o.id)) return routerObjects.of.get(o.id)
  let d = o.parent
  while (d && d.type !== 'variable_declarator' && /^(arguments|call_expression|satisfies_expression|as_expression|parenthesized_expression)$/.test(d.type)) d = d.parent
  const yes = !!d && d.type === 'variable_declarator' && same(routerOf(d), o)
  routerObjects.of.set(o.id, yes)
  return yes
}
// `export default () => …`, `export default function () {}`, `export default memo(…)`: a definition
// with no name of its own, known by its file's (`Home.tsx` → Home; `index.tsx` → its folder's name).
const defaultFn = (n) => { const v = unwrapValue(field(n, 'value')); return !!v && (FN_VALUE.test(v.type) && !field(v, 'name') || wrapsFn(v)) }
export const nameFromFile = (file) => {
  if (!file) return null
  const parts = file.split('/')
  let stem = parts.pop().replace(/\.[^.]+$/, '').replace(/\.(ios|android|native|web)$/, '')
  if (stem === 'index' && parts.length) stem = parts.pop()
  const words = stem.split(/[^\p{L}\p{N}_$]+/u).filter(Boolean)
  const id = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('')
  return /^[\p{L}_$]/u.test(id) ? id : null
}
// `export default memo(Card)` beside `function Card`: the file's name is the wrapped one's, no new definition
const defaultName = (n, file) => {
  const name = nameFromFile(file), v = unwrapValue(field(n, 'value'))
  const wrapsOwn = (c) => c && c.type === 'call_expression' && (named(field(c, 'arguments') || c).some((a) => a.type === 'identifier' && a.text === name) || wrapsOwn(field(c, 'function')))
  return name && !wrapsOwn(v) ? name : null
}
// JSX: rendering `<Button />`, `<Button>…</Button>` or `<UI.Row />` calls the component. A lowercase
// tag (`<div>`, `<path>`) is the host's own element, never a call.
const jsxCallee = (n) => {
  const t = field(n, 'name')
  if (!t) return { name: null }
  if (t.type === 'identifier') return /^[\p{Lu}_$]/u.test(t.text) ? { name: t.text, qual: '' } : { name: null }
  if (t.type === 'member_expression') return calleeOf(t) || { name: null }
  return { name: null }
}
// What a wrapper wraps: `memo(Button)`, `withTheme(Card)`, `styled(View)`, `connect(…)(Screen)`: the
// wrapped definition renders what it wraps, a call the syntax holds no call node for.
// anc: the walker's ancestors of n, nearest last (extract.mjs): a step up is a lookup there, where
// tree-sitter's `parent` searches from the root (a nest of calls would cost the square of its depth).
const wrappedArgs = (n, anc = null) => {
  const caps = named(n).filter((a) => a.type === 'identifier' && /^\p{Lu}/u.test(a.text))
  if (!caps.length) return [] // no component name among the arguments: nothing to wrap
  let k = anc ? anc.length : 0
  const parentOf = (x) => (anc ? (k > 0 ? anc[--k] : null) : x.parent)
  const call = parentOf(n)
  if (!call || call.type !== 'call_expression' || !same(field(call, 'arguments'), n)) return []
  let up = call, p = parentOf(up)
  while (p && p.type === 'call_expression') { up = p; p = parentOf(up) }
  while (p && /^(satisfies_expression|as_expression|parenthesized_expression)$/.test(p.type)) { up = p; p = parentOf(up) }
  const owner = p
  const defined = owner && ((owner.type === 'variable_declarator' && same(field(owner, 'value'), up) && wrappedFn(owner)) || (owner.type === 'export_statement' && same(field(owner, 'value'), up) && defaultFn(owner)))
  return defined ? caps.map((a) => ({ name: a.text, qual: '' })) : []
}
const js = {
  defs: {
    function_declaration: 'function', generator_function_declaration: 'function', function_signature: 'function',
    class_declaration: 'class', abstract_class_declaration: 'class', class: 'class',
    method_definition: 'method', method_signature: 'method', abstract_method_signature: 'method',
    interface_declaration: 'interface', type_alias_declaration: 'type', enum_declaration: 'enum',
    variable_declarator: (n) => (fnValue(n) || wrappedFn(n) ? 'function' : routerOf(n) ? 'object' : null),
    // a class field holding a function is a method; any other is a field (`private repo: Repo`, `count = 0`)
    public_field_definition: (n) => (fnValue(n) ? 'method' : 'field'),
    field_definition: (n) => (fnValue(n) ? 'method' : 'field'),
    assignment_expression: (n) => (assignedFn(n) ? (assignedOwner(n) ? 'method' : 'function') : null),
    export_statement: (n) => (defaultFn(n) ? 'function' : null),
    pair: (n) => (routerPair(n) ? 'method' : null),
  },
  name: (n, file) => (n.type === 'field_definition' ? lastSegment(field(n, 'property')) : n.type === 'assignment_expression' ? text(field(field(n, 'left'), 'property'))
    : n.type === 'export_statement' ? defaultName(n, file) : n.type === 'pair' ? unquote(text(field(n, 'key'))) : nameOf(n)),
  container: (n) => (n.type === 'assignment_expression' ? assignedOwner(n) : null),
  // a router's procedure is linked only by syntax (`appRouter.health`, a typed caller), never by its name
  via: (n) => (n.type === 'pair' ? 'framework' : null),
  alias: (n) => {
    if (n.type !== 'variable_declarator' || !atModuleLevel(n)) return null
    const x = field(n, 'name'), y = unwrapValue(field(n, 'value'))
    if (!x || !y || x.type !== 'identifier') return null
    if (y.type === 'identifier') return { name: x.text, qual: y.text }
    // `export const Slot = Header.Slot`: a member of a namespace
    const o = y.type === 'member_expression' ? field(y, 'object') : null, p = o && field(y, 'property')
    return o && p && o.type === 'identifier' && p.type === 'property_identifier' ? { name: x.text, qual: `${o.text}.${p.text}` } : null
  },
  calls: { call_expression: ['function', 'call'], new_expression: ['constructor', 'new'], jsx_opening_element: ['name', 'call'], jsx_self_closing_element: ['name', 'call'] },
  callee: (n) => (n.type === 'jsx_opening_element' || n.type === 'jsx_self_closing_element' ? jsxCallee(n) : null),
  tokenCalls: { arguments: wrappedArgs },
  imports: {
    import_statement: jsImports,
    export_statement: jsImports,
    // `const { View } = jest.requireActual<typeof import('x')>('x')`: in a .tsx file the grammar reads the
    // type argument as comparisons, so the call is matched by its text (only the module path is kept)
    binary_expression: (v) => {
      const d = v.parent, decl = d && d.type === 'variable_declarator' && same(field(d, 'value'), v) ? field(d, 'name') : null
      if (!decl) return []
      const m = /^(?:jest\.requireActual|jest\.requireMock|require)\s*<[^]*>\s*\(\s*(['"])([^'"\n]+)\1\s*\)$/.exec(v.text)
      return m ? [{ source: m[2], names: decl.type === 'object_pattern' ? deep(decl, ['shorthand_property_identifier_pattern', 'identifier']).map(text) : [], alias: decl.type === 'identifier' ? decl.text : null }] : []
    },
    call_expression: (n) => {
      const f = field(n, 'function'), a = field(n, 'arguments')
      if (!f || !a || !/^(require|import|jest\.requireActual|jest\.requireMock|jest\.createMockFromModule)$/.test(f.text)) return []
      const s = named(a)[0]
      if (!s || !/string|template_string/.test(s.type)) return []
      // `const { View } = require('react-native')`, also through `as typeof import(…)`, `await`, parentheses
      let up = n.parent
      while (up && /^(as_expression|satisfies_expression|parenthesized_expression|non_null_expression|await_expression)$/.test(up.type)) up = up.parent
      const decl = up && up.type === 'variable_declarator' ? field(up, 'name') : null
      return [{ source: unquote(s.text), names: decl && decl.type === 'object_pattern' ? deep(decl, ['shorthand_property_identifier_pattern', 'identifier']).map(text) : [], alias: decl && decl.type === 'identifier' ? decl.text : null }]
    },
  },
  supers: jsSupers,
}

// ───────────────────────── Python ─────────────────────────
// A class-level annotated attribute (`order_created: Callable[…]`, a settings field `TIMEOUT: int = 60`,
// a dataclass or model field): a field of its class. An unannotated assignment is not one.
const pyClassField = (n) => {
  if (!field(n, 'type')) return false // most assignments: no annotation, asked first
  const l = field(n, 'left'), st = n.parent, block = st && st.parent
  return !!(field(n, 'type') && l && l.type === 'identifier' && st.type === 'expression_statement' && block && block.type === 'block' && block.parent && block.parent.type === 'class_definition')
}
const py = {
  defs: { function_definition: 'function', class_definition: 'class', assignment: (n) => (pyClassField(n) ? 'field' : null) },
  calls: { call: ['function', 'call'] },
  imports: {
    import_statement: (n) => named(n).map((c) => c.type === 'aliased_import'
      ? { source: text(field(c, 'name')), names: [], alias: text(field(c, 'alias')) }
      : { source: c.text, names: [], alias: c.text.split('.')[0] }),
    import_from_statement: (n) => {
      const mod = field(n, 'module_name')
      const names = []
      for (const c of n.childrenForFieldName('name')) { // one call: an index loop walks the children before each
        names.push(c.type === 'aliased_import' ? `${text(field(c, 'alias'))}=${lastSegment(field(c, 'name'))}` : lastSegment(c))
      }
      return [{ source: text(mod), names: names.filter(Boolean) }]
    },
  },
  supers: (n) => { const s = field(n, 'superclasses'); return s ? named(s).filter((c) => c.type !== 'keyword_argument').map((c) => ({ name: lastSegment(c), kind: 'extends' })) : [] },
  isTest: (n, name) => /^test_?/i.test(name) && n.type === 'function_definition',
}

// ───────────────────────── Rust ─────────────────────────
const rustUse = (n, prefix, out) => {
  if (!n) return
  switch (n.type) {
    case 'scoped_use_list': { const p = field(n, 'path'); const base = [prefix, text(p)].filter(Boolean).join('::'); for (const c of named(field(n, 'list') || n)) if (c !== p) rustUse(c, base, out); break }
    case 'use_list': for (const c of named(n)) rustUse(c, prefix, out); break
    case 'use_as_clause': { const p = text(field(n, 'path')); const full = [prefix, p].filter(Boolean).join('::'); const i = full.lastIndexOf('::'); out.push({ source: i < 0 ? full : full.slice(0, i), names: [`${text(field(n, 'alias'))}=${full.split('::').pop()}`] }); break }
    case 'use_wildcard': out.push({ source: [prefix, text(named(n)[0])].filter(Boolean).join('::'), names: [] }); break
    default: { const full = [prefix, n.text].filter(Boolean).join('::'); const i = full.lastIndexOf('::'); out.push(i < 0 ? { source: full, names: [], alias: full } : { source: full.slice(0, i), names: [full.slice(i + 2)] }) }
  }
}
// ── Rust: the accessors a derive generates ──
// `Getters` and `CopyGetters` give `<field>()`, `MutGetters` `<field>_mut()`, `Setters` `set_<field>()`.
// Which fields get them:
//   - getset: only what a `#[getset(get, set, get_mut, get_copy)]` (or `#[get]`, `#[set = "pub"]` …)
//     asks for, on the struct (every field) or on a field; `with_prefix` names a getter `get_<field>`;
//     `#[getset(skip)]` leaves a field out;
//   - with no such attribute anywhere (derive-getters, derive_setters, a repository's own proc macro):
//     every named field. `#[getter(skip)]`, `#[setters(skip)]`, `#[skip_getter]`, `#[skip_setter]` leave
//     one out, `#[getter(rename = "x")]` renames it, `#[setters(prefix = "with_")]` sets the setters'
//     prefix, and derive_setters names a setter after its field when the file uses that crate.
// A tuple struct gets none: none of these derives takes one.
// `derive(…)` lists in an attribute's text, `cfg_attr(…, derive(…))` too: the names, their path dropped
function deriveNames(text) {
  const out = []
  for (const m of text.matchAll(/\bderive\s*\(/g)) {
    let depth = 1, i = m.index + m[0].length, from = i
    const parts = []
    for (; i < text.length && depth; i++) {
      const c = text[i]
      if (c === '(') depth++
      else if (c === ')') { if (--depth === 0) parts.push(text.slice(from, i)) }
      else if (c === ',' && depth === 1) { parts.push(text.slice(from, i)); from = i + 1 }
    }
    for (const p of parts) { const name = p.trim().split('::').pop(); if (name) out.push(name) }
  }
  return out
}
// An attribute's path and arguments: `#[getset(get = "pub")]` → { head: 'getset', args: 'get = "pub"' };
// `#[set = "pub"]` → { head: 'set', args: '"pub"' }; `#[get]` → { head: 'get', args: '' }
function attrOf(text) {
  const m = text.replace(/^#!?\[\s*/, '').replace(/\]\s*$/, '').trim().match(/^([\w:]+)\s*(?:\(([\s\S]*)\)|=\s*([\s\S]*))?$/)
  return m ? { head: m[1].split('::').pop(), args: (m[2] ?? m[3] ?? '').trim() } : null
}
// `key = "value"` or `key` items of an attribute's arguments (value undefined for a bare key)
const attrItems = (args) => [...args.matchAll(/(\w+)\s*(?:=\s*"([^"]*)")?/g)].map((m) => ({ key: m[1], value: m[2] }))
// the getset kinds an attribute list asks for: Map kind → its value (`pub with_prefix`); 'skip' too
function getsetKinds(attrs) {
  const k = new Map()
  for (const a of attrs) {
    if (a.head === 'getset') for (const it of attrItems(a.args)) k.set(it.key, it.value ?? '')
    else if (/^(get|set|get_mut|get_copy)$/.test(a.head)) k.set(a.head, a.args.replace(/"/g, ''))
  }
  return k
}
// an option of the attributes named `heads`: its string value, true for a bare key, null when absent
const optionOf = (attrs, heads, key) => { for (const a of attrs) if (heads.includes(a.head)) for (const it of attrItems(a.args)) if (it.key === key) return it.value ?? true; return null }
function rustAccessors(n) {
  const outer = []
  for (let p = prevSibling(n); p && (p.type === 'attribute_item' || /comment/.test(p.type)); p = prevSibling(p)) if (p.type === 'attribute_item') outer.push(p.text)
  const derives = new Set(outer.flatMap(deriveNames))
  const getter = derives.has('Getters') || derives.has('CopyGetters'), mut = derives.has('MutGetters'), setter = derives.has('Setters')
  const body = field(n, 'body')
  if (!(getter || mut || setter) || !body || body.type !== 'field_declaration_list') return []
  const structAttrs = outer.map(attrOf).filter(Boolean)
  const fields = []
  let pending = []
  for (const c of named(body)) {
    if (c.type === 'attribute_item') { const a = attrOf(c.text); if (a) pending.push(a); continue }
    if (c.type !== 'field_declaration') { if (!/comment/.test(c.type)) pending = []; continue }
    const id = field(c, 'name')
    if (id) fields.push({ name: id.text, line: id.startPosition.row + 1, attrs: pending })
    pending = []
  }
  const onStruct = getsetKinds(structAttrs)
  const gated = onStruct.size > 0 || fields.some((f) => getsetKinds(f.attrs).size > 0)
  let prefix = optionOf(structAttrs, ['setters', 'setter'], 'prefix')
  if (typeof prefix !== 'string') {
    if (gated) prefix = 'set_'
    else { let root = n; while (root.parent) root = root.parent; prefix = /\bderive_setters\b/.test(root.text) ? '' : 'set_' }
  }
  const out = []
  for (const f of fields) {
    const own = getsetKinds(f.attrs)
    const has = (k) => own.has(k) || onStruct.has(k)
    const value = (k) => (own.has(k) ? own.get(k) : onStruct.get(k)) || ''
    const heads = new Set(f.attrs.map((a) => a.head))
    const skip = own.has('skip')
    const skipGet = skip || heads.has('skip_getter') || optionOf(f.attrs, ['getter', 'getters'], 'skip') !== null
    const skipSet = skip || heads.has('skip_setter') || optionOf(f.attrs, ['setter', 'setters'], 'skip') !== null
    const at = (name) => out.push({ name, line: f.line })
    if (getter && !skipGet && (!gated || has('get') || has('get_copy'))) {
      const rename = optionOf(f.attrs, ['getter', 'getters'], 'rename')
      at(typeof rename === 'string' ? rename : /\bwith_prefix\b/.test(value('get') || value('get_copy')) ? `get_${f.name}` : f.name)
    }
    if (mut && !skipGet && (!gated || has('get_mut'))) at(`${f.name}_mut`)
    if (setter && !skipSet && (!gated || has('set'))) {
      const rename = optionOf(f.attrs, ['setter', 'setters'], 'rename')
      at(typeof rename === 'string' ? rename : `${prefix}${f.name}`)
    }
  }
  return out
}

const rust = {
  // what a `Result` or an `Option` holds, kept by these (bindings.mjs IDENTITY): the typing looks through both
  keepsValue: /^(map_err|ok|ok_or|ok_or_else|or|or_else|unwrap_or|unwrap_or_else|copied|inspect|inspect_err|context|with_context)$/,
  defs: {
    function_item: 'function', function_signature_item: 'function', struct_item: 'struct', enum_item: 'enum', union_item: 'struct',
    trait_item: 'trait', type_item: 'type', macro_definition: 'macro',
    mod_item: (n) => (field(n, 'body') ? 'module' : null),
  },
  scopes: { impl_item: (n) => ({ type: lastSegment(field(n, 'type')), super: field(n, 'trait') ? lastSegment(field(n, 'trait')) : null }) },
  calls: { call_expression: ['function', 'call'], macro_invocation: ['macro', 'macro'] },
  // Macro arguments are unparsed token trees: `assert!(run() > 0)` still calls run. The receiver is the
  // whole path before the name (`RetentionClass::Ordinary.deadline(…)`, `self.repo.find(…)`), and the
  // line is the name's, not the macro's.
  tokenCalls: {
    token_tree: (n) => {
      const out = [], ch = named(n)
      const gap = (a, b) => n.text.slice(a.endIndex - n.startIndex, b.startIndex - n.startIndex).trim()
      const PATHY = /^(identifier|self|super|crate)$/
      for (let i = 0; i + 1 < ch.length; i++) {
        if (ch[i].type !== 'identifier' || ch[i + 1].type !== 'token_tree' || !ch[i + 1].text.startsWith('(')) continue
        if (gap(ch[i], ch[i + 1])) continue
        const before = i > 0 ? gap(ch[i - 1], ch[i]) : ''
        let qual = ''
        if (before === '::' || before === '.') {
          qual = bare(ch[i - 1])
          if (PATHY.test(ch[i - 1].type)) for (let j = i - 1; j > 0 && PATHY.test(ch[j - 1].type); j--) { const s = gap(ch[j - 1], ch[j]); if (s !== '::' && s !== '.') break; qual = `${ch[j - 1].text}${s}${qual}` }
        }
        out.push({ name: ch[i].text, qual, line: ch[i].startPosition.row + 1 })
      }
      return out
    },
  },
  imports: {
    use_declaration: (n) => { const out = []; rustUse(field(n, 'argument'), '', out); return out },
    mod_item: (n) => (field(n, 'body') ? [] : [{ source: 'self::' + nameOf(n), names: [], alias: nameOf(n), mod: true }]),
  },
  supers: (n) => (n.type === 'trait_item' && field(n, 'bounds') ? named(field(n, 'bounds')).map((c) => ({ name: lastSegment(c), kind: 'extends' })) : []),
  isTest: (n) => { const p = prevSibling(n); return n.type === 'function_item' && !!p && p.type === 'attribute_item' && /\btest\b/.test(p.text) },
  // `#[derive(Getters, Setters)]` (a crate's or the repository's own macro): the accessors it generates
  // for each named field, which no source declares ({ name, line }: the field's line). See rustAccessors.
  accessors: (n) => (n.type === 'struct_item' ? rustAccessors(n) : []),
}

// ───────────────────────── Go ─────────────────────────
const goRecvType = (n) => { const r = field(n, 'receiver'); const t = r && deep(r, ['type_identifier'])[0]; return t ? t.text : null }
const go = {
  capitalFunctions: true, // `Mk()` is a function (exported by its capital), never a type's constructor: bindings.mjs types it by its return
  defs: {
    function_declaration: 'function', method_declaration: 'method', method_spec: 'method', method_elem: 'method',
    type_spec: (n) => { const t = field(n, 'type'); return t && t.type === 'struct_type' ? 'struct' : t && t.type === 'interface_type' ? 'interface' : 'type' },
    type_alias: 'type',
  },
  scopes: { method_declaration: (n) => ({ type: goRecvType(n), self: true }) },
  calls: { call_expression: ['function', 'call'], composite_literal: ['type', 'new'] },
  imports: { import_spec: (n) => { const p = unquote(text(field(n, 'path'))); const a = field(n, 'name'); return [{ source: p, names: [], alias: a ? a.text : p.split('/').pop() }] } },
  isTest: (n, name) => /^(Test|Benchmark|Fuzz|Example)/.test(name),
}

// ───────────────────────── Java / Kotlin / Scala-ish ─────────────────────────
const java = {
  defs: {
    class_declaration: 'class', record_declaration: 'class', interface_declaration: 'interface', annotation_type_declaration: 'interface',
    enum_declaration: 'enum', method_declaration: 'method', constructor_declaration: 'constructor',
  },
  calls: { method_invocation: [null, 'call'], object_creation_expression: ['type', 'new'] },
  imports: { import_declaration: (n) => { const s = named(n).find((c) => /identifier/.test(c.type)); if (!s) return []; const wild = named(n).some((c) => c.type === 'asterisk'); const full = s.text; return wild ? [{ source: full, names: [], wildcard: true }] : [{ source: full, names: [full.split('.').pop()] }] } },
  supers: (n) => {
    const out = []
    const sc = field(n, 'superclass'); if (sc) for (const t of named(sc)) out.push({ name: lastSegment(t), kind: 'extends' })
    const si = field(n, 'interfaces'); if (si) for (const t of deep(si, ['type_identifier', 'scoped_type_identifier', 'generic_type'])) out.push({ name: lastSegment(t), kind: 'implements' })
    for (const e of kids(n, 'extends_interfaces')) for (const t of deep(e, ['type_identifier', 'scoped_type_identifier'])) out.push({ name: lastSegment(t), kind: 'extends' })
    return out
  },
  isTest: (n) => /^@(Test|ParameterizedTest)\b/m.test(text(kids(n, 'modifiers')[0])),
}
const kotlin = {
  defs: {
    class_declaration: (n) => (hasKeyword(n, 'interface') ? 'interface' : hasKeyword(n, 'enum') ? 'enum' : 'class'),
    object_declaration: 'class', function_declaration: 'function', type_alias: 'type', secondary_constructor: 'constructor',
  },
  calls: { call_expression: [null, 'call'] },
  callee: (n) => calleeOf(n.namedChild(0)),
  imports: { import_header: (n) => { const id = kids(n, 'identifier')[0]; if (!id) return []; const wild = /\.\*\s*$/.test(n.text); const alias = kids(n, 'import_alias')[0]; return [{ source: id.text, names: wild ? [] : [alias ? `${lastSegment(alias)}=${id.text.split('.').pop()}` : id.text.split('.').pop()], wildcard: wild }] } },
  supers: (n) => deep(n, ['delegation_specifier']).map((d) => ({ name: lastSegment(deep(d, ['type_identifier'])[0] || d), kind: d.namedChild(0)?.type === 'constructor_invocation' ? 'extends' : 'implements' })),
  isTest: (n) => /^@Test\b/m.test(text(kids(n, 'modifiers')[0])),
}

// ───────────────────────── C / C++ ─────────────────────────
const cDeclName = (d) => { while (d && d.type !== 'identifier' && d.type !== 'field_identifier' && d.type !== 'qualified_identifier' && d.type !== 'destructor_name' && d.type !== 'operator_name') d = field(d, 'declarator') || d.namedChild(0); return d }
const cDefName = (n) => {
  if (n.type === 'function_definition') { const d = cDeclName(field(n, 'declarator')); return d ? lastSegment(field(d, 'name') || d) : null }
  if (n.type === 'type_definition') return lastSegment(field(n, 'declarator'))
  return nameOf(n)
}
const withBody = (kind) => (n) => (field(n, 'body') && field(n, 'name') ? kind : null)
const c = {
  defs: {
    function_definition: 'function', struct_specifier: withBody('struct'), union_specifier: withBody('struct'), enum_specifier: withBody('enum'), type_definition: 'type',
    preproc_function_def: 'macro',
  },
  name: cDefName,
  calls: { call_expression: ['function', 'call'] },
  imports: { preproc_include: (n) => { const p = field(n, 'path'); return p ? [{ source: unquote(p.text), names: [], system: p.type === 'system_lib_string' }] : [] } },
}
const cpp = {
  ...c,
  defs: { ...c.defs, class_specifier: withBody('class'), namespace_definition: (n) => (field(n, 'name') ? 'namespace' : null), concept_definition: 'type', alias_declaration: 'type' },
  scopes: {
    function_definition: (n) => { const d = cDeclName(field(n, 'declarator')); return d && d.type === 'qualified_identifier' ? { type: lastSegment(field(d, 'scope')) } : null },
  },
  calls: { call_expression: ['function', 'call'], new_expression: ['type', 'new'] },
  supers: (n) => kids(n, 'base_class_clause').flatMap((b) => named(b).filter((t) => /type_identifier|qualified_identifier|template_type/.test(t.type)).map((t) => ({ name: lastSegment(t), kind: 'extends' }))),
}

// ───────────────────────── C# ─────────────────────────
const csharp = {
  capitalFunctions: true, // `Load()` is a method (C# capitalizes them), never a type's constructor: bindings.mjs types it by its return
  defs: {
    class_declaration: 'class', struct_declaration: 'struct', record_declaration: 'class', record_struct_declaration: 'struct', interface_declaration: 'interface', enum_declaration: 'enum',
    method_declaration: 'method', constructor_declaration: 'constructor', local_function_statement: 'function', delegate_declaration: 'type',
    namespace_declaration: 'namespace', file_scoped_namespace_declaration: 'namespace',
  },
  name: (n) => (/namespace/.test(n.type) ? text(field(n, 'name')) : nameOf(n)),
  calls: { invocation_expression: ['function', 'call'], object_creation_expression: ['type', 'new'] },
  imports: { using_directive: (n) => { const q = named(n).find((c) => /name|identifier/.test(c.type) && c !== field(n, 'alias')); return q ? [{ source: q.text, names: [], namespace: true }] : [] } },
  supers: (n) => { const b = field(n, 'bases') || kids(n, 'base_list')[0]; return b ? named(b).map((t) => ({ name: lastSegment(t), kind: /^I[A-Z]/.test(lastSegment(t) || '') ? 'implements' : 'extends' })) : [] },
  isTest: (n) => /\[(Test|Fact|Theory|TestMethod)\b/.test(text(kids(n, 'attribute_list')[0])),
}

// ───────────────────────── Ruby ─────────────────────────
// What a Rails-style class body declares by a call: each a method of the class (`Story.active`,
// `story.user`). Only literal symbols name one; a string, an interpolation or a variable never does.
const RB_SYM = (n) => (n && n.type === 'simple_symbol' ? n.text.slice(1) : null)
const RB_ASSOC = /^(has_many|has_one|belongs_to|has_and_belongs_to_many)$/
const RB_ACCESSOR = /^(attr_reader|attr_accessor|cattr_reader|cattr_accessor|mattr_reader|mattr_accessor)$/
const rbArgs = (n) => { const r = field(n, 'receiver'); if (r && r.type !== 'self') return null; const a = field(n, 'arguments'); return a ? named(a) : null }
const rbMembers = (n) => {
  const m = text(field(n, 'method')), a = rbArgs(n)
  if (!a || !a.length) return null
  if (m === 'scope' || RB_ASSOC.test(m) || m === 'define_method' || m === 'define_singleton_method') { const s = RB_SYM(a[0]); return s ? { names: [s], owns: true } : null }
  if (RB_ACCESSOR.test(m)) return { names: a.map(RB_SYM).filter(Boolean) }
  if (m === 'delegate') {
    const opts = new Map(a.filter((x) => x.type === 'pair').map((p) => [text(field(p, 'key')).replace(/^:|:$/g, ''), field(p, 'value')]))
    if (!opts.has('to')) return null
    const pre = opts.get('prefix')
    let prefix = ''
    if (pre && pre.type === 'true') prefix = RB_SYM(opts.get('to')) || null
    else if (pre && pre.type === 'simple_symbol') prefix = RB_SYM(pre)
    else if (pre && pre.type !== 'false' && pre.type !== 'nil') prefix = null // a prefix the syntax does not state
    if (prefix === null) return null
    return { names: a.map(RB_SYM).filter(Boolean).map((x) => (prefix ? `${prefix}_${x}` : x)) }
  }
  return null
}
// A method named by a literal symbol a callback-style macro passes (`before_action :require_user`,
// `after_commit :notify, if: :published?`, `validate :check`, `skip_before_action :x, only: [:show]`,
// `helper_method :current_user`), or the first one `method(:x)`, `send(:x)`, `public_send(:x)`,
// `respond_to?(:x)` pass: a reference to the class's own method of that name. Any other symbol is no
// method's name (`has_many :votes, through: :stories`, `render action: :new`, `group(:title)`: an
// association, an action, a column), and neither is an option other than `only`, `except`, `if`, `unless`.
const RB_CALLBACK = /^((prepend|append|skip)_)?(before|after|around)_\w+$|^(validate|helper_method)$|^skip_\w+_action$/
const RB_NAMED = /^(method|send|public_send|__send__|respond_to\?)$/
const RB_CALLBACK_OPTS = /^(only|except|if|unless)$/
const rbSymbols = (n, out = [], d = 0) => {
  if (d > 2) return out
  for (const c of named(n)) {
    if (c.type === 'simple_symbol') out.push({ name: c.text.slice(1), qual: 'self' })
    else if (c.type === 'pair') {
      if (!RB_CALLBACK_OPTS.test(text(field(c, 'key')).replace(/^:|:$/g, ''))) continue
      const v = field(c, 'value')
      if (v && v.type === 'simple_symbol') out.push({ name: v.text.slice(1), qual: 'self' }); else if (v && v.type === 'array') rbSymbols(v, out, d + 1)
    } else if (c.type === 'array') rbSymbols(c, out, d + 1)
  }
  return out
}
const rbValueRefs = (n) => {
  const a = field(n, 'arguments'), m = text(field(n, 'method')), recv = field(n, 'receiver')
  if (!a || (recv && recv.text !== 'self')) return []
  if (RB_NAMED.test(m)) { const s = RB_SYM(named(a)[0]); return s ? [{ name: s, qual: 'self' }] : [] }
  return !recv && RB_CALLBACK.test(m) ? rbSymbols(a) : []
}
const ruby = {
  defs: { method: 'function', singleton_method: 'method', class: 'class', module: 'module' },
  members: { call: rbMembers },
  valueRefs: { call: rbValueRefs },
  bareValues: false,
  calls: { call: [null, 'call'] },
  imports: {
    call: (n) => {
      const m = text(field(n, 'method'))
      if (!/^(require|require_relative|load|autoload)$/.test(m)) return []
      const s = deep(n, ['string'])[0]
      return s ? [{ source: unquote(s.text), names: [], relative: m === 'require_relative' }] : []
    },
  },
  supers: (n) => {
    const out = []
    const s = field(n, 'superclass'); if (s) out.push({ name: lastSegment(named(s)[0] || s), kind: 'extends' })
    const body = field(n, 'body')
    if (body) for (const c of kids(body, 'call')) if (/^(include|extend|prepend)$/.test(text(field(c, 'method')))) for (const a of deep(c, ['constant', 'scope_resolution'])) { out.push({ name: lastSegment(a), kind: 'implements' }); break }
    return out
  },
  isTest: (n, name) => /^test_/.test(name),
}

// ───────────────────────── PHP ─────────────────────────
const php = {
  defs: {
    function_definition: 'function', method_declaration: 'method', class_declaration: 'class', interface_declaration: 'interface',
    trait_declaration: 'trait', enum_declaration: 'enum',
  },
  calls: {
    function_call_expression: ['function', 'call'], member_call_expression: [null, 'call'], nullsafe_member_call_expression: [null, 'call'],
    scoped_call_expression: [null, 'call'], object_creation_expression: [null, 'new'],
  },
  callee: (n) => (n.type === 'object_creation_expression' ? calleeOf(named(n).find((c) => /name/.test(c.type))) : null),
  imports: {
    namespace_use_clause: (n) => { const q = named(n).find((c) => /qualified_name|^name$/.test(c.type)); const alias = field(n, 'alias'); return q ? [{ source: q.text.replace(/^\\/, ''), names: [alias ? `${alias.text}=${q.text.split('\\').pop()}` : q.text.split('\\').pop()] }] : [] },
    require_expression: (n) => phpInclude(n), require_once_expression: (n) => phpInclude(n), include_expression: (n) => phpInclude(n), include_once_expression: (n) => phpInclude(n),
  },
  supers: (n) => [
    ...kids(n, 'base_clause').flatMap((b) => named(b).map((t) => ({ name: lastSegment(t), kind: 'extends' }))),
    ...kids(n, 'class_interface_clause').flatMap((b) => named(b).map((t) => ({ name: lastSegment(t), kind: 'implements' }))),
  ],
  isTest: (n, name) => /^test/.test(name) && n.type === 'method_declaration',
}
const phpInclude = (n) => { const s = deep(n, ['string', 'encapsed_string'])[0]; return s ? [{ source: unquote(s.text), names: [], relative: true }] : [] }

// ───────────────────────── Swift ─────────────────────────
const swiftKind = (n) => (hasKeyword(n, 'extension') ? null : hasKeyword(n, 'struct') ? 'struct' : hasKeyword(n, 'enum') ? 'enum' : hasKeyword(n, 'actor') ? 'class' : 'class')
const swift = {
  defs: {
    class_declaration: swiftKind, protocol_declaration: 'protocol', function_declaration: 'function', protocol_function_declaration: 'method',
    init_declaration: 'constructor', typealias_declaration: 'type',
  },
  name: (n) => (n.type === 'init_declaration' ? 'init' : lastSegment(field(n, 'name') || named(n).find((c) => LEAF.test(c.type)))),
  scopes: { class_declaration: (n) => (hasKeyword(n, 'extension') ? { type: lastSegment(field(n, 'name')) } : null) },
  calls: { call_expression: [null, 'call'] },
  callee: (n) => calleeOf(n.namedChild(0)),
  imports: { import_declaration: (n) => { const id = kids(n, 'identifier')[0]; return id ? [{ source: id.text, names: [], module: true }] : [] } },
  supers: (n) => kids(n, 'inheritance_specifier').map((s) => ({ name: lastSegment(field(s, 'inherits_from') || s), kind: 'extends' })),
  isTest: (n, name) => /^test/.test(name) && n.type === 'function_declaration',
}

// ───────────────────────── registry ─────────────────────────
// family: languages whose symbols can call each other (resolution never crosses families).
export const LANGS = {
  javascript: { wasm: 'javascript', family: 'js', exts: ['.js', '.jsx', '.mjs', '.cjs'], spec: js },
  typescript: { wasm: 'typescript', family: 'js', exts: ['.ts', '.mts', '.cts'], spec: js },
  tsx: { wasm: 'tsx', family: 'js', exts: ['.tsx'], spec: js },
  python: { wasm: 'python', family: 'python', exts: ['.py', '.pyi'], spec: py },
  rust: { wasm: 'rust', family: 'rust', exts: ['.rs'], spec: rust },
  go: { wasm: 'go', family: 'go', exts: ['.go'], spec: go },
  java: { wasm: 'java', family: 'jvm', exts: ['.java'], spec: java },
  kotlin: { wasm: 'kotlin', family: 'jvm', exts: ['.kt', '.kts'], spec: kotlin },
  c: { wasm: 'c', family: 'c', exts: ['.c', '.h'], spec: c },
  cpp: { wasm: 'cpp', family: 'c', exts: ['.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx', '.ipp'], spec: cpp },
  csharp: { wasm: 'c_sharp', family: 'csharp', exts: ['.cs'], spec: csharp },
  ruby: { wasm: 'ruby', family: 'ruby', exts: ['.rb', '.rake'], spec: ruby },
  php: { wasm: 'php', family: 'php', exts: ['.php'], spec: php },
  swift: { wasm: 'swift', family: 'swift', exts: ['.swift'], spec: swift },
  // API contracts, read by hand (contracts.mjs): the pinned runtime has no grammar for them
  graphql: { wasm: null, family: 'graphql', exts: ['.graphql', '.gql'], spec: null, hand: true },
  proto: { wasm: null, family: 'proto', exts: ['.proto'], spec: null, hand: true },
  // Terraform and Terragrunt, read by hand too (hcl.mjs): their definitions by address, linked by directory
  hcl: { wasm: null, family: 'hcl', exts: ['.tf', '.hcl'], spec: null, hand: true },
  // A data grammar, not a code language: no extension maps to it, so no file is indexed as YAML
  // code; the data model's extractors read YAML through it (lib/data/readers/yaml.mjs).
  yaml: { wasm: 'yaml', family: 'yaml', exts: [], spec: null },
}
// Indexed as file nodes only (searchable by path, reachable through imports), no symbols.
export const FILE_ONLY_EXTS = ['.vue', '.svelte', '.scala', '.dart', '.lua', '.ex', '.exs', '.zig', '.sol', '.ml', '.m', '.mm', '.sh', '.bash', '.sql', '.tfvars']

// Method names each family's standard library defines on its everyday types (collections,
// strings, options, results, promises, streams). A call `x.len()` on a receiver whose type the
// syntax does not state is almost always one of those, so resolution never links such a call by
// name alone: on a big repository the one user-defined `len` or `get` otherwise collects every
// `.len()` or `.get()` in it. Typed, self and qualified receivers still resolve these names.
const words = (s) => new Set(s.trim().split(/\s+/))
export const COMMON_METHODS = {
  js: words(`map filter reduce reduceRight forEach find findIndex findLast some every includes indexOf lastIndexOf push pop shift unshift slice splice concat join sort reverse flat flatMap fill at
    keys values entries get set has delete clear add size then catch finally toString toJSON valueOf toFixed toLocaleString
    trim trimStart trimEnd split replace replaceAll startsWith endsWith padStart padEnd toLowerCase toUpperCase charAt charCodeAt substring match matchAll test exec
    bind call apply json text blob arrayBuffer`),
  python: words(`append extend insert remove pop clear index count sort reverse copy keys values items get update setdefault add discard union intersection difference
    split rsplit join strip lstrip rstrip replace startswith endswith format lower upper encode decode find read write close readline readlines splitlines`),
  rust: words(`len is_empty contains contains_key insert remove get get_mut push push_str pop clear iter iter_mut into_iter map map_err and_then or_else ok_or ok_or_else
    unwrap unwrap_or unwrap_or_else unwrap_or_default expect is_some is_none is_ok is_err ok err clone cloned copied to_string to_owned to_vec as_str as_ref as_mut as_bytes
    into try_into eq ne cmp partial_cmp hash fmt next collect extend keys values entry or_insert or_insert_with or_default first last split trim join
    starts_with ends_with replace parse lock read write filter find any all count sum min max sort sort_by sort_unstable dedup retain truncate append drain
    take skip chain zip enumerate rev fold for_each flatten flat_map borrow borrow_mut as_deref`),
  go: words(`String Error Close Read Write Len Lock Unlock RLock RUnlock Done Err Value Wait Load Store`),
  jvm: words(`get set put add remove contains containsKey isEmpty size clear iterator stream map filter collect forEach equals hashCode toString compareTo
    length charAt substring trim split append toList orElse orElseGet orElseThrow isPresent let also apply takeIf`),
  csharp: words(`Add Remove Contains ContainsKey Clear ToString Equals GetHashCode Select Where First FirstOrDefault Any All ToList ToArray OrderBy GetValueOrDefault TryGetValue Dispose`),
  ruby: words(`each map select reject find include? push pop shift keys values fetch merge to_s to_i to_a to_h length size empty? nil? first last join split strip gsub sub`),
  php: words(`get set has add remove count toArray first all`),
  swift: words(`append insert remove contains isEmpty first last map filter reduce compactMap forEach sorted joined split`),
  c: words(`push_back emplace_back size empty begin end find insert erase clear at front back data c_str`),
}

const BY_EXT = new Map()
for (const [id, l] of Object.entries(LANGS)) for (const e of l.exts) BY_EXT.set(e, id)
// An OpenAPI or Swagger document: a file node (searchable by path, its mentions read), no symbols.
const OPENAPI = /(^|\/)(openapi|swagger)[\w.-]*\.(ya?ml|json)$/i
export const langOf = (file) => { const m = /(\.[^./]+)$/.exec(file); return m ? BY_EXT.get(m[1].toLowerCase()) || (FILE_ONLY_EXTS.includes(m[1].toLowerCase()) || OPENAPI.test(file) ? 'other' : null) : null }
// API contract files (GraphQL, protobuf, OpenAPI, Swagger): indexed up to graph.maxContractKB, not maxFileKB
export const isContract = (file) => /\.(graphql|gql|proto)$/i.test(file) || OPENAPI.test(file)
export const familyOf = (lang) => (LANGS[lang] ? LANGS[lang].family : lang)

// A file is test code when its path says so, in any of the usual conventions. Test-support code
// counts too: Storybook stories, mocks, fixtures and a test runner's setup (`jest/`, `jest.setup.ts`,
// `setupTests.js`) exercise the product but are not part of it.
export const TEST_PATH = /(^|\/)(tests?|__tests__|spec|specs|testing|\.storybook|__mocks__|mocks?|__fixtures__|fixtures?|jest)\/|(^|\/)((jest|vitest)[._-]?[sS]etup|setupTests)[^/]*\.[^/]+$|[._-](test|spec)s?\.[^/]+$|\.stories\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb|exs?)$|Tests?\.(java|kt|cs|swift|php)$/
