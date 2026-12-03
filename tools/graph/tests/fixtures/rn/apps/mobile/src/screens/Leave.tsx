import { disconnect as end } from '../session'

export function leave(token: string) {
  end(token)
  if (token) {
    end(token)
  }
}
