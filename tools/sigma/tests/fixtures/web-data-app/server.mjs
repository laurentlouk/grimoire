// The data fixture app's "dev server": a stand-in for `next dev` whose guild page fetches its data
// server-side, as a Next server component does, from the GraphQL endpoint API_GRAPHQL_URL names
// (the seam Sigma points at its fixture server). A missing guild is Next's notFound (404), an API
// error the error page (500). The script playing React's part hands a fiber per `data-owner` to
// `__REACT_DEVTOOLS_GLOBAL_HOOK__` (see the web-app fixture's server.mjs).
import { createServer } from 'node:http'

const renderer = `
(() => {
  const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  if (!hook) return
  const id = hook.inject({ bundleType: 1, version: '19.0.0', rendererPackageName: 'react-dom' })
  const types = new Map()
  const typeOf = (name) => types.get(name) ?? types.set(name, Object.defineProperty(function () {}, 'name', { value: name })).get(name)
  const fiberOf = (element) => {
    const host = { tag: ['html', 'head', 'body'].includes(element.localName) ? 27 : 5, type: element.localName, stateNode: element, child: null, sibling: null }
    let previous = null
    for (const child of element.children) {
      const fiber = fiberOf(child)
      if (previous) previous.sibling = fiber
      else host.child = fiber
      previous = fiber
    }
    return element.dataset.owner ? { tag: 0, type: typeOf(element.dataset.owner), stateNode: null, child: host, sibling: null } : host
  }
  const commit = () => hook.onCommitFiberRoot(id, { containerInfo: document, current: { tag: 3, type: null, stateNode: null, child: fiberOf(document.documentElement), sibling: null } })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', commit)
  else commit()
})()
`

const page = (lang, body) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>data fixture</title>
<style>
  body { margin: 0; font-family: Arial, sans-serif; background: #fafafa; color: #111827; }
  .card { margin: 24px; padding: 16px; border-radius: 12px; background: #111827; color: #fafafa; }
  h2 { margin: 0 0 8px; font-size: 24px; }
</style>
<script>${renderer}</script></head>
<body><main>${body}</main></body></html>`

const card = (title, text = '') => `<section class="card" data-owner="Card"><h2>${title}</h2>${text === '' ? '' : `<p>${text}</p>`}</section>`
const escape = (text) => String(text).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

const GUILD = 'query Guild($id: ID!) { guild(id: $id) { name participantCount } }'

/** What the guild page's server component does: one GraphQL query, at request time. */
const fetchGuild = async (id) => {
  const endpoint = process.env.API_GRAPHQL_URL
  if (!endpoint) return { status: 404 }
  const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: GUILD, variables: { id } }) })
  if (!response.ok) return { status: 500 }
  const payload = await response.json()
  return payload.data?.guild ? { status: 200, guild: payload.data.guild } : { status: 404 }
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname
  const send = (status, html) => {
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
    response.end(html)
  }
  const about = /^\/(en|fr)\/about$/.exec(path)
  if (about) return send(200, page(about[1], card(about[1] === 'fr' ? 'À propos' : 'About us')))
  const member = /^\/(en|fr)\/team\/([^/]+)$/.exec(path)
  if (member) return send(200, page(member[1], card(escape(decodeURIComponent(member[2])))))
  const guild = /^\/(en|fr)\/guild(?:\/([^/]+))?$/.exec(path)
  if (guild) {
    const found = guild[2] === undefined ? { status: 404 } : await fetchGuild(decodeURIComponent(guild[2]))
    if (found.status === 200) return send(200, page(guild[1], card(escape(found.guild.name), `${found.guild.participantCount} going`)))
    if (found.status === 404) return send(404, page(guild[1], card('This guild is not here')))
    return send(500, page(guild[1], card('Something went wrong')))
  }
  return send(404, page('en', '<p>not found</p>'))
})

server.listen(Number(process.env.PORT), '127.0.0.1', () => process.stdout.write(`ready on ${process.env.PORT}\n`))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)))
