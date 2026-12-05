import { Card3d } from '@/components/card-3d/canvas'
import { fetchProfile } from '@/server/profile'

export default async function Profile() {
  const profile = await fetchProfile()
  return <Card3d name={profile.name} />
}
