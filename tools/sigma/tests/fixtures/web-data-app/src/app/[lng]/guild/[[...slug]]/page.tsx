import { notFound } from 'next/navigation'
import { Card } from '@/components/card'
import { query } from '@/server/graphql'

const GUILD = 'query Guild($id: ID!) { guild(id: $id) { name participantCount } }'

export default async function Guild({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const id = slug?.[0]
  const data = id ? await query<{ guild: { name: string; participantCount: number } | null }>(GUILD, { id }) : null
  if (!data?.guild) notFound()
  return <Card title={data.guild.name}>{data.guild.participantCount} going</Card>
}
