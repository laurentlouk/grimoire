// ════════════════════════════════════════════════════════════════════════════
//  sigma · stories that cannot be captured yet
// ════════════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { QuarantineEntry } from './types.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Stories that cannot be captured yet, each with why, since when and who owns the fix. A
 * quarantined story shows on the board as "not captured" with this reason; one that no longer
 * exists fails the run (see captureAll). Errors name the file by its base name.
 */
export const loadQuarantine = (file: string): QuarantineEntry[] => {
  const name = path.basename(file)
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error(`${name} must be a list`)

  const seen = new Set<string>()
  return parsed.map((raw: unknown, index) => {
    const entry = (raw ?? {}) as Record<string, unknown>
    const text = (key: string): string | null => {
      const value = entry[key]
      return typeof value === 'string' && value !== '' ? value : null
    }
    const id = text('id')
    if (!id) throw new Error(`${name} entry ${index} has no id`)
    const label = `${name} entry ${index} ('${id}')`
    const reason = text('reason')
    if (!reason) throw new Error(`${label} has no reason`)
    const date = text('date')
    if (!date || !ISO_DATE.test(date)) throw new Error(`${label} needs a date as YYYY-MM-DD`)
    const owner = text('owner')
    if (!owner) throw new Error(`${label} has no owner`)
    if (seen.has(id)) throw new Error(`${name} lists '${id}' twice`)
    seen.add(id)
    return { id, reason, date, owner }
  })
}
