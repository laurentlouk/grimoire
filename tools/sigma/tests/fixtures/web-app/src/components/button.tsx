'use client'

import { tiltOf } from './story/tilt'

/** A call to action. */
export function Button({ tone = 'primary', children }: { tone?: 'primary' | 'quiet'; children: React.ReactNode }) {
  return <button data-tilt={tiltOf(0)} className={tone === 'primary' ? 'rounded-lg bg-ink px-4 py-2 text-paper' : 'rounded-lg px-4 py-2 text-ink'}>{children}</button>
}
