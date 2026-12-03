import { loadCart, maybeCart, request } from './store'

export async function sum() {
  const c = await loadCart()
  return c.total()
}

export function sumMaybe() {
  const c = maybeCart()!
  return c.total()
}

export function sumResponse() {
  const r = request()
  return r.total()
}
