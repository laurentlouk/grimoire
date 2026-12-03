export class Cart {
  total(): number {
    return 0
  }
}

export class Basket {
  total(): number {
    return 1
  }
}

export async function loadCart(): Promise<Cart> {
  return new Cart()
}

export function maybeCart(): Cart | null {
  return null
}

export function request(): Response {
  return new Response()
}
