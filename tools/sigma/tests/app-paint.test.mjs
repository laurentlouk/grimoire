// grimoire · tests for what the in-app capture reads from a host's props (tools/sigma/app/paint.ts):
// a text input's state, a secure one's never in clear, and a bundled image's folder from its address.
// paint.ts imports nothing, so Node loads it as it is (its types stripped).
//   Run:  node tools/sigma/tests/app-paint.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bundledAssetOf, textInputOf } from '../app/paint.ts'

/** A password built at run time: no secret-looking literal in the repository. */
const PASSWORD = ['correct', 'horse', String(7 * 6)].join('-')

test('a secure input keeps only how many dots it shows, never a character of what it holds', () => {
  for (const props of [{ value: PASSWORD, secureTextEntry: true }, { text: PASSWORD, secureTextEntry: true }, { defaultValue: PASSWORD, secureTextEntry: true }]) {
    const state = textInputOf(props)
    assert.deepEqual(state, { length: PASSWORD.length, secureTextEntry: true })
    const kept = JSON.stringify(state)
    for (const word of PASSWORD.split('-')) assert.equal(kept.includes(word), false, `"${word}" kept from ${JSON.stringify(Object.keys(props))}`)
  }
  // Characters past the basic plane count once each, as the dots the input shows.
  assert.deepEqual(textInputOf({ value: 'a😀b', secureTextEntry: true }), { length: 3, secureTextEntry: true })
  assert.deepEqual(textInputOf({ secureTextEntry: true, placeholder: 'password' }), { placeholder: 'password', secureTextEntry: true })
})

test('an input that is not secure keeps its value and its default value', () => {
  assert.deepEqual(textInputOf({ value: 'hello', defaultValue: 'hi', secureTextEntry: false }), { value: 'hello', defaultValue: 'hi', secureTextEntry: false })
  assert.deepEqual(textInputOf({ text: 'typed' }), { value: 'typed' })
})

test('a Metro address with a malformed escape gives no folder, rather than a capture that throws', () => {
  const address = 'http://localhost:8081/assets/src/%E0%A4%A/noise@3x.png?platform=ios'
  assert.deepEqual(bundledAssetOf({ uri: address }, 'cover'), { file: 'noise.png', resizeMode: 'cover' })
  assert.deepEqual(bundledAssetOf({ uri: 'http://localhost:8081/assets/src/my%20art/noise@3x.png?platform=ios' }, 'cover'), { file: 'noise.png', resizeMode: 'cover', dir: 'src/my art' })
})
