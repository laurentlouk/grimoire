import { Color } from 'three'

export function Stage() {
  return <canvas style={{ background: new Color('#000').getStyle() }} />
}
