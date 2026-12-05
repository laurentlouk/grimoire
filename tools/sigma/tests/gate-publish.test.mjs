// grimoire · tests for publishing the board (spec D10): local is the board on disk; Vercel and S3 run
// the owner's own CLI (a fake here), into the project or bucket setup recorded, and give a preview URL.
//   Run:  node tools/sigma/tests/gate-publish.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const out = () => mkdtempSync(path.join(tmpdir(), 'sigma-publish-'))
const recorder = (answers) => {
  const calls = []
  const exec = async (file, args, options) => {
    calls.push([file, args, options.cwd ?? null])
    return answers.shift() ?? { code: 0, stdout: '', stderr: '' }
  }
  return { calls, exec }
}

test('local: the preview is the board on disk, and nothing runs', async () => {
  const dir = out()
  const { calls, exec } = recorder([])
  assert.deepEqual(await sigma.publishBoard({ target: { target: 'local' }, out: dir, name: 'pill-colour', exec }), { preview: path.join(dir, 'index.html') })
  assert.deepEqual(calls, [])
})

test('vercel: the out folder is linked to the project setup recorded and deployed; the preview is the URL Vercel prints; the baseline is left out', async () => {
  const dir = out()
  const { calls, exec } = recorder([{ code: 0, stdout: '', stderr: '' }, { code: 0, stdout: 'https://board-abc123.vercel.app\n', stderr: 'Inspect: https://vercel.com/x\n' }])
  assert.deepEqual(await sigma.publishBoard({ target: { target: 'vercel', project: 'board' }, out: dir, name: 'pill-colour', exec }), { preview: 'https://board-abc123.vercel.app' })
  assert.deepEqual(calls, [
    ['vercel', ['link', '--yes', '--project', 'board'], dir],
    ['vercel', ['deploy', '--yes'], dir],
  ])
  assert.equal(readFileSync(path.join(dir, '.vercelignore'), 'utf8'), 'baseline/\n')
})

test('s3: the out folder is synced under the branch, the baseline left out; the preview is its address', async () => {
  const dir = out()
  const { calls, exec } = recorder([])
  assert.deepEqual(await sigma.publishBoard({ target: { target: 's3', bucket: 'boards', region: 'eu-west-1' }, out: dir, name: 'feat/Pill colour', exec }), {
    preview: 'https://boards.s3.eu-west-1.amazonaws.com/sigma/feat-pill-colour/index.html',
  })
  assert.deepEqual(calls, [['aws', ['s3', 'sync', dir, 's3://boards/sigma/feat-pill-colour/', '--region', 'eu-west-1', '--delete', '--exclude', 'baseline/*'], null]])
})

test("a publish that fails names the command and its error; a CLI that is not installed is named, never installed", async () => {
  const dir = out()
  await assert.rejects(sigma.publishBoard({ target: { target: 's3', bucket: 'boards', region: 'eu-west-1' }, out: dir, name: 'x', exec: async () => ({ code: 1, stdout: '', stderr: 'An error occurred (AccessDenied)\nmore' }) }), {
    message: 'publishing to s3://boards failed: aws s3 sync exited 1: An error occurred (AccessDenied)',
  })
  await assert.rejects(sigma.publishBoard({ target: { target: 'vercel', project: 'board' }, out: dir, name: 'x', exec: async () => ({ code: null, stdout: '', stderr: '', missing: true }) }), {
    message: 'publishing to Vercel needs the vercel CLI, signed in: it is not installed (Sigma never installs it)',
  })
  await assert.rejects(sigma.publishBoard({ target: { target: 'vercel', project: 'board' }, out: dir, name: 'x', exec: async (file, args) => ({ code: 0, stdout: args[0] === 'deploy' ? 'no url here\n' : '', stderr: '' }) }), {
    message: 'publishing to Vercel failed: vercel deploy printed no URL',
  })
})
