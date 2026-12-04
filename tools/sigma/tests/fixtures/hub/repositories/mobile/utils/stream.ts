import { send } from '../modules/stream-grpc/index'

export const ping = () => send(new Uint8Array([1]))
