import { redirect } from 'next/navigation'

export default function Welcome({ params }: { params: { lng: string } }) {
  redirect(`/${params.lng}/blog`)
}
