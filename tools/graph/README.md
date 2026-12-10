# 🕸️ The code graph

A local index of every repository in the project: definitions and how they relate. It answers *research* questions fast, so scouts and the design skills can map a change before anyone reads a line:

- where is X, and who calls it;
- what reaches this file;
- how does A get to B;
- what implements this trait;
- what changes together;
- what a change breaks that the diff does not show.

**It is a map, not the territory.** It never answers what code *does* or whether it is *right*. That is read in the code, at the `path:line` every answer carries, before anything is stated, planned or reviewed. The rule and who applies it are in `AGENTS.md` (*The code graph*).

## What it holds

| | |
| --- | --- |
| **Nodes** | files, functions, methods, constructors, classes, structs, interfaces, traits, protocols, enums, types, modules, namespaces, macros, fields, and in API contracts fields and operations ([API contracts](#api-contracts-graphql-protobuf-openapi)). Test code is marked, and so is test-support code. Details [below](#nodes) |
| **Signatures** | a definition's first line up to its body: its name, parameters and return type, with no string literal's text ([below](#signatures)) |
| **Edges** | `CALLS`, `IMPORTS`, `EXTENDS`, `IMPLEMENTS`, `REFERENCES`, `ROUTES_TO`, plus co-change pairs from git history ([below](#edges)) |
| **Routes** | HTTP routes (method + path template → handler) and app navigation screens, each path composed through the routers and mounts the syntax states, and the call sites in code and tests that name each one by URL or screen name ([Routes](#routes-http-and-screens)) |
| **History** | per-file churn: how many of the last 400 non-merge commits touched the file (commits touching more than 25 indexed files skipped) |
| **Languages** | TypeScript, TSX, JavaScript, Python, Rust, Go, Java, Kotlin, C, C++, C#, Ruby, PHP, Swift (definitions and relations); GraphQL and protobuf (definitions, read by hand: the pinned runtime has no grammar for them); Terraform and Terragrunt (definitions and relations, read by hand: [below](#terraform-and-terragrunt-in-the-code-graph)); Vue, Svelte, Scala, Dart, Lua, Elixir, Zig, Solidity, OCaml, Objective-C, shell, SQL, `.tfvars`, OpenAPI and Swagger documents (file nodes only, searchable by path) |
| **Configuration** | the configuration keys (environment variables, config paths) the code reads, where the project declares them, and the keys one sets from another, names only, never a value ([Configuration keys](#configuration-keys-graph_config)) |
| **Data models** | the stores the migrations and schema snapshots declare: tables, fields, keys, indexes and foreign keys, each with the `path:line` of every declaration, and where two declarations disagree ([Data models](#data-models)) |
| **Storage** | one SQLite file, `.grimoire/graph/graph.db` (gitignored with the rest of `.grimoire/`) |

Parsing is [tree-sitter](https://tree-sitter.github.io/) (WASM grammars). Storage is Node's built-in `node:sqlite`, so it needs **Node ≥ 22.5**.

### Nodes

Beyond the kinds in the table above:

- **Test code** is marked, and so is **test-support code**: Storybook stories, mocks, fixtures, a test runner's setup (`jest/`, `jest.setup.ts`, `setupTests.js`).
- **Functions defined by assignment**, in JavaScript and TypeScript: `exports.x = function`, `module.exports.x = …`, `obj.x = () => …` (a method of `obj`), `X.prototype.y = function` (a method of `X`).
- **A field** is either:
  - a Python class-level annotated attribute: a plugin hook `order_created: Callable[…]`, a settings field `TIMEOUT: int = 60`, a dataclass or model field. An unannotated assignment is not one.
  - a JavaScript or TypeScript class field that holds no function. One holding a function is a method.
- **Members a framework declares** are methods of their class. In a Ruby class or module body:
  - `scope :active, -> {…}`;
  - `has_many` / `has_one` / `belongs_to` / `has_and_belongs_to_many :x` (the accessor);
  - `delegate :a, :b, to: :y` (with `prefix: true` or `prefix: :p`, `y_a` or `p_a`);
  - `attr_reader` / `attr_accessor` (and `cattr_` / `mattr_`);
  - `define_method` / `define_singleton_method` with a literal symbol.

  Only a literal symbol names one, and the node is marked `via = 'framework'`.
- **A function a call makes**:
  - a known wrapper at any depth: `forwardRef(…)`, `memo(…)`, `React.memo(…)`, `styled.View\`…\``, `styled(View)`, `withX(Component)`, `connect(…)(Screen)`, `createAnimatedComponent(…)`;
  - or, at module level, a call of a plain function (not a member chain) whose first or last argument is a function: `create<State>()((set) => …)`, `debounce(() => …)`. Never an array method, a timer, a hook that returns a value, a table or a context built with a callback (`pgTable('t', {…}, (t) => …)`, `createContext(() => {})`), nor `z.object(…).refine(cb)`, `t.procedure.use(cb)`.
- **`export default () => …` and `export default memo(…)`**, named after the file: `Home.tsx` → `Home`, `alf/index.tsx` → `alf`.
- **A router of procedures** (`createTRPCRouter({…})`, `router({…})`, an object `satisfies TRPCRouterRecord`) is an `object` whose keys are its methods, marked `via = 'framework'`. It is linked only by syntax (`appRouter.health()`), never by a name guess.

### Signatures

A signature is a definition's first line up to its body: its name, parameters and return type.

- A macro's runs up to its value.
- A field's runs up to its value: `TIMEOUT: int`.
- A framework member's runs up to its block or lambda: `scope :active`.

A literal may hold a secret, so no string literal's text is kept in a signature:

- A string, template, character, regex literal or JSX text in it, or in a call's receiver, is kept as `…` between its delimiters (`'…'`, `r#"…"#`, `/…/`).
- A comment is dropped.
- A call by a string key names nothing.
- Numbers are kept, and so are module paths, which resolution reads.

An index from another version is deleted, not emptied, so none of its text stays in the file.

### Edges

- `CALLS`, `IMPORTS`, `EXTENDS`.
- `IMPLEMENTS`, also from code to the API contract element it implements: a resolver to its GraphQL field, a servicer to its protobuf service.
- `REFERENCES`: a function or method named as a value, not called ([below](#references-a-function-passed-as-a-value)).
- `ROUTES_TO`: from a place naming a route to its handler ([Routes](#routes-http-and-screens)).
- Plus co-change pairs from git history.

In JSX, rendering `<Button />`, `<Button>…</Button>` or `<UI.Row />` is a call of the component. A lowercase tag, `<div>`, never is. A dependency's `<View>` stays unresolved like any dependency call. A wrapper's component (`memo(Button)`) is a call of the wrapped definition.

### How an edge is resolved

There is no type checker. A call is linked by name, narrowed by what the syntax and the imports say, and every edge records how:

| Confidence | Meaning |
| --- | --- |
| `same-class` | `self.m()` / `this.m()`, or a bare call inside a class where the language reaches a sibling without `this`, to a member of that class or a supertype. `super.m()` / `super().m()` / `parent::m()` to a member of a supertype only (details below the table) |
| `typed` | `x.m()` where the syntax states x's type, to a member of `T` or a supertype (details below the table) |
| `qualified` | `Type.m()` / `Type::m()` to a member of that type |
| `import` | the name or its qualifier is bound by an import of the calling file |
| `same-file` · `same-package` | defined in the calling file, or its directory (Go, Java, Kotlin, Swift, C#) |
| `unique-name` | the only definition of that name in the repository |
| `ambiguous` | one of up to three same-named definitions; each gets an edge (`strict: true` drops them) |
| `import-guess` | `x.m()` on a receiver of unknown type, linked to the method `m` of a file the calling file imports. The import binds the file, not the receiver, so any `m` it can see is as likely (`strict: true` drops them) |
| `contract` · `contract-name` | an `IMPLEMENTS` edge from code to an API contract element, the syntax naming its type or by name alone ([API contracts](#api-contracts-graphql-protobuf-openapi)) |

**`same-class` in detail.**

- A bare call reaches a sibling in Java, Kotlin, C#, Swift, C++ and Ruby. Never in Python, JavaScript, PHP or Rust, where a bare name is a function.
- In Rust, a bare call reaches a function of an inline module enclosing the caller (`mod tests { … }`) as `same-file`: a test's helper beside it.
- A `super` call to a supertype the repository does not define (a framework's base class) leaves the call unlinked.

**`typed` in detail.** The syntax states x's type through:

- a typed parameter;
- `x = new T()` or `T::new()`;
- a Go receiver;
- a field of the class: a typed field declaration, a constructor parameter property `constructor(private svc: Svc)`, a Kotlin `val` constructor parameter, a Python class annotation, or a field the constructor sets from a typed parameter (`this.repo = repo` / `self.repo = repo`). This is how dependency injection hands a class its collaborators;
- a field of a Rust or Go struct, read where its methods are, however far from it: `self.repo.find()` in an `impl` block of another file, `s.repo.Find()` in a Go method of another file of the package. The struct's declaration gives the type (`repo: Arc<dyn Store + Send>` is `Store`);
- what a call returns: `let repo = make_repo(); repo.find()`, `const c = await loadCart(); c.total()`, `make_repo().fresh().find(1).await?.rename()`. The callee is linked by syntax first (its receiver's type, self, an import, the calling file, its package), never by a name alone, and every candidate must declare the same return type. The value's type is the one that return type names, read in the callee's file;
- a value unwrapped: `if let Some(c) = &self.cache`, `let Ok(v) = load() else { … }`, `let Some(mut m) = m else { … }`, `Arc::new(x)`, `Box::new(x)`, `x.clone()`, `x.unwrap()`, `x?`, `await x`, `x!` are x's type. Rust's `map_err`, `ok`, `ok_or`, `ok_or_else`, `or_else`, `unwrap_or_else`, `inspect` and `context` keep what the `Result` or the `Option` holds;
- a type alias, followed to the type it names (`type StoreHandle = Arc<Store>` is `Store`);
- a field read on a call's value (`ctx.hub().store.load()`: the field `store` of what `hub()` returns), after `?` or `.await` too, and a field of that field. A chain of five steps types its end: `portal.app()?.stores.members.get_member(id).await.into_api_err()?`;
- the accessors a Rust derive generates (`#[derive(Getters, CopyGetters, MutGetters, Setters)]`): `photo()`, `photo_mut()` and `set_photo(…)` are methods of the struct, each at its field's line, with the signature `#[derive] …`. A typed receiver links them, and a getter returns its field's type. A name alone never links them, and they keep a call on a receiver of unknown type from being guessed as another type's method of that name. They are no definition of the code in `graph_overview`. The attributes are read as the crates read them:
  - `#[getset(get, set, get_mut)]` on the struct or a field: only the accessors it asks for, on the fields it reaches;
  - `#[getset(skip)]`, `#[getter(skip)]`, `#[setters(skip)]`, `#[skip_getter]`, `#[skip_setter]`: none for that field;
  - `with_prefix` names the getter `get_<field>`, and `#[getter(rename = "…")]` or `#[setter(rename = "…")]` names it outright;
  - `#[setters(prefix = "…")]` sets the setter's prefix, and a file that uses `derive_setters` has none;
  - a derive under `cfg_attr` (`#[cfg_attr(feature = "x", derive(Getters))]`) counts;
- a method no definition holds but named like a field of the type (a getter generated another way): it returns the field's type;
- an enum's variant (`RetentionClass::Serious.deadline(…)`): the enum's method;
- a call in a Rust macro's arguments (`assert_eq!(RetentionClass::Ordinary.deadline(0), …)`), which the grammar leaves as unparsed tokens: read with its whole receiver path, and cited at the called name's line;
- a trait the repository implements for a dependency's type (`impl CtxExt for dep::Ctx`): its methods are linked on a value of that type;
- a trait the repository implements for a wrapper it looks through (`impl IntoGql for Result<T>`, or for its own `type Result<T> = …`). The value was typed as what the wrapper holds, so a method that type lacks is looked up in that trait. It links the impl's method where the repository names the wrapper itself, the trait's otherwise. A method of that trait that returns its own type parameter (`fn into_api_err(self) -> Result<T, String>`) hands back what the value held, so the chain goes on. A standard-library method name is never looked up this way.

Wrappers (`Option`, `Result`, `Arc`, `Box`, `Promise`, `Future`, `Optional` …) are looked through. A collection is not typed.

And these rules hold:

- A type the file imports from a dependency (`import { type Logger } from 'pino'`, `new FileSystem.File()` on a dependency's namespace) is never the repository's class of that name.
- A value whose type the repository does not define at all (a field holding a `Vec`, a call returning an `AtomicUsize`, a `Response`) is a dependency's: a method called on it links nothing, never a name guess at the repository's method of that name.
- Setting a field (`world.rows = rows`) never changes the variable's type.
- Rust's `Ok`, `Err` and `Some` are the prelude's, never a repository enum's variant of that name, unless the calling file defines its own.
- In JavaScript, a type imported from a repository file is the one that file defines (through its barrels).
- A call on a field whose type is unknown (`this.svc.findAll()`) is never linked to the calling class's own method of that name, nor to the caller itself. A call chain (`self.filter(…).save()`) is the object's own. Where that set one aside, the call is linked to no other class's method by a name guess either: it stays an unlinked call site.

**Fields and framework members.** A **field** and a **member a framework declares** are linked only by syntax: a typed, self or type-qualified call (`plugin.order_created()` on a parameter typed `BasePlugin`, `self.order_created()`, `Story.active`, `story.user` after `story = Story.find(…)`). Never by `same-file` on a receiver of unknown type, nor by a name guess: their names (`id`, `user`, `order`, `active`) are what every model declares.

- A call qualified by a repository type that declares no member of that name, itself or up its supertypes (`Story.where`, `Hat.active` where `Hat` has no such scope), is not linked at all. The type inherits it from a framework, and another class's member of that name is not it. It stays an unlinked call site (below).
- In Ruby, a lowercase receiver that is no local (a parameter, an assignment, a block or loop variable) is a call on `self`: `active.order(…)` in a scope, `user.name` in a model.
- A field of test-support code (a mock's `write = jest.fn()`) is never a production caller's callee.
- A name guess from production code never links test-support code. It still counts among the name's candidates.

**In JavaScript and TypeScript:**

- A definition in its platform variants (`Button.ios.tsx`, `Button.android.tsx`, `Button.web.tsx`: one name in one module) is one candidate. Each variant is linked with the rule's confidence, never an ambiguity among them.
- A name imported from a barrel that only passes it on (`export { X } from './x'`, `export * from './x'`, up to three files deep) is looked up where the barrel takes it from. One the barrel takes from a dependency (`export { Text as Span } from 'react-native'`) links nothing.
- `export const X = Y` (Y imported) or `= Y.Z` (Y a namespace the file imports: `export const Slot = Layout.Slot`) is followed the same way, and so is a call of X in that file itself.
- A name whose import resolved to a repository file that defines nothing callable by it (`export const Check = createSVG(…)`) stays unlinked, never a name guess at another definition.
- A name destructured from `require('x')` (also `as typeof import('x')`) or `jest.requireActual('x')` of a dependency is that dependency's.
- A runtime function or constructor called bare (`Error(…)`, `new Map()`, `fetch(…)`) is the runtime's, unless the calling file defines the name.
- A type alias or an interface is never called.
- A bare call reaches a function defined in the calling file at top level, or nested in a definition enclosing the caller (a closure, a component defined inside `forwardRef(function …)`). A closure shadows the file's own of that name.
- An import binds a top-level definition (Python's too): never a member of a class or an interface of the same name in that file (`interface NativeAPI { disconnect(): void }` beside `export function disconnect`).

**Name guesses.** `unique-name`, `ambiguous` and `import-guess` are the **name guesses**:

- `graph_status` reports their share per repository.
- `graph_overview`'s *most used* and the system map count no link of theirs.
- The page draws them apart: `unique-name` dashed; `ambiguous` and `import-guess` dotted, hidden until asked.
- An agent holding the `LSP` tool (a Claude Code code intelligence plugin's language server) confirms them there, and the possible callers the graph could not link too. The index itself never asks a server ([`AGENTS.md`](../../AGENTS.md), *A language server settles what the graph guesses*).

Every other confidence is called *resolved by syntax* here, though `import`, `same-file` and `same-package` still match a name within the scope the syntax gives.

### The language servers beside it (`lsp plugin`, `lsp check`)

Claude Code starts a plugin's language server on the project root. Started there, a server must still find the code. `setup` runs both commands (`lib/lsp.mjs`):

- **`lsp plugin`** writes, under `.claude/lsp/`, the project plugin rust-analyzer needs. rust-analyzer finds a `Cargo.toml` only at the root and one folder below, so a hub's crates are named in its `linkedProjects`. It is a dry run without `--write`. It keeps what the plugin holds, and bumps its version on a change. The install commands it prints are the user's to run.
  - The names and the folder it keeps come from `.claude/lsp/.claude-plugin/marketplace.json`, which the repository can write. So the plugin's and the marketplace's names must be plain (a letter or digit, then letters, digits, `.`, `_`, `-`), and the plugin's `source` a folder inside `.claude/lsp/`. No path it writes may go through a symbolic link below the project root, checked when planning and again before each write. Otherwise it refuses, and prints no command and writes no file.
- **`lsp check`** starts each server the project would use, as Claude Code starts it: the root as `rootUri` and working directory, the plugin's startup options, its `settings` as the answer to `workspace/configuration`. The project's own plugin serves its extensions first, then the official plugin of each other extension the index holds. A project plugin that is not installed claims none: Claude Code does not know it, so the official server it would use is checked beside its line.
  - It asks each server where a few calls go: calls the index resolved into another file (`import`, `qualified`, `typed`, `same-package`), at most `--calls` (2) per repository, one per file.
  - An answer in the call's own file is asked again: typescript-language-server's first answers come from a syntax server, and point at the import line.
  - It never starts what the project's folder names: `.claude/lsp` is the repository's to write. A plugin of the project's own starts only from the copy the user installed (`installed_plugins.json` in the user's Claude config: at user scope, or for this project or its main checkout), as Claude Code starts it. One not installed here gets the line `not installed`, and nothing of it starts.
  - An installed plugin whose copy holds no server gets the line `unchecked`, with why, and nothing of it starts. Either its servers sit only in its marketplace entry, which is the repository's to write, or the copy is gone.
  - A server whose `env` sets a variable that changes which program runs, or makes it load more code, is `refused`, never started. That covers where a command is looked up (`PATH`), a preload (`LD_*`, `DYLD_*`), a runtime's options, module path or startup hook (`NODE_OPTIONS`, `PYTHONPATH`, `JAVA_TOOL_OPTIONS`, `DOTNET_STARTUP_HOOKS` …), a shell's startup (`BASH_ENV`), the compiler, linker or runner cargo starts (`RUSTC_WRAPPER`, `RUSTFLAGS`, `CARGO_TARGET_<triple>_LINKER` …), `GOFLAGS` and `GIT_*`. Plain ones such as `CARGO_TARGET_DIR` pass. No official plugin sets one.
  - The list is a second line, not a sandbox. Claude Code starts an installed plugin's servers with the same `env`, so installing a plugin is trusting it. Variables that point a launcher at another home or toolchain pass: `HOME`, `XDG_CONFIG_HOME`, `JAVA_HOME`, `GOROOT`, `RUSTUP_TOOLCHAIN`, `GEM_PATH`, `npm_config_*` and the like.
  - Each server's line: `resolves` (some calls land where the index puts them), `answers across files` (never where the index does: read one), `syntax only`, `failed`, `not installed`, `unchecked`, `refused`, or no call to ask about. It exits 1 on `syntax only` and `failed`.
  - Servers run one at a time, at a lower priority. The first call of each waits up to `--wait` (300 s) while the server loads the project.

**What stays unresolved.**

- A call on a receiver whose type the repository does not define (a `HashMap`, a `Request`), or a name with more than three candidates. Those go to dependencies.
- A bare call through a local or a parameter (`const disconnect = useStore((s) => s.disconnect)`, then `disconnect()`). It calls the value the local holds. So it is linked only to a definition of that name in the calling file (`const Framed = memo(function Framed() {…})`), or at top level in a file the calling file imports it from (`const { generateMetadata } = await import('./page')`). It is never linked by name to another file's. It stays a possible caller.
  - A local or a parameter named like one of the file's module-level imports shadows it (`renderAll(items, format)` calling `format(item)`, in a file that imports `format`). Its calls are never linked to that import, nor counted as a dependency's. An import inside the function (`const { load } = await import('./x')`, a `require` there) is the local's own source, and links as above.
- A standard-library method name (`len`, `get`, `has`, `map`… listed per language in `COMMON_METHODS`, `lib/langs.mjs`) on a receiver whose type the syntax does not state. Without that, the one `len` a repository defines collects every `.len()` in it.
- Any method on a chain that starts at a type or crate the repository does not define (`Utc::now().timestamp()`, `PutItemOutput::builder().build()`).
- In JavaScript, any method on a chain that starts at the runtime's own objects (`console`, `window`, `document`, `globalThis`, `process`, `navigator`, `JSON`, `Math`, `Promise`, `Object`, `Array`, `jest` …): `console.error()` is never a repository's `Logger.error`.

**A missing edge proves nothing.** Dynamic dispatch, callbacks, reflection, config wiring and other repositories are invisible to the edges. A route called by its URL is not: see `ROUTES_TO`, below. `graph_impact` and `graph_diff` cover that ground themselves ([Beyond the edges](#beyond-the-edges)), so "no callers" is confirmed by their mentions, or with grep.

### References: a function passed as a value

`REFERENCES` links a definition to a function or method it names as a value instead of calling it. A value use is:

- an argument: `router.GET("/", ArticleList)`, `signal.connect(handler)`, `xs.map(ns.slugify)`, a decorator's argument, a keyword argument `url_for=self.url_for`, `wraps=task`;
- an object, dictionary or struct literal's value: `{ onClick: handle }`, `Handler{Fn: list}`;
- an assignment's or declaration's right side: `self.cb = self.on_done`, `const load = store.load`;
- a return;
- a JSX attribute: `onClick={this.onX}`;
- a call on the function itself (a task queued, a signal sent): `send_welcome.delay(…)`, `task.apply_async()`, `on_save.send()`;
- a method reference: `this::handle`, `::handle`;
- in Ruby, a literal symbol a callback-style macro passes (`before_*`, `after_*`, `around_*`, `validate`, `skip_*_action`, `helper_method`): `before_save :normalize_title`, and its `only:` / `except:` / `if:` / `unless:` options, `only: [:show]`;
- in Ruby, the first literal symbol `method(:x)`, `send(:x)`, `public_send(:x)`, `respond_to?(:x)` pass, which names the class's own method.

Any other Ruby symbol (`render action: :new`, `group(:title)`, `preload(votes: :user)`) names an action, a column or an association, no method used as a value.

How the value is read:

- It is read through arrays, objects, dictionaries, pairs and keyword arguments, down to a bare name or a plain dotted path.
- A call, a lambda or an operator is not a value use. Its own calls are walked as usual.
- A literal never is.
- A CommonJS export (`module.exports = { handler }`) names its own functions and is not a use.

**How it is resolved.** Like a call, by syntax only, with the same confidences:

- `same-class`: `self.x`, `this.x`, a Ruby symbol;
- `typed`;
- `qualified`: `Type.method`;
- `import`: the name or its module qualifier is imported;
- `same-file`: a top-level function of the file, or one nested in the definition naming it;
- `same-package`: Go, Java, Kotlin, Swift, C#.

Never by a name alone (`unique-name`): a bare name in a value position is as often a local or a dependency's as the repository's function. Further rules:

- Several definitions one rule matches (a function defined twice in one file, under conditions) are each linked as `ambiguous`. A definition's platform variants are one, each linked with the rule's confidence.
- A name the enclosing callable binds is that local, never a reference. That covers a parameter, a destructured one (`({ onPress }) => …`), an arrow's lone `p => …`, a local, a loop variable, a caught error, a `with … as` alias, and an anonymous callback's own (`it('…', () => { const get = … })`), at any level.
- In JavaScript, a name the file never imports is no function of a module it imports, and a namespace (`import * as Button`, `<Button.Button>`) is no value of a function named like it.
- Only functions and methods are targets. A class passed as a value, or a field read, is not one.

**Who follows it.**

- `graph_impact` walks it with the calls. Each such row is labelled `by reference`; a file's top-level code is shown as `top level:<line>`.
- `graph_callers` and `graph_callees` list it apart from the calls (*Passed or stored as a value by*, *Functions it passes or stores as a value*).
- `graph_symbol` counts it (*referenced as a value by n*), and counts the tests that reach the definition through it.
- `graph_diff` takes it for its tests to run, its changed code no test reaches, and its callers. A removed function still passed as a value is a contract change still named, listed as `value`.
- `graph_overview`'s test reach follows it: a test calling a registrar reaches the handlers it registers.
- The mentions treat a line such an edge explains as explained.

### How a JavaScript or TypeScript import is resolved

An import's specifier is resolved to files the way the project's bundler and compiler find them, from what the repository's files state (`lib/js-modules.mjs`; nothing in `node_modules` is read). Each file found gets an `IMPORTS` edge (confidence `path`):

| Specifier | Resolved through |
| --- | --- |
| `./x`, `../x/y` | the file with a code extension (`./x.js` names `x.ts` too), else the folder's index, plus **every platform variant** beside it (`x.ios.tsx`, `x.android.tsx`, `x.native.tsx`, `x.web.tsx`, and any suffix the nearest tsconfig's `moduleSuffixes` adds). A dotted name (`./config.base`, `./x.types`) keeps its dots: only a code extension is dropped |
| aliases | the nearest `tsconfig.json` / `jsconfig.json`'s `paths` (relative to `baseUrl`, else to the config that states them; relative `extends` followed; comments and trailing commas allowed), then `baseUrl` itself. The nearest babel config's `module-resolver` `alias` and `root`, when written as literals (`@components` → `./src/components`, no slash needed after the prefix). A package.json's `imports` (`#x`) |
| workspace packages | a package of the repository's workspace (`pnpm-workspace.yaml`, package.json `workspaces`, `lerna.json`; every package under an `nx.json`) by its `name`: `@acme/db/schema` through its `exports` (a string, subpaths, `./*` patterns, nested conditions, each target that is an indexed file; a target in build output, `./dist/schema.d.ts`, mapped to its source, `./src/schema.ts`), else `source`, `types`, `main`. A package in another repository of the project stays external (no edge crosses repositories) |
| `@/x`, `~/x`, `#/x` no config maps | the module whose path ends with `x` (a file, or a folder's index), nearest to the importer |
| a file of another kind | `./logo.png`, `./data.json`, `@assets/x.png`: the file itself. One the index holds (`./schema.sql`) gets its `IMPORTS` edge. One it does not is listed by `graph_file` as a *file outside the index*, never as external |

Every config this follows (a tsconfig's `extends`, a workspace's package.json, lerna.json, pnpm-workspace.yaml, a babel config; go.mod and Cargo.toml too) is read guarded (`project.mjs` `readRepoText`):

- never a path `SECRETISH` matches (`"extends": "./.env"` or `./credentials.json` is not opened);
- never through a link whose real path leaves the repository;
- never anything but a regular file (a link to `/dev/zero`);
- at most 1 MB.

### How a Rust `use` is resolved

- `crate::a::b` from the crate's root (`lib.rs`, `main.rs`); `self::` from the module's own folder; each `super::` one module up.
- `<name>::a::b`, the crate's own name, from the library's root: a binary of the crate (`src/bin/tool.rs`, `main.rs`) imports its library that way. The name is `[lib] name` or `[package] name` in `Cargo.toml` (a `-` read as `_`), and the root `[lib] path` or `src/lib.rs`.
- A module's folder is its file's for `mod.rs`, `lib.rs` and `main.rs`, and `x/` for any other `x.rs`: `use super::X` in `wallet/grant.rs` names `wallet.rs` or `wallet/mod.rs`.
- A path that names a module and no item in it (`use super::*`, `use super::CommandService` where the type is in `mod.rs`) is that module's file.
- A path from the crate itself (`crate::`, `self::`, `super::`) is never a dependency's, even when no file is found: a type it names is looked up in the repository, never taken for a library's.
- A type's `impl` blocks apart from it (another file, `impl X for Y` in a module of their own) are attached to the struct or trait they name: through the file's `use`, else a glob import, else the one of that name in the same folder.

### Terraform and Terragrunt in the code graph

`lib/hcl.mjs` reads `.tf` and `.hcl` files with the data model's HCL reader (`lib/data/readers/hcl.mjs`: by hand, bounded in size, depth and time). A file the reader refuses is a file node alone.

**Definitions** are named by their Terraform address:

| Block | Kind | Name |
| --- | --- | --- |
| `resource "t" "n"` | `resource` | `t.n` |
| `data "t" "n"` | `data` | `data.t.n` |
| `module "m"` · `variable "v"` · `output "o"` · `provider "p"` | `module` · `variable` · `output` · `provider` | `module.m` · `var.v` · `output.o` · `provider.p` |
| each attribute of `locals { … }` | `local` | `local.l` |
| Terragrunt's `dependency "d"` | `dependency` | `dependency.d` |

**Links** are made by address and directory, since a Terraform module is its directory. A `CALLS` edge (confidence `qualified`) goes from the definition holding a reference to the one it names:

- `var.v`, `local.l`, `data.t.n` and `t.n` to the definition in the same directory;
- `module.m.o` to the block `module.m` and to the output `o` of its source;
- a module block's argument to the variable of its source;
- a key of Terragrunt's `inputs = { … }` to the variable of the unit's `terraform { source }`;
- `dependency.d.outputs.o` to the block and to the output `o` of the module the unit at `config_path` applies;
- `include.i.locals.l` to the local of the file the include reads (`find_in_parent_folders("env.hcl")`, the nearest one above).

An `IMPORTS` edge goes from a file to the files it reads: a module's source, a unit's source, a dependency's unit, an included file. A source outside the repository (a registry, `git::`) links nothing; its `//sub/dir` is tried in the repository, as a guess.

Each caller cites every line it names the definition at. These are no reference:

- a variable a `for` expression binds;
- a `dynamic` block's iterator (`ingress.value`, or its `iterator = x`);
- a `moved` block's `from`, an address that no longer exists;
- `each`, `count`, `self` and `path`.

A `terraform test` file (`*.tftest.hcl` in a module's `tests/`) names the module's own definitions.

**No value is stored.** A signature is the block's header, a local's is `l = …`. A source outside the repository keeps only its `//sub/dir`, as `remote//sub/dir`: its URL may carry a credential. A file `.gitignore` excludes (an `env.hcl` holding secrets) is not indexed, so a reference to it stays unlinked.

### Beyond the edges

Where the edges go blind, `graph_impact` (and `graph_diff` for each contract change) adds what a grep would find, sorted and explained instead of raw (`lib/reach.mjs`).

- **Dispatch.** Up its supertypes: a method's declarations in an interface, a trait or a base class. A call typed to them may land on it at run time, so their callers join the impact. Down its subtypes: the overrides (for a class) or implementations (for an interface, trait or protocol) that redefine it. Implementations also join the impact's start.
- **Unlinked call sites.** The call sites naming the target that resolution left unlinked, from the `refs` table, in the target's language family. They are possible callers, never a verdict. Resolution leaves a site unlinked for a receiver of unknown type, a name with more than three definitions, or a call from another repository of the project (no edge crosses repositories).
  - A site whose definition already calls the target is not repeated.
  - A site whose very line is linked to another same-named definition is that definition's, and is not listed.
  - A site whose receiver's type the syntax states is listed only when that type is the target's owner, or one of its supertypes or subtypes. `this.userRepository.findOne()` on a `Repository<User>` is no caller of `UserService.findOne`.
- **Mentions.** Every other line of every file of the project naming it as a whole word: a function passed as a value, an import the resolver could not follow, a string key, an object key, a property, config, markup, scripts, docs, comments.
  - *How it searches.* `git grep`, with `.gitignore` honoured, the graph's skips and excludes applied, and files over `maxFileKB` (an API contract file: `maxContractKB`) left out. A source file over the cap is the exception. No edge starts in it, so its lines are read as text, and its hits say `(too large to index: read as text)`. Outside git, a directory walk.
  - *Never searched.* Files that may hold credentials: `.env*`, `*.env`, `.envrc`, keys and certificates, `id_rsa*` and the like, `credentials*`, `.npmrc*`, `.pypirc*`, `.netrc`, `.git-credentials`, `.pgpass`, `.htpasswd`, `*.tfstate*`, `.docker/config.json`. They are excluded from `git grep` and skipped by the walk before any read.
  - *Already explained, so dropped.* A line already explained is dropped:
    - the target's own definition;
    - another definition of the name;
    - a resolved import;
    - a line the configuration index holds for the name (a read, a declaration, a mapping: `graph_config`);
    - a resolver map's key whose `IMPLEMENTS` edge reaches the target;
    - an unlinked site already listed;
    - a line whose enclosing definition already calls or references the target (at file level, only a call or a reference on that very line);
    - a call or a reference on that line linked to another definition of the name.
  - *Shadowing.* A local binding of the name (`const x =`, `def x`) shadows it in the rest of its definition. A use on the declaring line itself (`const load = store.load`) stays.
  - *Methods and fields.* A method or a field is only mentioned through a receiver (`.load`, `settings.TIMEOUT`), a Ruby symbol (`&:valid?`) or a keyword argument (`url_for=self.url_for`), never by its bare name. A function qualified by a module the file imports (`ns.slugify`, `util::triple`, `exports.x`) is a reference; qualified by another object, a property.
  - *Python prose.* A Python line of prose (a docstring's) is text: five words or more besides the name, no code punctuation, the name neither called nor reached through a receiver.
  - *Strings.* A string is a *string* when the name is a key (alone, or in a path, a dotted name or a route), and *text* when it sits in prose.
  - *Never quoted.* Each hit is classified lexically (no parse) and **never quoted**: `path:line`, its kind and the enclosing definition. So no literal's value reaches an answer.
  - *Limits.* A name of fewer than 3 characters is not searched. One on more than 2,000 lines of a repository is counted, not sorted. A line longer than 1,000 characters (minified code, data) is listed by its file's kind without being read. At most 8 occurrences are read on a line, so the classification stays linear.
  - A name no definition holds (code the index does not see, a name about to be introduced) still gets its mentions.

## Using it

As MCP tools. The plugin declares the server in `.mcp.json`; agents see `mcp__plugin_grimoire_graph__*`.

| Tool | Answers |
| --- | --- |
| `graph_status` | what is indexed, how much resolved, how many call links are name guesses, what changed since |
| `graph_overview` | the project at a glance, to start on an unknown codebase (details below the table) |
| `graph_index` | build or refresh (incremental); `full: true` rebuilds |
| `graph_search` | definitions by name or `*` pattern, files by path fragment. Several words (`session refresh`) match definitions holding each in their qualified name or path; a word starting a name segment is ranked first. Then the data model's tables and columns named like it (by name, or the Drizzle variable or key code names them by) |
| `graph_symbol` | one definition: signature, container, members, caller/callee/reference/subtype counts, and the test files reaching it (by calls, references, routes and a test file's imports, within 6 hops, as `graph_diff` and `graph_overview` find tests) |
| `graph_callers` · `graph_callees` | call trees, `depth` 1–5 (details below the table). Then, apart, the definitions passing it as a value (or the functions it passes), one level |
| `graph_impact` | blast radius of a symbol or file, or of a data entity (details below the table) |
| `graph_diff` | the impact of a change: the working tree against a base ([The impact of a change](#the-impact-of-a-change-graph_diff)), definition by definition (details below the table) |
| `graph_routes` | the project's routes: every HTTP route and screen with its handler and caller count, filtered by a path fragment, `METHOD /path`, `method` or `kind`. Or one route (its path or `#r<id>`): its handler `path:line`, its middleware where the syntax shows it, its other mount paths, and its callers in code and in tests, each with how it matched |
| `graph_file` | outline, imports (resolved or external), importers, co-change |
| `graph_hierarchy` | supertypes and subtypes / implementors |
| `graph_path` | the shortest call chain from A to B |
| `graph_data` | the data model: every store, one store's entities, or one entity with its sources and conflicts (SQL tables; key-value tables with their keys, TTL, GSIs and LSIs, billing and stream, from CreateTable files, templates and Terraform). Then the refine files' claims, each labelled *refined* and re-checked, their drift, and the gaps ([Refined](#refined-what-no-file-declares-checked)) |
| `graph_changes` | the data model of this branch against its base: added, removed and modified elements (before → after) with `path:line` on each side, and possible renames, never decided. With `delta`: a design's proposed changes, each with its state against the code, then the branch's changes outside them ([Proposals](#proposals-the-delta-beside-a-spec)). With `json`: the branch's data, diagram and user flows changes as a delta of their own, each with `origin: "measured"` (`lib/measured.mjs`) |
| `graph_config` | configuration keys, names only. Every key with its reads, declarations and mappings, then the keys read but declared nowhere and those declared but read nowhere. Or one key: who reads it (the definition, `path:line`), the config path it sets and who reads that, what sets it, where it is declared ([Configuration keys](#configuration-keys-graph_config)) |
| `graph_sql` | a read-only `SELECT` for anything else |

**`graph_callers`** gives, for each caller, every line it calls the target at (`call at path:line`, up to 10, then a count), under an import's alias too. Then:

- the callers of what the target implements or overrides (`Through Trait.method`): a call typed to the trait may land on it;
- the possible callers the graph could not link: each call by the name that resolution left unlinked, as in `graph_impact` ([Beyond the edges](#beyond-the-edges)). Read each one;
- the calls by its name in the source files too large to index (over `maxFileKB`, in the target's language family): read as text, so the receiver is not checked. A call is the name followed by `(`, in code: never in a comment, a string or the file's import. Read each one.

So a caller the edges miss is still in the answer, as a site to read.

**`graph_overview`** gives:

- per repository: its languages, definitions and tests, its route count and top route prefixes;
- its modules (users first), with what each uses and the share of its functions a test reaches (by calls, references, a route or a test file's imports: the same walk `graph_symbol` and `graph_diff` take);
- its entry points: functions nothing calls or passes as a value that call the most, with the route handlers and screens listed apart;
- its most used definitions;
- its hotspots.

**`graph_impact`** gives, for a symbol or file:

- first, what reaches it by calls, references (labelled `by reference`), inheritance, imports and routes (a call site naming a route it handles, `[route]`), grouped by file;
- then dispatch (supertype declarations, overrides, implementations);
- the routes it handles, with their callers in code and tests;
- the tests on those paths (a test calling its route among them);
- the unlinked call sites;
- the configuration keys it reads;
- the mentions no edge explains ([Beyond the edges](#beyond-the-edges); `mentions: false` leaves them out);
- co-changing files.

For a data entity too ([Tables as targets](#tables-as-targets-graph_impact-graph_search)): a table or a column, its declarations, keys, indexes and foreign keys, the functions reading and writing it, what reaches them.

**`graph_diff`** gives:

- who still names what it removed, moved or re-signed;
- the data model's changes against the same base, and the queries still naming a table or column it removed or retyped;
- what reaches it outside the diff;
- the routes its changed handlers serve;
- the tests to run (a test calling a changed handler's route among them), and the changed code none reaches;
- the usual partners it leaves out;
- a risk line.

**Naming a symbol.** Use `area`, `Circle.area` / `Circle::area`, `path/to/file.ts:42` (the innermost definition there), or `#id` from an earlier answer. A name matching several definitions answers for each (up to five) and says how to narrow.

From a shell, the same commands:

```sh
node tools/graph/graph.mjs index                 # or: npm run graph -- index
node tools/graph/graph.mjs impact src/auth/session.ts --depth 2
node tools/graph/graph.mjs callers Session.refresh --strict
node tools/graph/graph.mjs diff [--base main]         # the working tree against a base (HEAD: only what is not committed)
node tools/graph/graph.mjs overview                   # the project at a glance
node tools/graph/graph.mjs routes "GET /api/articles"  # routes; one route with its handler and callers
node tools/graph/graph.mjs search "session refresh"   # several words
node tools/graph/graph.mjs sql "SELECT kind, count(*) FROM nodes GROUP BY kind"
node tools/graph/graph.mjs config [AUTH_JWT_SECRET | 'AUTH_*']   # configuration keys: all, one, or a pattern
node tools/graph/graph.mjs data list [<store>]        # the stores, or one store's entities
node tools/graph/graph.mjs data show books            # one entity: books, drizzle/books or repo:drizzle/books
node tools/graph/graph.mjs data check [<file>…]       # the refine files re-checked; exit 1 on drift or a file that does not validate
node tools/graph/graph.mjs changes [--base main]      # the data model against a base (default: baseBranch, else the base branch, else main)
node tools/graph/graph.mjs changes --delta docs/specs/2026-11-06-loans.delta.json   # a design's changes, each with its state
node tools/graph/graph.mjs changes --base <ref> --json [--spec <file>]   # the branch's changes as a measured delta (JSON)
node tools/graph/graph.mjs lsp plugin [--write]       # the project plugin rust-analyzer needs for deep crates (The language servers beside it)
node tools/graph/graph.mjs lsp check [--server s]     # does each language server resolve from the project root; exit 1 when one sees syntax only
```

`--root <dir>` points it at another project. Otherwise it serves `$GRIMOIRE_PROJECT_DIR`, `$CLAUDE_PROJECT_DIR` or the current directory.

### The impact of a change (`graph_diff`)

Code: `lib/change.mjs`.

**The base** is `graph_changes`'s: `base`, else `baseBranch`, else the index's base branch, else `main`. It is compared at its merge base with HEAD. `base: "HEAD"` keeps only what is not committed.

The answer is built in these steps.

**1. The diff.** Per repository:

- `git diff --name-status -z <merge base>` for the files: staged and unstaged, renames followed, binary, empty and mode-only changes included, any path;
- `git diff -U0` for their line ranges;
- plus the untracked files.

The graph's skips are applied: a file moved into a skipped folder is a removal, and one moved out of one an addition.

**2. Definitions.** The index's (the working tree) against the same files at the base.

- The base's files are read through git (`git ls-tree`, `git cat-file`, nothing checked out) and parsed in a process of their own (`lib/symbols-aside.mjs`, the indexer's flags).
- Definitions are matched by kind and qualified name. Several of one name (overloads or conditional definitions) pair by identical signature first, then one left on each side.
- Each is *added*, *removed*, *moved* (removed in one file, added in another under the same name), or *modified* (the innermost definition holding a changed line).
- Each comes with its old and new signature when it changed (literal-free, as every signature).
- A rename reads as removed + added.
- Test definitions the diff adds are counted, not listed.

**3. Contract changes** (removed, moved, new signature). For each:

- their linked callers, and the definitions passing them as a value (`value … (by reference)`);
- their unlinked call sites;
- the imports naming a removed or moved name (they fail at load time);
- their mentions: the uses listed, and the words about them (text, docs, comments) counted.

Each is judged by line. A caller whose definition the diff changed, or a site on a line it changed, is *changed in this diff*. Any other, in a changed file or not, is still at risk. A removed function still called is the break a diff hides.

For a file renamed or removed: the imports the resolver can no longer follow whose last segment is its old name (`../auth/session`, `app.auth.session`), in its language family, each at its line. A folder's entry (`index`, `__init__`, `mod`) is too common to match.

**3b. The data model** (`dataChangeLines`). The model of the branch against the base's, as `graph_changes` reads them (*The model against a base*, below; the refine files' equivalences group both sides alike). It lists each table, column, key, index and foreign key added, removed or modified, with its declarations' `path:line`.

- **A contract change of the data**: a table or a column removed, or a column retyped. It lists, each judged by line as above:
  - the Drizzle calls naming a table no schema table resolves any more (by the variable the base's schema named it by);
  - the `[inferred]` conflicts the queries in code add where they name a column or a table the declarations lack (the SQL the code sends and the Drizzle calls alike);
  - for a retyped column, the Drizzle calls naming it (the SQL's calls reading or writing its table).
- **Through an ORM.** A table or a column an ORM maps (the class its declaration cites: a Django model, an Active Record class, SQLAlchemy, TypeORM, JPA, Mongoose, a Prisma field) is named in code through that class.
  - A removed or retyped column's attribute (its column too when another: `shipping_method` and `shipping_method_id`) is searched as `graph_impact` searches a name. That gives its unlinked call sites, and its mentions in code as a member, a keyword or a key, a symbol or a string (`checkout.redirect_url`, `filter(redirect_url=…)`, `where(thread_id: …)`, `"redirect_url"`; never a bare local, a comment or docs).
  - The store's migrations and dumps are left out (its history).
  - Each is judged by line as above (`still named through the ORM`).
  - For a removed table whose class is still defined: what names that class.
- **A column added not null with no default** lists the inserts into its table that do not set it:
  - the Drizzle inserts;
  - the SQL the code sends (an `INSERT` whose column list leaves it out);
  - the ORM's own creations of the mapped class (`Order(…)`, `new Post({…})`, `Post.create(…)`, `Order.objects.create(…)`, `get_or_create`, `find_or_create_by`): no keyword or key of the attribute among its arguments, and no assignment to it later in the same definition.

  An insert whose values code builds (a spread, a dict, a variable passed whole, an `INSERT` with no column list) is not judged, only counted.
- **The conflicts between a code model and its migrations this diff creates** (graph_data's *a schema edited and no migration generated*, absent at the base) are listed apart, a risk of their own. That holds even when no element changes (a column the schema dropped that the migrations still create).
- A base that cannot be read says so on one line, and the rest of the answer stands.

**4. Impact.** The files reaching the modified and moved definitions (depth 2 by default) outside the diff, dispatch through their interfaces, and the overrides and implementations the diff leaves unchanged.

**5. Routes.**

- The routes a modified or moved definition handles, each with its callers, how many are tests, and how many lie outside the diff.
- Then **routes removed or moved**: the routes the base's versions of the diff's code files declared that no route of the branch serves any more, whatever the method and path. For example, a route file moved (`app/api/trpc` → `app/api/rpc`) or removed, or a handler removed from its controller.
  - The base's routes are read aside with their definitions (`lib/routes.mjs`) and composed as the index composes them: a file route's path from its old path, NestJS's global prefix, a router's prefix from the routes the same router still serves in the file, else `{…}`.
  - Each is listed with what the moved file serves now, and the call sites that match it (as `linkRoutes` matches them) at least as well as any route they reach now. Those reach no handler since this diff.

**6. Tests.**

- **Tests to run**: the test files reaching each changed definition within 6 hops, or calling it on a receiver the graph could not type. Closest first; at one distance, a test file named after a changed definition or file first; the rest counted.
  - The hops are calls, references, imports and `ROUTES_TO`: the walk `graph_symbol` and `graph_overview` take too (`lib/reach.mjs` `TEST_EDGES`).
  - So a handler is tested through the registrar a test calls, by a test file importing a module whose top level registers it, or by a test calling its URL or navigating to its screen.
- The test files the diff edits.
- The changed functions no test reaches. A nested function's change is its outermost function's.

**7. Co-change gaps.** A file that shared at least 2 commits and 30% of a changed file's commits (the co-change window; a renamed file's history under its old path), and is not in the diff.

**8. Risk**, with the reasons:

| Risk | When |
| --- | --- |
| *high* | a contract change is still named (a removed or retyped table or column too, through the queries in code or its ORM class), a route removed or moved is still called, or a renamed or removed file still imported, outside the lines the diff changed |
| *medium* | changed code with callers (a call, a reference, a call site naming its route) and no test; a usual partner (half the time or more) left out; an insert that leaves out a not-null column added with no default; or a conflict between a code model and its migrations the diff creates |
| *low* | otherwise |

**When the data model's part runs.** Only when the diff can change what the model holds:

- a migration, a snapshot or a template changed;
- a source file whose level (now or at the base) declares a store: a schema, a model, an entity, a migration in code, a key-value cache's commands;
- a file of TypeScript types or serde structs whose facts at the base (read aside) differ from the index's, line numbers aside.

The SQL and the query-builder calls code sends, and the access patterns, are never compared at a base. So a file holding only those leaves it out.

## Routes: HTTP and screens

`lib/routes.mjs` reads them from each parsed file at index time. `lib/route-graph.mjs` composes them per repository, links their callers across the project and answers `graph_routes`. Two kinds:

- **http**: a method (or `*`, any) and a path template → a handler.
  - *Node*: Express, Koa (`@koa/router`, its `prefix`), Hono, Fastify, on a router a file creates (`express()`, `Router()`, `new Hono()`, `Fastify()`…), imports or receives as a parameter.
    - Routes: `app.get('/x', mw…, handler)` (the last argument the handler, those before it middleware), `router.route('/x').get(h).post(h2)`, an array of paths, `app.all`, Fastify's `route({ method, url, handler, preHandler })`.
    - Mounts: `app.use('/api', router)` (a router of the file, or the one another file exports: `module.exports = router`, `export default router`, else its routers), Hono's `app.route('/x', sub)` and `basePath`, Fastify's `register(plugin, { prefix })`.
    - A router's own `use(mw)` is its middleware.
    - A call is a declaration only when its last argument is a handler (a name, a function, a call) and its receiver is a router: one the file creates, any in a file importing a server framework, or a receiver named `app`, `router`, `server`, `fastify` or `routes`. `api.post('/x', data)` in a client is a call site.
  - *NestJS*: `@Controller('users')` (or `{ path }`) on the class, and `@Get(':id')`, `@Post()`, `@All()`… on each method. The decorated method is its handler. `@UseGuards` / `@UseInterceptors` / `@UsePipes` / `@UseFilters` (class and method) are its middleware. `app.setGlobalPrefix('api')` anywhere in the repository prefixes them all.
  - *Next.js*: an App Router `app/**/route.ts` (`.js`, `.tsx`…) exporting `GET`, `POST`… (route groups `(x)` and slots `@x` dropped, `_private` folders skipped). And `pages/api/**`: its default export, any method. A page is a screen (below).
  - *Python*:
    - FastAPI and Flask decorators: `@app.get('/x')`, `@router.post`, `@bp.route('/x', methods=[…])` (a list, a tuple, a set or one string), `@app.api_route`.
    - Also `APIRouter(prefix=…)`, `Blueprint(url_prefix=…)`, `include_router(x.router, prefix=…)`, `register_blueprint(bp, url_prefix=…)`, `add_url_rule`, `add_api_route`.
    - The decorated function is its handler; `dependencies=[Depends(x)]` and the other decorators are its middleware.
    - Django `urls.py`: `path('x/', view)` (`<int:pk>` kept), `re_path` (its regex read as a template: a named group `{name}`, another `{…}`), `include('app.urls')` or an imported module's, under the settings' `ROOT_URLCONF` (else under every `urls.py` no other includes). A class view's `as_view()` is the class.
    - Django REST framework's `router.register('x', ViewSet)` as its list and detail routes.
  - *Spring* (Java): `@RestController` / `@Controller` with a class `@RequestMapping`, and `@GetMapping`, `@PostMapping`… or `@RequestMapping(value, method = RequestMethod.X)` on each method (several paths each). The method is its handler, and its other annotations (`@PreAuthorize`…) its middleware. A path from a constant is `{…}`.
  - *Go*:
    - net/http: `http.HandleFunc`, `mux.Handle`, Go 1.22's `"GET /items/{id}"`.
    - gin and echo: `r.GET("/x", mw…, h)`, echo's middleware after its handler, `r.Group("/x", mw…)`, `Use`.
    - chi: `r.Get`, `r.Route("/x", func(r chi.Router) {…})`, `r.Group(func…)`, `r.With(mw)`, `r.Mount`.
    - gorilla/mux: `HandleFunc(…).Methods("GET")`, `PathPrefix(…).Subrouter()`.
    - A group passed to a function (`articles.Register(v1.Group("/articles"))`) serves that function's routes. The call is found through its `CALLS` edge, in any package of the repository, and each call is a mount (one in a test file is marked so).
  - *Rails* (`config/routes.rb`, `config/routes/*.rb`):
    - `get 'x', to: 'c#a'`, `get '/x' => 'c#a'`, `match … via:`, `root`;
    - `resources` (the seven actions, `only:`, `except:`, `path:`, `controller:`) and `resource`, with `only:` and `except:` as a list, `%i[…]` or `%w[…]`;
    - nested (`/posts/:post_id/comments`);
    - `member` and `collection` blocks, and a bare action inside them or inside `resources … do` (`post "archive"`, `get :preview`): the resource controller's action, at `/posts/:post_id/archive` or `/posts/:id/preview`;
    - `namespace` (its prefix and its controllers' module) and `scope`.

    The handler is the controller's method (`Admin::PhotosController#show`).
- **screen**: a navigation route → its screen.
  - *Expo Router*: each `.tsx`, `.ts`, `.jsx` or `.js` file under one root per package: `src/app/` when the package has one, else `app/`.
    - It is served when the package's `package.json` starts at `expo-router/entry`, or when the package imports `expo-router` and that root holds a `_layout`.
    - Paths: `(group)` folders dropped, `index` the folder's own, `[id]` a parameter, `[...rest]` the rest, `.web` / `.ios`… suffixes dropped.
    - Its default export is the screen when it may be a component (a function, a class, a call, an imported name). An object, an array or a literal (a config or a translation table) is no screen.
    - `+not-found` is the screen a link with no screen shows, at `<folder>/+not-found`. `_layout`, `+html` and `+native-intent` are not routes. An `+api` file is an HTTP route (its exported `GET`, `POST`…).
    - A layout's `<Stack.Screen name="chat" options={…} />` only sets options for a screen a file declares: no screen. A `<Tabs.Screen name>` (or a drawer's) is a tab, a way to its screen (below).
  - *Next.js*: an App Router `app/**/page.tsx` (`.js`, `.jsx`, `.ts`), its default export; a Pages Router `pages/**` component (not `_app`, `_document`, `_error`, `api/`).
    - Paths as the route files': `(group)` and `@slot` dropped, `[lng]` a parameter, `[[...slug]]` the rest.
    - It is served when its package uses Next: `next` among its `package.json` dependencies, a `next.config.*`, or an import of `next`. A test's page objects under `e2e/pages/` never are.
    - A `not-found.tsx` is the screen a URL with no page shows, at `<folder>/+not-found`.
  - *React Navigation*: `<Stack.Screen name="Profile" component={ProfileScreen} />`, `getComponent={() => ProfileScreen}` or a render function as its child (any `*.Screen`; one with none of the three only sets options); a static `create*Navigator({ screens: { Profile: ProfileScreen } })` (or `{ screen: X }`, `{ getComponent: () => require('./Profile').default }`: that file); and the older `createStackNavigator({ Profile: … })`. The screen's path is its name.

**Composition.** Each file's routers, groups and mounts are stored with its routes (`route_facts`). Per repository, a route's paths are its router's prefixes, each joined to its own:

- A router a mount names takes the mount's prefix, recursively (at most 8 levels and 8 paths per route).
- A router nothing mounts is at the root when an app factory made it, else under `{…}`.
- A function's router parameter takes the prefix of every call passing it one (`{…}` when none does).
- A prefix the code computes (`settings.API_V1_STR`, a constant) is `{…}`, never guessed.
- A path served only through a mount in a test file is marked so.

A handler named in code is resolved like a call: the file's own definition; a name its imports bind (to the files the `IMPORTS` edges reach); a qualifier the imports bind (`views.post_list`, `articles.ArticleList`); the package's (Go, Java); a class member; else the one definition of that name. A decorated method is itself. A file-based route whose screen or handler has no name of its own is its file.

**Callers.** In every indexed file, each string that is a URL path:

- a literal (`'/users/me'`);
- a template (`` `/articles/${id}` ``, an f-string, Ruby's `#{…}`);
- a `+` concatenation (`'/api/articles/' + slug`);
- a format string's verbs (`%s`);
- a `{ pathname }`, `{ url }` or `{ href }` value (a generated client's `{ method: 'GET', url: '/api/v1/users/me' }`, a `<Link href={{ pathname: '/post/[id]' }}>`).

How a URL is read:

- A part the code fills in is one unknown segment. A leading one (`${API}/users/me`) is an unknown prefix. A template's own parameters (`[id]`, `{id}`, `:id`) are unknown segments.
- A scheme and host (`https://user:pass@host`), a query string and a fragment are dropped before anything is read.
- A path relative to a client's base (`api.get('users/me')`) is read only as a client call's URL argument, with an unknown prefix.

What the call states narrows it:

- **The method, and that it is HTTP**:
  - an HTTP verb call (`client.get`, `request(app).post`, `axios.put`, MockMvc's `get(…)`, Ruby's `get "/x"`, `restTemplate.getForObject`);
  - `fetch(url, { method })`, `http.NewRequest("GET", …)`, `webTestClient.get().uri(…)`;
  - a request object's `method`;
  - a generated client's verb called with one request object (`client.get<T>({ url: '/x' })`, `client.post({ url })`);
  - a redirect (`redirect_to "/login"`, `redirect('/x')`: a GET);
  - a Go table-driven test case stating a method and a URL side by side (by key, `{Method: "GET", URL: "/x"}`, or by position under the struct's `url` and `method` fields). A URL `fmt.Sprintf` builds is read as what the `Sprintf` is given to.
- **That it is a screen**: `router.push`, `router.replace`, `navigation.navigate`, `<Link href>`, `<Redirect href>`, a browser test's `page.goto` (Playwright) and `cy.visit` (Cypress).
  - A group in its path (`router.push('/(app)/(tabs)/chat')`) is dropped from its segments, as a screen's own path drops it. It is kept apart, hashed, to pick among screens of one path (below).
  - A `pathname` value, or a path naming a group, wherever it is built (a helper returns `{ pathname: '/(app)/(member-profile)/[id]' }`, a deep link's rewrite returns `` `/(people)/${id}` ``): no URL names a group.
  - A tab or a drawer item: `<Tabs.Screen name="chat">` in a layout (the path from its folder), `<Tab.Screen name="Feed" component={…}>` (the name). Its press moves the user from the screens beside it. One its options hide is not: `href: null`, an item styled `display: 'none'`, a button `() => null`.
  - `/` alone, or a path of groups alone (`/(app)`), is the root screen.
  - A path of parameters alone (`` redirect(`/${lng}`) ``) is read here, never as a URL elsewhere.
- **That it may be either**: Next's `redirect('/x')` and `permanentRedirect` (no receiver): a page or a GET route.
- A string anywhere else may be either.
- A screen's name given to navigation (`navigation.navigate('Profile')`, `push`, `replace`, `jumpTo`, a nested `{ screen: 'X' }` or `{ name: 'X' }`, `<Link screen="X">`) names a React Navigation screen.

Not call sites:

- the declarations' own strings and the import sources;
- a file router's own declarations (TanStack Router's `createFileRoute('/x')`, `createRoute({ path })`);
- a generated route tree (`routeTree.gen.ts`, or a `.gen` file importing `@tanstack/*-router`);
- a URL in a type (`type Data = { url: '/x' }`).

**Matching** (`linkRoutes`, after every repository is indexed, whenever one changed). A call site matches a route path segment by segment:

- a literal to an equal literal;
- anything to a parameter;
- an unknown segment only to a parameter;
- a rest wildcard to any number;
- a part the route's code computes, `{…}`, to one or more, never to none: `/items` reaches no `{…}/items/`;
- its unknown prefix absorbing the route's leading segments;
- a trailing slash aside;
- the kinds and the methods agreeing.

At least one literal segment must agree. The most specific routes win: most literal segments, then fewest parameters and wildcards, then a method both state, then the caller's own repository. At most 5 ties.

A navigation has four more ways in:

- A path of parameters alone matches the screens of its own repository.
- The root matches its own repository's root screen, else one of parameters alone (`/[lng]`). It never matches another repository's.
- A path matching no screen as written may land on one whose leading segments are parameters it leaves out: `<Link href="/blog">` reaches `/[lng]/blog`, the locale a proxy adds. It says *prefix unknown*.
- Screens of one path (`/[id]` under `(people)` and under `(places)`): the groups the navigation names keep the screens whose folders hold them all.

**What guards a navigation** (`lib/navguard.mjs`, JavaScript and TypeScript). Each navigation site keeps, with its row (`route_refs.guard`):

- `when`: the conditions the code checks before it, outermost first. That is an `if` around it (`!cond` in its `else`), a ternary's branch, `cond && <Link/>`, `a || go()` (`!a`), a `switch` case, a `catch` ("on error"), and each early exit before it in its block (`if (!user) return` gives `user`).
- `on`: what sets it off. A JSX event (`onPress of <Button "Pay">`), found through the handler it names when the site sits in that handler (`onPress={pay}`). A link's press (`press of <Link "Cart">`), a `<Redirect>` rendering, an effect ("the screen loads"), a timer, a listener; else the function holding it.
- `by`: `user` for an event the user makes, `app` for the rest.

The text is code, on one line and cut. A string is kept only when it is a short word (`'admin'`); a URL, a message or a token reads `'…'`. A condition held in a value passed elsewhere (`ListEmptyComponent={!isLoading ? render : undefined}`) is not read.

Each match is a `route_links` row and an edge `ROUTES_TO` from the call site's innermost definition (or its file) to the handler. So `graph_impact`, `graph_diff`, `graph_symbol` and test reach follow it like a call: a test calling a route is a test on its handler's path.

- A link through an unknown prefix (the call's, or a part the route computes) says so: *prefix unknown*, never *exact*.
- A call stating no method, linked to routes of several methods, says that too: *method unknown*.
- Every link is a lead.

The page, the system map and the architecture check leave `ROUTES_TO` out: they draw code links resolved by syntax.

**No literal.** A route's own path template is shown (a route path is no secret), and only its template (`routes.mjs` `routePath`):

- A declaration written as a URL keeps no scheme, host or user info, and no query or fragment: `app.get('https://u:p@host/v1/items?key=…', h)` is `/v1/items`. An optional parameter's `:id?` stays.
- A segment shaped like a credential (a known token prefix, or 20 characters or more mixing upper case, lower case and numerals) is `{…}`, as what code fills in.
- A Rails `to:` that is not `controller#action` (a URL) is no handler.

A call site's text never is shown. Its literal segments are stored as 12-digit SHA-1 hashes, matched against the routes' hashed segments. An answer names the route it matched, never the call's string, query, host or credentials. This is tested: a canary in a URL's credentials and query reaches no answer and no byte of the index.

**Limits.**

- A route whose path or receiver the syntax does not state is not read: a path from a function, a router built by a factory of the project, routes registered in a loop, `RouterModule` and versioning in NestJS, Kotlin and C# attributes, Ktor, Laravel, ASP.NET, Phoenix.
- A mount is followed only through a name the syntax binds (a variable, an import, a call's argument).
- Rails route helpers (`posts_path`) and Django's `reverse('name')` are not call sites.
- A URL built across statements (`const base = '/api'; fetch(base + path)`) is read as far as one expression states it.

### Configuration keys (`graph_config`)

`lib/config.mjs`. An environment variable or a config path is read by a string, which no edge follows. A key set in `.env.example`, mapped into `auth.secret` by a config file, and read as `config.get('auth.secret')` is three files no call links.

The index keeps each key's **names only**: never a value, from any file.

**Reads** are found at index time by a lexical scan of each code file, with its comments blanked (a docstring too, in Python):

| Language | Reads |
| --- | --- |
| JavaScript, TypeScript | `process.env.X` (a line break or `?.` before the dot too), `process.env['X']`, `const { X } = process.env`, `import.meta.env.X`, `Deno.env.get`, `Bun.env`; Expo's `process.env.EXPO_PUBLIC_X` among them |
| Python | `os.environ['X']`, `os.environ.get`, `os.getenv`, `'X' in os.environ` (a bare `environ` only where `from os import environ` binds it: never a request's WSGI `environ`), django-environ's `env('X')`, and pydantic `BaseSettings` fields (the field name upper-cased after `env_prefix`, or the name `Field(env=…)`, `alias=` or `validation_alias=` gives) |
| Go | `os.Getenv`, `os.LookupEnv`, `env:"X"` struct tags, urfave/cli's `EnvVars: []string{"X"}` and `EnvVar: "X"`, viper's `Get*("a.b")` |
| Java, Kotlin | `System.getenv`, `@Value("${a.b:default}")` (its default left out), `environment.getProperty` |
| Ruby | `ENV['X']`, `ENV.fetch` |
| Rust | `std::env::var`, `env!`, clap's `env = "X"` |
| PHP | `getenv`, `$_ENV`, Laravel's `env()` and `config('a.b')` |
| C# | `Environment.GetEnvironmentVariable`, `Configuration["A:B"]`, `GetValue<T>("A:B")` |
| Swift | `ProcessInfo.processInfo.environment` |
| NestJS | `ConfigService.get('a.b')` / `getOrThrow` on a receiver named like a config (a key that names a namespace, `get('auth')`, reads all of it) |
| Expo | `Constants.expoConfig.extra.x` (as `extra.x`) |

- Each read records its key, its kind (`env` for an environment variable or an upper-case name, else `config`), the innermost definition holding it, and its `path:line`.
- A one-hop env helper is followed. A function passing its first parameter to one of these reads (`def env_flag(name): return os.environ.get(name)`, `const env = (k) => process.env[k]`) makes each of its calls with a literal upper-case name a read (`env_flag("DEBUG")`). That holds in its file, and in a file importing it (JavaScript, TypeScript, Python: resolved through the `IMPORTS` edges once the repository is).
- A registerAs factory called and read in a file importing it is followed too (`(mailConfig() as MailConfig).host` or `appConfig().port`): a read of `ns.k`, `ns` the namespace that file's `registerAs` names.
- A name the code completes (`"APP_FLAG_" + name`) is a prefix, never a key. Another name built at run time (`process.env[name]`) is not followed.

**Declarations** come from files the index does not parse, read for their names alone. A line is matched for its key; its value is never kept.

- env templates (`.env.example`, `.env.sample`, `.env.template`, `.env.<x>.example`, `env-example-<x>`, `<x>.env.example`): the names before `=`;
- compose files (`environment:`, as a list, an inline list or a map);
- CI workflows (`.github/workflows/*`: `env:` at any level) and `.gitlab-ci.yml` (`variables:`);
- `app.json` (`expo.extra` keys, as `extra.x`);
- Spring's `application*.properties` and `application*.yml` (their keys by dotted path).

A Prisma schema's `env("DATABASE_URL")` (`*.prisma`) is a read.

A YAML block scalar (`run: |`) is text, never keys. So are the lines a value goes on over:

- a `.properties` line ending in an odd number of backslashes: its next lines are its value (a `${PLACEHOLDER}` on them still maps its key);
- a YAML quoted scalar spanning lines, up to its closing quote (`\"` and `''` inside);
- an env template's quoted value spanning lines (a PEM key).

No other file that may hold credentials is ever opened (`lib/reach.mjs` `SECRETISH`): not `.env`, not `.env.local`, not `.env.example.local`.

Declarations in code:

- `registerAs('ns', () => ({ k: … }))` (a type argument and a block body ending in `return { … }` too) and a Nest config factory (`export default () => ({ … })`, in a file whose path says config) declare `ns.k` for each leaf of the object.
- `app.config.ts`'s `extra: { k: … }` declares `extra.k`.

The scan of code is linear in the file. Every bracket is matched once per file (`lex.mjs` `matchTable`), so an opener left unclosed is a lookup, not a scan to the end of the file. A 480 KB file of unclosed `registerAs('a', () => {` reads in tens of milliseconds.

**Mappings**, where the syntax states them:

- A leaf of those objects whose value reads `process.env.X` is set from `X` (`auth.secret` ← `AUTH_JWT_SECRET`).
- A Spring key whose value holds `${X}` is set from `X`.

So an environment variable is followed past the config file to the code that reads the path it sets.

**`graph_config` without a key** lists every key (or those matching a fragment or a `*` pattern; `kind` keeps one kind), with its reads, its declarations by kind and its mappings both ways. Then:

- **read but declared nowhere**: a key the code needs that no template, compose file or workflow names;
- **declared but read nowhere**: a script, a container, a tool, a framework reading by convention or another repository may read it. A key under a namespace read whole is not listed.

Two kinds are listed apart, never as unread: a name only a CI workflow declares (its steps read it), and a framework's own settings (Spring's `spring.*`, `server.*`, `management.*`, `logging.*`).

**With a key**: who reads it (the definition and `path:line`, and the reads of its namespace), the paths it sets and who reads each, what sets it, where it is declared.

**`graph_impact`**:

- On a definition, it lists the keys it reads (a type's or a file's: those of its lines).
- On a key (`AUTH_JWT_SECRET`, `auth.secret`), it answers with the same, then what reaches its readers, then the key's other mentions. The lines the configuration index holds for it are left out of those, since the view above explains them. An answer that does not print a key's view, such as a definition's impact or `graph_diff`, lists them.
- When a code definition holds the name too (a settings class's `APP_PORT` field), both are answered: the key first, then the definition's impact.

Keys are stored in the `config` table (`graph_sql`), and the declaration files' sizes and hashes in `config_inputs`, refreshed like the code.

### API contracts: GraphQL, protobuf, OpenAPI

`lib/contracts.mjs`. A schema is the contract between repositories and the code that serves it, and a generated one is large (a GraphQL schema of a megabyte is common). So contract files (`.graphql`, `.gql`, `.proto`, `openapi*` and `swagger*` `.yaml` / `.json`) are indexed and searched for mentions up to `maxContractKB` (4 MB by default), not `maxFileKB`.

The pinned parser runtime has no GraphQL or protobuf grammar, and both languages are small, so they are **read by hand**:

- one linear tokenizer each, and a recursive descent over its tokens;
- capped in definitions and selections per file;
- with no string's text kept: a default value, a description, an option is `"…"` in the signature, and a description is left out;
- in a block string `"""…"""` only `\"""` escapes, and any other backslash is literal, so a description never ends early and parses as fields.

An OpenAPI or Swagger document is a file node.

- **GraphQL**:
  - `type`, `input`, `union` and `scalar` are `type` nodes, `interface` an `interface`, `enum` an `enum`.
  - Each field is a `field` node (`Query.user`, signature `user(id: ID!): User`, its arguments folded past 160 characters so the declared type stays).
  - `extend type` attaches its fields to the type it extends.
  - `implements` is an `IMPLEMENTS` edge.
  - A named operation or fragment is an `operation` node whose selections are `CALLS` edges (`qualified`) to the fields they select: the root type, then each field's declared type, as the schema states them. `query GetUser { user { posts { title } } }` calls `Query.user`, `User.posts`, `Post.title`.
  - An anonymous operation's selections are the file's.
- **protobuf**: `message` is a `type` (a nested one inside it), `enum` an `enum`, each field a `field`, `service` an `interface` and each `rpc` its `method`. `import "x.proto"` is an import resolved by path.
- **Code implementing them**, as `IMPLEMENTS` edges from the code. These are leads: the scan is lexical, at index time, and the link is made by name once the repository's definitions are known.
  - *GraphQL*:
    - an Apollo-style resolver map (`resolvers = { Query: { user: findUser, users() {…} } }`): each key under a type name implements that field, and a value naming a function links that function, in the file or through its imports;
    - NestJS `@Query()`, `@Mutation()`, `@Subscription()` (their `name:` option, else the method's name) and `@ResolveField()` (on the type its `@Resolver(() => T)` names);
    - `@ObjectType()` / `@InputType()` classes;
    - strawberry `@strawberry.field` methods and `@strawberry.type` classes;
    - graphene `resolve_<field>` methods (a mixin's, `class AuthorBase: def resolve_author`, on each type deriving from it in its file) and `<field> = SomeMutation.Field()` (a snake case name implements its camel case field);
    - graphene `ObjectType` subclasses by name.

    Confidence is `contract` when the syntax names the type (or the class is named like it), and `contract-name` when the field's name alone ties them (a `ProductQueries` class to `Query`'s fields, or one of up to three fields of that name).
  - *protobuf*: a class or struct the generated code names after its service:
    - a subclass of `XServicer` (Python; a class deriving from that subclass in its file too), `XImplBase` or `XCoroutineImplBase` (Java, Kotlin), `X.XBase` (C#);
    - a struct embedding `UnimplementedXServer` (Go);
    - a class implementing `IXServer` or extending `UnimplementedXService` (TypeScript);
    - a NestJS `@GrpcMethod('X', 'M')` method;
    - Node's `server.addService(pkg.X.service, { getUser, listUsers: Impl.list })`: each entry's named function implements that rpc, by its lower camel case name.

    The class implements the service, and each of its methods named like an rpc (or its lower camel case) implements that rpc (`contract`).

What this gives:

- `graph_impact` on a field or an rpc reaches its resolvers and implementations and what calls them, and the client operations selecting it.
- `graph_hierarchy` on a service lists its implementations.
- `graph_diff` treats a removed field as a contract change, and lists who still names it.
- `graph_status` counts each repository's contract definitions and implementation links.

No edge crosses repositories: a schema in one repository and its resolvers or clients in another are linked by mentions only.

### Tables as targets (`graph_impact`, `graph_search`)

`lib/query.mjs` `dataFind`, `dataImpact`, `searchData`, over the model the index holds (no refine file).

A target names a data entity by its id (`repo:store/table`), by `store/table`, by its name in any letter case, or by the Drizzle variable code names it by (`Post` for `post`). A column comes after a dot, by its name or its Drizzle key: `posts.authorId` is `posts.author_id`.

`db:` (or `data:`) before it names the data model alone. Otherwise, a name a code definition holds too is answered both ways, the data model first, and said so.

- *A table*:
  - its declarations (schema, migrations, snapshot, at `path:line`);
  - its keys and indexes;
  - its foreign keys and relations both ways (those referencing it, those it states);
  - the functions reading and writing it: the SQL and the Drizzle queries in code, a key-value table's SDK calls, a key template's commands (the code graph's symbols, their callers);
  - what reaches those functions (the code graph's impact of them, its tests);
  - the mentions of its names no query explains: its variable in code, else its name, with the lines its declarations and its queries already explain left out.
- *A column*: its declarations; the keys, indexes and foreign keys holding it; the queries naming it and how (`where`, `values`, `set`, `order`, `join`, `select`, `conflict`, `returning`, `columns`); what reaches them. A column's name is too common a word to search as text.
- *`graph_search`* ends with the tables and columns named like its fragment (or `*` pattern), each with the variable or key code names it by when it differs, and its first declaration.

## Seeing it

`node tools/graph/graph.mjs render` (or `/grimoire:graph`) refreshes the index, then writes one self-contained page, `.grimoire/graph/graph.html`. Flags:

- `--out` elsewhere;
- `--base <ref>` for the Data tab's change overlay;
- `--delta <file>` for the delta it shows first.

The page holds:

- an overview;
- a system map of modules (`lib/modules.mjs`) that opens onto the file-level map. A module is a folder of production code; a folder holding more than 35% of its repository is split into its subfolders. Modules are linked by the file pairs that use each other through links resolved by syntax, and ranked in the order code flows. The file-level map has one cluster per directory, laid out once and deterministically by `lib/layout.mjs`;
- every file and symbol as a neighbourhood: what uses it on the left, and what it uses on the right;
- hotspots (a size × churn treemap, most called, widest fan-out, most used, co-change), ranked by resolved links.

What it shows, and its anchors:

- Test code and ambiguous and import-guess links are hidden until asked for. The system map never shows them.
- Each lane draws its 14 largest modules.
- Every view has a plain anchor (`#sym-12`, `#file-3`, `#mod-4`, `#arch-0`, `#data-1`, `#doc-7`). `#sym-` and `#file-` numbers are index ids that change when that file is re-parsed. `#mod-`, `#arch-`, `#data-` and `#doc-` numbers follow the order of modules, diagrams, data stores and notes, which shifts as they change. So an anchor holds for the index the page was rendered from.

No network, no CDN: the page's CSP admits only its own script, by hash. It stays local.

Three more tabs:

- **Architecture** draws the diagrams in `docs/architecture/*.architecture.json` (below), and one drafted from the graph on every render. It shows typed components in their boundaries, labelled lines, a passport per component, upstream and downstream reach, route tracing along the drawn lines, and the code links no line draws. Over a saved diagram, two toggles (one overlay at a time) draw the architecture change view (*The architecture change view*, below): **Changes vs `<base>`** and **Delta**.
- **Data** draws the data model the index read (*Data models*, below). See [The Data tab](#the-data-tab).
- **Docs** is every Markdown note of the project, as a vault: tree and search, outline, backlinks, the indexed files a note names (and, on a file's page, the notes naming it).
  - The notes (`lib/docs.mjs`) are each repository's `.md` and `.markdown` files, the graph's skips and excludes applied, plus the project root's own in a hub.
  - They are rendered in the page by `lib/md.mjs`: CommonMark's common subset, GFM tables and task lists, Obsidian callouts, `[[wikilinks]]`, embeds as links, tags, front matter as properties. Raw HTML only as attribute-free allowlisted tags. Linear time on any input, and a note past 200 KB shows as plain text.

**Moving around a drawing** (`lib/stage-view.mjs`). The file map and the Architecture and Data diagrams pan with a drag on their background, and zoom with the wheel.

- A drag never selects the page around them, not even one that starts on a component or table.
- A drag keeps panning when the pointer leaves the drawing or the drawing reaches its edge, until the button is released.
- A click (3 px or less) on a file, component or table still opens it.
- On a touch screen, a finger scrolls the Architecture and Data drawings natively, and pans the file map.

Each drawing is also focusable (Tab, or a click on its background):

| Key | Does |
| --- | --- |
| the arrow keys | pan by 60 px |
| Shift + an arrow | pans by most of the visible size (at an edge, the arrow scrolls the page instead) |
| `+` / `=` and `−` | zoom about the centre |
| `0` | fits |
| Escape | leaves full size |

The keys never act from the search box or the passport, nor with Ctrl, ⌘ or Alt held.

### The Data tab

The **Data** tab draws the data model the index read (*Data models*, below): an ERD per SQL store with tables, `#data-<n>` opening the nth of them in `graph_data`'s order.

**The ERD.**

- Each table lists its columns (type, `PK`, `FK`, a filled diamond for `NOT NULL`, a hollow one for nullable), its unique keys and its declared indexes. The indexes SQLite builds for keys are a count on the store, not rows.
- A line runs from each foreign key's column (many) to the column it references (one).
- The layout is computed once per render, in Node and deterministically (`lib/data/layout.mjs`): a table left of the tables that reference it, linked tables grouped, crossings cut by barycentre sweeps, tables with no foreign key last.
- Search names tables and columns.
- A click focuses a table, lights it and its foreign key neighbours, and opens its passport: every column, key, index and foreign key (both ways), with the `path:line` of each declaration. Each is linked to the file in the Files tab when it is indexed (`.sql` files are), plain text otherwise.
- A conflict is badged on its column or table with both values, its tooltip citing both sources.
- A store of more than 60 tables starts as names only. A focus draws the table with its neighbours; a search draws the matching tables (40 at most), each with its columns, laid out by the same function. *Columns* draws them all.
- Under the store picker, the folders found but not read (dialect or order unknown) are listed with their reason, and so are the extractors that failed. The map never pretends to be complete.

**One diagram system for every store** ([Links no key states](#links-no-key-states-leads-refined-relations-stubs)). The SQL ERD's boxes and lines serve every store kind.

- **A DynamoDB store** opens as a **diagram** of its tables, with a *Diagram* / *Cards* switch per store. Each table is a compact box:
  - its header naming it (no pill: the store says its kind);
  - its partition, sort and TTL attributes marked `PK`, `SK`, `TTL`;
  - then the attributes a line attaches to or named like an id;
  - then *+ N more fields* (*Fields* draws them all, nested ones by dotted path);
  - its GSIs and LSIs as rows with their keys and projection.

  A click opens the table's key card beside it, as the passport.
- **A key space** keeps its prefix tree and gains a *Diagram* mode.
  - A key template is a box: its type as the pill, its placeholders marked `KEY`, its fields, its lifetime or the no-expiry lead.
  - A search index is a box with a thin line to each template its `PREFIX` covers.
  - A click opens the template's or the index's passport (fields, lifetime, readers and writers, sources).

Every diagram, the ERDs included, draws one line vocabulary, named in a shared legend:

| Line | Means |
| --- | --- |
| solid | a foreign key |
| dash-dot-dot | a relation the schema declares and its client enforces (no foreign key in the database: its column gets no `FK` mark) |
| long-dashed | an inferred join |
| dashed | a refined relation |
| dotted | a **lead** (never a foreign key: its column gets no `FK` mark) |
| thin | a coverage |

At its right edge, a diagram draws a **stub** for each entity of another store a link reaches (a lead, a refined relation, a lineage claim):

- A stub names the other store's id and the entity's name.
- Stubs are ordered by the height of the rows that reach them, so lines cross as little as they can.
- Their lines (and the leads') pass behind the boxes, which let them show through. Each leaves a port drawn over its row.
- A click opens that store on that entity, clearing a repository filter that hides it. A key template opens its key space as a diagram, focused.
- Past 12, the first stubs are drawn and the rest folded into one per other store, *+k more*, listed on hover.
- A selected table lights its own stubs.

Also:

- A diagram opens fitted to the width, never above 100%.
- A key-value store's legend says its attribute types, and draws no foreign key entry.
- The names several tables share are listed under *Ambiguous names*, no lead drawn.
- With an overlay on (*Changes vs `<base>`* or *Delta*), a key-value store draws its cards, as below, with a note: the diagram draws no overlay yet.

**Key cards.** As cards (the *Cards* switch, or an overlay), a key-value store is drawn as **key cards**, one per table, not as an ERD: its tables have no foreign key to draw. A card shows:

- the table's name, billing, stream and conflict count;
- its partition (`PK`) and sort (`SK`) keys with their attributes' types (a multi-attribute key as `a S + b S`);
- its `TTL` (on, off or not said);
- each `GSI` and `LSI` with its keys and projection;
- its attributes;
- the declarations that state it, linked to their files, with a template's logical id and name expression beside it;
- its conflicts, each side with its source.

Where each element comes from:

- A Terraform table cites the inputs line that states each element, and the module's line beside it.
- A value no file states is drawn as unknown (its `${expression}`, underlined), and a name with such a part carries a *name template* pill.
- Each row cites the `path:line` of every declaration on hover. A row whose declarations disagree is badged.

A card bound to item types (*Item shapes*, below) draws:

- the **item** as a tree by dotted path: each field as each bound type stores it, a key attribute marked `PK` or `SK`, a list `[ ]`, a map `{ }`, an object `{…}`, an enum `E`;
- each **binding** with its confidence, way, evidence (linked) and rivals, drawn dashed below *convention*;
- a pill and a list when it is one declaration of a logical table, with the conflicts across its declarations.

Above the cards, the item types the code converts are listed per repository with their tables, the unbound ones badged.

With the **access patterns** (*Access patterns*, below; inferred):

- Each index shows the functions that query it (linked to their line; the call's lines and its callers on hover), or a *no access found (lead)* pill whose tooltip says what was searched.
- A *Reads and writes* list marks each function reading (`R`), writing (`W`), both, or of unknown kind (`?`).
- Each list is capped with a count of the rest, and the calls that could reach too many tables are counted.
- A write the bound item does not state joins the card's conflicts.
- A line above the cards counts the calls and the leads.

And:

- Search narrows the cards to the tables whose name, attributes, item fields, bound types, indexes or reading and writing functions match.
- Both overlays mark the cards and their rows as they mark an ERD: added, removed, modified with before → after (and, for a change one declaration made, its file); proposed, planned and built, built differently, not in the plan. Each card lists the delta changes it carries.
- Every name from a file goes into the page as text, never as markup.

**Changes vs `<base>`** is a toggle above the stores, off by default. It draws the branch against its base (*The model against a base*, below):

| Change | Drawn as |
| --- | --- |
| added tables, columns, keys, indexes and foreign keys | green |
| removed ones | struck through in red. A removed table is drawn as a ghost box among its foreign key neighbours (the overlay is laid out with them, so it always has a place) |
| modified ones | amber, with before → after on their row and in the passport |
| possible renames | linked, never decided: two tables by a dashed line, two columns or indexes of one table by a bracket beside their rows |

- A legend says which is which.
- The store picker counts each store's changes, and a store gone from the branch is listed apart.
- The passport lists a table's changes with the base's `path:line` as text (those lines are the base's, not the working tree's).
- The overlay is packed in Node when the page is rendered, against `--base`, else the same default base as `graph_changes`. So the page stays static and network-free.
- With no base to compare against (not a repository under version control, no such branch), the toggle is absent and the tab says why.

**Delta** is the other toggle (one overlay at a time). It draws a design's proposed changes over the model (*Proposals*, below). A picker appears when several deltas sit beside the specs: the newest first, or the one `--delta` names.

| What | Drawn as |
| --- | --- |
| a proposed table | a dashed green ghost box laid out among the others |
| a proposed column, key or index | a dashed green row |
| a proposed foreign key | a dashed line |
| a proposed removal | struck in amber dashes |
| a proposed change | with what it proposes (now → planned) |
| what is planned and built | solid green |
| what is built differently | amber, with planned → built on its row |
| what the branch changed against its base and no change covers | its own colour, *not in the plan* (a removal drawn from the base, struck) |
| a stale acknowledgement | badged beside its row |

- The store lists every change it carries, and a table's passport the ones on it. Each comes with its state, its shape, where it is in the code, its why, its slice and its acknowledgement (who, when; stale once the change was edited).
- A change whose store is not in the model is listed apart.
- A delta that does not validate shows its problems and draws nothing.
- Every string from the file is escaped as the code's own names are.
- The states are computed in Node when the page is rendered. A static page is read-only; under `serve`, each change can be acknowledged (below).

### Editing the notes and acknowledging deltas: `serve`

`node tools/graph/graph.mjs serve [--port n]` serves the same page on `127.0.0.1` (`lib/serve.mjs`), re-rendered on every load, with one difference: its Docs tab can save. It prints one address carrying a random access token.

**Who it answers.**

- Only requests that name it as their host (no DNS rebinding) and carry the token. The token travels in the page's address, then as a header the page sends: a cross-origin page can neither read it nor send it without a CORS preflight, which is never granted.
- It refuses cross-origin writes and non-JSON bodies.

**What it writes**: only `.md` / `.markdown` files inside the project's repositories.

- No `..`, no absolute path, no skipped folder in any letter case, no symlink out, no read-only note.
- Each is written through a temporary file renamed over it.
- A note symlinked to another note is written through to its real file, so the link stays.
- A symlink whose real file is not itself a note (`x.md → .git/config`, a script, an excluded folder) is refused.
- A save must name the hash the note was loaded with. One from a copy that changed on disk since is refused with the disk text (409), and the page offers to load it or overwrite.
- New notes may create their folders, never overwrite.

Listing follows the same rule: a symlink out of a repository is never read into the page, served or not. The page's CSP adds `connect-src 'self'`, only when served.

**Acknowledgements.** Served, the Data and Architecture tabs' delta overlays also write, and only one thing: acknowledgements.

- Each change has an *Acknowledge* control (*Acknowledge again* when stale, *Unacknowledge* once acknowledged). Each store (each diagram) has one for every change of it not acknowledged yet.
- A data change and an architecture change are named the same way, by their id (unique across the delta's lists). A reach entry, which no tab draws, is acknowledged the same way, by its id.
- Both tabs send the hash of the one delta object they share.

They send `PUT /api/delta` `{ repo, path, base, ids, ack }`, under the notes' host, origin, token and JSON-only rules. The server accepts only `docs/specs/<name>.delta.json` inside a project repository (or the hub root):

- no `..`, no absolute path, no other extension or folder;
- no symlink out of it, or to a file that is not a delta;
- no read-only file;
- never a file it would create.

Checks before writing:

- `base` is the hash the delta was loaded with. One that changed on disk since is refused with the disk text (409), and the page offers to reload.
- A delta that does not validate is never written (422).

The server writes each `ack` itself, whatever the request says:

- `by`: the git `user.name` the repository sees, else the system user, on one line and 120 characters at most (a repository's own `.git/config` is not trusted with the file);
- `at`: now;
- `hash`: the change's own (below).

How it writes:

- It edits only those `ack` members in the text (`lib/data/delta.mjs` `setAcks`), so the file keeps its indentation, line ends and final newline, and every other change stays byte for byte.
- The result is parsed and compared with what was meant before it is written.
- A layout that in-place edit cannot handle (a key written twice) is rewritten whole instead, after the same check, as JSON in the file's own indentation unit (2 spaces when it has none).
- Either way, it goes through a temporary file renamed over it.
- The read, the check and the write run under the delta's lock (`lib/data/delta-lock.mjs`). It is the one the loop's ship step takes to append unplanned changes, so neither writes over the other. Held past its wait (30 s), the server answers 503, busy, and the page says so beside the control.

Unacknowledging removes `ack`. `serve --delta <file>` picks the delta shown first.

## Architecture diagrams

A diagram is `docs/architecture/<name>.architecture.json` (`graph.architectureDir` moves the folder). The format is grimoire's own, shaped by what the code graph can check and free to evolve with it (no dependency, no compatibility promise):

- `components`: `id`, `label`, `sublabel`, `type` (frontend · backend · worker · database · messagebus · cloud · security · external · library · cli), `paths` (globs of its code), `imports` (package prefixes reaching it), `sources` (as `repo:path:start-end`), `note`, `tag`, optional `col`/`row`;
- `connections`: `from`, `to`, `label`, `variant` (default · emphasis · security · async · dashed), `via` (for what carries a line the code graph cannot see);
- `boundaries`: `label`, `kind`, `wraps`;
- `cards`;
- `rules`: `from`, `to`, `message`, `allow` (what the architecture forbids).

`/grimoire:architecture` writes and refines them.

```sh
node tools/graph/graph.mjs architecture draft [--out <file>] [--title t] [--force]   # a draft from the graph
node tools/graph/graph.mjs architecture check [<file>…]                              # check against the index
```

**The draft.** `lib/arch.mjs` drafts deterministically:

- one component per module of the system map, typed by folder names and the frameworks it imports;
- external services from imports of known client libraries;
- a line per module link resolved by syntax.

**The check.** It checks:

- the schema;
- every `paths` glob matching indexed production files;
- every source existing with its lines;
- each line between two code components, counted in file pairs linked by syntax (or in files importing a component's `imports`);
- lines the code shows only the other way;
- code links no line draws;
- files in two components;
- the share of production files covered.

**Rules.** A **rule** (`{ from, to, message, allow? }`) says the code of `from` never uses the code of `to`.

- Every use the index shows is an error at the first `path:line` recorded for its file pair, carrying the message. A use is a resolved call, import, extension or reference between their files, or an import of one of `to`'s `imports` packages. Never a guessed link, never from a test.
- So `architecture check` exits 1, and can run in a repo's lint, gate or CI.
- Files matching an `allow` glob are counted as uses left to move off it, never errors.
- A use a rule forbids is reported as the rule's error, not also as an undrawn line.
- A branch's new uses are `forbidden` findings in `graph_changes`.

**The layout.** It lays a diagram out by flow: a column per step, top-level boundaries as bands, rows ordered to cut crossings, free components placed beside their neighbours outside the bands. It does so unless every component gives its `col` and `row`.

### The architecture change view

The same change view as the data model's (*The model against a base*, *Proposals*), for the diagrams. Computed by `lib/arch-change.mjs`, drawn by `lib/arch-view.mjs` from what `lib/arch-pack.mjs` packs in Node.

**A branch's architectural impact**, against the base `graph_changes` compares with (its merge base with `HEAD`). It has two parts:

- *The diagrams*: `*.architecture.json` read at the base through git (`ls-tree` and `cat-file`, nothing checked out, `lib/data/base.mjs`), against the working tree's. It lists diagrams, components (by id), connections (by their two ends; by their label too where several lines join the same two components) and boundaries (by label) added, removed or modified, before → after per attribute.
- *The code*: the check's findings (`arch.mjs` `findings`) on the branch's index and not on the base checkout's. Each saved diagram of the branch is checked against both indexes, so what differs is what the code did:
  - a new link no line draws;
  - a module no component covers;
  - a new external service by import (the check now warns of a known service the code of a component imports and no component reaches through `imports`);
  - a drawn line the code no longer shows.

The base index is the base checkout's (`lib/freshness.mjs` `baseIndex`: the checkout `baseOf` names, its index as it was last built, read-only, never refreshed from here).

- It is compared only where it is the code the branch forked from. Per repository, the head that index recorded must be the merge base the diagrams are read at, with no re-parse pending there.
- A base index behind or ahead of the fork point would report what the base did as the branch's impact (or hide what the branch still has), and implementers act on these findings. So such a repository's code is not compared.
- With no base index, or one not at the fork point, only the diagram files are compared, and the answer says why with a short reason (`diagram files only, the code not compared (base index not at the fork point): the base checkout's index is at <commit>, the branch forked from <commit>: refresh it (graph.mjs index in <that checkout>) …`). The page says the same without the checkout's path, since a rendered page may be shared.
- A project that saves no diagram, and whose delta proposes no architecture change, loads no second index and reads as before (`archScope`: a listing of the diagrams folder now and at the base, nothing more).

**The delta's architecture changes.**

- Targets: `component:<id>`, `connection:<from>-><to>` and `boundary:<label>`. An id holds no `>`, so a connection's ends split at the one `>`. `#<label>` after them names one of several lines joining the same two components.
- `after` is in the diagram's words:
  - a component `{ label, type, sublabel?, paths?, imports?, sources?, note?, tag?, repo? }`;
  - a connection `{ label?, variant?, via?, note? }`;
  - a boundary `{ kind?, wraps }`;
  - a rename: a component's `{ id }`, a boundary's `{ label }`. A connection has no name: remove it and add the new one.
- They are validated like the data changes (`lib/data/delta.mjs`), with the same hash and the same acknowledgement.

Their states are computed against the saved diagrams of the working tree, since the diagram is what a branch builds for its architecture:

| State | Means |
| --- | --- |
| **planned and built** | drawn as planned; a removal gone; a rename with only the new name drawn |
| **pending** | not drawn yet; a change with what it proposes |
| **built differently** | drawn in another shape (planned → built), or the branch touched it another way |
| stale | once edited after its acknowledgement |
| **unplanned** | the branch's impact no change covers: a diagram change (*drawn in the branch*) or a finding of the code (*in the code, not drawn*) |

What a change covers:

- A change covers what names its target.
- A rename covers the old and the new element, and the lines that meet them.
- A boundary that only wraps or unwraps components the delta adds, removes or renames is covered with them.
- A planned component's stated `paths` cover a module no component covered, and its `imports` a new service.

**`graph_changes`** ends with an *Architecture* part when the project saves a diagram (now or at the base) or the delta proposes architecture changes.

- Without `delta`: the diagrams against the base, and the new findings in the code.
- With it: each architecture change's state, the unplanned, a summary.
- `repo` leaves it out (diagrams span repositories).

**The page.**

- **Changes vs `<base>`** draws a saved diagram with its elements added (green), removed (red, put back where they stood) or modified (amber, before → after), the code's new links no line draws dotted, a legend and the list.
- **Delta** draws a design's architecture changes over it, in the Data tab's visual language:
  - a proposed component as a dashed ghost placed by the layout (laid out in Node with the others);
  - a proposed line dashed;
  - a proposed removal struck in amber dashes;
  - planned and built solid green;
  - built differently amber;
  - the impact no change covers in its own colour (*not in the plan*);
  - a stale acknowledgement badged;
  - the delta's counts, and every change with its why, slice and acknowledgement;
  - the changes no saved diagram can hold, listed apart;
  - in a component's passport, the changes that concern it.
- Served, each change can be acknowledged (`PUT /api/delta`, as in the Data tab): the same lock, rules, 409 and 503 said beside the control, and a Reload that reopens the page on the same overlay.

**Unplanned architectural impact never blocks** (spec D4). The implementer keeps it (with the diagram updated in the same branch, as `/grimoire:architecture` does) or reverts it, and reports it in `modelChanges` with its architecture target. `delta-append.mjs` routes an architecture target to the delta's `architecture` list.

## Three pages of their own

Besides `graph.html`, the renderer (`lib/render.mjs`, `VIEWS`) writes three pages that stand on their own. Each is one self-contained `.html` with only its tabs:

| page | written by | tabs | what it draws |
| --- | --- | --- | --- |
| **Discovery** | `graph.mjs render --view discovery` → `<graph dir>/discovery.html` | Schemas and data models · Architecture · User flows | what exists today: no delta, no base, no overlay |
| **Before it runs** | `scripts/change-review.mjs before` → `.grimoire/changes/<id>/before.html` | The change, drawn · Data · Architecture · User flows | first the change as pictures: screens (a place for the designed screens), flow, data, and the architecture when it changes; the user flows rules as the plan would leave them; then, folded, each batch's tasks and changes (now → planned) and the reach the design recorded. The tabs draw the delta over each model (`lib/flows-change.mjs` overlayFlows) |
| **Built and drifted** | `scripts/change-review.mjs recap` → `.grimoire/changes/<id>/recap.html` | Built, and what drifted · Data · Architecture · User flows | the drift first, grouped by kind, each with what it means and what to do; then planned against built, drawn; then, folded, each planned change's state and each reach entry's. The tabs draw the delta's states and the branch's unplanned changes over each model |

- The review tab is `lib/review-view.mjs`. It shows each drawing in a shadow root, so the drawing's styles and the page's never meet.
- Beside each review, `lib/review-svg.mjs` writes its drawings as standalone SVG documents (own styles, light and dark, no script, under 128 KB). grimoire-live's pane draws them, and the page opens on them:
  - `<kind>.flows-<map>.svg`: each changed state and step, one step either side, the rest of the map as a "+N states" mark;
  - `<kind>.tables.svg`: the touched tables laid out as the Data tab lays them out, their foreign key neighbours in gray, the foreign key lines between them;
  - `<kind>.arch.svg`: written only when the delta changes the architecture; the changed components and lines, one hop around them.
- One colour and one shape per mark: green and a solid border for new, amber and a dot for changed, red and a strike-through for removed, gray for what is there and unchanged.
- Each drawing also has a `today` form, with no change mark and nothing the change adds.
- Over 128 KB a drawing drops its neighbours first, then names what it left out.
- The pages read nothing back. An acknowledgement goes through grimoire-live's pane, `change-review.mjs ack`, or the page `graph.mjs serve` serves.

## User flows

A user flows map is `docs/architecture/<name>.flows.json` (the same folder as the diagrams): the product from the user's side.

- **States** are what a user sees.
- **Steps** are what they do, or what happens to them.
- Each state and step is tied to its `screen` (as `graph_routes` lists it), its `feature` (an id of a repository's `docs/features.json`) or its `sources`.
- **Groups** colour the journey's phases.
- **Rules** say what must hold (`never`, `always`, `after`).

The format, grimoire's own, is documented at the top of `lib/flows.mjs`. `/grimoire:user-flows` writes and refines one.

```sh
node tools/graph/graph.mjs flows draft [--repo r] [--out <file>] [--title t] [--force]   # a draft per app from the screens the graph found
node tools/graph/graph.mjs flows check [<file>…]                              # check the maps; exit 1 on an error or a broken rule
node tools/graph/graph.mjs flows touched --base <ref> [--ref <ref>] | --files a,b [--json]   # what a change touches, the paths to walk
```

- **The check**, no model call:
  - the shape: a start, every state reached from one, no dead end, labels in the user's words, about 20 steps at most;
  - the code: a `screen` the index has no screen for is an error, with the nearest names. With screens in the map, four things are warnings:
    - a screen of the apps it draws that no map of the folder draws;
    - a navigation from one drawn screen to another that no step draws (a layout's: from one of the screens under it);
    - a navigation the code guards whose step states no `when`;
    - a navigation no screen reaches (a deep link's rewrite) with no way in drawn: a step from a state outside the screens, or a start.

    The steps the code confirms are counted;
  - every source with its lines, and every feature id;
  - each rule, holding or broken, with the **shortest** path of steps from a start that breaks it, in the user's words.

  A state only a `never` rule names is the forbidden outcome, drawn so the rule can name it: out of reach is the rule holding.
- **The draft** (`lib/flows.mjs` draftFlows): one map per app, `app.flows.json` when one repository has screens, else `<repo>.flows.json` each (`--repo` drafts one). Every screen of the app is a state, the root its start, an end where nothing leaves. One step per navigation the code shows between two screens, and per condition.
  - States are grouped by the folder they sit in (`admin`, `(menu)`, `auth`), looking through a group or a parameter folder holding most of them. Sections of one screen join *Main*.
  - Screens of one path (`/[id]` in two groups) are named by their file in `screen`, and labelled from their nearest group (*Member profile › id*).
  - A navigation moves the user from each screen that reaches it: its own file's, those rendering the component or calling the hook or helper holding it (up to 8 callers or importers away, never through a test or a story), and, for a layout's, the screens under it (one step from the shallowest, its note saying how many it applies to).
  - A navigation no screen reaches in the app's own code (a deep link's rewrite, a notification's handler) and the not-found screen are steps from an *Outside the app* state, a start. A URL another repository names (a backend's email, an API client) is no step.
  - Tests' navigations (`expect(router.push).toHaveBeenCalledWith(…)`) are left out.
  - A step keeps the code's condition in `when`, as code: the check warns until it is said in the user's words.
  - Its label is the trigger: `you tap "Pay"` for a press, else `you go to …`; `by: app` when the app moves the user.
  - Every label is a guess.
- **What a change touches**: the states and steps whose sources, screen file or feature paths the diff names, each with the path from a start that reaches it; and each rule (to try to break, or its broken path to replay). This is what the runtime verifier and `explore` walk.
- **The page**: the **User flows** tab draws each map (a column per step from the starts, a step back an arc, labels kept clear of the boxes and of each other), its check, a state's passport (screen, feature, code, steps in and out) and, for a chosen rule, the path that breaks it.
- **Changes** (`lib/flows-change.mjs`): `graph_changes` ends with a *User flows* part when a map changed against the base, or the delta has a `flows` list.
  - Targets: `[<map>/]state:<id>`, `[<map>/]step:<from>-><to>[#<label>]`, `[<map>/]rule:<id>`.
  - Each change is planned and built, pending or built differently against the maps of the working tree, plus the maps' changes no change planned.
  - The maps at the base are read through git, like the diagrams.

## Data models

The index also reads the project's data model (`lib/data/`) from what declares it in the repositories. It never reads it from a database, and never by running the project's code. For a database nothing declares, it deduces the model from the SQL the code sends, labelled inferred.

Each extractor names a format, not a project (`lib/data/registry.mjs`). Its facts are stored per file or per folder (`data_inputs`, `data_facts` in `graph.db`). `lib/data/reconcile.mjs` merges them when asked.

### SQL migration folders

`extractors/sql-migrations.mjs` finds them by content: any folder with a `.sql` file that creates or alters a table or an index, whatever it is called (`drizzle/`, `prisma/migrations/`, `db/sql/`, `storage/schema-changes/`…). A folder holds one migration per file or per versioned subfolder (`<version>_<name>/migration.sql` or `up.sql`).

Once a folder is found, every file of it holding a schema statement (`CREATE`, `ALTER`, `DROP`: a file with only a `DROP` or a view included) is part of it. Left out:

- down migrations (`down.sql`, `*.down.sql`, a `-- migrate:down` or `-- +goose Down` section);
- files with no schema statement (seeds, queries);
- test-support folders.

A file marking its up section (`-- migrate:up`, `-- +goose Up`) is read from there, its lines kept.

**Order**, per tool:

| Tool | How the order is read |
| --- | --- |
| Drizzle | `meta/_journal.json` when there is one. Only what it lists is ever applied. |
| Flyway | `V<version>__<name>.sql` by version, compared number by number (`V1.1` and `V1_1` before `V2`, `V9` before `V10`). Trailing zeros are no part of a version, so `V1`, `V1_0` and `V1_0_0` share one. Then its repeatable `R__<name>.sql` files, by name. Its undo `U<version>__` files never (noted). |
| Else | The numeric or timestamp prefix of the file or subfolder names, compared as numbers: golang-migrate's and sqlx's `<version>_x.up.sql`, goose's and dbmate's `<version>_x.sql`, Supabase's `<14-digit timestamp>_x.sql`, Prisma's and Diesel's `<timestamp>_name/` subfolders. |

Names without one prefix scheme (a `V1__` file beside `create_users.sql`), or two sharing a version, leave the order unknown. The folder is listed as such, never replayed in file-name order by assumption.

**Schema dumps** are `structure.sql`, `schema.sql`, or any `.sql` file whose header says a database's dump tool wrote it (`-- PostgreSQL database dump`, `-- MySQL dump`, `-- MariaDB dump`: level 3 in `data_inputs`). The exception is a file whose name is versioned like a migration: a baseline migration that is a dump stays a migration.

- A dump is the store as the database has it: a declaration of kind **artifact**.
- It is a declaration of the migration folder beside it: in its own folder, or the one folder of migrations right under it (`db/schema.sql` states `db/migrations`). Else it is a declaration of its own folder.
- Its dialect comes from its header, else the folder's config, else its own markers. Its header states the dialect of the migrations beside it too, when nothing else does.
- A migration tool's own table in a dump is kept and noted as the tool's. It is never a presence conflict, and not counted among the store's tables. That table is the tool's record of what it applied, known by its exact name: `schema_migrations`, `ar_internal_metadata`, `goose_db_version`, `flyway_schema_history`, `_prisma_migrations`, `__diesel_schema_migrations`, `_sqlx_migrations`, Supabase's `supabase_migrations.schema_migrations`, Drizzle's `drizzle.__drizzle_migrations`.
- Beside a replay of the same store, the dump is listed first, and its form of an element is the one shown. But the replay stays a declaration of its own (spec D2). Where the two disagree (a migration the dump does not show yet, the dump not regenerated), the element keeps a conflict with both sides.
- A dump's elements are cited at the line that creates them (a dump adds its keys and defaults in `ALTER`s at its end).

**Dialect.** It comes from `graph.data.migrations` in `grimoire.config.json`, a `drizzle.config.*` whose `out` is the folder, Drizzle's journal, Prisma's `migration_lock.toml` or `schema.prisma` datasource, Supabase (Postgres), or a dump's header. Else it is sniffed from the SQL's own markers (`readers/sql-dialect.mjs`):

| Dialect | Markers |
| --- | --- |
| SQLite | `AUTOINCREMENT`, `WITHOUT ROWID`, `PRAGMA`, `STRICT` |
| Postgres | `SERIAL`, `::`, `$$`, `JSONB`, `TIMESTAMPTZ`… |
| MySQL | `ENGINE=`, `AUTO_INCREMENT`, `UNSIGNED`, a `DELIMITER` line, backticks. The string a `DELIMITER` sets, `END$$` included, is no Postgres `$$`. |
| ClickHouse | `ENGINE = MergeTree` (its family, `Distributed`, `Kafka`) and `LowCardinality(`, as is a folder named `clickhouse` |

ClickHouse has no reader. Its folder and its dump are listed as ClickHouse's and not read, never read as MySQL's for their `ENGINE` clause.

No marker, or markers of two dialects, is *unknown*: listed, never replayed as SQLite by assumption.

#### SQLite: replayed in memory

*SQLite* folders are replayed into an in-memory `node:sqlite` database, statement by statement. The statements are split by `readers/sql-split.mjs`: Drizzle's `--> statement-breakpoint`, and `;` outside quotes and comments. The database is read back with `PRAGMA table_xinfo`, `index_list`, `index_info`, `foreign_key_list`: exactly what a fresh database gets.

- Each table, column, key, index and foreign key cites the migration line that created or last altered it.
- A statement SQLite rejects stops the replay there. The facts so far are kept, labelled *replayed to `file:line`*, with the error.
- An index's expression column is kept as its text, as its `CREATE INDEX` writes it (PRAGMA names none).

The replay stays off the disk:

- `ATTACH`, `DETACH` and `VACUUM` are never run.
- SQLite itself keeps the replay off the disk: no database may be attached (which also stops `VACUUM INTO`), and an authorizer denies `ATTACH`, `DETACH` and the process-wide `temp_store_directory` and `data_store_directory` PRAGMAs. Both apply wherever Node provides them, confirmed by a probe on each replay.
- On a Node with neither, a statement naming one of those keywords stops the replay.

#### Postgres and MySQL: read, never run

*Postgres and MySQL* folders and dumps are read statement by statement, never run and never against a database (`readers/ddl.mjs`, spec D9).

**The splitter** is one linear pass, with each dialect's own rules:

- `'…'` with `''` (backslashes in `E'…'` and in every MySQL string);
- `"…"` names, MySQL backticks;
- `$$` and `$tag$` quoting;
- `--`, `#` (MySQL) and nested `/* */` comments;
- MySQL's `/*!NNNNN … */` read as code (as MySQL runs it);
- `DELIMITER`, Drizzle's `--> statement-breakpoint`;
- a psql meta-command line (`\restrict …`) as a statement of its own;
- goose's `StatementBegin … StatementEnd` as one statement;
- a routine's `BEGIN … END` body kept whole (Postgres' `BEGIN ATOMIC`; MySQL's triggers, procedures, functions and events without a `DELIMITER`);
- a body that never closes, split again at each `;` so it swallows nothing.

The splitter is exported with the tokenizer (`splitSql`, `lexSql`) as the seam other SQL readers use.

**The interpreter** replays, in order:

- `CREATE TABLE`: `IF NOT EXISTS`, schema-qualified names, types as written, `NOT NULL`, `DEFAULT`, inline and table-level `PRIMARY KEY`, `UNIQUE`, `FOREIGN KEY … REFERENCES` with its actions, `CHECK` counted but not modelled, `GENERATED … AS (…) STORED`, `GENERATED … AS IDENTITY`, serials. `LIKE`, `INHERITS`, `PARTITION OF`, `OF` and `AS` are noted and not followed, the table then stated in part.
- `ALTER TABLE` with one action or several: `ADD` / `DROP` / `RENAME COLUMN`, `ALTER COLUMN … TYPE … USING`, `SET` / `DROP NOT NULL`, `SET` / `DROP DEFAULT`, `ADD` / `DROP IDENTITY`, `ADD` / `DROP` / `RENAME CONSTRAINT`, `RENAME TO`, `SET SCHEMA`. MySQL's `MODIFY`, `CHANGE`, `FIRST`, `AFTER`, `ADD INDEX` / `KEY` / `UNIQUE KEY`, `DROP INDEX` / `PRIMARY KEY` / `FOREIGN KEY`.
- `DROP TABLE` (the foreign keys to it gone).
- `CREATE [UNIQUE] INDEX`: `CONCURRENTLY`, `IF NOT EXISTS`, `USING`, `WHERE` partial, an expression kept as its text, an unnamed one named as Postgres names it.
- `DROP INDEX`, `ALTER INDEX … RENAME`.
- `CREATE TYPE … AS ENUM`, `ALTER TYPE … ADD VALUE [BEFORE | AFTER]`, `… RENAME VALUE`.
- `CREATE SCHEMA`, views by name.
- Sequences `OWNED BY` a column. A dump's integer column whose default is its own sequence's `nextval` is the serial it was written as.
- MySQL's `RENAME TABLE`, inline `INDEX` / `KEY` / `UNIQUE KEY` / `FULLTEXT` (an unnamed functional one named `functional_index`, `functional_index_2`… as the engine names it), `ENUM(…)`, `AUTO_INCREMENT`, `UNSIGNED`.
- The index MySQL makes for a foreign key no index or primary key leads with:
  - It is named by the foreign key's index name, else its constraint's, else its first column.
  - It is dropped once a later index serves the key, and kept as an ordinary index when the key goes.
  - It is marked as the engine's, and so is a dump's `KEY` on exactly the key's columns named that way. Such an index is counted apart, `(+N implicit, for keys)`, compared where two declarations state it, never a presence conflict, and never a part a design has to state.
- A `COLLATE` or character set, qualified or not (`pg_catalog."C"`), and Postgres' `search_path`.

Names: Postgres folds an unquoted name to lower case (a quoted one kept; a table outside `public` is `schema.table`). MySQL's names stay as written.

Every other statement is **skipped and counted, per file, by kind** (a note on the declaration): `DO` blocks, functions, triggers, policies, row level security, grants, `COMMENT ON`, `INSERT`, `SET`, extensions…

- A statement that does not read is noted at its line, never with its text. The replay is then not complete: it is compared for what it states, not for what it lacks.
- The replay is also not complete when a statement names a table no earlier one creates.

Bounded:

- 8 MB a file;
- 100 000 statements;
- 200 000 tokens and 5 000 elements a statement;
- a nesting of 256;
- 4 096 columns and 4 096 indexes (keys, foreign keys) a table;
- a work budget and 10 seconds a replay, past which it stops with a note (the facts so far kept).

A megabyte of `(`, a million commas, an unterminated `$tag$` or comment stay linear. So does a replay of tens of thousands of statements: a name is found in a map, and the foreign keys pointing at a table are kept by its name, so a drop or a rename touches only what it changes.

#### How the engines' names compare

These rules (`model.mjs normType`, `normDefault`, `normExpr`) are shared by reconcile, the branch diff and a delta's states. What is shown stays as written.

In a Postgres or MySQL store, the names the engine holds for one type compare as one:

- `int4` and `integer`, `character varying(80)` and `varchar(80)`, `timestamptz` and `timestamp with time zone`, `numeric(5)` and `numeric(5,0)`, `integer[][]` and `integer[]`;
- MySQL's `int(11)` and `int`, `boolean` and `tinyint(1)`, `decimal` and `decimal(10,0)`;
- a type by its own name, whatever its schema.

A default and an index's expression column compare through a normal form of their tokens (linear, capped). It covers:

- the casts the engine adds, dropped (`'member'::public.role`, `lower(("Email")::text)`);
- a `public.` prefix on a function;
- parentheses that group nothing (around one operand, a whole argument, the whole expression; never those that group operators);
- `interval '1 day'` as `'1 day'::interval`;
- a string by its value (`E'a\nb'`, `B'0101'`);
- a number by its value (`1e3` and `'1000'`; `'-5'` and `(-5)`);
- an unquoted Postgres name folded (`"title"` is `title`, `"Email"` is not `email`);
- MySQL's backticks and case, its `true` as `1`.

Unique keys and unique indexes:

- In MySQL a unique constraint and a unique index are one object. Every unique index is compared, and shown, as the unique key it is.
- In any SQL store, a named unique constraint and a unique index of that name and those columns are one object too: the index the engine builds for the constraint (a migration's `CONSTRAINT x UNIQUE (…)` and a schema's `@@unique` named `x`). Each declaration is read as stating both, the key and the index cited on both sides, with no presence conflict (`reconcile.mjs uniqueTwins`).

#### Checked against the engines

A dev-time oracle, never at test time:

- `postgres:16` and `mysql:8` run in Docker. The synthetic migrations of `tests/fixtures/ddl` and of the unit tests are applied, and their catalogs compared with the replay.
- The engines' own dumps are kept as fixtures, `dbm/db/schema.sql` and `fly/src/main/resources/db/dump.sql`. The tests read them beside the migrations, and they agree.

*Known differences*, as declared rather than as the engine has them:

- a `UNIQUE` identical to the primary key in the same `CREATE TABLE` (Postgres drops it; the tool's snapshot keeps it, and so does the reader);
- MySQL's `SERIAL` (the engine makes it `bigint unsigned`, not null and unique);
- a JSON default's spacing as the engine re-renders it (`'{"a": 1}'::jsonb`);
- a table `INHERITS` or `LIKE` copies columns from;
- two foreign keys on the same columns and target are one element of the model.

### Drizzle snapshots

`extractors/drizzle-snapshot.mjs` reads:

- the newest `meta/NNNN_snapshot.json` of a folder (`tables{}`);
- drizzle-kit v1's `<version>_<name>/snapshot.json` (`ddl[]`, the leaves of its `prevIds` DAG).

Each element is cited at its JSON line.

### Migrations written as code

These are read as a `.sql` folder is: kind migration, in migration order. SQLite is replayed, Postgres and MySQL are read statement by statement, and each element is cited at the line of the file that states it.

#### Raw SQL in TypeScript and JavaScript migrations

`extractors/code-migrations.mjs` reads a file shaped as a migration (a `MigrationInterface`, an exported `up`: `exports.up`, `export async function up`, `module.exports = { up }`) whose `up` sends DDL through `.query(…)` or `.raw(…)` (TypeORM's generated `queryRunner.query(\`CREATE TABLE …\`)`, Knex's `knex.raw` and `knex.schema.raw`). Such a file is found by content (bit 1024).

- Only `up`, never `down`.
- The SQL a string, a template literal, a concatenation or a `const` of the file holds is laid out at the lines it is written on (every other line blank). So a column cites `1700000000000-CreateUser.ts:9`.
- SQL with a part code fills in (`${…}`, a variable) is noted at its line, and the replay is then not complete.
- A schema builder's call (`knex.schema.createTable`, `queryRunner.createTable(new Table(…))`) is counted, never guessed.
- **Order**: the files' numeric or timestamp prefixes, as a `.sql` folder's.
- **Dialect**: `graph.data.migrations`, a `knexfile.*` whose every `client` names one engine, a TypeORM data source (`new DataSource({ type })`, `ormconfig.*`), else sniffed from the SQL.

#### Alembic revisions

`extractors/alembic.mjs` reads a file defining `upgrade()` that calls `op.…(` and assigns `revision` (bit 524288).

Each operation of `upgrade()` (and of a `with op.batch_alter_table(t) as batch_op:` block) is written as the DDL Alembic emits for it, at the operation's own lines (each column at its `sa.Column` line), and replayed. The operations read:

- `create_table` (columns, a column's `ForeignKey`, `PrimaryKeyConstraint`, `UniqueConstraint`, `ForeignKeyConstraint`), `drop_table`, `rename_table`;
- `add_column`, `drop_column`, `alter_column` (`nullable`, `new_column_name`, `type_`);
- `create_index` / `drop_index` (`op.f(…)` a name);
- `create_unique_constraint`, `create_foreign_key`, `create_primary_key`, `drop_constraint`;
- a literal `op.execute(…)`.

Any other operation (`bulk_insert`) is counted.

- A type is written as SQLAlchemy's compiler writes it for the dialect (`sa.String(length=80)` → `VARCHAR(80)`, `sa.DateTime(timezone=True)` → `TIMESTAMP WITH TIME ZONE` on Postgres).
- A `server_default` is kept when it is a number or a function of no argument (`sa.text("now()")`), else only that there is one.

**Order**: the revision graph (`revision`, `down_revision`, a tuple for a merge), from its root to its one head. Two heads, a revision no file declares, or a `down_revision` that is no literal leave it unknown.

**Dialect**: `graph.data.migrations` (its `path` the versions folder), else the scheme of `alembic.ini`'s `sqlalchemy.url` (nothing else of the URL is kept), else a URL the environment's `env.py` writes as a literal. Else it is sniffed from the revisions: the one engine whose dialect module they import or name (`from sqlalchemy.dialects import postgresql`, `sa.dialects.postgresql.UUID`).

### Code-declared SQL models

**Code-declared SQL models** are of kind `code`: what the code says the store is, which its tool turns into migrations. They are the only declaration a push-only project has.

Each is a declaration of the store its migrations go to. So where the schema and the newest snapshot or the migration replay disagree, the element keeps a conflict. Both sides are cited, and the conflict is named for what it is: *the code model and the migrations or snapshot disagree: a schema edited and no migration generated, or a migration edited by hand* (spec D2; never resolved by precedence).

- What a code model states, it states in the store's terms (the SQL type, the default the migration writes), so the declarations compare.
- What it cannot state so (a custom type, a default that is an expression) is kept as written and marked *not compared* (`unstated`).
- A table the reader cannot read whole (a column built by code it does not follow) is stated *in part*: what it lacks is no conflict.

#### Drizzle TypeScript schemas

`extractors/drizzle-ts.mjs` reads them through the pinned TypeScript grammar, nothing evaluated.

**Found by content**: a source file importing from `drizzle-orm/sqlite-core`, `pg-core` or `mysql-core` and calling a table builder (bit 4 of its level). A file that only re-exports relative modules (a barrel, bit 8) is read for its re-exports.

**Per unit**: a `drizzle.config.*` and the files under it (its `schema`, a file, a folder, a glob or a list, read as text, and what the files it names re-export). Else a folder of schema files no config is above.

**Store identity**: the config's `out` (default `drizzle`, beside the config), the folder the snapshots and the replay read. A schema file under a config that does not name it, or under none, is a store of its own folder.

**Tables read**:

- `sqliteTable` / `pgTable` / `mysqlTable`, `pgSchema(…).table` (`schema.table` outside `public`), a `pgTableCreator` with a literal prefix and suffix;
- views by name;
- `pgEnum` (the store's enums).

**A column's parts read**:

- its name: the builder's argument, else the property key with the config's `casing`;
- its type, as the snapshot writes it: `text`, `integer`, `varchar(255)`, `timestamp (3) with time zone`, `time(2)`, `numeric(10, 2)`, an enum's name, `enum('a','d''e')`, `int unsigned`, `decimal(10,2) unsigned`, `datetime(3)`, a `customType`'s `dataType()`, `[]` per `.array()`;
- `notNull()`;
- `primaryKey()` (not null; a Postgres serial and an identity column too, a MySQL serial only as the primary key);
- `unique()` (an index `<table>_<column>_unique` in SQLite, a unique key elsewhere, as drizzle-kit keeps them);
- `references(() => t.col, { onDelete, onUpdate })` (resolved across the unit's files);
- `default(…)` with no literal's text, as the other ORM readers keep none:
  - a number as the snapshot writes it, `1.0`, `1e3` and `1_000` as `1` and `1000`;
  - a boolean;
  - `sql\`now()\`` or another function of no argument, `CURRENT_TIMESTAMP`, as written;
  - a value of the column's enum, quoted;
  - any other string `'…'` and any other `sql\`…\`` or expression `(expression)`: only that there is one, not compared;
- `defaultNow()`, `defaultRandom()`, `generatedAlwaysAs`;
- `$defaultFn`, `$default`, `$onUpdate`: these are **computed defaults**, the client's, recorded as such (`$defaultFn(…)`: never their code) and never evaluated.

**The third argument**, an array or an object:

- `index('n').on(t.a, t.b)` (an unnamed one named `<table>_<columns>_index`), `uniqueIndex`, `.where(…)` partial;
- an expression column as drizzle-kit writes it (`sql\`lower(${t.email})\`` → `lower("email")`, backticks in MySQL; another expression `(expression)`);
- `primaryKey({ columns })` (and the older positional form);
- `unique().on(…)`: a unique key, but in SQLite the unique index drizzle-kit creates. When unnamed, it is named `<table>_<names>_unique`, with the names the builders know the columns by, before casing, as a column's `unique()` is;
- `foreignKey({ columns, foreignColumns }).onDelete(…)`;
- checks and policies are not modelled; `.enableRLS()` is ignored.

Columns spread from a shared object (`...timestamps`) and built by a helper (`id: id()`, a const arrow returning a column) are read through them.

**Relations.** `relations()` (and drizzle-orm 1.0's `defineRelations()`) is the query API's, app-level, never a foreign key.

- A `one(t, { fields, references })` (1.0: `r.one.t({ from, to })`) on columns no foreign key of the schema states is kept as a **relation the schema declares and its client enforces**, no action stated, at its line. That is `enforced: 'client'`, the Prisma representation below: no foreign key in the database, so no migration is expected to state it, and no conflict where none does.
- One a `references()` or `foreignKey()` already states is that foreign key.
- Each relation, `one()` or `many()`, is kept by its name (the declaration's `queryRelations`), so a relational query's `with` names the table it joins.
- A file declaring only relations, its tables imported, is read with the schema under its config.

Each table keeps its variable (`var`) and each column its property key (`key`): what the queries in code name them by (*Drizzle queries in code*, below).

A file that does not parse cleanly keeps what parsed, noted at its line. Its schema is then not compared for what it lacks.

#### Prisma schemas

`extractors/prisma.mjs` and `readers/prisma.mjs` read them: a small hand reader, no grammar.

**Found by content**: a `.prisma` file holding a `model`, `view` or `enum` block (bit 16), and a `datasource` block making its folder a root (bit 32). A folder of them (Prisma's multi-file schema) is one model, each file belonging to the nearest root at or above it.

**Store identity**: `<root>/migrations`, beside the datasource file, where `prisma migrate` writes (or the `migrations.path` a `prisma.config.*` at or above the root states).

**Read**:

- the datasource `provider`: the dialect. Nothing else of a datasource is kept, as its url may hold a secret.
- `relationMode = "prisma"`: no foreign keys in the database, noted. Each relation is kept as the schema declares it, **enforced by the client** (below).
- `@@schema`;
- models (`@@map` the table);
- fields of a scalar or an enum type as columns: `@map` the column; the type `prisma migrate` writes for the provider (`String` → `TEXT` on SQLite, `@db.*` native types as written); `?` nullable; lists `[]`;
- `@id` / `@@id`;
- `@unique` / `@@unique` and `@@index` as the indexes the migrations create (`<table>_<columns>_key` / `_idx`, or `map:`);
- `@default` in the migration's terms: a string or an enum value quoted, `now()` → `CURRENT_TIMESTAMP`, `dbgenerated("…")` its text; `autoincrement()` no default, `SERIAL` on Postgres;
- `uuid()`, `cuid()`, `nanoid()`, `ulid()` and `@updatedAt` as computed defaults;
- `@relation(fields, references, onDelete, onUpdate)` as a foreign key, with Prisma's defaults: Restrict on delete for a required relation, SetNull for an optional one, Cascade on update;
- an implicit many-to-many relation as its join table `_AToB` or `_<name>`. The two sides of a relation are paired by its name, both unnamed alike: both lists and neither naming its fields. A list whose other side names its fields is a one-to-many's back side, no table. The join table is stated in part: its keys vary with the version.
- `view` blocks as views (by name);
- `enum` blocks (`@map`, `@@map`) as the store's enums;
- `//`, `///` (and `/* */`) comments skipped; composite `type` blocks noted.

**A relation enforced by the client.** Under `relationMode = "prisma"` and on MongoDB, each relation (and a join table's, but on MongoDB, which has none) is recorded at its field's line as a **relation enforced by the client**. That is `enforced: 'client'`: declared by the schema, no foreign key in the database, its actions those the client emulates.

Reconcile keeps it among the entity's relations, merged by the same identity as a foreign key, as `kind: client`:

- never expected of the migrations (no conflict where they state no foreign key for it);
- counted apart (`3 tables · 0 foreign keys · 3 relations enforced by the client · …`);
- named a relation, never a foreign key, in `graph_data`, a conflict line and `graph_changes`. It is added or removed as a relation of its kind; a foreign key that becomes one is modified, `enforced: database → client`.

Where the migrations still create the foreign key on the same columns, the two are one element, a foreign key. Their disagreement on who enforces it (`enforced`) is the conflict: the schema edited and no migration generated.

It replaces a lead on its columns, as a foreign key does. The Data tab draws it with a line of its own (dash-dot-dot) and a legend entry, its column with no `FK` mark, in a passport section of its own.

**Bounded** like the other readers:

- one linear pass into tokens and one into blocks;
- a text past 2 MB refused;
- a nesting past 32 levels refused at its block;
- 4 000 blocks and 1 000 fields per block kept.

A block that does not parse is skipped and noted with its line alone (never its text). The others are read, and the schema is then not compared for what it lacks.

A Prisma 8 `contract.prisma` in the same language is read by content like any `.prisma` file. Nothing else of that version is specific.

#### Code models: shown, and checked against their tools

**Shown.** `graph_data` lists the schema among the store's declarations, a column's computed default and enum, and the store's enums at their lines. The Data tab draws the same, and says under a table's conflicts when the code model disagrees with its migrations.

At a base ref, the TypeScript schema files are parsed aside like the item shapes' (`readers/code-aside.mjs`, once per extractor reading a file), so `graph_changes` sees a column added to a schema.

**Checked against the tools themselves**: a dev-time oracle, never at test time. The migration tool and drizzle-kit 0.31 run on synthetic schemas, their generated migrations and snapshots kept in `tests/fixtures/sqlcode/golden`. Each schema, read against what its own tool generated from it (its snapshot, and its migrations: SQLite replayed, Postgres and MySQL read statement by statement), agrees with it, an expression index's text included.

*Known gaps*:

- drizzle-kit 1.0 beta's snapshots (`ddl[]`) write some types without blanks (`numeric(10,2)`, `timestamp(3)`: compared alike, `model.mjs normType`). But they differ on arrays and on `.unique()` kept as snapshot entries of their own, neither of which this reader follows yet (a primary key's nullability no longer differs: below).
- a schema-language `DateTime` default given as text is written by its migration tool in another form (`'2020-01-01 00:00:00 +00:00'`).

### ORM models and schemas

`extractors/rails.mjs`, `django.mjs`, `sqlalchemy.mjs`, `typeorm.mjs`, `jpa.mjs` and `mongoose.mjs` read them through the pinned Ruby, Python, TypeScript and Java grammars, nothing evaluated. Each is found by content: bits 256 to 1048576 of a source file's level, `registry.mjs`.

Rules every ORM reader follows:

- **Types.** An ORM's types are its own (`string(80)`, `String(120)`, `varchar(200)`, `BigDecimal(10,2)`), not the engine's. So they are kept as written and not compared (`unstated`). But where the ORM's DDL is documented (Django's backends' column types), they are the engine's.
- **Derived names.** Every name an ORM derives by convention is derived by its own documented rule (`readers/inflect.mjs`: Active Record's inflections; Django's, TypeORM's, Spring's and SQLAlchemy's naming), never guessed past it. A table a derived name does not match is noted.
- **No literal value is kept.** A string default is `'…'` (only that there is one). A `comment`, `help_text`, `verbose_name`, `choices`, an enum's values in a model, a partial index's condition, a connection URL but its scheme are never read.
- **Each class is cited.** Each class an ORM maps to a table is cited beside it (`class User`, its `path:line`): `graph_data` lists it under the table, and the entity's sources name it.

#### A relation declared by the ORM

*A relation declared by the ORM* is an association the database holds no foreign key for, such as:

- an Active Record association no `add_foreign_key` states;
- a Mongoose `ref`;
- Django's `db_constraint=False`;
- TypeORM's `createForeignKeyConstraints: false`;
- JPA's `@ForeignKey(ConstraintMode.NO_CONSTRAINT)`.

It is a relation marked `enforced: 'client'`, the same marker as a schema-language file under `relationMode = "prisma"`. It is:

- merged as `kind: client`;
- counted apart from the foreign keys (`4 relations enforced by the client`);
- never a presence conflict against migrations or a schema dump that lack its foreign key;
- cited at the line of each association that declares it (both sides of a `belongs_to` and its `has_many`).

#### Rails

`rails.mjs` reads `db/schema.rb`, what `db:schema:dump` writes. It is a declaration of kind **artifact** of the store `db` (a second database's `db/<name>_schema.rb`, `db/<name>_schema`). From it:

- `create_table`, with its primary key: `id`, bigint unless `id:` says another type; `primary_key:` a name or a composite; `id: false` none;
- its `t.<type>` columns (`null:`, `default:`, `limit:`, `precision:`, `scale:`, `array:`), `t.virtual`;
- `t.references` (its column, index and `foreign_key:`), `t.timestamps`;
- `t.index` and `add_index` (named, or as Rails names one), `t.unique_constraint`;
- `add_foreign_key` (`column:`, `primary_key:`, `on_delete:`);
- `create_enum` and `t.enum`'s `enum_type`.

`enable_extension` and the rest are counted.

**Dialect**: the `adapter` every entry of `config/database.yml` states as a literal (`postgresql`, `mysql2`, `trilogy`, `sqlite3`). Else what only one engine's schema says (`enable_extension`, `create_enum`, a Postgres-only type; a table's `charset`, `unsigned`). Else unknown.

**The models** (`app/models/**/*.rb`, kind code, the same store): each class whose table the schema creates, by Rails' rule:

- `self.table_name` when a literal;
- a single-table-inheritance subclass: its base's;
- else the class's last name underscored and pluralized, after a module's literal `table_name_prefix`;
- an abstract class: none.

Each model's associations are relations declared by the ORM where the schema states no foreign key on those columns:

- `belongs_to` (`foreign_key:`, `class_name:` looked up in the model's namespace, `primary_key:`);
- `has_many` / `has_one`, the key on the other table: `foreign_key:`; else, with `inverse_of:`, the inverse `belongs_to`'s key, as Active Record infers it since 7.1; else `<model>_id`. A `Gemfile.lock` locking an older Rails keeps `<model>_id`. An inverse that is polymorphic makes the association polymorphic. `dependent:` is the action the client takes.
- `has_and_belongs_to_many` (its join table's two columns).

`through:` and polymorphic associations are no relation. One whose table, class or column the schema lacks is noted at its line.

#### Django

`django.mjs` reads the models, not the migrations:

- The models state the model as it is now, file by file.
- The migrations state a history ordered by a dependency graph across apps, through operations some of which run code (`RunPython`, `RunSQL`, `SeparateDatabaseAndState`, squashed `replaces`). Reading them right needs that whole interpreter, and one step it cannot follow loses every later one.

**Store**: one per project (the folder of `manage.py`, else the folder holding the model files), cited at a model file. A file in a dot-folder (`.github/`, a linter's rules) or one declaring a migration class is no model file.

**Dialect**: from the settings' `DATABASES` `ENGINE`, every one a literal backend naming one engine.

**Per model** (bases reaching `models.Model` through the project's classes; Django's own abstract models, `AbstractUser`, leave it in part):

- its table: `Meta.db_table`, else `<app label>_<model>`. The label is `Meta.app_label`, an `apps.py`'s `label`, else the app's folder.
- the implicit `id`: the app's `default_auto_field`, else `DEFAULT_AUTO_FIELD`, else `AutoField`.
- each field's column (`db_column`, `<name>_id` for a relation) and type as Django's backend creates it; `null=True` nullable;
- `primary_key`, `unique`, `db_index` and each foreign key's index named as Django names them (`<table>_<column>_<md5 digest>`);
- `default` the client's (computed), `db_default` the database's;
- `ForeignKey` and `OneToOneField` foreign keys to the target's key. The target is `'self'`, `'Model'`, `'app.Model'`, a class resolved through the file's imports to the module it comes from and to a model only (a class of another kind sharing the name is none), or `settings.AUTH_USER_MODEL`. The database's action is `no action` (`on_delete` is emulated by Django).
- `ManyToManyField`'s join table `<table>_<field>`;
- abstract inheritance (fields and Meta), multi-table inheritance (`<parent>_ptr_id`), proxies;
- `Meta.unique_together`, `constraints` (`UniqueConstraint`, a `condition` partial; a check or an exclusion counted), `indexes` (`models.Index` and `django.contrib.postgres`'s `GinIndex`, `BTreeIndex`, `GistIndex`, `HashIndex`, `BrinIndex`, `SpGistIndex`, `BloomIndex`, an unnamed one named as Django names it with its suffix), `index_together`;
- a Meta list spliced from another model's (`[*Base.Meta.indexes, …]`, `Base.Meta.indexes + […]`, `indexes.extend(…)`, `+=`), as that model's Meta reads it;
- a Meta subclassing its parent's takes each list it does not set from it (a list it sets replaces the parent's).

A field whose class (or a class it inherits) sets `concrete = False` adds no column (a composite of the fields beside it), counted.

#### SQLAlchemy and SQLModel

`sqlalchemy.mjs` reads:

- a class with `__tablename__` whose bases reach a declarative base (`DeclarativeBase`, `declarative_base()`, Flask-SQLAlchemy's `db.Model`, which names a table from its class when none is);
- a SQLModel `table=True` class;
- `Table("name", metadata, …)`.

Mixins and abstract bases give their columns.

**A column** is `Column(…)`, `mapped_column(…)`, a `Mapped[T]` annotation, or SQLModel's `x: T = Field(…)`. Read from it:

- nullable as SQLAlchemy decides it: `nullable=` when stated; a primary key not; `Optional[T]` / `T | None` nullable and `Mapped[T]` not, for `mapped_column` and SQLModel; `Column` nullable;
- `primary_key`, `unique`;
- `index=True` (`ix_<table>_<column>`, SQLAlchemy's default convention). With `unique=True`, one unique index of that name, no unique key beside it.
- `ForeignKey("t.c", ondelete=)` or of a class's attribute;
- `server_default` the database's, `default` the client's;
- `__table_args__`' schema, unique constraints, indexes and foreign key constraints.

**The store**: the one Alembic environment's `versions` folder when its `env.py` autogenerates from a metadata (`target_metadata`). The models and the revisions are then two declarations of one store, each table stated whole: a column a model adds and no revision does is a conflict, the schema edited and no migration generated. Else the models' folder.

**Dialect**: a literal engine URL's scheme (`alembic.ini`, `create_engine("…")`).

#### TypeORM entities

`typeorm.mjs` reads:

- `@Entity` classes: the table its name or the class's in snake_case, a base class's columns first;
- `@Column` / `@PrimaryGeneratedColumn` / `@PrimaryColumn` / the date and version columns (not null unless `nullable`);
- `@ManyToOne` and an owning `@OneToOne`: `@JoinColumn`, else `<property><Key>` (`authorId`), typed as the key it references, with its foreign key and actions;
- `@ManyToMany` with `@JoinTable` (its junction `<table>_<property>_<target>`);
- `@Index`, `@Unique`. `@Index()` on a relation indexes its join column: `session_userId`'s hash, not the property's.

`@PrimaryGeneratedColumn('uuid')` defaults to `uuid_generate_v4()` on Postgres (`gen_random_uuid()` under `uuidExtension: 'pgcrypto'` and on CockroachDB). On another engine it is a value the client computes. It is not compared when the data source does not state its engine.

What TypeORM creates is named as its naming strategy names it (`IDX_` / `UQ_` / `PK_` and a hash of the table and columns), so the entities compare with the migrations TypeORM generated.

**The store**: the folder the data source's `migrations` glob names (a literal, or one built from its own folder: `__dirname + '/migrations/**/*{.ts,.js}'`, `` `${__dirname}/…` ``, `path.join(__dirname, …)`). It sits beside `code-migrations.mjs`'s replay of it, the entities the whole store, each entity whole. Else the entities' folder.

#### JPA

`jpa.mjs` reads `@Entity` classes per module (the folder holding `src/main/java`).

- **The store**: Flyway's migrations where Flyway looks (`src/main/resources/db/migration`, or a literal `spring.flyway.locations`), else the module.
- **Names**, as the module's naming strategy writes them: with Spring Boot (its build file names it), every name in snake_case, unless the configuration sets `PhysicalNamingStrategyStandardImpl`.

Read:

- `@Table` (name, schema, unique constraints, named indexes);
- `@MappedSuperclass` and `@Embeddable` fields inline;
- every field but static, transient and `@Transient` ones, as a column;
- not null when `nullable = false`, `@NotNull`, `@Id` or a primitive type; nullable when `nullable = true`; else not said (JPA states nothing: no conflict with the migration's column);
- `@ManyToOne` and an owning `@OneToOne` (`@JoinColumn`, else `<field>_<key>`; `@OnDelete`);
- a unidirectional `@OneToMany` with a `@JoinColumn`;
- `@ManyToMany` with `@JoinTable`.

The entities are not the whole store (Hibernate validates against a database with more): only what both state is compared.

#### ORM files at a base ref

*At a base ref* each of these files is parsed aside (`readers/code-aside.mjs`, the Ruby and Java grammars among its own), so `graph_changes` sees a column added to a schema, a model or an entity, at its line.

#### Mongoose

`mongoose.mjs` reads a document store (dialect `mongodb`, the model files' folder):

- each model built from a schema (`new Schema({…})`, or the constructor called without `new`, `mongoose.Schema({…})`, `Schema({…})`; `model('User', userSchema)`);
- its collection: the model's third argument, the schema's `collection`, else Mongoose's own plural of its name (`users`);
- each path: nested by dotted name, a sub-document's paths under its field, `[]` for an array's;
- `required`, a number or boolean `default`, `_id`, `timestamps`;
- `ref`: a relation declared by the ORM;
- `unique`, `index` and `schema.index({…})` indexes (`email_1`, `name_1_karma_-1`).

### Key-value tables, declared

These are DynamoDB tables. The repository's tables are one store, `<repo>:dynamodb`, wherever each is declared. Two formats, JSON or YAML (`.json`, `.yaml`, `.yml`, `.template`), each found by **content**, never by a folder or file name (`readers/dynamodb.mjs` `tableLevel`, kept per file in `data_inputs`).

**CreateTable inputs** (`extractors/dynamodb-table.mjs`): a file holding a `KeySchema` and `AttributeDefinitions`, as `aws dynamodb create-table --cli-input-json` (or `--cli-input-yaml`) takes them and local-dev table files are written. A table is:

- the document itself;
- each item of a list of them;
- or the one a `Table` or `TableDescription` member holds.

One table per document of a YAML file. A key schema with no `TableName` is noted, not read.

**Templates** (`extractors/cloudformation.mjs`): a file naming a table resource type (`AWS::DynamoDB::Table`, `AWS::DynamoDB::GlobalTable`, `AWS::Serverless::SimpleTable`). Read: CloudFormation and SAM `Resources`, the Serverless Framework's `resources.Resources` (or a list of them).

- Every other resource, parameter and output is left alone: only what lands in a table's model is kept.
- A SimpleTable's `PrimaryKey` (by default `id`, a string, as SAM documents) is its partition key.

#### What a table holds

`readers/dynamodb.mjs` reads each part at its line:

| Part | How it is read |
| --- | --- |
| Its attributes | `AttributeDefinitions`, typed `S`, `N`, `B`; not null when they key the table |
| Its partition and sort keys | the `HASH` and `RANGE` attributes, up to four each: a multi-attribute key |
| Its TTL, as a key of role `ttl` | `TimeToLiveSpecification`: the attribute, on, off or not said |
| Each GSI and LSI | its keys and projection (`ALL`, `KEYS_ONLY`, `INCLUDE` with its attributes) |
| Its stream | `StreamSpecification`'s view type; none when absent or not enabled |
| Its billing | `BillingMode`, else `PROVISIONED` when `ProvisionedThroughput` is stated, else a SimpleTable's `PAY_PER_REQUEST` |

**References are kept, never evaluated.**

- An intrinsic function in YAML's short form (`!Ref`, `!Sub`, `!GetAtt`, `!Join`, `!If`…, any tag) or JSON's long form (`{ "Ref": … }`, `{ "Fn::Sub": … }`) stands as its short-form text.
- A string holding `${…}` (a `Sub` template, a Serverless variable) stands as written. The declaration's notes say where.
- A table is named by its `TableName` when that is a literal. Else by its logical id, its name expression kept beside it (`HoldsTable (AWS::DynamoDB::Table), TableName !Sub ${AWS::StackName}-holds`).
- A part stated by a reference (`GlobalSecondaryIndexes: !If […]`) is not read, and the table is then not stated whole.

#### YAML

*YAML* is read through the pinned tree-sitter grammar (`readers/yaml.mjs`, no YAML library): the core schema's scalars, quoted and block scalars, flow and block collections, anchors, aliases and `<<` merges, several documents per file, each member at its line.

**Flow collections.** A flow collection's lines may sit at any indentation, as YAML allows (a `Policies: [` list closing with a `]` at its key's column, as SAM templates write it). The grammar wants each right of the key holding it, or of a `- ` item's dash, and refuses the text otherwise. So once a text fails, each line starting inside a flow collection at or left of that column is indented one past it, and the text parsed again.

- Only the blanks before a line's first character change, so every value and every line stays as written.
- A line starting inside a quoted scalar is left as it is, and so is a text with a bracket or a quote never closed.

**Aliases and merges.** An alias is the anchored value itself. What aliases and merges stand for is counted against a cap (a million values across the documents of a text, a node's children counted before they are listed). So a document that expands without bound is refused, not walked.

**A text that does not parse** fails its job with the line it breaks at (`graph_status` says so). The grammar wraps what it could read in one ERROR node from the first line. So the line is that of the first token after it, or of the last line of a bracket or quote never closed, not line 1.

The model at a base ref parses its YAML in a child process with the indexer's flags (`readers/yaml-aside.mjs`), never in the MCP server's.

#### Bounded, whatever a file holds

- A YAML text past 512 KB is refused before it is parsed (CloudFormation takes a template body of 51 200 bytes inline, 1 MB from S3; at 512 KB the worst cases measured read in under a second and under 400 MB), and reading stops past 10 s.
- At a base ref each text is parsed in a process of its own, killed past 5 s plus 10 s per MB, all of them within 30 s, so a slow text fails alone.
- A JSON text nested deeper than 200 levels is refused before it is parsed.
- A JSON text that does not parse says only at which line (`not valid JSON at line 4`): the engine's own message quotes the text around the error.
- Every scan is linear (no regular expression that backtracks on a long run).
- A leading byte order mark is dropped.
- A table's notes stop at 50, a file's at 200.
- Each refusal is the job's error, stored with the file's hash: the file is not read again until it changes.

#### Terraform and Terragrunt

`extractors/terraform.mjs`: a folder whose `.tf` files declare an `aws_dynamodb_table` resource is a module, found by content. Each **instance** of it is a declaration:

1. every `terragrunt.hcl` (Terragrunt's own name for a configuration it runs) whose `terraform { source }`, its own or an include's, resolves to that folder (a local path: `../../modules/dynamodb`, `${get_repo_root()}/modules//dynamodb`);
2. else each other `*.tfvars` beside the module (a var-file per environment);
3. else the module alone.

One table per `for_each` key (a map, or a set of strings) or `count` index.

Read:

- `name`, `hash_key`, `range_key`, the `attribute` blocks;
- `global_secondary_index` (`hash_key` / `range_key`, or the newer `key_schema` blocks of a multi-attribute key; `projection_type`, `non_key_attributes`);
- `local_secondary_index` (on the table's partition key);
- `ttl` (`attribute_name`; `enabled`, off unless said);
- `stream_enabled` and `stream_view_type`;
- `billing_mode` (`PROVISIONED` unless said, as the provider documents);
- `dynamic` blocks, expanded.

Each element cites the line that states it outside the resource's code (the Terragrunt inputs entry for that table, its GSI's object, the tfvars line, a variable's default), else the resource's own line. The module's line is a second source.

`point_in_time_recovery`, tags and everything else are never evaluated. `aws_dynamodb_global_table` (the 2017 version, which declares no key) and Terraform's JSON syntax (`.tf.json`) are not read.

**The reader** (`readers/hcl.mjs`, by hand: no grammar) reads blocks, attributes, literals, strings with their escapes, heredocs (`<<EOF`, and `<<-EOF` with its common indentation dropped), templates with `${…}` and `%{ if }` / `%{ for }` directives kept as expressions, lists, objects, `for` expressions, conditionals, operators, function calls; comments (`#`, `//`, `/* */`).

- One pass, linear.
- A text past 1 MB, a nesting past 64 levels (blocks, brackets and interpolations counted alike) or a read past 10 s is refused with the line where it stopped.
- A file that does not parse is noted on the declarations, never the job's failure: the others are read.

**The evaluator** (`readers/hcl-eval.mjs`) evaluates:

- `var.*`: a variable's default, then the Terragrunt inputs, then the module's `terraform.tfvars`, `terraform.tfvars.json` and `*.auto.tfvars(.json)`, then the var-file, as Terraform orders them. Each value is conformed to the variable's `type`: `optional(T, default)` attributes filled, undeclared ones dropped, a `set` made a set.
- `local.*`, `each.key` / `each.value`, `count.index`, a `dynamic` block's iterator;
- `for` expressions (list and object forms, `if`, `...`), conditionals, the operators, string templates;
- `lookup`, `try`, `can`, `merge`, `coalesce`, `compact`, `flatten`, `toset`, `tolist`, `tomap`, `concat`, `contains`, `length`, `keys`, `values`, `distinct`, `element`, `zipmap`, `lower`, `upper`, `format`, `join`, `split`, `replace`, `jsondecode`, `dirname`, `basename`.

Terragrunt:

- `include` blocks, found by `find_in_parent_folders()` among the repository's own files. Their `inputs` are merged as Terragrunt merges them (`pkg/config/include.go`): bottom-up, the configuration's own over every include's, and a later include's over an earlier one's. Each step goes as that include's `merge_strategy` says:

  | `merge_strategy` | Effect |
  | --- | --- |
  | `shallow` (the default) | replaces whole top-level inputs |
  | `deep` | merges maps key by key and appends lists (the include's items, then the configuration's) |
  | `no_merge` | takes nothing |

  `include.<name>.locals` and `.inputs` are read when `expose`d. An include inside an included file is not followed, as Terragrunt does not.
- `read_terragrunt_config()`, `locals`, `inputs`;
- the path functions (`get_terragrunt_dir`, `get_parent_terragrunt_dir`, `get_repo_root`, `path_relative_to_include`…), on paths rooted at the repository.

Nothing reads the disk, the environment or the network, and nothing runs.

Bounded: a budget of a million steps, a depth of 128, a string of 1 MB, 10 s per module. Past one, the tables read before it are kept and the declaration says where it stopped.

**Unknown, never guessed**: `dependency.*.outputs`, `get_env()`, `run_cmd()` and every function it does not run, data sources, another resource's or module's attributes, `terraform.workspace`, `path.*`, a file no input holds (an include `find_in_parent_folders()` does not find: a git-ignored `env.hcl`, say). An unknown:

- propagates through what uses it;
- is kept in the model as its expression (`${dependency.search.outputs.sort_attr}`);
- is noted with why;
- leaves its table not stated whole.

A string template keeps its known parts around it. A **name** with an unknown part is named by its **name template**: each unknown part `{label}` after the last name of what reached it (`"${var.env}-${var.project}-${each.key}"` → `{env}-{project}-orders`). It is kept on the entity as `nameTemplate`, for binding to the names code builds (*Item shapes*, below). Two instances whose names are unknown alike share a template, and so one entity.

A module out of reach (a `git::`, registry or other remote source whose address names a key-value table module) is listed as found, not read, its address without credentials or query. A configuration whose source is unknown, or that does not parse, is noted on each module's declarations.

**Secrets**: only what lands in a table's model is kept (names, keys, attribute names and types, index names, the TTL attribute, stream, billing).

- Every other value (a tfvars credential, a password in an included file's locals) is evaluated in memory only if a table needs it, and dropped with the evaluation. It never reaches `graph.db` or the page.
- A note names what the source writes, never a value it evaluates to. A key, a file or an environment variable given as a literal is shown as written (`get_env("STAGE")`, `find_in_parent_folders("env.hcl")`); one computed by an expression, as that expression (`no attribute [var.k]`).
- A file that does not parse is reported by its line alone, whatever its format (JSON, HCL, a migration SQLite rejects: a literal it quotes is dropped), since a note or an error is stored and shown.
- A data input that is a symbolic link to a file out of the repository is never followed. It is listed as found, not read (`data-inputs` in `graph_data` and `graph_status`).

#### Two declarations of one table

*Two declarations of one table* (a local-dev file and a template stating the same `TableName`) are both kept, each labelled with its kind and format (and a template's logical id). Their differences are **conflicts**:

- a GSI or an attribute one states and the other does not (each file describes every table it states whole);
- a different projection;
- a stream on one side;
- TTL on and off.

A Terraform table and a CreateTable file or a template are grouped the same way, by the exact evaluated name (`prod-shop-orders` in both).

#### One logical table, declared in several places

`lib/data/binding.mjs` `logicalTables` groups declarations across every store and repository:

- the same name template in two stores (`{env}-{project}-orders`);
- an exact name a template matches on its literal parts (`local-shop-orders`: `readers/names.mjs`, each unknown part a wildcard).

Within one repository's store, one exact name is already one table. **Across repositories a bare name is no evidence**: two repositories that each declare their own `sessions` table keep two tables (no conflict between them, neither's item fields on the other). Each notes the other, told apart by where they are declared (`api:dynamodb/sessions`). A later refine file may claim them one.

Nothing else groups:

- `Orders` and `{env}-{project}-orders` stay apart (no letter case folded, no plural, no edit distance);
- an exact name two templates match joins neither, and says so.

The declarations of a group are compared as one table's are. What they disagree on across members is the group's **conflict** (local-dev against prod: a GSI the CreateTable file declares and the Terraform table lacks), shown on each member and counted once per store.

#### The environment the infra sets to a table

- a Terraform resource's `environment { variables = { ORDERS_TABLE = aws_dynamodb_table.this["orders"].name } }` (by the table's address, or a value evaluating to its name or template);
- a template's function `Environment.Variables` with `!Ref` to a table resource or its literal name (`AWS::Lambda::Function`, `AWS::Serverless::Function`, SAM's `Globals.Function`, the Serverless Framework's `provider.environment` and `functions.*.environment`).

It is kept on the declaration (`env`), for the binding. No other variable is kept, by name or by value.

### Item shapes, bound to key-value tables

`lib/data/binding.mjs` binds them; research §5, "the model is a four-part join": the key schema from infra, the item shape from code, the binding, the access patterns.

Two code extractors read, through the pinned grammars, each `.rs` and `.ts` / `.mts` / `.cts` / `.tsx` file whose content shows a serde derive, a type, a conversion, an environment read or a string constant (`.d.ts` never).

- A file is re-parsed only when it changes.
- At a base ref, files are parsed in child processes (`readers/code-aside.mjs`), in batches. A batch that fails is read again file by file, so a file that kills the reader fails alone.

A file's facts (`readers/code.mjs`) are its types, its constants and, when one of them converts an item, its functions.

#### Constants: only table names are kept

**Only a constant a table can be named by is kept** (`tableConsts`). This is an allow-list, never a deny-list of secret-sounding names, since a settings file names its secrets any way it likes: `DB_PWD`, `CREDS`, `HMAC_SEED`, `LICENSE`.

A constant is kept when both hold:

1. **Its name says so, or its value does:**
   - a word of its name is `TABLE`, `TBL`, `COLLECTION`, `INDEX`, `IDX`, `GSI`, `LSI`, `STREAM`, `QUEUE`, `BUCKET`, `ENTITY`, `MODEL`, `KEYSPACE`, `DYNAMO` or `DDB`;
   - or, under a name that sounds like no secret, its name ends in `NAME`, holds `PREFIX` or `SUFFIX`, or starts with `BY` (`BY_OWNER`, `ByStatus`);
   - or its value holds a template hole (`${…}`, `{}`, `%s`) or spells its name (`ORDERS = 'orders-v2'`).
2. **And its value is table-shaped and no credential's:**
   - no known token prefix: `sk_live_`, `ghp_`, `xox…`, `AKIA`, `AIza`, `eyJ`…;
   - not 20 characters or more mixing upper case, lower case and numerals;
   - not 32 hex characters or more.

More rules:

- In a container (a dict, an object, a struct literal), only a value under a table-like key is kept, never a key.
- An environment variable a constant reads is a name: kept whatever the constant is called.
- A function's names drop a credential's value alike.

Tested: a settings file's `STRIPE_SK`, `DB_PWD`, `GITHUB_PAT`, a `DATABASES` dict's `PWD`… reach no byte of the index. And the binding still reaches its tables through `ORDERS_TABLE` and `ORDERS = 'orders2'`.

#### Rust types

*Rust* (`extractors/serde.mjs`, typeshare's rules read again): the structs and enums that derive `Serialize` or `Deserialize`, as stored.

- `rename` (or its `serialize` half);
- `rename_all` with every case style serde knows (a field's from snake_case, a variant's from PascalCase), `rename_all_fields`;
- `r#type` as `type`;
- `flatten`: the type's fields inline, under its own rules;
- `default`: bare, on the container, or the function it names;
- `skip` and `skip_serializing`: never stored, left out;
- `skip_deserializing`: kept;
- `skip_serializing_if`: may be absent;
- `tag`: beside a struct variant's fields, or a newtype variant's struct's. A newtype of anything else, which serde rejects, is noted.
- `tag` + `content`: each variant's value at the content key. A struct's fields go under it; a string or a number is the value itself.
- `untagged`: the struct and newtype variants' fields together;
- external tagging: one member per variant, its value under it;
- a struct's `tag`: its own name stored.

Types:

- `Option` nullable;
- `Vec` and the sets a list, the maps a map;
- `Box`, `Rc`, `Arc`, `Cow` what they hold;
- a newtype or a `transparent` struct, what it wraps.

#### TypeScript types

*TypeScript* (`extractors/ts-types.mjs`): interfaces and type aliases.

- `?` and `| null` nullable;
- a union of string literals, an enum;
- arrays and `Array` / `Set`, a list;
- `Record` / `Map` / an index signature, a map;
- object type literals, nested;
- `extends` and `&`, inlined.

#### Item types

*Item types* are the types code converts to or from an item, and the types implementing a conversion.

They are resolved by name among the types of the same language: the converting file's own, else its repository's one, else the project's one.

- Two of one name and none in the file: not resolved, and said.
- A Rust field typed by a type serde does not shape stays its name, never a TypeScript type of that name.

**A conversion** is a call named like one (`to_item`, `from_item`, `from_items`, `to_dynamo_item`, `from_dynamo_item`, `…_item_parser`; `toItem`, `fromItem`…). Its type comes from:

- the turbofish (`from_item::<_, Order>`);
- the path (`Order::from_item`, `Self::…`);
- the receiver or argument whose type the function states (a parameter, a typed let, a struct literal, `self`);
- the let or the `as` it is given;
- else the function's return type.

`marshall(x)`, `unmarshall(item) as T`, an `Item: x` member and `….Item as T` are conversions too.

Only these are modelled, never every struct of a repository. Their shape is their fields nested by dotted path (a struct's fields under `field.`, a list's elements' under `field[].`, a map's values' under `field{}.`, six levels at most).

**Bounded** whatever the code holds:

- a type already being followed, a struct, a newtype or an alias that holds itself directly or not, is a leaf;
- a type's expansion at a depth is computed once and reused;
- an item keeps 400 fields and one model 200 000 at most, the shape cut there and noted;
- pairing goes per type and table, never per conversion and name.

A failure while binding never takes a data tool down. The stores are answered as declared, and `graph_data` and the page say the item shapes were not bound, and why.

#### Binding

*Binding* an item type to a logical table goes each way with its evidence (`path:line`):

- a **mapper** declaring it (no extractor gives one yet: the hook is a code file's `mappers`): *declared*;
- an **environment variable** the code reads (`std::env::var("X")`, `env!`, `process.env.X`, directly or through a constant of the file or of another) that the infra sets to the table. In the function that converts the type: *convention*. Only in its file: *name-match*.
- a **name** the code builds (a literal, a `format!` string, a template literal, a concatenation; each part it fills in a wildcard) that the table's name or template matches on its literal parts, the table's last word spelt by the code, in one function or one file: *name-match*. `format!("{}-shop-orders", stage)` and `"test-shop-orders"` match `{env}-{project}-orders`; `{}-{}` never does.

Test code and repositories:

- A conversion in test code ranks below every conversion of the code it tests (a test building an item for another table's fixture is a rival, not a tie).
- A table only test code names (a literal in a test, a variable a test reads) ranks no higher than a name, and its binding says *named only in test code*.
- A literal equal to an exact table name is evidence in its own repository only (a name with an unknown part, or a template, may bind across repositories).

The outcome:

- A type with several tables at its best rank is *ambiguous* with each.
- Every other table it pairs with is listed as a **rival**.
- Below *convention*, a binding is drawn dashed.
- A type no table pairs with is **unbound**.

A binding crosses repositories: the infra's tables bind the types of the code that builds their names.

Not read yet: Python's `os.environ`, an environment variable a container definition, a `.env` file or a Terraform module other than the tables' sets, a name built through a function of another file.

#### Item fields on the tables

*On the tables*: a binding's item type (not an ambiguous one's) adds its fields to every member of the logical table, as **item fields**.

- There is one per stored path, its `item` saying what each bound type stores there (as written, nullable, default), at its code line (source kind `code`).
- An attribute the infra types too keeps its declarations and gains the item.

The diff and the delta address an item field like an attribute: `<repo>:dynamodb/<table>.<field path>` (`infra:dynamodb/{env}-{project}-orders.lines[].qty`), compared on `item`.

#### Item shapes shown

*`graph_data`* lists the logical tables (with their conflicts across members) and the item types per repository (each table, confidence and way; the ambiguous with all; the unbound). A table shows its item tree (keys marked), its bound types with their evidence and rivals, and the logical table it is one declaration of.

**`graph_changes`** reports an item field added, removed or changed.

### Access patterns, inferred from key-value SDK calls

`extractors/dynamo-access.mjs` and `lib/data/access.mjs` read them. This is the research's fourth part: "which index each query uses, which attributes each update writes".

It is the least trusted kind, `inferred` (spec D2): it never changes a declared fact.

A source file is read only when its content shows a call shape (bit 2 of its level in `data_inputs`), and again only when it changes.

#### Calls, by language

**Rust**: an aws-sdk builder chain from the client (`query()`, `put_item()`, `update_item()`…) or a builder type (`Update::builder()`, `Put::builder()`…). Read from it: its `.table_name(…)`, `.index_name(…)`, `.key_condition_expression(…)`, `.update_expression(…)`, `.projection_expression(…)`, `.expression_attribute_names(k, v)`, `.item(k, v)` and their `set_…` forms (`Some(…)`, `.to_string()`, `HashMap::from([…])` unwrapped).

- A chain of the project's own builder naming an index, a key condition or an update (`eb.set_index_name(…)`) is a call too.
- An accessor with no argument, a chain on another operation (`describe_table()`), and a call inside a macro's arguments (`try_join!(…)`, `vec![…]`: a token tree the grammar does not parse) are not.

**TypeScript and JavaScript**: an object literal with `TableName`, `IndexName` or `KeyConditionExpression`. One with an `UpdateExpression` holding a text counts beside the item's `Key` or given to an SDK call: alone it is an ESTree visitor's key. Its operation comes from:

- the SDK v3 command it is given to (`new QueryCommand({…})`, lib-dynamodb's `UpdateCommand`…);
- the DocumentClient method (`doc.query({…})`, SDK v2);
- a transaction leg (`{ Update: {…} }`);
- the input type it is declared as (`QueryCommandInput`);
- else, for a variable, the first call taking it after its declaration within the block that declares it (one pass over the file, then a search per variable);
- else its keys.

A handler assigned to `exports.h` is named so.

**Python** (boto3): `query`, `scan`, `get_item`, `put_item`, `update_item`, `delete_item`, batch and transaction calls with keyword arguments, on a client (`TableName=`) or a Table (`dynamodb.Table(…)`, in place or through the name or `self.` attribute it was assigned to); `Key("a").eq(…)` conditions. A `query` with no key-value argument (an ORM's) is not one.

**Go**: an `aws-sdk-go` or `-v2` input literal (`&dynamodb.QueryInput{…}`, `types.Update{…}`), its fields through `aws.String(…)` and `&x`, `fmt.Sprintf` names with each verb a part filled in.

**Never a call**: what declares a table or an index rather than reaching one.

- a CreateTable or UpdateTable input (`KeySchema`, `AttributeDefinitions`, `Projection`, `GlobalSecondaryIndexes`, `GlobalSecondaryIndexUpdates`… beside it or above it);
- a GSI's or an LSI's declaration (`{ IndexName, KeySchema, Projection }`, `GlobalSecondaryIndex::builder()`, `CreateGlobalSecondaryIndexAction::builder()`, a `create_table()` or `update_table()` chain, `types.GlobalSecondaryIndex{…}`, a `CreateTableInput`);
- the table's administration (`createTable`, `describeTable`, `UpdateTimeToLive`…).

Such a GSI no call queries stays a lead.

**Test code**: the code graph's test paths (`tests/`, `__tests__/`, a `.test.`, `-test` or `_test` file…: `lib/langs.mjs` `TEST_PATH`), and each language's own marks (`#[cfg(test)]`, `#[test]`, `test_*` functions, `Test*` funcs).

#### What each call says

- its operation (query, scan, get, put, update, delete, batch, transaction, condition check);
- what names its table (as the binding reads names: a literal, a template, an environment read, a constant);
- its index;
- its key condition's attributes;
- what an update writes: SET, REMOVE, ADD and DELETE paths, `#names` resolved through a literal ExpressionAttributeNames, a list index as `[]`. A `#name` the map lacks leaves its path open, not compared.
- a literal put item's attributes;
- its projection.

**Constants.** A value from a constant of the same file is followed (`.index_name(BY_OWNER)`, `IndexName: Indexes.ByOwner`, an enum's member, a Python class constant through `self.`, `cls.` or the class, a Go package constant).

One of another file is resolved through the binding's constant resolution (its file's, else its repository's one, else the project's one, in its language). It must be a name of the file (an import, a top-level name) or one in SCREAMING_CASE, a member only of a module imported whole (`import * as C`, `require(…)`, Python's `import consts`).

Anything else (a function's result, a parameter, a match arm, another object's member: `process.env.X`, `cfg.X`, `settings.X`) is kept as unknown, never guessed and never a constant of the same name elsewhere.

A file holding no call but string constants (an exported `const`, a module-level SCREAMING_CASE name, a Go `const`) is read for them alone, so another file's call can name them. Rust's are read for the item binding already.

#### Which table a call reaches

*Its table* is first found through the binding's name matching (never fuzzy):

1. the call's own table argument;
2. else its function's names;
3. else its file's.

Production code wins over test code.

- A call naming an index keeps, among those, the tables declaring an index of that exact name. When none do (only the call's own table argument outweighs the index it names), the tables declaring the index stand in.
- Several at once: *ambiguous*, each listed (the first three named, the rest counted).
- A call that could reach **more than 5 tables** says too little to attach. It is counted on each (*spread*), never listed, and an index it names is not called unqueried on them (that would be a false lead).
- A call no table is found for is counted.

#### Each index and its queries

*Each index* lists the functions that query it, through the code graph's symbols: the innermost function, method or constructor holding the call, its `path:line` and its callers. Or it shows a **lead**, never a verdict:

- `no access found (lead): no IndexName or index_name naming it in the indexed repositories; it may be reached through a constant built elsewhere, another repository, or a script`;
- or that calls name it only on another table, or only in test code.

#### A write the item does not state

An attribute a call reaching one table writes (an update's path, a literal put item's attribute) is an **inferred conflict** when neither of these states it:

- the item types bound to that table (not an ambiguous binding);
- its declarations (attributes, keys, index keys, TTL).

The conflict sits beside the declarations' own, `written` against `absent from the item`, both sides cited. It never becomes a field.

- Into a map, a list's elements, a type the shape does not expand or an attribute only the declarations type, a path is not compared.
- A table with no item type bound is not compared, and says so.

#### Access patterns: bounded and shown

**Bounded**:

- one file gives at most 400 calls (the walk stops there, said);
- a table lists at most 25 functions per index, 25 reading or writing it and 25 inferred conflicts, each list with a count of the rest;
- a function's written attributes and call lines are capped too;
- the page ships each way a call reached its table once, and refers to it.

**Shown.** *`graph_data`* says it in one line: calls, files, tables reached, calls counted for reaching too many, leads. With a table, it lists:

- each index with its queries or lead;
- the functions that read and write it, each with its operations and what it writes (a call of unknown operation counted apart, never as a write);
- the inferred conflicts.

**Key cards** draw the same: under each index the functions querying it or the lead pill, a *Reads and writes* list, the inferred conflicts. Search finds a table by a function's name.

**`graph_changes` does not compare access patterns** (left for a later slice: the base would parse its source files a second time aside). A base's files are not read for them.

### SQL schemas inferred from the queries in code

`extractors/sql-queries.mjs`, `readers/sql-query.mjs` and `lib/data/queries.mjs` read them. Some databases have no migrations, dump or schema in the repositories: one that lives only in production, reached by raw SQL. For those, the statements the code sends say most of its model.

This is the least trusted kind, `inferred` (spec D2): never connecting to a database, never running the code, never overriding a declaration.

#### Found by content

*Found by content* (bit 64 of a source file's level): a query call beside SQL text, or a SQL client import. The clients are the architecture's known Postgres, MySQL and SQLite clients, the generic ones such as Go's `database/sql`, sqlx, knex, SQLAlchemy, and a few more (`extractors/sql-queries.mjs` `CLIENTS`, each with the dialect it speaks).

The calls are read through the pinned grammars, per language:

- *TypeScript and JavaScript*:
  - calls named `query`, `execute`, `exec`, `prepare`, `raw`, `unsafe`, `$queryRaw`, `$executeRaw` (and their `Unsafe` forms);
  - the React Native SQLite clients' own: expo-sqlite's `execAsync`, `runAsync`, `getAllAsync`, `getFirstAsync`, `getEachAsync`, `prepareAsync` and their `Sync` forms, the database `openDatabaseSync` opens; op-sqlite's `executeAsync`, `executeSync`. `expo-sqlite`, `@op-engineering/op-sqlite` and `op-sqlite` are SQLite clients, `drizzle-orm/expo-sqlite` and `drizzle-orm/op-sqlite` too.
  - a tagged template of one of those names or `sql` (`sql\`…\``, `prisma.$queryRaw\`…\``);
  - a config object's `text` (`pool.query({ text })`).
- *Go*: `Query`, `QueryRow`, `Exec`, `Prepare` and their `Context` forms, sqlx's `Get`, `Select`, `Queryx`, `NamedExec`…, the SQL wherever it is among the arguments (after a context).
- *Python*: `execute`, `executemany`, `executescript`, asyncpg's `fetch`, `fetchrow`, `fetchval`, pandas' `read_sql`, SQLAlchemy's `text(…)`.
- *Rust*: sqlx's `query!`, `query_as!` (after its type), `query_scalar!`, the functions `query`, `query_as` (a turbofish too), `sql_query`, rusqlite's and postgres' `execute`, `query`, `query_row`, `prepare`….

**The SQL text** is:

- a string or template literal;
- a same-file constant holding one. Only what nothing can change: TypeScript's `const`, Go's `const`, Rust's `const` and immutable `static`, Python's module-level ALL_CAPS name assigned once. Never a `let`, a `var`, a lowercase Python name, nor one a parameter or a local of a function around the call shadows.
- a concatenation, Go's `fmt.Sprintf`, Python's `%`, `.format` and f-strings, Rust's `format!`.

A text is read only when its first word is a statement's (a query builder's fragment, `sql\`${col} = 1\``, is none). And prose is none (`Select a user from the list`): a capitalised verb is SQL only when the statement keeps that case style to its end and has the clause its verb needs.

- The content filter, run on every source file, is linear (no two repetitions matching the same blanks).
- A file is read in one walk down its tree (a call's function, class and test status come down with the walk, never by walking up from the call), within 10 s (past it, said).

#### Inert

*Inert*: whatever code fills in (a template's `${…}`, an f-string's `{…}`, a format verb, a concatenated variable) becomes a parameter, never evaluated.

- A table or a column named by a parameter (`FROM ${table}`, `t_${suffix}`, `${schema}.users`) is never a table or a column, only counted as dynamic.
- SQL built from variables is read from its literal parts alone.
- Every parameter style is one: `?`, `?1`, `$1`, `$name`, `:name`, `@name`, `%s`, `%(name)s`.
- Only identifiers are kept, never a literal's value (a literal may hold a secret). What is not read is noted by its line, never its text.

Two rules keep a value from passing for a name where the dialect is unknown:

1. A `"…"` (a string in MySQL, and in SQLite where no column has its name) is never a name in a value position: the right of a comparison, `IN (…)`, `VALUES (…)`, the right of `SET a =`, `LIKE`, `BETWEEN`, a function's arguments, a `CASE` result. It is one only where a name alone can stand: a column list, a predicate's left side, a qualified name; alone in a select list, in Postgres only.
2. A backslash before a closing quote (`'it\'s'`, an escape in MySQL and the string's end elsewhere) ends the statement's reading there, said by line. So no word after it is ever taken for a name.

(The code graph itself follows the same rule: a signature or a call's receiver shows a literal as `…`, see [What it holds](#what-it-holds).)

Not read for the model:

- Test code (its calls are counted).
- A schema migration written as code (`readers/migration-file.mjs`: an Alembic revision, a Django migration's `RunSQL` or cursor, a TypeORM or Knex migration). The SQL it sends is the store's history, never a query compared with today's model.

#### The statement reader

*The statement reader* sits on slice 12's splitter and tokenizer (`readers/ddl.mjs` `splitSql`, `lexSql`), in the file's client dialect. It reads:

- `SELECT` (with `WITH`, `UNION`, subqueries, derived tables, `LATERAL`);
- `INSERT` (its column list, `VALUES`, `INSERT … SELECT`, MySQL's `INSERT … SET`, `REPLACE`, SQLite's `INSERT OR …`);
- `UPDATE` (with Postgres' `FROM`, MySQL's joined form);
- `DELETE` (with `USING`, MySQL's `DELETE t FROM`);
- `TRUNCATE`, `RETURNING`, `ON CONFLICT`, `ON DUPLICATE KEY UPDATE`.

Every other statement is counted by its first word.

Names:

- Aliases, `schema.table` and `schema.table.column` are resolved within a statement (a subquery sees the aliases around it).
- A bare column is resolved only where one table can hold it (else counted unresolved, never guessed).
- A CTE's name, a derived table, a table function and the system catalogs (`information_schema`, `pg_*`, `pg_catalog`, `sqlite_*`, `dual`, `mysql.*`, `performance_schema.*`, `sys.*`) are no tables.
- A table named like a keyword (`groups`, `range`, `rows`) is one wherever only a name can stand, a column named `key` too.
- What does not read as a table factor ends a FROM list (no word after it is ever taken for a table).
- `*` and `t.*` reveal no column.
- An output alias, a function's name, a keyword, a typed literal's type, an interval's unit and a cast's type are no columns.

Bounded:

- a text past 256 KB is not read;
- 200 statements a text;
- 20 000 tokens a statement (its first ones read);
- a nesting of 64 (deeper parts skipped, `EXPLAIN` on `EXPLAIN` too, said);
- 512 facts of each kind a statement;
- 400 calls, 2 000 statements and 20 000 names a file.

It is linear in its tokens.

#### What it deduces

*What it deduces*, each with the `path:line` of every statement that shows it (the first 8, then a count):

- **tables**;
- **columns** (from `INSERT` lists, `SET`, select lists, `WHERE`, `RETURNING`, `ON CONFLICT`, joins, `ORDER BY`);
- **relations inferred from a join** (`JOIN … ON a.x = b.y`, `USING`, an implicit join in `WHERE`, a correlated subquery), never a foreign key. Composite ones are one, from a conjunction of equalities only: with an `OR` between them, none. The side whose column is `id`, or names the other table, is referenced, else as written.
- **unique keys** from an `ON CONFLICT (a, b)` target (an expression in it gives none, and says so);
- **lookup columns**, compared for equality with a value in `WHERE` (`=`, `IN`, `= ANY`) or in `ORDER BY`: a lead for an index, never an index;
- **readers and writers** per function, through the code graph's symbols.

**Unknown, and said so**: types (but for the casts the code states, `::int`, `CAST(… AS …)`, kept as casts), nullability, defaults and every other constraint.

#### Which store

*Which store*: per repository, never across two without evidence. A file's dialect is:

1. its own client import's;
2. else a type naming the database (sqlx's `PgPool`);
3. else the repository's clients, when they speak one dialect;
4. else its SQL's markers (the DDL sniffer's, and a cast `::`, `ILIKE`, `$1` weakly, `ON DUPLICATE KEY`, `INSERT OR …`).

The queries are **attached** to a declared SQL store of the repository only on evidence:

- the same client (a Prisma client's `$queryRaw` and the Prisma schema's store, `drizzle-orm` and the Drizzle schema's);
- or the module they share (the deepest common folder, one store's alone);
- being the only declared store of its dialect, or of the repository, is evidence by elimination. It attaches only when the file names a table that store declares (its exact name, folded as the store folds names, never fuzzy). Else the queries are a store of their own (`not attached: no table it names is declared in <store>`).

A dialect that contradicts the store's never attaches.

How they attach, and how many of the tables they name the store declares, are said with them (`the only declared SQL store in the repository; 3 of 5 tables named are declared`), and in the conflicts they add.

Attached, the queries only add:

- an **`[inferred]` conflict** where the code names a table or a column the declarations lack (`named in code (inferred)` against `absent from the declarations`, both cited);
- their access sites on the declared tables.

The declared model wins.

Otherwise the queries are a **store of their own**, `<repo>:sql (inferred, <dialect>)`, named by its clients and dialect. It says why it is attached to none when the repository declares SQL stores. A file of unknown dialect joins the repository's only deduced store, else one of unknown dialect.

#### Deduced stores shown

*Shown*: `graph_data` lists the deduced store (labelled inferred, its clients, what stays unknown, how its dialect is known) and, for a declared store, the queries attached and their conflicts.

- A store lists its tables (columns seen, unique keys, joins, lookups).
- A deduced table lists its columns with the statements naming them, keys, relations, lookups, readers and writers and what is unknown.
- A declared table lists its readers and writers and its `[inferred]` conflicts.

The **Data** tab draws a deduced store as an ERD under a banner (*deduced from the queries in code, not declared*):

- dashed table frames;
- columns *seen in code* (or their cast);
- nullability as a dashed diamond;
- relations as dashed lines *inferred from a join*, no FK marker.

Its passport lists the same. A declared store lists the tables only the code names, its tables the columns only the code names among their conflicts. Everything is escaped.

**Gaps.** A client whose queries are read is no **gap**: a client imported by a file whose queries were read, or one of the repository speaking the dialect of a store its queries were read into. A client whose queries are not read (SQL built elsewhere) stays one. A deduced store covers its own repository only (a declared store covers its datastore everywhere, as before).

**`graph_changes` never compares a deduced store** (a base reads no query; the diff is between declarations), nor the queries attached.

#### Deduced stores, checked against the engine

*Checked against the engine*: a dev-time oracle, never at test time (`postgres:16` in Docker).

- The statements of `tests/fixtures/sqlq`, prepared and planned against a schema built from exactly what was deduced (its tables, the columns seen, the unique keys from `ON CONFLICT`), all pass.
- Each deduced column dropped in turn breaks a statement that names it.
- Each unique key dropped breaks its upsert (*no unique or exclusion constraint matching the ON CONFLICT specification*).

Nothing the queries need is missed, and nothing deduced is unused.

### Drizzle queries in code

`extractors/drizzle-queries.mjs` and `lib/data/drizzle.mjs` read the readers and writers of each table a Drizzle schema declares, from the query builder's and the relational API's calls.

This is the least trusted kind, `inferred` (spec D2):

- nothing evaluated, nothing run;
- never changing a declared fact;
- only identifiers kept (a table's variable, a column's key, a relation's name), never a value the code compares with or writes. Tested: a literal planted in a `where`, an insert and a test is in no answer, the page or `graph.db`.

*Found by content* (bit 16384 of a source file's level): a query-builder shape (`.insert(t)`, `.update(t)`, `.delete(t)`, `.from(t)`, a join, `.$count(t)`, `.query.<key>.findMany(`, a migrator) beside an import a schema may come through (`drizzle-orm`, or a module whose path names a schema, a `db`, `tables`, `models`). This is linear whatever the text. A file is read through the pinned TypeScript grammar, in one walk down the tree within 10 s.

#### A Drizzle call

*A call* starts from its receiver's first method, whatever holds the client: `db`, `tx` inside `db.transaction(async (tx) => …)`, `ctx.db`, `this.db`.

- `select(…).from(t)` reads `t`. Its joins (`innerJoin`, `leftJoin`, `rightJoin`, `fullJoin`, `crossJoin`, the lateral forms) read theirs, with the column pairs their `eq` compares.
- `insert(t)` writes `t` and the keys of its `values` (`values(input)`: which keys, unknown, said), an `onConflictDoUpdate`'s target and `set`, `returning`'s.
- `update(t)` writes `t` and the keys of its `set` (a spread: the rest unknown).
- `delete(t)` writes `t`.
- `$count(t)` reads it.
- `db.query.<key>.findMany` / `findFirst` reads the table the schema exports as `<key>`, its `columns`, its `where` and `orderBy` (a call, a callback whose first parameter is the table, drizzle-orm 1.0's object filter), and its `with`'s relation names, nested.
- A `sql\`…\`` template's `${t}` names a table and `${t.c}` a column: within a chain, its own; alone (`db.execute(sql\`…\`)`), a statement read or written by its first word.

Every other method's arguments (`where`, `orderBy`, `groupBy`, `having`) name columns. The columns are kept per call, with how they are named.

#### A Drizzle table

*A table* is an identifier the file binds: an import (renamed or not), a namespace's member (`schema.users`), a table the file declares itself, or an `alias(t, …)` of one. Anything else (a parameter, a subquery, a function's result) is dynamic, counted and never named.

It is resolved per repository, never across two:

- an import, to the schema table of that variable. When several schemas declare one, the one whose file the import's path names: a relative path resolved against the importing file, or an alias's or a package's folders (`@/db/schema`, `@acme/db/schema`). Else ambiguous, counted.
- a key of the relational API, to the table the schema exports by it;
- a `with`, to the table the schema's `relations()` names under it.

A name no schema table resolves is *unresolved*, counted, its first places listed (code still naming a table the schema dropped).

A key the schema's table does not hold, on a table stated whole, is an `[inferred]` conflict, `named in code` against `absent from the schema`.

#### The enclosing function, and test code

*The enclosing function* comes down with the walk (sql-queries.mjs's naming). A callback is named by the member holding it (`postRouter.all`, `useNotes.queryFn`) where no code graph symbol holds the call.

Test code (the code graph's test paths, a `.test.` or `.spec.` file) is not read for the model: its calls are counted.

#### The migrations a running app applies

`migrate(db, migrations)` and `useMigrations(db, migrations)` from `drizzle-orm/<driver>/migrator` are read. Their migrations' import (Expo's bundle, `drizzle/migrations.js`, which imports the folder's `.sql` files) or `migrationsFolder` is matched to the store whose folder it names.

The folder itself is read as every migration folder is (a drizzle-kit 0.x journal, or 1.0's `<timestamp>_<name>/migration.sql` folders). The bundle adds nothing to the model, and the store says where the app applies it.

#### Drizzle queries shown

*Shown*: `graph_data` says each store's calls and the migrations it applies at run time, and in one line the calls, files and tables (the unresolved names listed).

A table lists the functions reading and writing it (`Reads and writes, from the Drizzle queries in code`, beside the SQL's when both reach it): each function's operations, the columns it names on that table, the tables it joins, its callers.

The Data tab's passport lists the same. `graph_impact` and `graph_diff` read them (above).

Bounded: 400 calls, 200 columns and 20 000 nodes scanned a call, 400 bindings a file.

`graph_changes` does not compare them (a base reads no query).

### How the declarations of one store compare

A replay, a snapshot and a code-declared schema of one folder are declarations of one store.

- Elements that agree carry every source.
- Where they disagree (a hand-edited migration, a schema edited without a migration), the element keeps a **conflict** with every side and its source. Nothing is resolved by precedence, since the disagreement is the finding.
- Composite primary keys compare as keys.
- A primary key's columns are not null in every declaration that states the key (`reconcile.mjs` `keyNotNull`). drizzle-kit 1.0 writes SQLite's `text PRIMARY KEY` without `NOT NULL`, and its snapshot so, where the schema's `primaryKey()` says not null. Postgres and MySQL make a key's columns not null themselves. So the declarations compare alike, no nullability conflict. (SQLite keeps a rowid alias, `INTEGER PRIMARY KEY`, never null; a key of another type in a rowid table that is not `STRICT` would still take a NULL the schema never writes.)
- A replay that stopped early is shown but compared with nothing.
- Primary and unique keys are elements of their own. The indexes SQLite builds for them are counted apart (`13 indexes (+21 implicit, for keys)`).

### A key-value cache's key space, read from the commands in code

`extractors/redis-commands.mjs`, `readers/redis-cmd.mjs` and `lib/data/redis.mjs` read the key space from the commands in code. **The infrastructure that runs it** is read by `extractors/redis-infra.mjs`.

A store the server keeps schema-less (Redis, and what speaks its protocol: Valkey, KeyDB, Dragonfly, Upstash, ElastiCache, MemoryDB) still has a model, and the code that talks to it states it.

| Source | Kind |
| --- | --- |
| What code sends | `inferred` (spec D2) |
| A literal `FT.CREATE` | a declaration code makes |
| The infrastructure | `infra` |

Nothing overrides a declaration, and a disagreement is a conflict.

#### Clients and commands, found by content

*Found by content* (bit 128 of a source file's level): a client import or a command only this protocol has. The clients:

| Language | Clients |
| --- | --- |
| TypeScript and JavaScript | `ioredis`, `redis` / `@redis/*`, `@upstash/redis`, `iovalkey` |
| Rust | `redis` (and the `deadpool-redis`, `bb8-redis` pools), `fred` |
| Python | `redis`, `redis.asyncio`, `aioredis`, `valkey` |
| Go | `go-redis`, `rueidis`, `redigo` |

A call reaches a client when the root of its method chain is:

- bound to one: a constructor, a connection, a pipeline or a transaction taken from one, a handle a module whose path names the store exports. That holds in the function that binds it, or anywhere a top-level binding is not rebound by a local or a parameter.
- typed as one (a parameter or a field);
- or named after the store: the whole name (`redis`, `rdb`, `this.redis`), or the store's word with a client's (`redisClient`, `redis_pool`, `cacheRedis`; never `redis_config`).

In a file with a client, a command only this protocol has (`.hset(`, `.zadd(`, `.xadd(`) reaches it on any receiver. Never one other objects share (`.get(`, `.set(`, `.del(`, `.publish(`).

The forms read:

- each client's typed methods (`.hset(`, `.hSet(`, `HSet(ctx, …)`, `.json_set(`, `.json.set(`, `.json().set(`, `.ft.create(`, `.ft("idx").search(`);
- raw commands (`redis::cmd("HSET").arg(…)`, `.call(…)`, `.sendCommand([…])`, `.execute_command(…)`, `.Do(ctx, …)`);
- pipelines and `MULTI` (each command counted);
- scripts (`EVAL` with a literal body or a constant, `redis::Script::new`, `defineCommand`, `register_script`, `NewScript`, `createScript`).

#### A key, read as a template

*A key, read as a template*, can come from:

- a literal, a same-file constant, a template literal, `format!`, `fmt.Sprintf`, an f-string, `%` and `.format`, a concatenation;
- a local the function binds to one;
- a same-file **key function**: one key form in its body, or one local it returns (`fn session_key(id) -> String { format!(…) }`, `const key = (name) => { const k = \`username:${name}\`; return k }`). It is read through at its call, with its parameters bound to the call's arguments.
- a parameter every call of its function in the file binds alike.

Placeholders:

- Each part code fills in is a placeholder named after its variable (`user:{user_id}:session`), compared without the name. A number written in it is its text: `room:${0}:name` is `room:0:name`.
- A literal brace (a cluster hash tag) is escaped, `\{cart\}:{id}`, so it is never a placeholder.
- A key with no literal letter is dynamic, counted and never named.

Arguments:

- A Python keyword argument is placed at the method's own parameter (`name=`, `key=`, `value=`, `mapping=`, `channel=`, `ex=`…). A call whose leading parameter cannot be placed has no key read, and a keyword is never a name.
- An object's spread contributes nothing (its own pairs stay pairs). Field and key pairs are never read past a spread or a field code names (their width unknown).

Reading is memoized per node and bounded (50 000 reads a file, 64 parts a text, the file's deadline). A chain of locals each holding several of the one before stays linear.

A command assembled in steps is read from its literal pushes, the rest said assembled in code. Such steps: `let mut cmd = redis::cmd(…)` then `.arg(…)`; an array starting with a command's name, `.push(…)`ed and spread into a raw call; a function returning the array.

#### Commands the code wraps

*Commands the code wraps* (TypeScript and JavaScript). A CommonJS `require` at the top of a file is an import like any other (`const redis = require('redis')`).

A **wrapper** is:

- a name bound to a client's method promisified or bound (`promisify(client.get)`, `util.promisify(…)`, either with `.bind(client)` outside or inside, `client.get.bind(client)`);
- or a function sending one command whose arguments are its own parameters in order (`(key, value) => new Promise((ok, fail) => client.set(key, value, settle(ok, fail)))`, `(...args) => client.sismember(...args)`).

A client promisified whole sends its commands as `client.getAsync(…)`.

The callback style of node-redis v3 is read: a trailing callback (a function, a name like one, `cb`, `done`, `resolveWith(a, b)`, or a call made only of the enclosing promise's resolve and reject) is no argument.

A call of a wrapper by its name is the command at the call, in the calling function, with the call's arguments. So its readers and writers are the callers. The wrapper's own command, its key a parameter, is dropped once a call of it is read.

**In its own file**, every call is followed.

**From another file of the same repository**: the extractor reads one file at a time. So a call of a name imported from a relative module is read as the command its exported name says (`get` GET, `hSet` HSET), with that module and name (`wrap`). The imports look like `const { get, sadd: add } = require('./redis')` or `import { get as read } from './redis.js'`; `./redis`, `./redis.js` and `./redis/index.js` are one module.

- The defining file lists its **exports** that wrap a command (`module.exports = { get, incr: (key) => … }`, `module.exports.get =`, `exports.get =`, `export const`, `export function`, `export { a as b }`): the name, the command, the function.
- `lib/data/redis.mjs` keeps the call only where that file is read and exports a wrapper of that name sending that command. Else it drops it and says so in the key space's notes (a function merely named like a command, `touch`, a module with no store).

Not followed:

- a wrapper whose exported name is not a command's (`cacheGet(key)`; its key is read where it is built, inside the wrapper, when it is);
- a wrapper of a wrapper;
- a key function imported from another file;
- a path alias or a package (only relative specifiers);
- another repository;
- Rust, Python and Go wrappers.

#### What the commands say

*What it deduces*, each with the `path:line` of every command that shows it:

- **templates**, as a prefix tree;
- **the type** each holds, from the command family (string, hash, set, sorted set, list, stream, JSON, geo, HyperLogLog, bitmap, time series). Two that `TYPE` answers apart are a **conflict**: the `WRONGTYPE` error before it happens. A bitmap on a string, geo on a sorted set are none.
- **fields and JSON paths** code names literally (hash fields, an object literal's keys, a stream entry's fields);
- **lifetimes** (`EXPIRE`, `PEXPIRE`, `SET … EX/PX`, `SETEX`, `GETEX`): the seconds when a literal, else set in code. A template written with none anywhere is a **lead** ("no expiry found").
- `SCAN … MATCH` and `KEYS` globs, as reads of the templates they match;
- **pub/sub channels** and patterns, with their publishers and subscribers;
- **streams**, with their producers, consumer groups and consumers;
- **Lua** scripts: `KEYS[n]` mapped to the call's keys where literal, each `redis.call` in a literal body read by the same reader, bounded; else "keys unknown".
- **search indexes**: a literal `FT.CREATE` / `FT.ALTER` gives the name, `ON HASH|JSON`, the `PREFIX` list (the templates it covers, on their literal start, a templated prefix as templates compare) and the schema (`TEXT`, `TAG`, `NUMERIC`, `GEO`, `VECTOR` with `SORTABLE`, `WEIGHT`, `SEPARATOR`, `AS`…). `FT.SEARCH` / `FT.AGGREGATE` / `FT.PROFILE` (an alias's too) are its queries. An index nothing queries is a lead.
- **readers and writers** per function, through the code graph's symbols.

#### The infrastructure that runs it

*The infrastructure*, found by content:

- Terraform `aws_elasticache_replication_group`, `aws_elasticache_cluster`, `aws_elasticache_serverless_cache`, `aws_memorydb_cluster`, `upstash_redis_database` and a `helm_release` of a Redis-family chart (bit 8 of a `.tf`'s level), each instance of the module evaluated as `terraform.mjs` evaluates one;
- CloudFormation `AWS::ElastiCache::*`, `AWS::MemoryDB::Cluster` (bit 8 of a template's level);
- Compose services whose image is Redis-family.

It is read only from what they state: engine and version, the modules (`loadmodule` lines, or a stack image's own), `maxmemory-policy`, persistence, keyspace notifications, databases. These come from a parameter group, the server's flags, a chart's `set` blocks and a values file at a literal path.

A `set_sensitive`, an auth token, any other value is never read. An unknown stays its expression.

#### Which key space

*Which key space*: one per instance the code reaches, tied to it by the environment variable the infrastructure or Compose wires to it, as slice 9 binds tables. Examples: a Compose service's `REDIS_URL` naming the Redis service as its host, with the repository its build context names; a function's environment referring to the resource. Else `<repo>:redis`, labelled inferred.

- Two files declaring an instance of one name (a Compose service `cache` in two Compose files) are two stores, each id with its file (`<repo>:redis:cache (<file>)`), never one id twice.
- A Compose build context is resolved against the configured repositories' paths.
- A variable the infrastructure sets naming no repository (an image-only service, a function's environment) ties only the one repository that reads it. Two that read it are never grouped by it (said).
- Two repositories share a key space only through one instance. Several instances on one variable group nothing.
- An index covers the templates of its kind (`ON HASH` a hash, `ON JSON` a JSON document).
- A literal database index (a URL's `/n`, `SELECT n`, a client option) is kept.

**The eviction lead**: an `allkeys-*` policy on an instance whose written templates have no lifetime.

#### Key spaces: secrets, shown, bounded

*Secrets*: kept are key templates, field names, command names, index schemas and numeric lifetimes. These never are:

- a value (`SET`, `HSET`, a `PUBLISH` payload);
- a literal of a script body;
- a query string;
- a `FILTER` expression;
- any part of a connection URL but its database index.

Tested: a secret planted at runtime is in no file under `.grimoire/`, no answer, not the page. Errors give a position, never code.

*Shown*: `graph_data` lists:

- each key space (its clients, its instance and how it is wired, the eviction lead, what stays unknown);
- a store's templates, indexes, channels and streams;
- a template, an index or a channel with its sources, type or schema, lifetime or lead, conflicts, readers and writers.

`graph_status` counts the files read.

The Data tab draws a **key-space card**:

- the instance's engine, modules and eviction policy in its header (or "inferred: no instance wired");
- the templates as a prefix tree with their type badges, fields, lifetimes or leads, the indexes covering them and their readers and writers;
- then the search indexes, channels and streams.

Search narrows templates by name, field or function. Everything goes through `h()`.

A client whose commands are read is no gap (`check.mjs`).

`graph_changes` compares templates (and their type and fields), the `FT.CREATE` declarations and the instance's settings, never access. A delta addresses `<store>/<template>`, `…/<template>.<field>`, `…/index:<name>[.<field>]`, `…/channel:<name>`, `…/stream:<name>`.

*Bounded*:

- 1 000 commands a file;
- one walk down the tree within 10 s;
- a script body of 256 KB and 200 calls;
- 512 arguments a command;
- 64 fields;
- the content filters linear.

### Links no key states: leads, refined relations, stubs

`lib/data/links.mjs` is one module for `graph_data` and the page, so they never disagree (spec `docs/specs/2026-11-09-key-value-diagram-design.md`, D3 to D5, D7, D10). It draws four kinds of link.

**A lead** is an attribute, a SQL column no foreign key covers, or a key template's placeholder whose name splits into words ending in `id` (`guild_id`, `guildId`, `actor_user_id`; `id` alone is none). It is matched to the one table whose name stem it names:

- Stems are tried from the longest suffix to the shortest (`actoruser`, then `user`).
- Case, `_` and `-` are ignored, and a table matches in its singular forms (`addresses`, `movies`, `statuses`, `categories`).
- A schema-qualified table matches by its table part (`auth.users`).
- A name template's stem is what follows its last unknown part (`{env}-{project}-guild` → `guild`), none when nothing does.

Then a column named exactly like another table's whole one-column key (`issue_id` → the table keyed by `issue_id`), unless the column is part of its own table's key.

Limits:

- A name over 128 characters or 8 words is none.
- A key template's placeholder is matched in the repositories whose code writes the template (a key space several repositories share is no one repository's).
- An escaped brace (a cluster hash tag, `\{x\}`) is no placeholder.

Targets:

- Targets are tables of the same store, another store of the **same repository**, or the logical table such a table belongs to (counted once). Never another repository, never a key template.
- Two targets for one stem make no lead: both are **rivals**.
- A table's own key named after it (`carts.cartId`) is no link, nor a lead to another declaration of the same logical table.

Drawing and listing:

- A line ends at the target's key part of the same name when it has one (a sort key), else at its partition or primary key. It says which key part the item also needs.
- A refined relation replaces the leads on each of its columns, and is drawn on every declaration of its logical table whose store declares both ends.
- `graph_data` lists at most 60 of each kind of link, the rest counted.

A lead is a guess from a name, never checked.

**A refined relation** (a `relations` claim that holds) replaces a lead on the same entity and column, whatever the lead's target. A claim may name a key template's placeholder as a column, exactly as written (`shop:redis/cart:{cartId}`, `["cartId"]`).

**A relation the schema declares and its client enforces** (a Prisma schema under `relationMode = "prisma"`, or on MongoDB; a Drizzle `relations()` `one()` no foreign key states: no foreign key in the database) is no lead.

- It is declared, so, like a foreign key, it covers its columns and replaces the lead there (`website.user_id`).
- It states the role-named references no name rule finds (`website.created_by → user`).
- It is drawn as the store's own relation, dash-dot-dot, never dotted.

**A stub**: a link whose ends sit in two stores (a lead, a refined relation, a lineage claim) is drawn in each store's diagram, as an outgoing or an incoming link.

`graph_data` with a store lists its *Leads*, *Ambiguous names* and *Links to other stores*; with an entity, its own. `/grimoire:data-model` turns leads into refined relations by reading the lookups that use them.

### Refined: what no file declares, checked

The script extracts; some facts no file declares. An agent (`/grimoire:data-model`) writes them, reading the code, in a **refine file**: `docs/architecture/<name>.data.json`, beside the architecture diagrams (`graph.architectureDir` moves the folder). The script checks every claim on every answer and render (`lib/data/check.mjs`, spec D8).

The format is `schema: 1`, `title`, `summary`, and claim lists. An entity is named by its id as `graph_data` prints it (`repo:store/entity`). A citation is `repo:path:line` or `repo:path:start-end`. The claim lists:

- `lineage` `{ from, to, fields: [{ from, to }], why, sources }`: an entity of one store that mirrors one of another (a device's SQLite `events` and the backend's `{env}-{project}-event`), field pair by field pair;
- `relations` `{ from, columns, to, toColumns, why, sources }`: a relation no foreign key states;
- `indexes` `{ entity, index, purpose, sources }`: what an index is for;
- `bindings` `{ item, table, why, sources }`: an item type bound to one table where the script left it ambiguous or unbound;
- `equivalences` `{ tables: [{ repo, name | template, store?, path? }], why, sources? }`: declarations of one logical table no evidence ties (a local-dev `CreateTable` file's `Orders` and the production template `{env}-{project}-order`). Each is named as written: an exact name, or a template, never both.
- `stores` `{ repo, id, kind, label?, imports?, why?, entities: [{ name, kind?, source, note?, fields: [{ name, type?, source, note? }] }] }`: a store no extractor reads yet (a document collection, a cache, a search index), entity by entity, a citation per field. `imports`, the client packages reaching it, cover its gap.

**The check.** Each citation must:

- resolve inside its repository (a link or a path leading out of it is no file of it);
- have lines that exist (200 at most);
- name what the claim states: one of its names (its entities', fields', columns', index's, item type's, a side's), letter case aside and never inside a longer identifier. A template is named by its longest literal part (`event` for `{env}-{project}-event`), a field path also by its last part.

The claim must agree with the extracted model:

- Its entities, fields, columns, index and item type exist (a field of a key-value table includes its bound item's).
- A foreign key on a relation's columns to another table contradicts it (one stating the same is noted).
- So does, on a deduced store, a join the queries in code show on those columns whose referenced side is known (an `id`, or a column named after the other table). It is said as *a join inferred from the queries at `path:line`*, never as a foreign key.
- A join taken as written (equal columns, which one references the other unknown: spec D2's least trusted fact) is only a note, never drift.
- Every relation on those columns is compared, the first three disagreeing said, the rest counted.
- A binding the code states at convention or above to another table contradicts a refined binding (one the code states the same is noted).
- An equivalence's declarations exist under the names or templates it states, in the file it names.
- A described store is no store an extractor reads (an extracted store of the same id makes it drift).

The check confirms names at lines, not meaning. A citation proves its line names what the claim states, not that the line shows the relation. The agent reads the code before it claims.

A claim that fails is **drift**: listed with where it is in the refine file (`indexes[0] (line 25)`) and why, never drawn or listed as a fact. A described store's entity or field that fails is drift on its own; the rest of the store holds.

Bounded:

- a refine file past 1 MB or nested past 16 levels is not read;
- at most 2000 claims, 20 citations per claim and 500 entities, fields or pairs per list, strings capped;
- a cited file past 4 MB is not read;
- each cited file is read once per check, by its real path whatever its spelling, at most 1000 files and 64 MB in all;
- a line is scanned up to 4096 characters, and 64 MB scanned in all (past a limit, a citation is a plain drift saying which);
- only the format's keys (a `__proto__` or `constructor` key is refused);
- errors say where, never what a file holds there.

**Equivalences group.** Their citations are checked first (`refineCheck`, the one way graph_data, graph_changes, `data check` and the page check refine files), so an equivalence whose citation fails is drift and groups nothing.

reconcile.mjs joins the declarations of each one that holds into one logical table (`lib/data/binding.mjs` `logicalTables`, its `via` saying `refined: <file> equivalences[<n>]`). So:

- their differences are the group's **conflicts**, with each declaration's `path:line`;
- an item type bound to one is bound to all.

The same equivalences group a base's model (`graph_changes`, the change overlay), so a diff compares the code, never what a refine file groups.

A key-value table that, in code that was read, no item type is bound to, no call reaches, no name built and no variable the infra sets names, says so: *declared, no code uses this name*. It may be stale; it is never paired by a guess.

**Gaps.** A datastore the production code reaches through client imports (`lib/arch.mjs` `KNOWN`'s databases, and DynamoDB's clients) is a gap when all of these hold:

- no extracted store of a matching dialect and no refined store's `imports` cover it;
- it is no client of a repository whose queries are read (*SQL schemas inferred from the queries in code*) or whose commands to a key-value cache are (a client a file only `require`s, its commands wrapped for the rest of the repository, included);
- it is no ORM a store was read through (a declaration's `clients`: `django.db`, `sqlalchemy`, `typeorm`, `knex`, `jakarta.persistence`, `mongoose`…, whatever the store's dialect).

Gaps are listed, so the map never pretends to be complete.

**Shown.**

- `graph_data` lists the claims that hold, each labelled *refined* with its citation, then *Drift* and *Gaps*.
- A store or entity a refine file describes answers `graph_data` with it.
- An entity lists the refined facts about it and their drift.
- `graph.mjs data check [<file>…]` prints each file's drift and notes and the gaps. It exits 1 on drift or a file that does not validate (a gap is never an error).
- `graph_changes` re-checks the claims on the branch after its data part, so a branch that breaks a citation says so.

The **Data** tab draws the same:

- drift as a badge and a list;
- the gaps;
- lineage as lines from one store's entity to another's with their field pairs (a box opens its store);
- the described stores as cards with each field at its line;
- a refined relation within a SQL store as a dashed line on its ERD (and in the table's passport);
- an index's purpose under its row;
- a key card's logical table marked refined, its *no code uses this name* note.

Everything is escaped.

### The model against a base

`graph_changes` (and `graph.mjs changes`) compares the data model of this branch with its base's, element by element (`lib/data/diff.mjs`, Liam's approach). It covers stores, tables and views, columns, keys, indexes and foreign keys. Each is **added**, **removed** or **modified** (each attribute that changed, before → after), with the `path:line` that declares it on its side.

- The elements of an added or removed table are not listed one by one.
- A store absent from the base is an added store, one absent from the branch a removed one, never an error.

**The base** is:

1. `base` (`--base`) when given;
2. else `baseBranch` in `grimoire.config.json`;
3. else the branch the index is based on (`lib/freshness.mjs`: the upstream, `origin/HEAD`, `main`, `master`);
4. else `main`.

It is compared at its merge base with each repository's `HEAD`, as `git diff base...HEAD` and a pull request are. So what the base gained since the branch left it is not shown as the branch's doing.

- A ref given that names no commit is an error.
- A repository where it names none is left out of both sides, and said so.

**Read through git, nothing checked out** (`lib/data/base.mjs`):

1. the base commit's files (`git ls-tree`);
2. the candidates the index would read, chosen by the same rules and config;
3. read as blobs through one `git cat-file --batch` (`git show <commit>:<path>` without a process per file; binary-safe, capped as the index caps a file);
4. then the same discovery and extractors (`registry.mjs` `extractAll`).

The base's facts never enter `graph.db`. They are memoised by repository, commit, extractor versions and the config that steers discovery, in the process and on disk beside the index (`<graph dir>/base/`, one JSON file per key holding the facts `graph.db` would hold for those files, the 16 most recent kept). So `graph_diff`, `graph_changes` and the page read a base once per commit. Any part of the key that differs is a new entry.

The branch side is the index: the working tree, uncommitted edits included.

**Compared as reconcile compares**:

- names in any letter case where the dialect's are (SQLite);
- types lower-cased and blank-collapsed;
- defaults without one outer pair of parentheses;
- a key by its role and columns, as a whole.

A change of formatting is no change.

**Key-value tables**:

- A table and a GSI or an LSI are compared by name, a key by its role and attributes (`partition (memberId)`, `ttl (expiresAt)`), an attribute by name.
- A table's billing and stream, a TTL's on or off, an index's kind, keys and projection are what is modified.

Their declarations are files of equal standing, so each is compared on its own:

- What one declaration changed is named with its file (`projection in lending/template.yaml: INCLUDE (dueAt, title) → ALL`).
- A declaration that now states an element too changes where it is `declared in`.
- A declaration is compared with the same file on the other side.
- When one file left and another came (a file renamed, a file of several tables split into one per table), those two are compared.
- When what is left does not pair and no file is on both sides, the merged values are.

So a change made while the file moved is still reported, beside the move. (A SQL element whose declarations disagree is compared by its merged value, the most trusted declaration's.)

**Rename candidates**: a removed and an added element of the same kind and shape are flagged as a possible rename and never decided: both stay a removal and an addition. The shape is:

- a table: its columns and their types, in order;
- a column: its type and position;
- an index: its columns, uniqueness and partiality;
- a foreign key: its columns on both sides.

Several of one shape on each side form one ambiguous group, listed whole, never a guess at which pairs with which.

### Proposals: the delta beside a spec

A design that changes stored data says so in a **delta**, `docs/specs/<date>-<topic>.delta.json`, beside its spec. `roast` drafts it, and `to-plan` gives each change its slice (`lib/data/delta.mjs`).

```json
{ "schema": 1, "spec": "docs/specs/2026-11-06-loans-design.md", "architecture": [],
  "data": [{ "id": "returned-on", "op": "add", "target": "api:prisma/migrations/Loan.returnedOn",
             "after": { "type": "DATETIME", "nullable": true }, "why": "know when a loan came back",
             "slice": 1, "origin": "planned", "ack": { "by": "…", "at": "…", "hash": "…" } }] }
```

#### A change and its target

*A change* has:

- `id` (unique in the file);
- `op` (`add`, `change`, `remove`, `rename`);
- `target`;
- `after` (the element as it will be);
- `before` (optional: as the design saw it);
- `why`;
- `slice` (optional);
- `origin` (`planned`, `unplanned` for one an implementer kept, or `measured` for one `graph changes --json` read off a branch);
- `ack` (written by `serve`).

The delta's other lists:

- `architecture` holds the architecture's changes, in the same shape (*The architecture change view*, below);
- `flows` the user flows' (*User flows*);
- `reach` what the design reaches (*The reach*, below).

**A measured delta** is a branch's changes against its base, with no design behind them: `graph changes --base <ref> --json` prints one (`lib/measured.mjs`). A prototype variant's delta is one (`docs/prototypes/<id>/<a|b>.delta.json`).

- Each change has `origin: "measured"` and no `ack`. `validateDelta` holds it to that. A measured change outside a measured delta is refused, and so is any other change inside one.
- It is no design: `--delta` refuses it, and `delta-append.mjs` appends neither a measured change nor anything into it.
- It is never read from a stale index. A refresh that fails, an index another run holds, or a base with no merge base (an orphan branch, a shallow clone) fails it: exit 1, why on stderr, nothing on stdout.
- A table added carries its columns, keys, indexes and foreign keys in its `after`. A table removed keeps its `before`.
- A possible rename stays a removal and an addition: a measure never decides one.
- `measured` names the base, each repository's merge base and head, and `left`: what the delta's words cannot state (a foreign key's enforcement, a key-value declaration's file), each with why.

Ids are unique across every list.

*Targets* address an element exactly as the diff identifies it, so a target resolves where `graph_changes` matches (names in any letter case where the dialect's are, a key by its role and columns, a foreign key by its columns on both sides). `<repo>:<store>` is the store's id as `graph_data` names it (its folder, which may hold `/`). The entity is the segment after its last `/`:

| Element | Target |
| --- | --- |
| a table or view | `<repo>:<store>/<entity>` |
| a column (dotted when nested) | `<repo>:<store>/<entity>.<column>` |
| an index | `<repo>:<store>/<entity>/index:<name>` |
| a key | `<repo>:<store>/<entity>/key:<role>(<column>,…)` (`primary`, `unique`) |
| a foreign key | `<repo>:<store>/<entity>/fk:(<column>,…)-><table>(<column>,…)` |
| a key-value table, an attribute | `<repo>:dynamodb/<table>`, `<repo>:dynamodb/<table>.<attribute>` |
| a GSI or an LSI | `<repo>:dynamodb/<table>/index:<name>` |
| a partition or sort key, the TTL | `<repo>:dynamodb/<table>/key:partition(<attribute>,…)`, `…/key:sort(…)`, `…/key:ttl(<attribute>)` |

#### What `after` states

*`after`* is written in the model's words:

| Element | `after` |
| --- | --- |
| a column | `{ type, nullable, default?, generated? }` |
| a table | `{ kind?, fields: [{ name, type, nullable, … }], keys?, indexes?, relations? }` |
| an index | `{ columns, unique?, partial? }` |
| a foreign key | `{ onDelete?, onUpdate? }` |
| a key | nothing (its target is its shape) |
| a rename | `{ name }` |

For a key-value table:

- a GSI or an LSI: `{ kind: gsi | lsi, partition?: [attr, …], sort?: [attr, …], projection?: ALL | KEYS_ONLY | INCLUDE, include?: [attr, …] }`. An addition states its kind and a GSI's partition or an LSI's sort. A key is a list of attribute names, never a string: a partition holds 1 to 4 (`["owner_id"]`), a sort up to 4.
- a TTL: `{ enabled }`;
- the table's own: `{ billing?: PAY_PER_REQUEST | PROVISIONED, stream?: a view type or null }` (a `change` of the table; an `add` may state them beside its `fields`, `keys` and `indexes`).

For a key space (its store `redis` or `redis:<instance>`): a template, an index or a channel may state nothing more, or `{ kind?, type?, on?, prefixes? }`; a field `{ type?, as? }`. Only what it states is compared.

A key-value element several files declare is planned and built only when each has it as planned. A difference only some have names its file.

By `op`:

- An `add` describes the whole element. What it states is compared: a table's columns, keys, indexes and foreign keys each as a set (one planned and not built, or built in another shape, is a difference).
- What the branch builds on a table it adds beyond what the `add` states (a column, a key, an index, a cascading foreign key) is unplanned, unless another change of the delta covers it. So a new table states every key, index and foreign key it will have.
- A `change` states only what changes; a `remove` has none.

Validation names every problem at once:

- the schema version;
- an unknown op or key;
- a target outside the grammar;
- an `after` missing or holding what the element has not;
- an attribute whose value fails its check, with what it takes (`a GSI's partition "member_id" is not valid: it takes a list of 1 to 4 attribute names, such as ["owner_id"]`);
- a missing `why`;
- a duplicate id.

#### The hash and the states

*The hash* of a change is the first 16 hex digits of the SHA-256 of its canonical JSON (keys sorted at every level) without `ack` and `slice`. Editing what changes or why makes an acknowledgement stale. Reordering keys, or giving the change its slice, does not.

*States* are computed on every read and never written, against the model the index holds and, when one resolves, the branch's base:

| State | When |
| --- | --- |
| **planned and built** | the model has the target in the intended shape; a removal, once it is gone; a rename, once only the new name is there |
| **pending** | not in the code yet: a change the branch has not touched, with what it proposes, now → planned |
| **built differently** | the target is there in another shape, planned → built, or the branch touched it another way |

Apart: the acknowledgement, **acknowledged** or **stale** (its hash is no longer the change's).

And **unplanned**:

- a change of the branch against its base (`graph_changes`) that no change of the delta covers;
- each part the branch built on a table the delta adds beyond what its `add` states. A table added whole is one change in the diff: those parts are listed one by one, each named as a target, with the change whose table they are on.

With no base, `before` tells pending from built differently, and nothing is unplanned.

`graph_changes` with `delta` (`graph.mjs changes --delta <file>`) lists:

1. each change with its state, the `path:line` that builds it, what differs or what it proposes, its why, slice and acknowledgement;
2. then the unplanned changes, each named as a target;
3. then a summary.

A delta that does not validate answers with its problems. Without `delta`, `graph_changes` is unchanged.

#### The reach

**The reach**, the delta's `reach` list, is what `roast`'s closing sweep found the design reaches, recorded before approval. Each entry is `{ id, target, disposition, why, guarantee?, slice?, origin, ack? }` (`lib/reach-change.mjs`). `guarantee`, on a path the design gives a new caller, is what the old caller's flow guarantees that the path never checks: a non-empty string, printed with the entry.

`target` is a definition, `def:<path>#<qualified name>` (`def:api/src/session.ts#Session.refresh`), or a file, `file:<path>`. The path is as the graph prints it (the repository's folder first in a project of several). A route or a configuration key is recorded as the definition or the file that holds it, since those are what a diff changes.

`disposition` is one of these, and `why` says which:

| `disposition` | Meaning |
| --- | --- |
| `change` | a slice changes it; `to-plan` gives it its `slice` |
| `unaffected` | read, and it keeps working as it is |
| `out-of-scope` | with the reason |

`graph_changes` with the delta adds a **Reach** part. It compares the list with the branch's diff to its base, the definitions `graph_diff` lists:

| Entry | The branch changed it | The branch left it alone |
| --- | --- | --- |
| `change` | planned and built | **pending** |
| `unaffected` or `out-of-scope` | **built differently** | planned and built |

A definition's entry is hit by its members' changes too (`def:…#Cart` by `Cart.total`), a file's by its definitions'.

**Unplanned**, when no entry names it:

- a definition the branch modified, removed or moved;
- a definition outside the diff that still names one the branch removed, moved or re-signed (a caller, a value use, a subtype).

Never an added definition, test code, a type touched only through its members' lines, or a file that is not code.

- With no base, the states are listed and nothing is compared.
- A delta without `reach` has no Reach part, and `graph_changes` with `repo` leaves it out (its targets are the whole project's paths).

The reach never blocks. `scripts/change-review.mjs recap` lists its drift beside the rest (planned to change and not changed; changed though the design left it alone; reached outside the design). Each entry is acknowledged under `serve` like a change.

#### Unplanned changes never block

**Unplanned changes never block** (the loop, and `implement` in a session).

1. An implementer runs `graph_changes` with the delta before it returns, and keeps each unplanned change with a reason or reverts it.
2. The loop's ship step, the single writer, appends the kept ones to the delta with `node tools/graph/delta-append.mjs <delta> <changes.json>`: each `{ id, op, target, after?, why: <the reason>, slice?, origin: "unplanned" }`, never acknowledged (`appendChanges` in `lib/data/delta.mjs`).

How the append behaves:

- An id already in the file is left out, so a ship sent again writes nothing twice.
- A change that would not validate is refused and said; the others still go in.
- The file keeps its layout (after its last change, in its own indentation).
- The script takes the delta's lock (`lib/data/delta-lock.mjs`: a directory beside it, `<file>.lock`, waited for 30 s, broken past 60 s, the one `serve` takes to acknowledge), so no two writers interleave a read and a write.
- It replaces the file through a temporary file renamed over it.

It prints `DELTA ok added=… already=… refused=…` (then `DELTA refused <id>: …` per refusal), `DELTA none` when there is no delta at that path, or `DELTA bad …`.

Where it writes:

- An architecture target goes to the delta's `architecture` list, the others to `data`.
- A delta inside one of the run's repositories is written in the ship worktree and committed on that repository's run branch, the delta alone, so the PR carries it (a session commits it on the issue's branch).
- One outside them all is written in place (`workflows/README.md`, "The delta is committed on the run branch").

`<changes.json>` may also be another version of the delta: its unplanned changes are appended, each without its acknowledgement (the loop's merge of a delta changed on both sides).

Those changes then show in the Data tab (the Architecture tab for an architecture one) as unplanned and unacknowledged until the owner acknowledges them under `serve`.

#### Confined to the specs

The tool is **confined**: an agent chooses its `delta`, so it reads only a delta beside the specs of a project root, as the server writes them.

- The path is plain and relative to the project root: `docs/specs/<name>.delta.json` for the hub or a repository at the root, `<repo folder>/docs/specs/<name>.delta.json` for a repository's own.
- Its real file, symlinks resolved, must be `docs/specs/<name>.delta.json` inside that root, within the size limit.
- Anything else (an absolute path, `..`, another extension or folder, a symlink out, a missing or unreadable file) gets one refusal that says nothing about the file. So the tool can neither read another file nor tell whether one exists.
- The same rule holds from the shell (`graph.mjs changes --delta`, the same tool).

`graph.mjs render --delta` and `serve --delta` read the path you type, wherever it is, and draw it. One outside the specs is never written.

### What `graph_data` answers

`graph_data` (and `graph.mjs data`) answers with:

- the stores (dialect and how it is known, how each declaration was read, counts, conflicts, extractor failures);
- one store's entities;
- or one entity with every field, key, index and foreign key and their `path:line`.

An extractor that throws loses that file's or folder's facts and is reported by `graph_status`, `graph_index` and `graph_data`; the index goes on.

A name or value from a file that holds a line break or another control character is printed JSON-quoted (`"a\n  + b"`) by `graph_data` and `graph_changes`, so it cannot forge a line of the answer.

Like the rest of the graph, these are leads: open the `path:line` before relying on them.

## Measuring the graph

Does the graph make an agent's research better or cheaper on this project? `bench.mjs` measures it with the project's own questions. It makes no model call: the session that runs the bench dispatches the scouts.

1. **Write the questions** in a JSON file (keep it local, e.g. `.grimoire/bench/graph-questions.json`). Each question has an `id`, an `ask`, and its answer as code locations: `{ "path", "line", "has" }`, the path relative to `root` and `has` a text that must be at that line. Pick questions the team really asks: who calls this, what implements that, how does a request reach the database.
2. **Check them against the code**: `node tools/graph/bench.mjs check <file>`. The code is the truth: a location in Markdown or under `docs/` is refused, and one whose text moved is reported with the line it is at now. Run it again right before scoring.
3. **Dispatch one scout per question and arm**: `node tools/graph/bench.mjs brief <file> --id <id> --arm graph|grep` prints the brief. The two arms' briefs differ only in the rule on the graph: the `graph` arm starts with it, the `grep` arm may not use it. Each brief carries a tag (`[bench <id> <arm>]`) so its transcript is found again. Run each pair at least twice: one run is noise.
4. **Score the transcripts**: `node tools/graph/bench.mjs score <file> <transcript.jsonl | dir>…` (a session's `subagents/` directory works). Per run: recall of the expected locations in the final answer, within `tolerance` lines (default 5); tokens weighted as they are paid (a cache write 1.25, a cache read 0.1, an output token 5, in input-token units); tool calls by kind; and whether the arm kept its rule. A location cited in documentation never counts. `--json` gives the raw scores. A dispatched agent's hand-back is its answer, even when it writes a note after it.

Recall measures what the answer found, not whether its prose is right: read the answers of the runs that differ. Read a broken rule in the transcript too: a call the permission layer denied returned nothing.

### By outcome: a change, not an answer

The question bench scores what an agent found. It does not show what the agent then changed. To see that, give both arms the same code change, and score their diffs. No script does this yet.

1. **Pick changes whose sites the team can list**: a signature change, a rename, a removed parameter. Write each change's sites as code locations, checked against the code like a question's answer.
2. **Give each arm its own checkout of the same commit**, and the same brief apart from the rule on the graph. Run each pair at least twice.
3. **Score each diff**: the listed sites it changed, and its tokens weighted as above.
4. **Ask the graph what the agent should have asked**, for every site an arm missed and every wrong lead it followed: `callers` or `impact`, on the base checkout. A wrong or missing answer there is a defect of the graph. Fix it with a fixture of the real case's whole shape, then check it on that checkout.

Measured before 0.62.0: 6 past changes in Rust and TypeScript, 2 arms, 2 rounds, 24 runs. The graph arm changed 91 of 92 sites and the grep arm 92, with 9% more tokens for the graph arm. Each graph run called the graph only once or twice. Step 4 found the three defects that 0.62.0 fixes (CHANGELOG): none had shown in the question bench.

## Freshness

`graph_index` re-parses only files whose size or mtime moved and whose content hash changed. It drops deleted files, and re-resolves the edges of a repository that changed.

- **Resolution inputs.** The files module resolution reads beside the code are tracked the same way (`resolve_inputs`): every `package.json`, `tsconfig*.json` / `jsconfig.json`, babel config, `pnpm-workspace.yaml`, `lerna.json`, `nx.json`, `go.mod` and `Cargo.toml` outside the skipped folders. One of them added, removed or edited re-resolves its repository, though no code file changed. A workspace package renamed, a path alias moved or a Go module renamed re-routes the imports, so an incremental index answers as a full one.
- **Data inputs.** The files the data model reads are tracked the same way. A data job (a file, or a migration folder) runs again only when one of its inputs changed: an edited or deleted migration re-runs its folder. A code file a data extractor parses too (its level says so) is parsed once: the extractors read the tree the code pass parsed.
- **Routes.** A file whose text holds nothing a route could be read from is not walked for routes: no declaration, mount or router keyword of its language, no string with a `/` outside an import, no screen named to navigation.
- **Another version.** An index built by another grimoire version (its schema differs) is rebuilt in full, on the next query or index.
- **Before a query.** Every query first checks (stat only) whether files moved, and refreshes incrementally if they did, at most every 15 s per process.
- **Never indexed.** A project that was never indexed is not indexed implicitly by a query. The first `graph_index` installs the parser runtime and can take a while on a large tree.

The freshness check before a query stats the code files, the data inputs, the configuration declarations and the resolution inputs alike: an edit to any of them refreshes the index.

Indexing is always this script, never a model. Three things run it:

- **After every subagent**: the plugin's `SubagentStop` hook runs `graph.mjs refresh` in the background, so the graph follows each implementer's commit and each integrate merge of the build loop. `refresh` builds the first index when `grimoire.config.json` has a `graph` block, and does nothing when the graph is disabled or was never set up.
- **Before a query**, as above.
- **By hand**: `graph_index`, or `npm run graph -- index`.

One indexer runs per index at a time (a lock next to it). A second one does not wait: it marks the index pending, and the running one goes again before it finishes, so no change is lost.

**Worktrees.** Each checkout has its own index, since each branch has its own code (`lib/freshness.mjs`).

- *Its base.* The first of these branches that another checkout of the repository has checked out with an index:
  - `baseBranch` in the config (`origin/dev` → `dev`);
  - the branch's upstream, when it names another branch;
  - `origin/HEAD`;
  - then `main`;
  - then `master`.

  Otherwise the main checkout, whatever it holds. A branch stacked on `dev` is based on the checkout holding `dev`.
- *Seed.* A checkout with no index yet starts from a snapshot of its base's (`VACUUM INTO`), then re-parses only what its branch changed. Without `repos[]`, the one repository is named after the main checkout in every worktree, so the copied rows match.
- *Re-base.* Each index run, under its lock, first checks whether HEAD moved since the last index (a pull, a rebase, a merge of the base). If it did:
  - it counts the files to re-parse from its own index (`git diff --name-only <indexed commit> HEAD`) and from the base's;
  - it copies the base's index in one transaction when that saves at least 20 files (`GRIMOIRE_GRAPH_REBASE_MIN`).

  So once work is merged into main and main's index has it, a worktree that picks it up copies instead of parsing. The incremental index that follows makes the result match the working tree either way: re-basing changes the cost, never the answers. `graph_status` names the base, in `meta('base')`.
- The base's index is refreshed by its own checkout (its sessions, its hook, `refresh --root`), never from a worktree.
- *A repository read from another checkout.* In a project of several repositories, one repository's branch may live in a worktree beside the checkout the config names. `graph.mjs changes --checkout <repo>=<dir>` (repeatable, one per repository), the `graph_changes` tool's `checkout` list, and `scripts/change-review.mjs --checkout` read it from there:
  - its index is its own, `checkouts/<key>/graph.db` beside the hub's, one per set of checkouts, seeded from the hub's index (or from `baseOf()`'s when the hub has none); the hub's index is left as it was;
  - a new one is always probed for staleness before its first answer, so it never answers with the hub's code; each index keeps its own probe time, so in one long-lived process a probe of the hub never spares a set its own, nor the reverse;
  - `graph_changes`'s answer opens with each checkout it read, its branch and head, after a refresh too;
  - a value without `<repo>=`, a repository named twice, one the config does not have, or a directory that is not there is a usage error: exit 2 from the commands, an error result from the tool;
  - so is a checkout given both by the caller and as the argument, and one given to any other tool or command (`graph.mjs status --checkout`);
  - writing a new one removes the indexes under `checkouts/` neither used nor indexed for 14 days (`pruneCheckouts`), unless an indexer holds one. A set's latest sign of life counts its folder, `used`, `graph.db` and any `.tmp` being written, so a set being seeded is never taken, and the lock is checked again just before removing;
  - a set whose index is removed while a call reads it is seeded and indexed against its checkouts again before anything is read (`openIndex`), never answered from the hub's seed. Another process indexing it is waited for, up to 45 s, under the usual MCP client timeout (`GRIMOIRE_GRAPH_LOCK_WAIT_MS`). A lock whose holder died counts as released. When that holder re-ran for the waiter and left the index fresh, it is not indexed twice. Otherwise the call says why: still running, or the indexer's error;
  - a set nothing seeds (no index anywhere) answers "not built" and leaves no folder behind.

The build loop's lanes live under `.worktrees/`, which is not indexed. The run branch they merge into is.

Measured on this machine, full index:

| Project | Files | Time |
| --- | --- | --- |
| ripgrep | 114 Rust files | 0.7 s |
| FastAPI | 1,147 Python files | 1.4 s |
| Vite | 1,576 JS/TS files | 1.5 s |

## Configuration (`grimoire.config.json`)

```json
"graph": { "enabled": true, "repos": ["api", "web"], "dir": ".grimoire/graph", "exclude": ["generated/**", "fixtures"], "maxFileKB": 512, "maxContractKB": 4096, "architectureDir": "docs/architecture",
           "data": { "migrations": [{ "path": "api:db/sql", "dialect": "sqlite" }] } }
```

All optional, and read as every checkout sees it: a linked worktree without its own `grimoire.config.json` uses the main checkout's (`scripts/project-config.mjs`). Without a config, the project root is one repository.

| Key | Meaning |
| --- | --- |
| `enabled` | `enabled: false` turns every tool into a pointer back to grep |
| `repos` | defaults to every entry of the top-level `repos[]` |
| `exclude` | adds to the built-in skips (dependencies, build output, caches, minified and generated files, `.d.ts`) |
| `maxFileKB` | caps the files indexed and searched for mentions. A source file over it is not indexed: `graph_status` names it, and `graph_callers`, `graph_impact` and `graph_diff` read it as text |
| `maxContractKB` | (default 4096) does the same for API contract files (`.graphql`, `.gql`, `.proto`, `openapi*` / `swagger*` `.yaml` / `.json`), which a generated schema easily takes past `maxFileKB` |
| `data.migrations` | states a migration folder's dialect (`sqlite`, `postgres` or `mysql`) when no config of its tool says it and its SQL carries no marker. `path` is the folder, relative to its repository, prefixed with `repo:` in a project of several. It wins over every other source of the dialect |

## The parser runtime

The plugin ships no `node_modules`. The first index installs the pinned runtime (`web-tree-sitter` + `tree-sitter-wasms`, ~50 MB, lockfile-checked with `npm ci --ignore-scripts`) into the user cache, once per machine:

- `~/Library/Caches/grimoire/graph-deps/<lock hash>` on macOS;
- `$XDG_CACHE_HOME` or `~/.cache` elsewhere;
- or `$GRIMOIRE_GRAPH_DEPS`.

`tools/graph/node_modules`, when present (`npm ci --prefix tools/graph`, as CI does), is used first.

Indexing always runs in a child process with V8's Liftoff-only WASM tier. Some grammars crash the optimizing WASM compiler of current Node, and that must never take the MCP server down. YAML at a base ref is parsed the same way, in a child process (`lib/data/readers/yaml-aside.mjs`).

**The YAML grammar** is in the pinned set for the data model only: no file is indexed as YAML code.

- Its external scanner was compiled as C++ and imports `operator new` and `operator delete` (and a vector's length error), which the pinned runtime does not export. So it fails on its first parse as shipped.
- `lib/deps.mjs` renames those imports, in the grammar's bytes before it loads, to the C functions they stand for (`malloc`, `free`, `abort`), with the same signatures. Every other grammar loads unchanged.
- Two more of its ways are handled in `readers/yaml.mjs`, not in the grammar:
  - It is stricter than YAML about a flow collection's indentation. The reader indents those lines and parses again, lines kept.
  - Its error recovery starts every error at line 1. The reader reports the line after the error node.

## Layout

```
tools/graph/
  mcp.mjs · graph.mjs          MCP server (stdio JSON-RPC) · CLI, over lib/commands.mjs
  delta-append.mjs             the loop's ship step: kept unplanned changes appended to a delta, under a lock
  bench.mjs · lib/bench.mjs    measuring the graph: questions checked against the code, briefs per arm, transcripts scored
  lib/langs.mjs                per-language specs: definitions, calls, imports, supertypes, tests
  lib/bindings.mjs             variable → type, where the syntax states it; a call's value and a struct field's, deferred to resolution
  lib/extract.mjs              one syntax tree → symbols, refs, imports
  lib/resolve.mjs              names → edges, per repository, with confidence
  lib/js-modules.mjs           JavaScript and TypeScript specifiers → files: tsconfig paths, babel aliases, workspace packages, platform variants
  lib/indexer.mjs · worker.mjs · run.mjs   incremental indexing, in a child process
  lib/store.mjs · query.mjs · cochange.mjs · project.mjs · deps.mjs
  lib/reach.mjs                beyond the edges: dispatch, unlinked call sites, mentions (classified, never quoted)
  lib/routes.mjs · route-graph.mjs   routes: declarations, routers, mounts and call sites read per file (literal segments hashed) · composed per repository, linked across the project (ROUTES_TO), graph_routes
  lib/config.mjs               configuration keys: reads in code, declarations in templates, compose, CI and app config, mappings; graph_config
  lib/contracts.mjs            API contracts: GraphQL and protobuf read by hand, the hints tying code to them, their linking
  lib/lex.mjs                  the lexical scans' helpers: comments masked, brackets matched, object literals' keys
  lib/change.mjs · symbols-aside.mjs   graph_diff: the diff's definitions against the base (parsed in a child process), contract changes, tests, co-change gaps, risk
  lib/overview.mjs             graph_overview: modules, test reach, entry points, most used, hotspots
  lib/modules.mjs · layout.mjs · render.mjs   the page: modules and the system map, the file map's layout, the HTML
  lib/arch.mjs · arch-view.mjs architecture diagrams: draft, check, layout · the Architecture tab
  lib/arch-change.mjs · arch-pack.mjs   the architecture change view: the diagrams at the base, their diff, the findings
                               on two indexes, the delta's architecture states · what the page draws of them
  lib/docs.mjs · md.mjs · docs-view.mjs        the notes and what may be written · Markdown · the Docs tab
  lib/serve.mjs                the page on 127.0.0.1, saving notes and acknowledging a delta's changes
  lib/data/model.mjs · registry.mjs · reconcile.mjs   the data model: its shape, the extractors, merging declarations
  lib/data/diff.mjs · base.mjs  a model against another (added, removed, modified, rename candidates) · the model at a git ref
  lib/data/delta-lock.mjs      the lock every writer of a delta takes (serve's acknowledgements, the ship step's appends)
  lib/data/delta.mjs           a design's delta: its format, targets (data and architecture), hashes, computed states, acknowledgements edited in place,
                               the unplanned changes an implementer kept appended (appendChanges)
  lib/data/binding.mjs         logical tables across stores, item shapes, bindings with their confidence and rivals
  lib/data/access.mjs          access patterns resolved to their tables: each index's queries or a lead, writes the item does not state
  lib/data/check.mjs           the refine files: their format, each claim re-checked against its cited lines and the model, drift, the gaps
  lib/data/links.mjs           the links no key states: name leads and their rivals, refined relations replacing them, stubs across stores
  lib/data/drizzle.mjs         the Drizzle queries in code against the model: each call's tables resolved through the schema's variables and relations(), its columns by their keys, the migrations an app applies at run time
  lib/data/queries.mjs         the SQL code sends against the model: attached to a declared store on evidence ([inferred] conflicts, access sites), else a store deduced from it
  lib/data/redis.mjs           a key-value cache's key spaces: templates, types and conflicts, lifetimes and leads, channels, streams, indexes; per instance wired, else per repository
  lib/data/readers/            sql-split · sql-dialect · sqlite-replay · ddl (Postgres and MySQL: the statement splitter and tokenizer, the interpreter) · json-lines · yaml (through the pinned grammar) · yaml-aside (a base ref's YAML, parsed in a child process) · documents (JSON or YAML, with lines) · dynamodb (a table in the AWS shape, references kept) · hcl (HCL by hand, into a syntax tree) · hcl-eval (Terraform and Terragrunt evaluated as far as the files say, unknowns never guessed) · names (table names as patterns, matched on a template's literal parts) · code (what a code file gives the binding) · code-aside (a base ref's code, read in a child process) · prisma (the schema language by hand: blocks, fields, attributes) · sql-query (the SQL code sends, statement by statement: tables, columns, joins, ON CONFLICT keys, lookups, casts) · ruby · python · ts-value (Ruby, Python and TypeScript literals as the grammars read them, nothing evaluated) · inflect (the names ORMs derive: Active Record's inflections, snake_case) · orm (what the ORM extractors share) · migration-file (a schema migration written as code, by its path and content) · redis-cmd (a key-value cache's commands: the command table, key templates, fields, lifetimes, channels, streams, globs, FT.CREATE schemas, Lua bodies, a URL's database index)
  lib/data/extractors/         sql-migrations (and schema dumps) · drizzle-snapshot · dynamodb-table (CreateTable inputs) · cloudformation (CloudFormation, SAM and Serverless table resources) · terraform (aws_dynamodb_table, per module instance: Terragrunt, tfvars) · serde (Rust item shapes, serde's rules) · ts-types (TypeScript item shapes) · dynamo-access (key-value SDK calls in Rust, TypeScript, JavaScript, Python and Go: inferred) · drizzle-ts (Drizzle TypeScript schemas: code) · prisma (Prisma schemas: code) · sql-queries (the SQL TypeScript, JavaScript, Go, Python and Rust code sends: inferred) · redis-commands (the commands TypeScript, JavaScript, Rust, Python and Go code sends a key-value cache: inferred) · redis-infra (the instances Terraform, CloudFormation and Compose declare: infra) · code-migrations (raw SQL in TypeScript and JavaScript migrations: TypeORM, Knex) · alembic (Alembic revisions, as the DDL they emit) · rails (db/schema.rb: artifact; Active Record models: code) · django · sqlalchemy (and SQLModel) · typeorm · jpa · mongoose (ORM models: code) · drizzle-queries (the Drizzle query builder's and relational API's calls: inferred)
  tests/graph.test.mjs         node tools/graph/tests/graph.test.mjs (section 6: fixtures/edge, a project of edge cases the edges miss, and a diff over it; 6b: the review's cases; 6c: injected collaborators; 6d: fixtures/frame, members a framework declares, annotated fields, and functions passed as values; 6e: fixtures/rn, a React Native workspace)
  tests/routes.test.mjs        node tools/graph/tests/routes.test.mjs (fixtures/routes: Express, NestJS, FastAPI, Spring, gin, Rails, Django, Next.js, Expo Router, React Navigation; impact, diff, overview through routes)
  tests/arch-docs.test.mjs     node tools/graph/tests/arch-docs.test.mjs (no parser runtime needed; the change view on hand-built indexes)
  tests/data.test.mjs          node tools/graph/tests/data.test.mjs (part 1 needs no parser runtime, but for its YAML section)
  tests/data-redis.test.mjs    node tools/graph/tests/data-redis.test.mjs (a key-value cache's key space; its first section needs no parser runtime)
  tests/data-diagram.test.mjs  node tools/graph/tests/data-diagram.test.mjs (the lead rule, then fixtures/diagram: graph_data's links and every diagram of the page)
  tests/config.test.mjs        node tools/graph/tests/config.test.mjs (fixtures/config and fixtures/contracts: configuration keys and the canary no value passes, API contracts, import guesses; its first section needs no parser runtime)
  tests/data-drizzle.test.mjs  node tools/graph/tests/data-drizzle.test.mjs (fixtures/drizzle-app: the Drizzle queries in code, tables as graph_impact targets, the data model in graph_diff)
  tests/data-orm.test.mjs      node tools/graph/tests/data-orm.test.mjs (the ORMs, fixtures/orm/<ecosystem>: each extractor in memory, a base aside, then through call(); its first section needs no parser runtime)
```

**Adding a data extractor:**

- a file in `lib/data/extractors/` (`id`, `version`, `kind`, `scope`, `wants`, `discover`, `extract`, as `registry.mjs` describes);
- its entry in `EXTRACTORS`;
- fixtures from two ecosystems in `tests/fixtures/data/`, with their expected facts in `tests/data.test.mjs`, or in a test file of their own beside it (`tests/data-redis.test.mjs`, `tests/data-orm.test.mjs`, which shares the page helpers in `tests/data-kit.mjs`). Some kinds have their own fixture folder:
  - key-value ones in `tests/fixtures/kv/`;
  - Terraform and Terragrunt in `tests/fixtures/tf/`;
  - a refine file in `tests/fixtures/refine/`;
  - SQL sent from code in `tests/fixtures/sqlq/`;
  - a key-value cache's commands and infrastructure in `tests/fixtures/redis/`;
  - an ORM's models, schemas or migrations in `tests/fixtures/orm/<ecosystem>/`.

Bump its `version` whenever what it extracts changes, so stored facts are extracted again.

**Adding a language:**

- a spec in `lib/langs.mjs` (dump a sample's tree with web-tree-sitter to find the node types);
- a sample in `tests/fixtures/langs/`, with its expected facts in the test.
