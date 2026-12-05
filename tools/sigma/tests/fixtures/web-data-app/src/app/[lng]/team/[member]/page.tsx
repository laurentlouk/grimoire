import { Card } from '@/components/card'

export default async function Member({ params }: { params: Promise<{ member: string }> }) {
  const { member } = await params
  return <Card title={member} />
}
