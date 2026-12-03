// two screens share the URL /[id]; the group each names picks one
export const personRoute = (id: string) => ({ pathname: '/(people)/[id]', params: { id } })

export function placePath(id: string, known: boolean) {
  return known ? `/(places)/${id}` : '/'
}
