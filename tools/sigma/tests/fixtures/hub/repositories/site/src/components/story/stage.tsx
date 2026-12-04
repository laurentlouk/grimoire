import { Scene } from './gl/scene'
import { useScroll } from './scroll/engine'

export const Stage = () => {
  useScroll()
  return <Scene />
}
