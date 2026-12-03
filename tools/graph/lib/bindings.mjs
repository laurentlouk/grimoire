// grimoire graph · local type hints. Not type inference: just the places where the syntax
// states a variable's type outright, so `x.area()` can be linked to Circle.area instead of to
// every `area` in the repository:
//   parameters  `a: Circle`, `Circle a`, `a *Circle`, `Circle $a`, Go receivers (`func (c *Cart)`)
//   locals      `let c: Circle`, `Circle c = …`, and a value built by a constructor:
//               `new Circle()`, `Circle()`, `Circle::new()`, `Circle.new`, `&Circle{}`
//   returns     a local holding what a call returns (`let repo = make_repo()`, `const u = await
//               repo.find(id)`, `let u = svc.load()?.unwrap()`): the binding is deferred
//               (deferred()), and resolve.mjs reads it as the type the callee's declaration says
//               it returns (returnTypeOf), once it has linked the callee by syntax. `x.clone()`,
//               `x.unwrap()`, `x.lock()` … are x's own type.
// Wrappers (`Box<T>`, `Option<T>`, `Arc<T>` …) are looked through; collections are not typed.
//   fields      a class's fields where the syntax states their type (fieldBindings): a typed field
//               declaration, a constructor parameter property (`constructor(private svc: Svc)`), a
//               Kotlin `val` constructor parameter, a Python class-level annotation, and a field the
//               constructor sets from a typed parameter (`this.repo = repo`, `self.repo = repo`,
//               `_repo = repo`): how dependency injection hands a class its collaborators. A Rust or
//               Go struct's fields too: their methods live apart from it (an `impl` block, a
//               method with a receiver, often in another file), so `self.repo` and `s.repo` are
//               deferred (fieldOf) and resolve.mjs reads the field's type off the struct.
//   patterns    `if let Some(c) = &self.cache`, `let Ok(v) = load() else { … }`: the value's type.
import { calleeOf, lastSegment } from './langs.mjs'

const field = (n, f) => n.childForFieldName(f)
const named = (n) => (n.namedChildren ? n.namedChildren.slice() : Array.from({ length: n.namedChildCount }, (_, i) => n.namedChild(i))) // one call: namedChild(i) walks the children before i
const WRAPPERS = /^(Box|Rc|Arc|Pin|Cow|Option|Optional|Ref|RefMut|RefCell|Mutex|RwLock|Nullable|Readonly|Lazy|Weak)$/
const TYPE_NODE = /(^|_)type$|^(user_type|named_type|nullable_type|optional_type|type_annotation|type_identifier|scoped_type_identifier|qualified_type|reference_type|pointer_type)$/
const NOT_A_TYPE = /^(array_type|slice_type|map_type|tuple_type|function_type|union_type|dictionary_type|list_type|channel_type|predefined_type|primitive_type|void_type|implicit_type|placeholder_type_specifier)$/
const PARAMS = new Set(['parameter', 'required_parameter', 'optional_parameter', 'typed_parameter', 'typed_default_parameter', 'formal_parameter', 'parameter_declaration', 'simple_parameter', 'property_promotion_parameter'])
const ASSIGN = new Set(['let_condition', 'variable_declarator', 'assignment', 'let_declaration', 'short_var_declaration', 'var_spec', 'property_declaration', 'assignment_expression', 'init_declarator', 'declaration', 'local_variable_declaration', 'variable_declaration'])
const CALLISH = /^(call_expression|call|invocation_expression|method_invocation|function_call_expression|scoped_call_expression|member_call_expression)$/
const INFERRED = /^(var|let|const|auto|val|dynamic|any|unknown|object|Object|Self)$/ // declared without a type
const IDENTISH = /^(identifier|simple_identifier|bound_identifier|variable_name|name|shorthand_property_identifier_pattern)$/

export const varName = (s) => (s || '').replace(/^[$@&*]+/, '')

// The type a type node names, looking through wrappers and qualifiers; null for anything else.
export function typeName(t) {
  if (!t || NOT_A_TYPE.test(t.type)) return null
  if (/^(type_annotation|type|nullable_type|optional_type|user_type|named_type|reference_type|pointer_type|type_arguments)$/.test(t.type)) {
    const inner = field(t, 'type') || named(t).find((c) => !/^(mutable_specifier|lifetime|type_qualifier)$/.test(c.type))
    if (!inner) return /^(named_type|user_type)$/.test(t.type) ? lastSegment(t) : null
    if (t.type === 'user_type' && named(t).length > 1) return typeName(named(t)[0]) // Kotlin Foo<Bar>
    return typeName(inner)
  }
  // Rust `dyn Trait`, `impl Trait`, `Trait + Send`: the trait
  if (/^(dynamic_type|abstract_type)$/.test(t.type)) return typeName(field(t, 'trait') || named(t)[0])
  if (t.type === 'bounded_type') return typeName(named(t)[0])
  if (/^(generic_type|parameterized_type|generic_name|template_type)$/.test(t.type)) {
    const head = lastSegment(t)
    if (head && WRAPPERS.test(head)) { const args = field(t, 'type_arguments') || field(t, 'arguments') || named(t).find((c) => /argument/.test(c.type)); return args ? typeName(named(args)[0]) : null }
    return head
  }
  const n = lastSegment(t)
  return n && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) && !INFERRED.test(n) ? n : null
}

// The first identifier a pattern or declarator binds.
function bound(n) {
  if (!n) return null
  if (IDENTISH.test(n.type) && n.namedChildCount === 0) return n.text
  if (n.type === 'variable_name') return n.text
  for (const f of ['name', 'declarator', 'pattern', 'bound_identifier']) { const c = field(n, f); if (c) return bound(c) }
  const c = named(n).find((c) => !TYPE_NODE.test(c.type))
  return c ? bound(c) : null
}

// ── returns: what a definition says it returns, and a local holding a call's value ──
// The wrappers a caller unwraps before using the value (`?`, `.await`, `.unwrap()`, a promise
// awaited): `fn find() -> Result<Option<User>, E>` returns a User for resolution's purpose.
const RETURN_WRAPPERS = /^(Result|Promise|PromiseLike|Future|Task|ValueTask|CompletableFuture|Awaitable|Coroutine|Deferred|Observable|Mono)$/
// a type the typing looks through: a value of it is typed as what it holds
export const lookedThrough = (name) => WRAPPERS.test(name) || RETURN_WRAPPERS.test(name)
// Kotlin and Swift name no field for the return type: the type after the parameters.
const RETURN_CHILD = /^(user_type|nullable_type|optional_type)$/
const FN_VALUES = /^(arrow_function|function_expression|function|generator_function)$/
// The type name a return type node states, through wrappers (`Result<T, E>` → T, `Option[T]` → T,
// `(T, error)` → T, `T | null` → T); `Self` stays `Self` (resolve.mjs reads it as the method's own
// type). null for a collection, a union of several types, a tuple, a primitive or anything else.
export function returnTypeName(t, d = 0) {
  if (!t || d > 6) return null
  if (t.text === 'Self') return 'Self'
  if (t.type === 'union_type') { // `User | null`, `User | undefined`
    const parts = named(t).filter((c) => !/^(literal_type|predefined_type|null|undefined)$/.test(c.type) && !/^(null|undefined|void|None)$/.test(c.text))
    return parts.length === 1 ? returnTypeName(parts[0], d + 1) : null
  }
  if (t.type === 'parameter_list') { const first = named(t)[0]; return first ? returnTypeName(field(first, 'type') || first, d + 1) : null } // Go: `(T, error)`
  if (/^(generic_type|parameterized_type|generic_name|template_type)$/.test(t.type) || (t.type === 'user_type' && named(t).length > 1)) {
    const head = lastSegment(t)
    if (head && (WRAPPERS.test(head) || RETURN_WRAPPERS.test(head))) {
      const args = field(t, 'type_arguments') || field(t, 'arguments') || named(t).find((c) => /argument|parameter/.test(c.type))
      return args ? returnTypeName(named(args)[0], d + 1) : null
    }
    return typeName(t)
  }
  if (/^(type_annotation|type|nullable_type|optional_type|parenthesized_type|named_type|user_type|reference_type|pointer_type)$/.test(t.type)) {
    const inner = field(t, 'type') || named(t).find((c) => !/^(mutable_specifier|lifetime|type_qualifier)$/.test(c.type))
    return inner && inner !== t ? returnTypeName(inner, d + 1) : typeName(t)
  }
  return typeName(t)
}
// The return type a definition declares: its `return_type` (TypeScript, Python, Rust, PHP), `result`
// (Go), `returns` or `type` (Java, C#, C, C++) field, the type after the parameters (Kotlin, Swift), or
// for `const f = (): T => …` its function's. null when it states none.
export function returnTypeOf(def) {
  let t = field(def, 'return_type') || field(def, 'result') || field(def, 'returns')
  if (!t && /^(method_declaration|function_definition)$/.test(def.type)) t = field(def, 'type')
  if (!t && def.type === 'function_declaration') t = named(def).filter((c) => RETURN_CHILD.test(c.type)).pop() || null
  if (!t) { const v = field(def, 'value'); if (v && FN_VALUES.test(v.type)) t = field(v, 'return_type') }
  return t ? returnTypeName(t) : null
}
// A deferred type: what the call [kind, qualifier, name] returns, read by resolve.mjs (returned()) once
// the callee is linked. kind B: a bare call (`make_repo()`); S: on self (`self.load()`); T: on a value
// of a known type, the qualifier being that type's name or itself a deferred type (`repo.find()`);
// Q: qualified by a name that may be a module the file imports (`db::make()`, `api.client()`).
// A deferred qualifier is nested as an array (`→["T",["F",["T","Ctx","app"],"repos"],"find"]`), never
// as a string escaped in the string: a chain's size grows with its length, not twice per step.
export const DEFERRED = '→'
const deferred = (kind, qual, name) => {
  const q = typeof qual === 'string' && qual[0] === DEFERRED ? JSON.parse(qual.slice(DEFERRED.length)) : qual
  const s = DEFERRED + JSON.stringify([kind, q, name])
  return s.length <= 400 ? s : null
}
export const concreteType = (t) => (t && t[0] !== DEFERRED ? t : null)
// `self.repo`, `this.repo`, `s.repo` (s typed), `self.repos.orbit` (a field of a field, up to three):
// the field of self's type or of s's, deferred for resolve.mjs to read off the type's declaration
// (a struct's methods may sit in another file)
const FIELD_PATH = /^([\p{L}_$][\p{L}\p{N}_$]*)((?:(?:\.|->)[\p{L}_][\p{L}\p{N}_]*){1,3})$/u
export function fieldOf(text, look) {
  const m = FIELD_PATH.exec((text || '').replace(/\s+/g, '')) // a chain split over lines: `self\n  .repos\n  .orbit`
  if (!m) return null
  let owner = /^(self|this|\$this)$/.test(m[1]) ? '' : look ? look(varName(m[1])) || null : null
  if (owner === null) return null
  for (const f of m[2].split(/\.|->/).filter(Boolean)) { owner = deferred('F', owner, f); if (!owner) return null }
  return owner
}
// Calls whose value is their receiver's own, for resolution's purpose: a copy, an unwrap, a lock's guard.
// A language adds its own (spec.keepsValue: Rust's `map_err`, `ok_or`, `context` keep what a `Result`
// or an `Option` holds, which the typing looks through).
const IDENTITY = /^(clone|cloned|to_owned|unwrap|expect|unwrap_or_default|as_ref|as_mut|borrow|borrow_mut|lock)$/
const RECEIVER_FIELDS = ['value', 'object', 'operand', 'expression', 'receiver']
// The receiver of a call (`repo` in `repo.find()`, the inner call in `a.b().c()`), or null.
export function receiverOf(call, fnNode) {
  for (const n of [fnNode, call]) {
    if (!n) continue
    for (const f of RECEIVER_FIELDS) { const r = field(n, f); if (r && r !== fnNode) return r }
  }
  return null
}
const PLAIN_QUAL = /^[\p{L}_][\p{L}\p{N}_]*((::)[\p{L}_][\p{L}\p{N}_]*)*$/u
const PATH_TEXT = /^[\p{L}_$][\p{L}\p{N}_$]*(\.[\p{L}_$][\p{L}\p{N}_$]*)*$/u
// A value's type: what typeOfValue reads off its syntax, else the type in scope of the variable or
// field it names (`u`, `self.users`).
const valueType = (n, spec, look, d) => (n ? typeOfValue(n, spec, look, d) || (look && PATH_TEXT.test(n.text) ? look(varName(n.text)) || fieldOf(n.text, look) : null) : null)
function callType(v, fnNode, c, spec, look, d) {
  const recv = c.qual ? receiverOf(v, fnNode) : null
  if ((IDENTITY.test(c.name) || (spec.keepsValue && spec.keepsValue.test(c.name))) && recv) return valueType(recv, spec, look, d + 1)
  if (!c.qual) return deferred('B', '', c.name)
  if (/^(self|this|Self|\$this)$/.test(c.qual)) return deferred('S', '', c.name)
  // the receiver's type: a typed local or field (`repo`, `self.repo`), else the value of a call it is (a chain)
  let rt = look(varName(c.qual)) || fieldOf(c.qual, look) || null
  if (!rt && recv && !IDENTISH.test(recv.type)) rt = typeOfValue(recv, spec, look, d + 1)
  if (rt) return deferred('T', rt, c.name)
  return PLAIN_QUAL.test(c.qual) ? deferred('Q', c.qual, c.name) : null
}

// The type of a value when a constructor call makes it plain, or (with `look`, the scope's types)
// the deferred type of a call's value.
const FIELD_ACCESS = /^(field_expression|member_expression|selector_expression|attribute|field_access|member_access_expression)$/
const UNWRAPPED = /^(try_expression|await_expression|parenthesized_expression|non_null_expression)$/
// (d: a chain's depth so far; a step costs two or three, the size cap of a deferred type bounds it too)
export function typeOfValue(v, spec, look = null, d = 0) {
  if (!v || d > 16) return null
  if (/^(unary_expression|await_expression|parenthesized_expression|expression_list|equals_value_clause|reference_expression|try_expression|non_null_expression)$/.test(v.type)) { const inner = field(v, 'operand') || field(v, 'value') || named(v)[0]; return look ? valueType(inner, spec, look, d + 1) : typeOfValue(inner, spec, look, d + 1) }
  // `new FileSystem.File(…)` (JavaScript): the type with the namespace it is read from, `FileSystem.File`,
  // so resolution can tell a dependency's namespace from the repository's
  if (v.type === 'new_expression') { const k = field(v, 'constructor'); if (k && k.type === 'member_expression' && field(k, 'object')?.type === 'identifier' && field(k, 'property')) return `${field(k, 'object').text}.${field(k, 'property').text}` }
  if (/^(new_expression|object_creation_expression|composite_literal|struct_expression)$/.test(v.type)) return typeName(field(v, 'constructor') || field(v, 'type') || field(v, 'name') || named(v).find((c) => /name|identifier|type/.test(c.type)))
  // `ctx.hub().store`: a field of what a call returns, unwrapped or not (`ctx.app()?.repos`), and a field
  // of that field (`ctx.app()?.repos.users`). A plain `x.f.g` is fieldOf's: its root is no call
  if (look && FIELD_ACCESS.test(v.type)) {
    const obj = field(v, 'value') || field(v, 'object') || field(v, 'operand') || field(v, 'expression')
    const f = field(v, 'field') || field(v, 'property') || field(v, 'attribute') || field(v, 'name')
    if (!obj || !f || !(CALLISH.test(obj.type) || FIELD_ACCESS.test(obj.type) || UNWRAPPED.test(obj.type)) || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(f.text)) return null
    const owner = typeOfValue(obj, spec, look, d + 1)
    return owner ? deferred('F', owner, f.text) : null
  }
  if (CALLISH.test(v.type)) {
    const call = spec.calls[v.type]
    const fnNode = call && call[0] ? field(v, call[0]) : null
    const c = (spec.callee && spec.callee(v)) || calleeOf(fnNode || v)
    if (!c) return null
    const qLast = (c.qual || '').split(/::|\.|->|\\/).pop()
    // `Arc::new(x)`, `Box::pin(x)`, `Some(x)`, `Ok(x)`: a wrapper's value is its argument's (wrappers
    // are looked through, as in a declared type)
    if ((qLast && WRAPPERS.test(qLast) && /^(new|pin|from)$/.test(c.name)) || (!c.qual && /^(Some|Ok)$/.test(c.name))) {
      const args = field(v, 'arguments')
      const a0 = args ? named(args)[0] : null
      return a0 ? (look ? valueType(a0, spec, look, d + 1) : typeOfValue(a0, spec, look, d + 1)) : null
    }
    // Circle::new(), Circle.new, Foo.create(); a SCREAMING_CASE qualifier is a constant (`DEFAULT.get()`), no type
    if (qLast && /^[A-Z]/.test(qLast) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(qLast) && !/^[A-Z][A-Z0-9_]+$/.test(qLast)) return qLast
    if (!c.qual && /^[A-Z]/.test(c.name) && !spec.capitalFunctions) return c.name // Circle() in Python, Kotlin, Swift
    return look ? callType(v, fnNode, c, spec, look, d) : null
  }
  return null
}

// Bindings a node introduces into the current scope: [[varName, TypeName], …]. Asked of every node
// the indexer walks: a node of no kind that binds answers at once (one shared empty list). `look`
// (a variable's type in scope) lets a call's value be typed by what the callee returns (deferred).
const NONE = Object.freeze([])
const MEMBER_TARGET = /^(field_expression|member_expression|attribute|selector_expression|subscript|subscript_expression|index_expression|element_access_expression|element_reference|navigation_expression|member_access_expression|field_access|array_access|scoped_identifier|qualified_identifier|call)$/
export function bindingsOf(n, spec, look = null) {
  const t = n.type
  if (!PARAMS.has(t) && !ASSIGN.has(t)) return NONE
  const out = []
  const put = (name, type) => { if (name && type) out.push([varName(name), type]) }
  if (PARAMS.has(n.type)) {
    const names = []
    for (const c of n.childrenForFieldName('name')) if (!TYPE_NODE.test(c.type)) names.push(bound(c))
    if (!names.length) names.push(bound(field(n, 'pattern') || field(n, 'declarator') || named(n).find((c) => IDENTISH.test(c.type)) || null))
    const type = typeName(field(n, 'type') || named(n).find((c) => TYPE_NODE.test(c.type) && !IDENTISH.test(c.type)))
    for (const nm of names) put(nm, type) // Go: `c, d Bar`
    return out
  }
  if (!ASSIGN.has(n.type)) return out
  if (n.type === 'local_variable_declaration' || (n.type === 'variable_declaration' && field(n, 'type'))) {
    const declared = typeName(field(n, 'type'))
    for (const d of named(n).filter((c) => c.type === 'variable_declarator')) put(bound(d), declared || valueType(field(d, 'value') || named(d).find((c) => c.type === 'equals_value_clause'), spec, look, 0))
    return out
  }
  if (n.type === 'declaration') { // C++: `Circle c;` / `Circle c(1);`
    const declared = typeName(field(n, 'type'))
    const tn = field(n, 'type')
    for (const d of named(n).filter((c) => /declarator|identifier/.test(c.type) && !(tn && c.startIndex === tn.startIndex))) put(bound(d), declared || (field(d, 'value') ? valueType(field(d, 'value'), spec, look, 0) : null))
    return out
  }
  const target = field(n, 'name') || field(n, 'pattern') || field(n, 'left') || field(n, 'declarator') || named(n).find((c) => c.type === 'variable_declaration')
  // `world.rows = rows`, `a[i] = b`: a field or an element is set, the variable keeps its type (a
  // class's fields are typed by fieldBindings)
  if (target && MEMBER_TARGET.test(target.type)) return out
  // `Some(c)`, `Ok(v)`: the one name inside holds the value's type (wrappers are looked through);
  // any other pattern (`Err(e)`, `Point(x, y)`) binds nothing here
  if (target && target.type === 'tuple_struct_pattern') {
    const ctor = field(target, 'type')
    const inner = named(target).filter((c) => !ctor || c.startIndex !== ctor.startIndex)
    // `Some(mut m)`, `Some(ref m)`: the name inside the binding mode
    let one = inner.length === 1 ? inner[0] : null
    if (one && /^(mut_pattern|ref_pattern)$/.test(one.type)) one = named(one).find((c) => IDENTISH.test(c.type)) || null
    if (!/^(Some|Ok)$/.test(ctor?.text || '') || !one || !IDENTISH.test(one.type)) return out
    const value = field(n, 'value')
    put(one.text, value ? valueType(value, spec, look, 0) : null)
    return out
  }
  const declared = typeName(field(n, 'type') || (target && target.type === 'variable_declaration' ? named(target).find((c) => TYPE_NODE.test(c.type)) : null) || named(n).find((c) => c.type === 'type_annotation'))
  const value = field(n, 'value') || field(n, 'right') || named(n).find((c) => CALLISH.test(c.type) || /creation|new_expression/.test(c.type))
  put(bound(target), declared || (value ? valueType(value, spec, look, 0) : null))
  return out
}

// The names a node binds in the scope around it, typed or not: a parameter, a declared or assigned
// variable, a loop variable, a caught error, a `with … as` alias. A value by such a name is the local,
// never a function of the same name (extract.mjs). Over-approximate: a name counted local is only a
// reference not linked.
const PARAM_LISTS = new Set(['parameters', 'formal_parameters', 'method_parameters', 'lambda_parameters', 'block_parameters', 'parameter_list', 'function_value_parameters'])
const LOOPS = new Set(['for_statement', 'for_in_statement', 'range_clause', 'for_in_clause', 'catch_clause', 'as_pattern', 'for_expression', 'enhanced_for_statement'])
// a JavaScript destructuring pattern (`{ a, b: c, d = x, ...rest }`, `[a, b]`): the names it binds,
// never a default's value
const PATTERN = /^(object_pattern|array_pattern|assignment_pattern|object_assignment_pattern|rest_pattern|pair_pattern)$/
const patternNames = (n, out = [], d = 0) => {
  if (!n || d > 6) return out
  if (IDENTISH.test(n.type) && n.namedChildCount === 0) { out.push(n.text); return out }
  if (n.type === 'pair_pattern') return patternNames(field(n, 'value'), out, d + 1)
  if (n.type === 'assignment_pattern' || n.type === 'object_assignment_pattern') return patternNames(field(n, 'left'), out, d + 1)
  if (PATTERN.test(n.type)) for (const c of named(n)) patternNames(c, out, d + 1)
  return out
}
const idents = (n, out = [], d = 0) => { if (!n || d > 4) return out; if (IDENTISH.test(n.type) && n.namedChildCount === 0) out.push(n.text); else if (!TYPE_NODE.test(n.type)) for (const c of named(n)) idents(c, out, d + 1); return out }
// a call ref's mark (its from_type) for a bare call through a local: see localsOf
export const LOCAL_CALL = '(local)'
export function localsOf(n) {
  const t = n.type
  if (!PARAMS.has(t) && !ASSIGN.has(t) && !PARAM_LISTS.has(t) && !LOOPS.has(t) && t !== 'default_parameter' && t !== 'typed_default_parameter') return NONE
  if (PARAMS.has(n.type) || n.type === 'default_parameter' || n.type === 'typed_default_parameter') {
    const pat = field(n, 'pattern')
    if (pat && PATTERN.test(pat.type)) return patternNames(pat) // `({ onPress, label }: Props) => …`
    const b = bound(field(n, 'name') || pat || n); return b ? [b] : []
  }
  if (PARAM_LISTS.has(n.type)) return named(n).flatMap((c) => (IDENTISH.test(c.type) ? [c.text] : PATTERN.test(c.type) ? patternNames(c) : []))
  if (ASSIGN.has(n.type)) {
    // `const onSave = () => …` is a nested function's definition, which a value may name
    if (n.type === 'variable_declarator' && field(n, 'value') && /^(arrow_function|function_expression|function|generator_function)$/.test(field(n, 'value').type)) return []
    const target = field(n, 'name') || field(n, 'pattern') || field(n, 'left') || field(n, 'declarator')
    if (!target) return []
    if (PATTERN.test(target.type)) return patternNames(target)
    if (/^(identifier|expression_list|pattern_list|tuple_pattern|list_pattern)$/.test(target.type)) return idents(target)
    const b = /member|attribute|selector|field|subscript|index/.test(target.type) ? null : bound(target)
    return b ? [b] : []
  }
  if (LOOPS.has(n.type)) return idents(field(n, 'left') || field(n, 'alias') || field(n, 'parameter') || field(n, 'name') || null)
  return []
}

// A class's fields whose type the syntax states: [[fieldName, TypeName], …] (see the header).
const FIELD_DECL = new Set(['public_field_definition', 'field_definition', 'field_declaration', 'property_declaration'])
const SELFISH = /^(this|self)$/
const hasToken = (n, tok) => { for (const c of n.children) if (!c.isNamed && c.type === tok) return true; return false }
export function fieldBindings(cls, spec) {
  const out = []
  const put = (name, type) => { if (name && type && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name)) out.push([name, type]) }
  // Kotlin: `class C(private val repo: Repo)`
  for (const pc of named(cls).filter((c) => c.type === 'primary_constructor')) {
    for (const p of named(pc).filter((c) => c.type === 'class_parameter' && named(c).some((k) => k.type === 'binding_pattern_kind'))) put(named(p).find((c) => c.type === 'simple_identifier')?.text, typeName(named(p).find((c) => TYPE_NODE.test(c.type) && !IDENTISH.test(c.type))))
  }
  const st = field(cls, 'type') // Go: `type Svc struct { … }`
  const body = field(cls, 'body') || named(cls).find((c) => /^(class_body|declaration_list|block|body)$/.test(c.type)) || (st && st.type === 'struct_type' ? named(st).find((c) => c.type === 'field_declaration_list') : null)
  if (!body) return out
  for (const m of named(body)) {
    if (FIELD_DECL.has(m.type)) {
      if (m.type === 'public_field_definition' || m.type === 'field_definition') put(lastSegment(field(m, 'name') || field(m, 'property')), typeName(field(m, 'type')) || typeOfValue(field(m, 'value'), spec))
      else if (m.type === 'field_declaration') {
        const vd = named(m).find((c) => c.type === 'variable_declaration')
        if (vd) for (const [n, t] of bindingsOf(vd, spec)) put(n, t) // C#
        else if (field(m, 'name')) { const t = typeName(field(m, 'type')); for (const c of m.childrenForFieldName('name')) put(c.text, t) } // Rust, Go: `repo: Arc<dyn Repo>`, `a, b Store`
        else { const t = typeName(field(m, 'type')); for (const d of named(m).filter((c) => c.type === 'variable_declarator')) put(bound(d), t || typeOfValue(field(d, 'value'), spec)) } // Java
      } else for (const [n, t] of bindingsOf(m, spec)) put(n, t) // Kotlin, PHP properties
      continue
    }
    if (m.type === 'expression_statement') { for (const a of named(m)) if (a.type === 'assignment' && field(a, 'type')) for (const [n, t] of bindingsOf(a, spec)) put(n, t); continue } // Python `repo: Repo`
    const name = field(m, 'name')?.text
    const ctor = m.type === 'constructor_declaration' || (m.type === 'method_definition' && name === 'constructor') || (m.type === 'function_definition' && name === '__init__')
    if (!ctor) continue
    const params = new Map()
    const plist = field(m, 'parameters') || named(m).find((c) => /^(formal_parameters|parameters|parameter_list)$/.test(c.type))
    for (const p of plist ? named(plist) : []) for (const [n, t] of bindingsOf(p, spec)) {
      params.set(n, t)
      if (named(p).some((c) => c.type === 'accessibility_modifier') || hasToken(p, 'readonly')) put(n, t) // a TypeScript parameter property
    }
    // `this.repo = repo`, `self.repo = repo`, `_repo = repo`: a field set from a typed parameter
    const walk = (n, d) => {
      if (d > 6) return
      if (/^(assignment_expression|assignment)$/.test(n.type)) {
        const l = field(n, 'left'), r = field(n, 'right')
        if (l && r && IDENTISH.test(r.type) && params.has(r.text)) {
          const obj = field(l, 'object'), prop = field(l, 'field') || field(l, 'property') || field(l, 'attribute')
          if (obj && prop && SELFISH.test(obj.text)) put(prop.text, params.get(r.text))
          else if (IDENTISH.test(l.type) && l.text !== r.text) put(l.text, params.get(r.text))
        }
      }
      for (const c of named(n)) walk(c, d + 1)
    }
    const b = field(m, 'body') || named(m).find((c) => /body|block/.test(c.type))
    if (b) walk(b, 0)
  }
  return out
}
