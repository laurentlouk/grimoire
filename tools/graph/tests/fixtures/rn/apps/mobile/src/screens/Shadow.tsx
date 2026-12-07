import { disconnect } from '../session'

export function end() {
  return disconnect('t')
}

export function drop(disconnect: (t: string) => void) {
  disconnect('t')
}

export function close(api: { disconnect: (t: string) => void }) {
  const { disconnect } = api
  return disconnect('t')
}
