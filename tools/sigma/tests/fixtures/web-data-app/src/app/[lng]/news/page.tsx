import { client } from '@/sanity/client'

export default async function News() {
  const posts: { title: string }[] = await client.fetch('*[_type == "post"]')
  return <ul>{posts.map((post) => <li key={post.title}>{post.title}</li>)}</ul>
}
