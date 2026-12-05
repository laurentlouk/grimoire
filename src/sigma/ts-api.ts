// ════════════════════════════════════════════════════════════════════════════
//  sigma · the TypeScript compiler API, loaded at run time
// ════════════════════════════════════════════════════════════════════════════
//
//  The catalog reads the project's components, stories and routes with the compiler API. The
//  built file imports Node's built-ins only, so the API is a run-time dependency (deps.ts loads
//  it) and every module reaches it through `ts`, set once before a build. Types come from the
//  pinned package at type-check time and are erased.

import type TS from 'typescript'

/** The compiler API; set by `useTypeScript` before anything reads a project. */
export let ts: typeof TS = undefined as unknown as typeof TS

export function useTypeScript(api: typeof TS): void {
  ts = api
}
