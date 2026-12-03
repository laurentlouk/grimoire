import { useStore } from '../store'

export function Debug() {
  const disconnect = useStore((s) => s.n)
  return disconnect()
}

export function retry(disconnect: () => void) {
  disconnect()
}
