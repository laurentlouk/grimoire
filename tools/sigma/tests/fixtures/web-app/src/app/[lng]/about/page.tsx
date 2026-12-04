import { Button } from '@/components/button'
import { Container } from '@/components/container'
import { Heading } from '@/components/heading'

export default function About() {
  return (
    <Container>
      <Heading>About us</Heading>
      <Button tone="primary">Join</Button>
      <Button tone="quiet">Later</Button>
    </Container>
  )
}
