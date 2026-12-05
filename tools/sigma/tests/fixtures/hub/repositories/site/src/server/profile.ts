export async function fetchProfile(): Promise<{ name: string }> {
  const answer = await fetch(process.env.API_GRAPHQL_URL ?? '', { method: 'POST', body: JSON.stringify({ query: '{ profile { name } }' }) })
  return (await answer.json()).data.profile
}
