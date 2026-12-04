import { client } from '@/sanity/client'

export default async function Post() {
  const post = await client.fetch('*[_type == "post"][0]')
  return <article>{post.title}</article>
}
