// grimoire · tests for the quarantine file
//   Run:  node tools/sigma/tests/capture-quarantine.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const { loadQuarantine } = sigma

const file = (content) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-quarantine-'))
  const target = path.join(dir, 'quarantine.json')
  writeFileSync(
    target,
    typeof content === 'string' ? content : JSON.stringify(content),
  )
  return target
}

describe('loadQuarantine', () => {
  it('reads entries with their reason, date and owner', () => {
    assert.deepEqual(loadQuarantine(
        file([
          {
            id: 'organisms-map--default',
            reason: 'renders a native map view',
            date: '2026-12-01',
            owner: 'app-engineer',
          },
        ]),
      ), [
      {
        id: 'organisms-map--default',
        reason: 'renders a native map view',
        date: '2026-12-01',
        owner: 'app-engineer',
      },
    ])
  })

  for (const [index, [entry, message]] of [
    [{ reason: 'r', date: '2026-12-01', owner: 'o' }, 'entry 0 has no id'],
    [
      { id: 'a--b', date: '2026-12-01', owner: 'o' },
      "entry 0 ('a--b') has no reason",
    ],
    [
      { id: 'a--b', reason: 'r', owner: 'o' },
      "entry 0 ('a--b') needs a date as YYYY-MM-DD",
    ],
    [
      { id: 'a--b', reason: 'r', date: 'yesterday', owner: 'o' },
      "entry 0 ('a--b') needs a date as YYYY-MM-DD",
    ],
    [
      { id: 'a--b', reason: 'r', date: '2026-12-01' },
      "entry 0 ('a--b') has no owner",
    ],
  ].entries()) {
    it(`rejects an incomplete entry ${index}`, () => {
      assert.throws(() => loadQuarantine(file([entry])), { message: `quarantine.json ${message}` })
    })
  }

  it('rejects the same story listed twice', () => {
    const entry = { id: 'a--b', reason: 'r', date: '2026-12-01', owner: 'o' }
    assert.throws(() => loadQuarantine(file([entry, entry])), { message: "quarantine.json lists 'a--b' twice" })
  })

  it('names the file by its own name', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sigma-quarantine-'))
    const held = path.join(dir, 'held-stories.json')
    writeFileSync(held, '{}')
    assert.throws(() => loadQuarantine(held), { message: 'held-stories.json must be a list' })
  })

  it('rejects a file that is not a list', () => {
    assert.throws(() => loadQuarantine(file({})), { message: 'quarantine.json must be a list' })
  })
})
