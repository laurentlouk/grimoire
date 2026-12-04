// grimoire · tests for the Storybook control server's client
//   Run:  node tools/sigma/tests/rn-control.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { createHttpControl } = sigma

const fakeFetch = (
  respond,
) => {
  const calls = []
  const fetchFn = async (url, init) => {
    const call = { url, method: init?.method ?? 'GET' }
    calls.push(call)
    const { status, body } = respond(call)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }
  }
  return { calls, fetchFn }
}

describe('createHttpControl', () => {
  it('lists the stories of the index and leaves out docs entries', async () => {
    const { calls, fetchFn } = fakeFetch(() => ({
      status: 200,
      body: {
        v: 5,
        entries: {
          'atoms-button--primary': {
            id: 'atoms-button--primary',
            type: 'story',
            title: 'atoms/Button',
            name: 'Primary',
            importPath: './components/atoms/button/button.stories.tsx',
          },
          'atoms-button--docs': {
            id: 'atoms-button--docs',
            type: 'docs',
            title: 'atoms/Button',
            name: 'Docs',
            importPath: './components/atoms/button/button.stories.tsx',
          },
        },
      },
    }))

    const control = createHttpControl('http://localhost:7007', fetchFn)

    assert.deepEqual(await control.listStories(), [
      {
        id: 'atoms-button--primary',
        title: 'atoms/Button',
        name: 'Primary',
        type: 'story',
      },
    ])
    assert.deepEqual(calls, [
      { url: 'http://localhost:7007/index.json', method: 'GET' },
    ])
  })

  it('selects a story through the blocking endpoint, escaping the id', async () => {
    const { calls, fetchFn } = fakeFetch(() => ({
      status: 200,
      body: { success: true, storyId: 'a b' },
    }))

    await createHttpControl('http://localhost:7007', fetchFn).selectStory(
      'a b',
    )

    assert.deepEqual(calls, [
      { url: 'http://localhost:7007/select-story-sync/a%20b', method: 'POST' },
    ])
  })

  it("reports the server's reason when the story does not render", async () => {
    const { fetchFn } = fakeFetch(() => ({
      status: 408,
      body: {
        success: false,
        storyId: 'x',
        error: 'Story "x" did not render in time',
      },
    }))

    await assert.rejects(createHttpControl('http://localhost:7007', fetchFn).selectStory('x'), { message: 'select-story-sync \'x\' failed (408): Story "x" did not render in time' })
  })

  it('explains a refused index request', async () => {
    const { fetchFn } = fakeFetch(() => ({
      status: 500,
      body: { error: 'Failed to build story index' },
    }))

    await assert.rejects(createHttpControl('http://localhost:7007', fetchFn).listStories(), { message: 'index.json failed (500): Failed to build story index' })
  })
})
