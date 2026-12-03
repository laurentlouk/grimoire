export function disconnect(token: string) {
  return token
}

export interface NativeAPI {
  disconnect(token: string): void
}
