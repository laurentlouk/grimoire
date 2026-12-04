// Server-side only: the API's address comes from an env var, the seam Sigma points at its fixture server.
export async function query<T>(document: string, variables: Record<string, unknown>): Promise<T | null> {
  const endpoint = process.env.API_GRAPHQL_URL
  if (!endpoint) return null
  const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: document, variables }) })
  if (!response.ok) throw new Error(`the API answered ${response.status}`)
  const payload = (await response.json()) as { data?: T }
  return payload.data ?? null
}
