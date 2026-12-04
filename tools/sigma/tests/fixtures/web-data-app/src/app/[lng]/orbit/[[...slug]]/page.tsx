import { notFound } from 'next/navigation'
import { Card } from '@/components/card'
import { query } from '@/server/graphql'

const ORBIT = 'query Orbit($id: ID!) { orbit(id: $id) { name participantCount } }'

export default async function Orbit({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const id = slug?.[0]
  const data = id ? await query<{ orbit: { name: string; participantCount: number } | null }>(ORBIT, { id }) : null
  if (!data?.orbit) notFound()
  return <Card title={data.orbit.name}>{data.orbit.participantCount} going</Card>
}
