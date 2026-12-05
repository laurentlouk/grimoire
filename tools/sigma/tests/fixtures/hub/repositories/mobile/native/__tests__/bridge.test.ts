import { readFileSync } from 'node:fs'

export const lib = readFileSync(new URL('../lib.rs', import.meta.url), 'utf8')
