// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · Storybook's control server, over HTTP
// ════════════════════════════════════════════════════════════════════════════

import type { CaptureStory, ControlClient } from '../../capture/types.ts'

type FetchResponse = { ok: boolean; status: number; json(): Promise<unknown> }

export type FetchFn = (url: string, init?: { method?: string }) => Promise<FetchResponse>

type IndexBody = { entries: Record<string, CaptureStory> }

const errorOf = async (response: FetchResponse): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null
  return typeof body?.error === 'string' ? body.error : 'no reason given'
}

/**
 * Client for Storybook RN's control server (the Metro-side channel server that
 * `withStorybook({ websockets })` starts): `GET /index.json` lists the stories,
 * `POST /select-story-sync/<id>` returns once the app has rendered that story.
 */
export const createHttpControl = (baseUrl: string, fetchFn: FetchFn): ControlClient => ({
  async listStories(): Promise<CaptureStory[]> {
    const response = await fetchFn(`${baseUrl}/index.json`)
    if (!response.ok) throw new Error(`index.json failed (${response.status}): ${await errorOf(response)}`)
    const { entries } = (await response.json()) as IndexBody
    return Object.values(entries)
      .filter((entry) => entry.type === 'story')
      .map(({ id, title, name, type }) => ({ id, title, name, type }))
  },

  async selectStory(id: string): Promise<void> {
    const response = await fetchFn(`${baseUrl}/select-story-sync/${encodeURIComponent(id)}`, { method: 'POST' })
    if (!response.ok) throw new Error(`select-story-sync '${id}' failed (${response.status}): ${await errorOf(response)}`)
  },
})
