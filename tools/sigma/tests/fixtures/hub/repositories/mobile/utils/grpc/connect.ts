import { send } from '@/modules/stream-grpc'
import { markConnected } from '../../analytics/grpc-timing'

export const connect = () => {
  markConnected()
  send(new Uint8Array())
}
