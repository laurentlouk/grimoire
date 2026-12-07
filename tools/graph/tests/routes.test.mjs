// ════════════════════════════════════════════════════════════════════════════
//  Tests — routes in the code graph (tools/graph: lib/routes.mjs, lib/route-graph.mjs)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node tools/graph/tests/routes.test.mjs
//
//  1. the pieces: a URL as code names it (hashed, its host, credentials and query dropped), templates,
//     matching, joining prefixes
//  2. fixtures/routes, one repository per framework (Express, NestJS, FastAPI, Spring, gin, Rails,
//     Django, Next.js, Expo Router, React Navigation): each route with its composed path, its handler
//     and its callers in code and tests, through the same call() the MCP server uses
//  3. graph_impact, graph_symbol, graph_overview and graph_diff use them: a test calling a route is a
//     test on its handler's path
//  4. incremental: a route added in one repository links a caller in another whose file did not change;
//     a caller removed leaves; no literal's text in any answer or in the index
//
//  Needs the parser runtime (npm ci --prefix tools/graph); skipped without it, except under CI.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, cpSync, readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

if (!process.execArgv.includes('--liftoff-only')) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--liftoff-only', fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, GRIMOIRE_GRAPH_FRESH_MS: '0' } })
  process.exit(r.status ?? 1)
}
const { findDeps } = await import('../lib/deps.mjs')
if (!findDeps()) {
  if (process.env.CI) { console.log('   ✗ FAIL: parser runtime missing (run npm ci --prefix tools/graph)'); process.exit(1) }
  console.log('   - skipped: parser runtime not installed (npm ci --prefix tools/graph)')
  process.exit(0)
}
const { call } = await import('../lib/commands.mjs')
const { urlPattern, hashSeg, joinPath, UNKNOWN } = await import('../lib/routes.mjs')
const { templateSegs, matchSegs } = await import('../lib/route-graph.mjs')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const show = (hay) => hay.split('\n').map((l) => '         ' + l).join('\n')
const has = (hay, needle, m) => ok(hay.includes(needle), `${m}${hay.includes(needle) ? '' : `\n       expected to find: ${needle}\n       in:\n${show(hay)}`}`)
const lacks = (hay, needle, m) => ok(!hay.includes(needle), `${m}${hay.includes(needle) ? `\n       did not expect: ${needle}\n       in:\n${show(hay)}` : ''}`)
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' })

// ── 1 · the pieces ──
console.log('\n1 · URLs, templates, matching')
{
  const u = urlPattern('https://admin:secret@books.example.com/api/books?key=k#top')
  ok(u && !u.lead && u.toks.length === 2 && u.toks[0] === hashSeg('api') && u.toks[1] === hashSeg('books'), 'a full URL: its scheme, host, credentials, query and fragment dropped; its segments hashed')
  ok(!JSON.stringify(u).includes('books'), '… no segment\'s text in what is kept')
  const t = urlPattern('/api/books/\0/cover')
  ok(t && t.toks[2] === '*' && !t.lead, 'a part the code fills in is one unknown segment')
  ok(urlPattern('\0/users/me')?.lead === true, 'a leading part the code fills in is an unknown prefix')
  ok(urlPattern('users/me') === null && urlPattern('users/me', { inCall: true })?.lead === true, 'a relative path only as a client call\'s URL, and then with an unknown prefix')
  ok(urlPattern('/') === null && urlPattern('/42') === null && urlPattern('hello world') === null && urlPattern('/a b') === null && urlPattern('ftp://x/a') === null, 'no letter, a space or another scheme: no URL')
  ok(urlPattern('/post/[id]').toks[1] === '*' && urlPattern('/users/{id}').toks[1] === '*' && urlPattern('/a/:id').toks[1] === '*' && urlPattern('/a/%s').toks[1] === '*', 'a template\'s parameter in a call (`[id]`, `{id}`, `:id`, `%s`) is one unknown segment')
  const segs = (p) => templateSegs(p).map((s) => s.t).join('')
  ok(segs('/a/:id') === 'LP' && segs('/a/{id}') === 'LP' && segs('/a/[id]') === 'LP' && segs('/a/<int:pk>/') === 'LP' && segs(`${UNKNOWN}/a`) === 'UL' && segs('/a/[...rest]') === 'LM' && segs('/a/*') === 'LM' && segs('/files/{path...}') === 'LM', 'templates: literals, parameters, what takes any number of segments, and a part the code computes')
  const m = (route, url, lead = false) => matchSegs(templateSegs(route), urlPattern(url, {}).toks, lead || urlPattern(url).lead)
  ok(m('/api/books/:id', '/api/books/7')?.params === 1, 'a literal fills a parameter')
  ok(m('/api/books/:id', '/api/books') === null && m('/api/books', '/api/books/7') === null, 'segment counts must agree')
  ok(m(`${UNKNOWN}/users/me`, '/api/v1/users/me')?.lits === 2, 'an unknown prefix of the route absorbs the call\'s leading segments')
  ok(m('/api/v1/users/me', '\0/users/me')?.lits === 2, 'an unknown prefix of the call absorbs the route\'s')
  ok(m('/articles/feed', '/articles/\0') === null, 'a part the code fills in never stands for a literal of the route')
  ok(m(`${UNKNOWN}/items/`, '/items') === null && m(`/api/${UNKNOWN}/items`, '/api/items') === null && m(`${UNKNOWN}/items/`, '/api/v1/items')?.wild === 2, 'a part the code computes stands for one segment or more, never none')
  ok(joinPath('/api', '/') === '/api/' && joinPath('', '') === '/' && joinPath('/api/', 'users') === '/api/users' && joinPath(UNKNOWN, '/me') === `${UNKNOWN}/me`, 'prefixes join with one slash')
}

// ── 1b · one file's declarations, for the frameworks no fixture repository holds ──
console.log('\n1b · declarations, file by file')
{
  const { loadRuntime } = await import('../lib/deps.mjs')
  const { extract } = await import('../lib/extract.mjs')
  const { extractRoutes, mayHoldRoutes } = await import('../lib/routes.mjs')
  const rt = await loadRuntime({ install: false })
  const read = async (lang, rel, src) => { const p = await rt.parserFor(lang); const t = p.parse(src); try { const r = extract(t, lang, false); return extractRoutes(t, lang, rel, r) || { routes: [], refs: [], scopes: [], mounts: [] } } finally { t.delete() } }
  const rows = (f) => f.routes.map((r) => `${r.method} ${r.path} ${r.handler ? `${r.handler.qual ? r.handler.qual + '.' : ''}${r.handler.name}` : '-'}${r.middleware.length ? ` [${r.middleware.join(',')}]` : ''}`)
  const koa = await read('javascript', 'src/r.js', "const Router = require('@koa/router')\nconst router = new Router({ prefix: '/api' })\nrouter.get('/users', auth, list)\n")
  ok(rows(koa).includes('GET /users list [auth]') && koa.scopes.some((x) => x.prefix === '/api'), `koa: new Router({ prefix }), its prefix the router's (${rows(koa)})`)
  ok(koa.scopes[0]?.factory === 'router', 'koa: … a router nothing mounts here (its prefix composed later, under {…} when nothing mounts it)')
  const hono = await read('typescript', 'src/h.ts', "import { Hono } from 'hono'\nconst app = new Hono()\nconst books = new Hono()\nbooks.get('/:id', (c) => c.json({}))\napp.route('/books', books)\n")
  ok(rows(hono).includes('GET /:id -') && hono.mounts.some((m) => m.prefix === '/books' && m.child.var), `hono: a sub-app and app.route('/books', sub) as a mount (${rows(hono)})`)
  const fst = await read('javascript', 'src/f.js', "const fastify = require('fastify')()\nfastify.route({ method: ['GET', 'HEAD'], url: '/items/:id', preHandler: [auth], handler: getItem })\nfastify.register(require('./admin'), { prefix: '/admin' })\n")
  ok(rows(fst).includes('GET,HEAD /items/:id getItem [auth]'), `fastify: the object form (${rows(fst)})`)
  const express = await read('javascript', 'src/e.js', "const express = require('express')\nconst app = express()\napp.use(express.json())\napp.get(['/a', '/b'], h)\n")
  ok(rows(express).includes('GET /a h [express.json(…)]') && rows(express).includes('GET /b h [express.json(…)]'), `express: an array of paths, the app's use() before them as middleware (${rows(express)})`)
  const chi = await read('go', 'main.go', 'package main\nimport "github.com/go-chi/chi/v5"\nfunc routes() {\n\tr := chi.NewRouter()\n\tr.Use(Logger)\n\tr.Route("/articles", func(r chi.Router) {\n\t\tr.With(Paginate).Get("/", ListArticles)\n\t\tr.Post("/", CreateArticle)\n\t})\n}\n')
  ok(rows(chi).includes('GET / ListArticles [Logger,Paginate]') && rows(chi).includes('POST / CreateArticle [Logger]'), `chi: r.Route's closure, r.With(mw), the router's Use(mw) before them (${rows(chi)})`)
  ok(chi.scopes.some((s) => s.prefix === '/articles' && s.key.startsWith('p:')), 'chi: … the closure\'s router under /articles')
  const gorilla = await read('go', 'main.go', 'package main\nimport "github.com/gorilla/mux"\nfunc routes() {\n\tr := mux.NewRouter()\n\ts := r.PathPrefix("/api").Subrouter()\n\ts.HandleFunc("/users/{id}", GetUser).Methods("GET", "PUT")\n}\n')
  ok(rows(gorilla).includes('GET,PUT /users/{id} GetUser') && gorilla.scopes.some((x) => x.prefix === '/api'), `gorilla: .Methods(…), PathPrefix(…).Subrouter() (${rows(gorilla)})`)
  const nethttp = await read('go', 'main.go', 'package main\nimport "net/http"\nfunc routes() {\n\tmux := http.NewServeMux()\n\tmux.HandleFunc("GET /items/{id}", getItem)\n\thttp.HandleFunc("/health", health)\n}\n')
  ok(rows(nethttp).includes('GET /items/{id} getItem') && rows(nethttp).includes('ANY /health health'), `net/http: a method in the pattern, the default mux (${rows(nethttp)})`)
  const echo = await read('go', 'main.go', 'package main\nimport "github.com/labstack/echo/v4"\nfunc routes() {\n\te := echo.New()\n\tg := e.Group("/admin")\n\tg.GET("/users", listUsers, requireAdmin)\n}\n')
  ok(rows(echo).includes('GET /users listUsers [requireAdmin]') && echo.scopes.some((x) => x.prefix === '/admin'), `echo: its middleware after the handler, a group (${rows(echo)})`)
  const client = await read('go', 'client.go', 'package main\nimport "net/http"\nfunc load() {\n\thttp.Get("/api/items")\n}\n')
  ok(!client.routes.length && client.refs.length === 1 && client.refs[0].method === 'GET', 'go: http.Get(url) is a call site, not a route')
  const flask = await read('python', 'app.py', "from flask import Flask, Blueprint\napp = Flask(__name__)\nbp = Blueprint('admin', __name__, url_prefix='/admin')\n\n@bp.route('/users', methods=['GET', 'POST'])\n@login_required\ndef users():\n    pass\n\napp.register_blueprint(bp)\n")
  ok(rows(flask).includes('GET,POST /users users [login_required]') && flask.scopes.some((s) => s.prefix === '/admin'), `flask: a blueprint's url_prefix, methods=, another decorator as middleware (${rows(flask)})`)
  const drf = await read('python', 'api/urls.py', "from rest_framework.routers import DefaultRouter\nrouter = DefaultRouter()\nrouter.register(r'articles', ArticleViewSet)\nurlpatterns = [path('api/', include(router.urls))]\n")
  ok(rows(drf).includes('ANY /articles/ ArticleViewSet') && rows(drf).includes('ANY /articles/{pk}/ ArticleViewSet') && drf.mounts.some((m) => m.prefix === '/api/'), `django rest framework: a viewset's list and detail routes, included (${rows(drf)})`)
  const axios = await read('typescript', 'src/api.ts', "import axios from 'axios'\nexport const add = (data) => axios.post('/api/items', data)\n")
  ok(!axios.routes.length && axios.refs[0]?.method === 'POST', 'a client call with data is a call site, not a route')
  const nav = await read('tsx', 'src/x.tsx', "export function A({ navigation }) { return <Link screen=\"Profile\" /> }\n")
  ok(nav.refs.some((r) => r.named && r.kind === 'screen'), '<Link screen="X"> names a screen')

  // methods= as a tuple, a set, one string (Flask, FastAPI)
  const flaskT = await read('python', 'app.py', "from flask import Blueprint\nbp = Blueprint('a', __name__)\n\n@bp.route('/a', methods=('POST',))\ndef a():\n    pass\n\n@bp.route('/b', methods={'PUT'})\ndef b():\n    pass\n\n@bp.route('/d', methods=('DELETE'))\ndef d():\n    pass\n\nbp.add_url_rule('/c', view_func=c, methods=('PATCH', 'PUT'))\n")
  ok(['POST /a a', 'PUT /b b', 'DELETE /d d', 'PATCH,PUT /c c'].every((x) => rows(flaskT).includes(x)), `flask: methods= as a tuple, a set or one string (${rows(flaskT)})`)
  // a generated client's object-argument calls: the method is the callee's
  const gen = await read('typescript', 'src/client/sdk.gen.ts', "export const readItems = () => (options?.client ?? client).get<A, B>({ responseType: 'json', url: '/api/v1/items/' })\nexport const addItem = () => client.post({ url: '/api/v1/items/' })\n")
  ok(gen.refs.map((r) => `${r.kind}/${r.method}`).join(' ') === 'http/GET http/POST', `a generated client's client.get<…>({ url }) and client.post({ url }) state their method (${gen.refs.map((r) => `${r.kind}/${r.method}`).join(' ')})`)
  // a file router's declarations, a generated route tree, a URL in a type: no call site
  const tan = await read('tsx', 'src/routes/items.tsx', "import { createFileRoute, createRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/_layout/items')({ component: Items })\nexport const About = createRoute({ getParentRoute: () => Root, path: '/about/team' })\n")
  ok(!tan.refs.length, `TanStack createFileRoute('/x') and createRoute({ path }) are declarations, no call site (${tan.refs.length})`)
  const tree = await read('typescript', 'src/routeTree.gen.ts', "const R = X.update({ id: '/items/all', path: '/items/all' } as any)\nexport interface ByPath { '/items/all': typeof R }\n")
  ok(!tree.refs.length, 'a generated route tree (routeTree.gen.ts) holds no call site')
  const types = await read('typescript', 'src/client/types.gen.ts', "export type ReadItemsData = { url: '/api/v1/items/' }\n")
  ok(!types.refs.length, 'a URL in a type (a string literal type) is no call site')
  const e2e = await read('typescript', 'tests/items.spec.ts', "test('x', async ({ page }) => { await page.goto('/items/all') })\nit('y', () => { cy.visit('/login/now') })\n")
  ok(e2e.refs.length === 2 && e2e.refs.every((r) => r.kind === 'screen'), `Playwright page.goto and Cypress cy.visit are navigation, not HTTP (${e2e.refs.map((r) => r.kind)})`)
  // Go table-driven tests: a method and a URL side by side in one test case
  const table = await read('go', 'users/unit_test.go', 'package users\n\nimport (\n\t"fmt"\n\t"net/http"\n)\n\nvar tests = []struct {\n\turl, body string\n\tmethod    string\n}{\n\t{"/api/users/login", "{}", "POST"},\n}\n\nvar keyed = []tc{{Method: http.MethodPut, Path: "/api/user/me"}}\nvar loose = []string{"/api/profiles/x"}\n\nfunc T(slug string) {\n\thttp.NewRequest("DELETE", fmt.Sprintf("/api/articles/%s", slug), nil)\n}\n')
  ok(table.refs.map((r) => `${r.line}:${r.kind}/${r.method}`).join(' ') === '12:http/POST 15:http/PUT 16:any/null 19:http/DELETE', `go: a table-driven test's method paired with its URL, by position or by key; fmt.Sprintf passes the URL on (${table.refs.map((r) => `${r.line}:${r.kind}/${r.method}`).join(' ')})`)
  // Rails: %i[…], a bare action inside resources, member; a redirect is a GET
  const rails = await read('ruby', 'config/routes.rb', "Rails.application.routes.draw do\n  resources :articles, except: %i[index new edit update destroy] do\n    post \"archive\"\n    member do\n      get :preview\n    end\n  end\n  resources :tags, only: %i[edit]\nend\n")
  ok(['POST /articles articles.create', 'GET /articles/:id articles.show', 'POST /articles/:article_id/archive articles.archive', 'GET /articles/:id/preview articles.preview', 'GET /tags/:id/edit tags.edit'].every((x) => rows(rails).includes(x)) && rows(rails).length === 5, `rails: %i[…] in only:/except:, a bare action inside resources maps to its controller (${rows(rails)})`)
  const redirect = await read('ruby', 'app/controllers/a_controller.rb', 'class AController\n  def x\n    redirect_to "/login/now"\n  end\nend\n')
  ok(redirect.refs[0]?.kind === 'http' && redirect.refs[0]?.method === 'GET', 'rails: redirect_to "/x" is a GET')
  // React Navigation: getComponent, and a static config's require('./X').default
  const rn = await read('tsx', 'src/Navigation.tsx', "export function N() {\n  return <Stack.Screen name=\"Profile\" getComponent={() => ProfileScreen} />\n}\nexport const S = createStackNavigator({ screens: { Feed: { getComponent: () => require('./Feed').default } } })\n")
  ok(rn.routes.find((r) => r.path === 'Profile')?.handler?.name === 'ProfileScreen' && rn.routes.find((r) => r.path === 'Feed')?.handler?.module === './Feed', 'react-navigation: getComponent={() => X}, getComponent: () => require(\'./X\').default')
  // Expo Router: a screen is a .tsx/.jsx/.ts/.js file exporting a default component
  const cfg = await read('typescript', 'app/config/index.ts', 'const Config = { api: 1 }\nexport default Config\n')
  const i18n = await read('typescript', 'app/i18n/en.ts', 'export default { hello: 1 } as const\n')
  const home = await read('tsx', 'app/home.tsx', 'export default function Home() {\n  return null\n}\n')
  const mjs = await read('javascript', 'app/tool.mjs', 'export default function Tool() {}\n')
  ok(!cfg.routes.length && !i18n.routes.length && home.routes.length === 1 && !mjs.routes.length, 'expo: a default export that is an object is no screen, nor an .mjs file')
  // a declaration's path is its template only: no scheme, host, credentials, query or fragment; a
  // segment shaped like a credential is {…}; a Rails `to:` that is a URL is no handler
  const { routePath } = await import('../lib/routes.mjs')
  const rp = ['https://u:canary-route-50@h.example.com/new?x=canary-route-51', '/users/:id?', '/users/:id?/x', '/x?token=canary-route-52', '/a#canary-route-53', '//cdn.example.com/x', 'u:canary-route-54@host/x', '/hooks/AbCdEf1234567890XyZw12/x', '/k/sk_live_canary', '/api/{…}/x', '/@me', '/'].map(routePath)
  ok(JSON.stringify(rp) === JSON.stringify(['/new', '/users/:id?', '/users/:id?/x', '/x', '/a', '/x', '/x', '/hooks/{…}/x', '/k/{…}', '/api/{…}/x', '/@me', '/']), `routePath: the path template only, an optional parameter kept (${rp.join(' ')})`)
  const urls = await read('javascript', 'src/u.js', "const express = require('express')\nconst app = express()\nconst r = express.Router()\napp.get('https://admin:canary-route-55@api.example.com/v1/items?key=canary-route-56#canary-route-57', h)\napp.use('http://canary-route-58.example.com/mnt?k=canary-route-59', r)\nr.get('/webhook/ZxCvBnM1234567890QwErTy', w)\n")
  ok(rows(urls).includes('GET /v1/items h') && rows(urls).includes('GET /webhook/{…} w') && urls.mounts.some((m) => m.prefix === '/mnt') && !/canary-route|example\.com|ZxCvBnM/.test(JSON.stringify(urls)), `express: a route or a mount written as a URL keeps its path alone; a credential-shaped segment is {…} (${rows(urls)})`)
  const railsUrl = await read('ruby', 'config/routes.rb', "Rails.application.routes.draw do\n  get '/old', to: redirect('https://u:canary-route-60@h/new?x=canary-route-61')\n  get '/p', to: 'https://u:canary-route-62@h/#canary'\n  get '/q', to: 'posts#show'\n  get 'https://canary-route-63.example.com/r?x=1', to: 'admin/posts#index'\nend\n")
  ok(rows(railsUrl).includes('GET /p -') && rows(railsUrl).includes('GET /q posts.show') && rows(railsUrl).includes('GET /r admin/posts.index') && !/canary/.test(JSON.stringify(railsUrl.routes)), `rails: a \`to:\` that is a URL is no handler; a path written as a URL keeps its path (${rows(railsUrl)})`)
  // the indexer's pre-check (mayHoldRoutes) skips the walk of a file that can hold nothing: every
  // fixture file of every test reads the same with it as without it
  const { readdirSync, statSync } = await import('node:fs')
  const { langOf, LANGS } = await import('../lib/langs.mjs')
  const all = (d) => readdirSync(d).flatMap((x) => { const p = path.join(d, x); return statSync(p).isDirectory() ? all(p) : [p] })
  const FIX = path.join(HERE, 'fixtures')
  let files = 0, skippedN = 0
  const differ = []
  for (const abs of all(FIX)) {
    const rel = path.relative(FIX, abs).split(path.sep).join('/'), lang = langOf(rel)
    if (!lang || lang === 'other' || LANGS[lang]?.hand) continue
    const p = await rt.parserFor(lang)
    if (!p) continue
    const src = readFileSync(abs, 'utf8'), t = p.parse(src)
    try {
      const r = extract(t, lang, false, rel)
      files++
      if (!mayHoldRoutes(lang, rel, src)) skippedN++
      if (JSON.stringify(extractRoutes(t, lang, rel, r)) !== JSON.stringify(extractRoutes(t, lang, rel, r, src))) differ.push(rel)
    } finally { t.delete() }
  }
  ok(files > 100 && skippedN > 0 && !differ.length, `the walk's pre-check: ${skippedN} of ${files} fixture files skipped, none reading differently${differ.length ? ` (${differ.slice(0, 5).join(', ')})` : ''}`)
  ok(!mayHoldRoutes('typescript', 'src/a.ts', "import { x } from './a/b'\nexport const y = x(1)\n") && mayHoldRoutes('typescript', 'src/a.ts', "export const u = '/api/' + id\n") && mayHoldRoutes('typescript', 'src/a.ts', 'navigation.navigate(name)\n') && mayHoldRoutes('python', 'blog/urls.py', 'urlpatterns = []\n'), 'the pre-check: an import\'s path is no URL; a string with a slash, a navigation call, a urls.py are walked')
  // what guards a navigation: the conditions around it, before it, and what sets it off (navguard.mjs)
  const g = await read('tsx', 'app/x.tsx', [
    "import { router, Link } from 'expo-router'",
    'export default function X({ user, role, list, token }) {',
    '  if (!user) return <Link href="/sign-in">Sign in</Link>',
    "  const go = () => { try { router.push('/a') } catch (e) { router.replace('/oops') } }",
    "  switch (role) { case 'admin': router.push('/admin'); break; default: router.push('/home') }",
    "  if (token === 'https://h.example/x?k=canary-guard-1') router.push('/b')",
    '  return <View>{list.length > 0 ? <Link href="/list">See all</Link> : <Link href="/empty">Nothing</Link>}{user.isPro && <Link href="/pro">Pro</Link>}<Button title="Go" onPress={go} /></View>',
    '}',
  ].join('\n'))
  const gl = (ln, i = 0) => g.refs.filter((r) => r.line === ln && r.guard)[i]?.guard
  const eq = (got, want, msg) => ok(JSON.stringify(got) === JSON.stringify(want), `${msg} (${JSON.stringify(got)})`)
  eq(gl(3), { when: ['!user'], on: 'press of <Link "Sign in">', by: 'user' }, 'guard: an `if` around a link, the link\'s text the trigger')
  eq(gl(4, 0), { when: ['user'], on: 'onPress of <Button "Go">', by: 'user' }, 'guard: an early exit before it (`if (!user) return` → user), and the button whose handler holds it (`onPress={go}`)')
  eq(gl(4, 1)?.when, ['user', 'on error'], 'guard: in a catch, on error')
  eq([gl(5, 0)?.when, gl(5, 1)?.when], [['user', "role is 'admin'"], ['user', 'role is none of its cases']], 'guard: a switch case, and its default')
  eq(gl(6)?.when, ['user', "token === '…'"], 'guard: a string literal that is no short word (a URL, a token) is never kept')
  // a tab bar: each tab a press from the screens under its layout, unless its options hide its button
  const tb = await read('tsx', 'app/(app)/(tabs)/_layout.tsx', [
    "import { Tabs } from 'expo-router'",
    'export default function TabLayout({ admin }) {',
    '  return (',
    '    <Tabs>',
    "      <Tabs.Screen name=\"index\" options={{ title: 'Discover' }} />",
    '      {admin && <Tabs.Screen name="admin" />}',
    "      <Tabs.Screen name=\"search\" options={{ tabBarItemStyle: { display: 'none' } }} />",
    '      <Tabs.Screen name="hidden" options={{ href: null }} />',
    '    </Tabs>',
    '  )',
    '}',
  ].join('\n'))
  const tab = (ln) => tb.refs.filter((r) => r.line === ln)
  eq(tab(5).map((r) => [r.toks.length, r.groups.length, r.guard]), [[0, 2, { when: [], on: 'press of <Tab "Discover">', by: 'user' }]], 'a tab: a press of its title, to its group\'s screen (`index` is the root of `(app)/(tabs)`)')
  eq(tab(6).map((r) => r.guard), [{ when: ['admin'], on: 'press of <Tab "admin">', by: 'user' }], 'a tab shown only under a condition keeps it')
  eq([tab(7).length, tab(8).length, tb.routes.length], [0, 0, 0], 'a tab its options hide (`href: null`, an item styled `display: none`) is no way the user goes; a layout\'s tab is no screen')
  eq([gl(7, 0)?.when, gl(7, 1)?.when, gl(7, 2)?.when], [['user', 'list.length > 0'], ['user', '!(list.length > 0)'], ['user', 'user.isPro']], 'guard: a ternary\'s branches, and `cond && <Link/>`')
  ok(!JSON.stringify(g.refs).includes('canary-guard'), 'guard: no literal of a condition reaches the index')

  // a path the code compares with where the user is reads the route, never goes to it: no call site
  const refsOf = (f) => f.refs.map((r) => `${r.line} ${r.kind} ${r.method || '-'} ${r.toks.length}`)
  const cmp = await read('typescript', 'hooks/use-where.ts', [
    "import { usePathname, router } from 'expo-router'",
    'export function useWhere(id: string, q: string) {',
    '  const pathname = usePathname()',
    "  if (pathname === '/details' && q === id) return 'details'",
    '  if (pathname === `/chat/${id}`) return \'chat\'',
    "  if ('/settings' !== pathname || pathname == ('/menu')) return null",
    "  if (pathname.startsWith('/search') || pathname.endsWith('/edit') || pathname.includes('/admin/')) return 'tool'",
    '  switch (pathname) {',
    "    case '/profile': return 'profile'",
    '  }',
    "  router.push('/details')",
    '}',
  ].join('\n'))
  eq(refsOf(cmp), ['11 screen - 1'], 'a path compared with where the user is (`===`, `!==`, `==`, a template, a switch case, startsWith, endsWith, includes) is no call site; the push beside them is')
  const cmpPy = await read('python', 'app/mw.py', "def guard(request):\n    if request.path == '/login' or request.path.startswith('/static/'):\n        return None\n    return redirect('/login')\n")
  eq(refsOf(cmpPy), ['4 http GET 1'], 'python: a path compared (`==`, startswith) is no call site; the redirect is')
  const cmpGo = await read('go', 'mw.go', 'package main\nimport (\n\t"net/http"\n\t"strings"\n)\nfunc guard(r *http.Request) bool {\n\treturn r.URL.Path == "/login" || strings.HasPrefix(r.URL.Path, "/static/")\n}\n')
  eq(refsOf(cmpGo), [], 'go: a path compared (`==`, strings.HasPrefix) is no call site')
  // the same in each grammar the walk reads: an equality, a string's test (a method or a function), a
  // list the path is looked up in, a case label. Only the last line's path, a value, stays a ref
  const linesOf = (f) => f.refs.map((r) => r.line)
  const cmpEach = [
    ['typescript', 'hooks/use-tab-bar.ts', [
      'export function useTabBar(pathname: string, go: (p: string) => void) {',
      "  if (['/chat', '/settings'].includes(pathname)) return false",
      "  if (pathname.match('/onboarding/') || ['/a', '/b'].indexOf(pathname) >= 0) return false",
      "  go('/home')",
      '}',
    ], [4]],
    ['python', 'app/guard.py', [
      'def guard(request):',
      "    if request.path in ('/login', '/signup') or '/static/' in request.path:",
      '        return None',
      "    if request.path not in ['/health'] or request.path.startswith(('/admin', '/staff')):",
      '        return None',
      "    return redirect('/login')",
    ], [6]],
    ['java', 'src/main/java/app/Guard.java', [
      'class Guard {',
      '  String next(String p) {',
      '    if ("/login".equals(p) || p.equalsIgnoreCase("/signup") || p.startsWith("/static/")) return null;',
      '    if (List.of("/health", "/ready").contains(p)) return null;',
      '    switch (p) { case "/admin": return null; default: break; }',
      '    return "/login";',
      '  }',
      '}',
    ], [6]],
    ['kotlin', 'src/main/kotlin/Guard.kt', [
      'fun next(p: String): String? {',
      '    if (p == "/login" || p.startsWith("/static/")) return null',
      '    if (p in setOf("/health", "/ready") || listOf("/a").contains(p)) return null',
      '    when (p) {',
      '        "/admin" -> return null',
      '    }',
      '    return "/login"',
      '}',
    ], [7]],
    ['csharp', 'Guard.cs', [
      'class Guard {',
      '  string Next(string p) {',
      '    if (p == "/login" || p.StartsWith("/static/") || p.Equals("/signup")) return null;',
      '    if (new[] { "/health", "/ready" }.Contains(p)) return null;',
      '    switch (p) { case "/admin": return null; }',
      '    return p switch {',
      '      "/staff" => null,',
      '      _ => "/login",',
      '    };',
      '  }',
      '}',
    ], [8]],
    ['ruby', 'app/guard.rb', [
      'def next_path(p)',
      "  return nil if p == '/login' || p.start_with?('/static/')",
      "  return nil if ['/health', '/ready'].include?(p)",
      '  case p',
      "  when '/admin' then return nil",
      '  end',
      "  redirect_to('/login')",
      'end',
    ], [7]],
    ['php', 'src/guard.php', [
      '<?php',
      'function next_path($p) {',
      "  if ($p === '/login' || str_starts_with($p, '/static/')) return null;",
      "  if (in_array($p, ['/health', '/ready'])) return null;",
      "  switch ($p) { case '/admin': return null; }",
      "  return '/login';",
      '}',
    ], [6]],
    ['swift', 'Sources/Guard.swift', [
      'func nextPath(_ p: String) -> String? {',
      // one test an `if`: Swift's grammar reads `p == "/a" || q` as `p == ("/a" || q)`
      '    if p == "/login" { return nil }',
      '    if p.hasPrefix("/static/") { return nil }',
      '    if ["/health", "/ready"].contains(p) { return nil }',
      '    switch p {',
      '    case "/admin": return nil',
      '    default: break',
      '    }',
      '    return "/login"',
      '}',
    ], [9]],
    ['rust', 'src/guard.rs', [
      'fn next_path(p: &str) -> Option<&\'static str> {',
      '    if p == "/login" || p.starts_with("/static/") { return None; }',
      '    if ["/health", "/ready"].contains(&p) { return None; }',
      '    match p { "/admin" => return None, _ => {} }',
      '    Some("/login")',
      '}',
    ], [5]],
  ]
  for (const [lang, rel, src, want] of cmpEach) eq(linesOf(await read(lang, rel, src.join('\n') + '\n')), want, `${lang}: a path compared, tested or looked up in a list is no call site; the path the code goes to is`)
  // a URL with a scheme and a host is another site's, never a screen of this app: an HTTP call at most
  const ext = await read('tsx', 'components/StoreBadge.tsx', [
    "import { Linking } from 'react-native'",
    "import { Link, router } from 'expo-router'",
    "const STORE_URL = 'https://store.example.com/search?term=shop'",
    'export function StoreBadge() {',
    "  const help = () => router.push('https://help.example.com/search')",
    '  return <><Button title="Get the app" onPress={() => Linking.openURL(STORE_URL)} /><Link href="https://example.com/search">Site</Link><Button title="Help" onPress={help} /></>',
    '}',
    "export const load = () => fetch('https://api.example.com/search')",
  ].join('\n'))
  eq(refsOf(ext), ['3 http - 1', '8 http - 1'], 'a URL with a scheme and a host: never a screen (a link, a push or a constant), an HTTP call where it may be one')
}

// ── 2 · the fixtures ──
console.log('\n2 · fixtures/routes: one repository per framework')
const SANDBOX = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-routes-')))
const P = path.join(SANDBOX, 'routes')
cpSync(path.join(HERE, 'fixtures', 'routes'), P, { recursive: true, filter: (src) => !src.split(path.sep).includes('.grimoire') })
for (const repo of ['express', 'nest', 'fastapi', 'spring', 'gin', 'rails', 'django', 'next', 'expo', 'rnav', 'expo2']) {
  const d = path.join(P, repo)
  git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
}
const q = (tool, args = {}) => call(`graph_${tool}`, args, { root: P })
const answers = []
const ask = async (tool, args) => { const a = await q(tool, args); answers.push(a); return a }
await q('index')
const all = await ask('routes', { limit: 200 })
has(all, 'Routes (63: 44 http, 19 screen)', 'graph_routes: every route, by kind')

// Express: a mounted router, a `.route()` chain, middleware, a test and a client by URL
has(all, 'GET /api/books/  → listBooks  express/src/controllers/books.js:3', 'express: a router mounted at a prefix (`app.use(\'/api/books\', router)`, the router from another file), its handler imported')
has(all, 'PUT /api/books/:id/cover  → updateCover', 'express: a `.route(\'/x\').put(…)` chain')
has(all, 'GET /health  → inline', 'express: an inline handler is no definition, said so')
const cover = await ask('routes', { query: 'PUT /api/books/:id/cover' })
has(cover, 'middleware (where the syntax shows it): auth.required', 'express: the middleware before the handler')
has(cover, 'express/test/books.test.js:11  in testCover  (template)  test', 'express: a test reaching the route by a concatenated URL')
const one = await ask('routes', { query: '/api/books/:id', method: 'GET' })
has(one, 'express/src/client.js:2  in fetchBook  (template)', 'express: a client\'s template literal URL, with the method its options state')
const list = await ask('routes', { query: 'GET /api/books/' })
has(list, 'express/test/books.test.js:6  at file level  (exact)  test', 'express: supertest\'s `request(app).get(\'/api/books\')` (trailing slash aside)')

// NestJS: the controller's prefix, each method's decorator, the global prefix, guards
has(all, 'GET /api/cats/:id  → CatsController.findOne  nest/src/cats/cats.controller.ts:15', 'nest: @Controller + @Get(\':id\') under setGlobalPrefix(\'api\'), the decorated method its handler')
const nestPost = await ask('routes', { query: 'POST /api/cats' })
has(nestPost, 'middleware (where the syntax shows it): AuthGuard', 'nest: @UseGuards on the method')
has(await ask('routes', { query: '/api/cats/:id' }), 'nest/test/cats.e2e-spec.ts:5  at file level  (template)  test', 'nest: an e2e test by URL')

// FastAPI: APIRouter(prefix=…), include_router(…, prefix=a constant) as {…}, a test and a generated client
const me = await ask('routes', { query: '/users/me', method: 'GET' })
has(me, `GET ${UNKNOWN}/users/me  (http, python)`, 'fastapi: the router\'s prefix, under a prefix the code computes (settings.API_V1_STR) kept as {…}')
has(me, 'fastapi/backend/tests/api/routes/test_users.py:5  in test_get_users_me  (prefix unknown)  test', 'fastapi: a test\'s f-string URL, its leading constant an unknown prefix (never exact)')
has(me, 'fastapi/frontend/src/client/sdk.gen.ts:5  in UsersService.readUserMe  (prefix unknown)', 'fastapi: a generated client\'s `{ method, url }`')
const patch = await ask('routes', { query: '/users/me', method: 'PATCH' })
lacks(patch, 'sdk.gen.ts', 'fastapi: a client call stating GET does not reach the PATCH route')
has(patch, 'middleware (where the syntax shows it): get_current_user', 'fastapi: dependencies=[Depends(x)]')
has(all, `GET ${UNKNOWN}/items/  → read_items`, 'fastapi: include_router(items.router, prefix="/items")')
const items = await ask('routes', { query: '/items/', repo: 'fastapi' })
has(items, 'callers in code (1):\n      fastapi/frontend/src/client/sdk.gen.ts:11  in UsersService.readItems  (prefix unknown)', 'fastapi: a generated client\'s client.get<…>({ url }) reaches the GET route, its method the callee\'s')
has(items, 'fastapi/frontend/src/client/sdk.gen.ts:16  in UsersService.createItem  (prefix unknown)', '… client.post({ url }) the POST route')
for (const f of ['routes/items.tsx', 'routeTree.gen.ts', 'types.gen.ts', 'items.spec.ts', 'Sidebar.tsx']) lacks(items, f, `fastapi: no frontend page path reaches an API route under a computed prefix (${f}: a file router's declaration, a generated route tree, a type, a browser test, a bare '/items')`)

// Spring: class @RequestMapping + method mappings
has(all, 'GET /api/owners/{ownerId}  → OwnerController.show', 'spring: @RequestMapping on the class + @GetMapping("/{ownerId}")')
has(all, 'POST /api/owners/{ownerId}/pets  → OwnerController.addPet', 'spring: @RequestMapping(value, method = RequestMethod.POST)')
const owner = await ask('routes', { query: 'GET /api/owners/{ownerId}' })
has(owner, 'spring/src/test/java/org/clinic/owner/OwnerControllerTests.java:8  in OwnerControllerTests.showOwner  (template)  test', 'spring: MockMvc\'s get("/api/owners/{id}", 1)')
has(await ask('routes', { query: 'POST /api/owners' }), 'middleware (where the syntax shows it): PreAuthorize', 'spring: an annotation beside the mapping')

// gin: groups passed to a register function in another package
has(all, 'GET /api/articles/  → ArticleList  gin/articles/routers.go:10', 'gin: r.Group("/api") → v1.Group("/articles") passed to a register function: the route composes through the call')
has(all, 'POST /api/users/login  → UsersLogin', 'gin: … in another package too')
const art = await ask('routes', { query: 'GET /api/articles/' })
has(art, 'gin/articles/unit_test.go:14  in TestArticleListEndpoint  (exact)  test', 'gin: the test hitting the URL with http.NewRequest')
has(await ask('routes', { query: 'POST /api/users/login' }), 'middleware (where the syntax shows it): AuthRequired', 'gin: a handler before the last is middleware')

// Rails: resources, nesting, member, namespace, root, a request spec
for (const [line, what] of [['GET /posts  → PostsController.index', 'index'], ['POST /posts  → PostsController.create', 'create'], ['GET /posts/new  → PostsController.new', 'new'], ['GET /posts/:id/edit  → PostsController.edit', 'edit'], ['GET /posts/:id  → PostsController.show', 'show'], ['PATCH,PUT /posts/:id  → PostsController.update', 'update'], ['DELETE /posts/:id  → PostsController.destroy', 'destroy']]) has(all, line, `rails: resources :posts → ${what}`)
has(all, 'POST /posts/:post_id/comments  → CommentsController.create', 'rails: nested resources, only:')
lacks(all, 'GET /posts/:post_id/comments  ', 'rails: … only the actions listed')
has(all, 'POST /posts/:id/publish  → PostsController.publish', 'rails: a member route')
has(all, 'GET /admin/photos/:id  → Admin.PhotosController.show', 'rails: a namespace, its controller in the module')
has(all, 'GET /  → PagesController.home', 'rails: root')
has(all, 'POST /posts/:post_id/archive  → PostsController.archive', 'rails: a bare action inside resources … do is the resource controller\'s action')
has(all, 'GET /tags  → index (not resolved)', 'rails: except: %i[…] read')
has(all, 'POST /tags  → create (not resolved)', '… the actions it leaves')
lacks(all, '/tags/', '… and none it names')
const postShow = await ask('routes', { query: 'GET /posts/:id' })
has(postShow, 'rails/app/controllers/posts_controller.rb:28  in PostsController.publish  (template)', 'rails: redirect_to "/x" is a GET call site')
has(postShow, 'rails/spec/requests/posts_spec.rb:13  at file level  (template, method unknown)  test', 'a URL stating no method tied between several methods: each linked, and said so')
has(await ask('routes', { query: 'POST /posts/:id/publish' }), 'rails/spec/requests/posts_spec.rb:9  at file level  (template)  test', 'rails: a request spec\'s interpolated URL')

// Django, Next.js
has(all, '* /blog/<int:pk>/  → PostDetail  django/blog/views.py:5', 'django: include("blog.urls") under ROOT_URLCONF, a class view\'s as_view()')
has(await ask('routes', { query: '/blog/<int:pk>/' }), 'django/blog/test_views.py:2  in test_detail  (template)  test', 'django: a test client\'s URL')
has(all, 'GET /api/users  → GET  next/app/api/users/route.ts:1', 'next: an App Router route file\'s exported GET')
has(all, '* /api/hello  → handler  next/pages/api/hello.ts:1', 'next: pages/api, its default export')
has(all, 'SCREEN /  → Home  next/app/page.tsx:1', 'next: an App Router page is a screen, in a package that uses Next')
has(all, 'SCREEN /about  → About  next/pages/about.tsx:3', 'next: a Pages Router page is a screen')
const lngBlog = await ask('routes', { query: '/[lng]/blog', repo: 'next' })
has(lngBlog, 'next/app/[lng]/welcome/page.tsx:4  in Welcome  (template)', "next: `redirect(`/${lng}/blog`)` (next/navigation) lands on the page")
has(lngBlog, 'next/pages/about.tsx:8  in BlogLink  (prefix unknown)', 'next: `<Link href="/blog">` lands on `/[lng]/blog`, a leading parameter the path leaves out (a locale a proxy adds)')
const locHome = await ask('impact', { target: 'nexti18n/src/app/[lng]/page.tsx' })
has(locHome, 'nexti18n/src/components/nav.tsx:4  in Nav  (prefix unknown)', 'next: `<Link href="/">` where the only home is `/[lng]` lands there (a locale a proxy adds)')
lacks(await ask('impact', { target: 'expo/app/(tabs)/index.tsx' }), 'nexti18n/', "a root link never reaches another repository's home")
lacks(all, 'e2e/pages', "a component under pages/ in a package that does not use Next (a test's page objects) is no screen")
has(await ask('impact', { target: 'next/app/page.tsx' }), 'next/pages/about.tsx:4  in About  (exact)', 'next: `<Link href="/">` is the root screen, the caller\'s own package\'s')
has(await ask('routes', { query: 'POST /api/users', repo: 'next' }), 'next/src/users.ts:7  in addUser  (exact)', 'next: fetch with { method: \'POST\' } reaches the POST route only')

// Expo Router: files are screens; groups, index, layouts, +not-found; API routes
has(all, 'SCREEN /  → Home  expo/app/(tabs)/index.tsx:3', 'expo: (tabs)/index.tsx is /')
has(all, 'SCREEN /post/[id]  → PostScreen  expo/app/post/[id].tsx:3', 'expo: [id] is a parameter, the default export the screen')
lacks(all, 'RootLayout', 'expo: _layout is a layout, not a route')
has(all, 'SCREEN /+not-found  → NotFound  expo/app/+not-found.tsx:3', 'expo: +not-found is the screen a link with no screen shows')
has(await ask('impact', { target: 'expo/app/(tabs)/settings.tsx' }), 'expo/app/(tabs)/_layout.tsx:7  in TabLayout', 'expo: a tab of the tab bar is a way to its screen')
lacks(all, 'SCREEN (tabs)', 'expo: a layout\'s <Stack.Screen name options> sets options for a file\'s screen, and is none itself')
has(await ask('impact', { target: 'expo/app/(tabs)/index.tsx' }), 'expo/app/+not-found.tsx:4  in NotFound  (exact)', 'expo: the not-found screen links home')
const person = await ask('impact', { target: 'expo/app/(people)/[id].tsx' }), place = await ask('impact', { target: 'expo/app/(places)/[id].tsx' })
has(person, 'expo/lib/links.ts:2  in personRoute', "expo: a helper's `{ pathname: '/(people)/[id]' }` is a navigation, wherever it is built")
lacks(person, 'expo/lib/links.ts:5', 'expo: two screens of one URL: the group a navigation names picks one (not this)')
has(place, 'expo/lib/links.ts:5  in placePath', 'expo: a path naming a group (`/(places)/${id}`) is a navigation, and its group picks the screen')
lacks(place, 'expo/lib/links.ts:2', 'expo: two screens of one URL: the group a navigation names picks one (not that)')
const post = await ask('routes', { query: '/post/[id]' })
has(post, 'expo/app/(tabs)/index.tsx:5  in Home  (template)', 'expo: <Link href={{ pathname: \'/post/[id]\' }}>')
has(post, 'expo/__tests__/home.test.tsx:4  at file level  (template)  test', 'expo: router.push(\'/post/42\') in a test')
has(await ask('routes', { query: '/profile/[user]' }), 'in openProfile  (template)', 'expo: router.push(`/profile/${user}`)')
has(await ask('routes', { query: '/settings', repo: 'expo' }), 'expo/app/(tabs)/index.tsx:14  in openSettings  (exact)', "expo: a path naming its groups (`router.push('/(tabs)/settings')`) is the screen's, as a screen's own path drops them")
const home = await ask('impact', { target: 'expo/app/(tabs)/index.tsx' })
has(home, 'expo/app/(tabs)/settings.tsx:4  in Settings.goHome  (exact)', "expo: a path of groups alone (`router.replace('/(tabs)')`) is the root screen")
lacks(home, 'expo2/', "expo: … the caller's own package's root, never another's")
const hello = await ask('routes', { query: '/api/hello', repo: 'expo' })
has(hello, 'GET /api/hello  (http, expo-router)', 'expo: an +api file is an HTTP route')
has(hello, 'expo/components/HelloButton.tsx:2  in HelloButton.load', 'expo: fetch(\'/api/hello\') reaches it')
lacks(await ask('routes', { query: '/api/hello', repo: 'next' }), 'HelloButton', 'a tie between repositories goes to the caller\'s own')

// React Navigation: screens by name, callers by name
has(all, 'SCREEN Demo  → DemoScreen  rnav/screens/DemoScreen.tsx:3', 'react-navigation: <Stack.Screen name component>')
has(all, 'SCREEN Help', 'react-navigation: a screen rendered by its child function')
has(all, 'SCREEN Settings  → SettingsScreen', 'react-navigation: a static config\'s screens')
const demo = await ask('routes', { query: 'Demo', kind: 'screen' })
has(demo, 'rnav/screens/WelcomeScreen.tsx:3  in WelcomeScreen.goNext  (name)', 'react-navigation: navigation.navigate(\'Demo\')')
has(demo, 'rnav/__tests__/navigation.test.tsx:4  at file level  (name)  test', 'react-navigation: … from a test')
has(await ask('routes', { query: 'Settings', kind: 'screen' }), 'rnav/screens/DemoScreen.tsx:5  in DemoScreen.back  (name)', 'react-navigation: a nested { screen: \'Settings\' }')
const screens = await ask('routes', { kind: 'screen' })
has(screens, 'SCREEN Profile  → ProfileScreen  rnav/screens/ProfileScreen.tsx:1  · 1 caller(s)', 'react-navigation: getComponent={() => ProfileScreen}')
has(screens, 'SCREEN Notifications  → screens/NotificationsScreen.tsx  rnav/screens/NotificationsScreen.tsx  · 1 caller(s)', 'react-navigation: getComponent: () => require(\'./X\').default is that file')
has(await ask('impact', { target: 'rnav/screens/ProfileScreen.tsx:1' }), 'WelcomeScreen.openProfile:5  d1 [route]', 'impact on a getComponent screen: the code navigating to it')
// Expo Router: one root per package, a default component
lacks(screens, 'theme', 'expo: a default export that is no component (a theme object) is no screen')
has(screens, 'SCREEN /  → Start  expo2/src/app/index.tsx:1', 'expo: a package starting at expo-router/entry serves src/app')
lacks(screens, 'Legacy', 'expo: … and not its app/ folder too (one root per package)')

// ── 3 · the other tools use them ──
console.log('\n3 · impact, symbol, overview, diff')
const imp = await ask('impact', { target: 'read_user_me' })
has(imp, 'UsersService.readUserMe:4  d1 [route]', 'impact: the client calling the route reaches its handler')
has(imp, 'Routes it handles (1', 'impact: the route it handles')
has(imp, 'test_get_users_me  function test  fastapi/backend/tests/api/routes/test_users.py:4  d1', 'impact: a test calling the route is a test on the path')
const scr = await ask('impact', { target: 'expo/app/post/[id].tsx' })
has(scr, 'Home:3  d1 [route]', 'impact on a screen file: the code navigating to it')
has(scr, 'SCREEN /post/[id]', 'impact on a screen file: its route')
const dm = await ask('impact', { target: 'DemoScreen' })
lacks(dm, 'rnav/App.tsx  :13', 'impact: the route\'s declaration naming the screen is no unexplained mention')
const sym = await ask('symbol', { symbol: 'ArticleList' })
has(sym, 'routes: GET /api/articles/', 'symbol: the routes it handles')
has(sym, 'test files reaching it 1', 'symbol: the test reaching it by URL counts')
const ov = await ask('overview', { repo: 'gin' })
has(ov, 'routes: 4 http · top prefixes /api/articles (2), /api/users (2)', 'overview: route count and top prefixes')
has(ov, 'Route handlers and screens', 'overview: route handlers listed as entry points through HTTP')
const entries = ov.split('Entry points')[1].split('Route handlers')[0]
ok(!entries.includes('ArticleList'), 'overview: a handler is not among the plain entry points')
has(await ask('overview', { repo: 'gin' }), 'articles  1 file(s) · tests reach 100%', 'overview: a test reaching a handler by URL counts in test reach (with the handlers it passes as values, all of them)')

// graph_diff: the handler changed, its test reaches it only by URL
{
  const f = path.join(P, 'gin/articles/routers.go')
  writeFileSync(f, readFileSync(f, 'utf8').replace('gin.H{"articles": []string{}}', 'gin.H{"articles": []string{}, "count": 0}'))
  const d = await ask('diff', { base: 'HEAD', repo: 'gin' })
  has(d, '~ ArticleList  function  gin/articles/routers.go:10  body', 'diff: the handler changed')
  has(d, 'Routes these changes handle (1)', 'diff: the routes it handles')
  has(d, 'gin/articles/unit_test.go  (distance 1)', 'diff: the test calling its URL is a test to run')
  lacks(d.split('Changed code no test reaches')[1] || '', 'ArticleList', 'diff: … and the handler is not "no test reaches"')
  git(path.join(P, 'gin'), 'checkout', '-q', '--', '.')
}
// graph_diff: a route that the base served and the branch does not, while code still calls it
{
  // a handler removed from its controller: its route goes, the e2e test calling it stays
  const f = path.join(P, 'nest/src/cats/cats.controller.ts')
  const was = readFileSync(f, 'utf8')
  writeFileSync(f, was.replace("  @Get(':id')\n  findOne(@Param('id') id: string): string {\n    return id\n  }\n\n", ''))
  const d = await ask('diff', { base: 'HEAD', repo: 'nest' })
  has(d, '- CatsController.findOne  method', 'diff: the handler removed')
  has(d, 'Routes removed or moved (1)', 'diff: the route it served, gone')
  has(d, 'GET /api/cats/:id  was nest/src/cats/cats.controller.ts:14 → findOne  removed', '… its path composed as the index composes it (the global prefix)')
  has(d, 'caller  nest/test/cats.e2e-spec.ts:5  at file level  (template)  test', '… the test still calling it')
  has(d, 'Risk: high', '… a route still called and served by nothing: high risk')
  has(d, 'route GET /api/cats/:id removed is still named outside the lines this diff changed (1 place(s))', '… the reason')
  lacks(d, 'GET /api/cats  was', '… the routes left in the file are not lost')
  writeFileSync(f, was)
}
{
  // a route file moved: its URL changes with its folder, its callers stay on the old one
  const n = path.join(P, 'next')
  git(n, 'mv', 'app/api/users', 'app/api/people')
  const d = await ask('diff', { base: 'HEAD', repo: 'next' })
  has(d, 'Routes removed or moved (2)', 'diff: a route file moved, both its routes')
  has(d, 'GET /api/users  was next/app/api/users/route.ts:1 → GET  moved with its file (now GET /api/people, POST /api/people)', '… where it serves now')
  has(d, 'caller  next/src/users.ts:7  in addUser  (exact)', '… the POST call site still naming the old URL')
  has(d, 'caller  next/src/users.ts:2  in loadUsers  (exact)', '… and the GET one')
  has(d, 'Risk: high', '… high risk')
  git(n, 'reset', '-q', '--hard')
  // a route file removed whose URL another route still answers (a call site's own repository): no caller lost
  // a handler changed that only call sites reach (by URL) and no test: changed code with callers, untested
  const rf = path.join(n, 'app/api/users/route.ts')
  writeFileSync(rf, readFileSync(rf, 'utf8').replace('{ status: 201 }', '{ status: 202 }'))
  const c = await ask('diff', { base: 'HEAD', repo: 'next' })
  has(c, '~ POST  function  next/app/api/users/route.ts:5  body', 'diff: a route handler changed')
  has(c, 'Risk: medium: 1 changed definition(s) with callers and no test reaching them', 'diff: … its call sites by URL are callers (ROUTES_TO), and no test reaches it')
  git(n, 'checkout', '-q', '--', '.')
  git(n, 'rm', '-q', 'pages/api/hello.ts')
  const h = await ask('diff', { base: 'HEAD', repo: 'next' })
  has(h, '* /api/hello  was next/pages/api/hello.ts:1 → handler  removed with its file', 'diff: a route file removed')
  has(h, '0 caller(s), 0 in tests, 0 not changed by this diff', '… the call site naming its URL reaches another repository\'s route, as it did: not counted')
  lacks(h, 'Risk: high', '… so no high risk')
  git(n, 'reset', '-q', '--hard')
}

// ── 4 · incremental, and no literal ──
console.log('\n4 · incremental, literals')
{
  // a route added in one repository links a caller elsewhere whose file did not change
  const before = await q('routes', { query: '/api/books/:id/reviews' })
  has(before, 'No route matches', 'no reviews route yet')
  writeFileSync(path.join(P, 'express/src/client.js'), readFileSync(path.join(P, 'express/src/client.js'), 'utf8') + "\nasync function reviews(id) {\n  return fetch(`/api/books/${id}/reviews`)\n}\n")
  await q('index')
  const r = path.join(P, 'express/src/routes/books.js')
  writeFileSync(r, readFileSync(r, 'utf8').replace("router.get('/:id', getBook)", "router.get('/:id', getBook)\nrouter.get('/:id/reviews', getBook)"))
  const after = await q('routes', { query: '/api/books/:id/reviews' })
  has(after, 'express/src/client.js:9  in reviews  (template)', 'a new route links a caller in a file that did not change')
  const t = path.join(P, 'express/test/books.test.js')
  writeFileSync(t, readFileSync(t, 'utf8').replace("request(app).get('/api/books')", 'request(app).get(listUrl)'))
  lacks(await q('routes', { query: 'GET /api/books/' }), 'books.test.js:6', 'a caller removed is gone on the next query')
  const sql = await q('sql', { sql: "SELECT count(*) AS n FROM edges WHERE kind = 'ROUTES_TO'" })
  ok(/\b\d+\b/.test(sql) && !/\b0\b/.test(sql.split('\n')[1] || ''), `graph_sql sees the ROUTES_TO edges (${sql.split('\n')[1]})`)
}
const leaked = answers.flatMap((a) => a.match(/canary-route-\d|books\.example\.com|admin:/g) || [])
ok(!leaked.length, `no answer quotes a call's host, credentials or query (${leaked.length ? [...new Set(leaked)].join(', ') : 'none'})`)
const db = readFileSync(path.join(P, '.grimoire/graph/graph.db')).toString('latin1') + (() => { try { return readFileSync(path.join(P, '.grimoire/graph/graph.db-wal')).toString('latin1') } catch { return '' } })()
ok(!/canary-route-\d|books\.example\.com/.test(db), 'the index holds no call\'s host, credentials or query')

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
