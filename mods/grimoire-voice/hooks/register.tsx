// grimoire-voice · talking with Claude on a Mac. This release reads Claude's replies aloud:
//
//   - `/talk read` turns voice on for this session, read-only (the microphone stays off), and
//     `/talk off` turns it off. On another OS, or where the session runs on another machine, the
//     command says why and turns nothing on: the audio would not be where the person is (spec D10).
//     The spec's name, `/voice`, is Claude Code's own command (voice.ts, COMMAND).
//   - While voice is on, a system section asks Claude to end each reply with one 🔊 paragraph written
//     to be heard (prompt.compose).
//   - When a turn of the main agent ends without being interrupted, that paragraph is spoken by the
//     Mac voice ($.audio.speak); a reply without one has its start spoken instead. A subagent's turn
//     is never spoken. A prompt typed in the composer stops the voice: the person has moved on.
//
// A thread keeps the system prompt it started with, so the section reaches the model from the next
// thread or compaction on. Turning voice on or off mid-thread therefore also leaves the model a note
// (the command's hidden context), so the change holds from the next reply.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { COMMAND, OFF_NOTE, SECTION, SECTION_ID, spoken, subcommand, usage, whyNot } from './voice'

const mode = atom({ plugin: 'grimoire-voice', key: 'mode' } as const, 'off')

// The reply being spoken, to cut it off. A controller cannot live in $.state; a reload forgets it,
// and the utterance under way then ends by itself.
let speaking: AbortController | null = null

function stopVoice(why: string) {
  speaking?.abort(why)
  speaking = null
}

// One voice at a time: a newer reply cuts the one still being spoken. An utterance cut off rejects;
// that is the cut, not a failure.
async function speak($: EngineInterface, text: string) {
  stopVoice('a newer reply')
  const stop = new AbortController()
  speaking = stop
  try {
    await $.audio.speak(text, { signal: stop.signal })
  } catch (err) {
    if (!stop.signal.aborted) $.ui.toast(`grimoire-voice: the Mac voice could not speak (${String((err as Error)?.message ?? err).slice(0, 160)})`)
  } finally {
    if (speaking === stop) speaking = null
  }
}

export const register: Register = (on) => {
  // The name is spelled here, not read from COMMAND, so `claude plugin validate` checks it against
  // the names Claude Code ships; the tests hold it to COMMAND.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'talk', description: `Talk with Claude on a Mac: /${COMMAND} read has the Mac read replies aloud, /${COMMAND} off stops`, argumentHint: 'read | off' })
    return next(e)
  })

  // What the command says is for the person; what the model needs to know rides in `context`.
  on('command.run', { command: 'talk' }, async ($, e) => {
    const sub = subcommand(e.args)
    const was = await read($, mode)
    if (sub === 'off') {
      stopVoice('voice off')
      if (was === 'off') return { text: 'Voice is already off in this session.', isTextDisplayOnly: true }
      await update($, mode, () => 'off')
      return { text: 'Voice off.', context: [OFF_NOTE], isTextDisplayOnly: true }
    }
    const why = whyNot(await $.session.info())
    if (why) return { text: why, isTextDisplayOnly: true }
    if (sub !== 'read') return { text: usage(was), isTextDisplayOnly: true }
    if (was === 'read') return { text: 'Voice is already on, read-only, in this session.', isTextDisplayOnly: true }
    await update($, mode, () => 'read')
    return {
      text: `Voice on, read-only: each reply now ends with a short paragraph the Mac reads aloud. Typing a prompt stops the voice; /${COMMAND} off turns it off.`,
      context: [SECTION],
      isTextDisplayOnly: true,
    }
  }).catch(($, e, next) => ({ text: `grimoire-voice failed: ${(next.error.message ?? next.error.kind).slice(0, 160)}`, isTextDisplayOnly: true as const }))

  // The section, last and on the session's side of the cache boundary, only while voice is on.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if ((await read($, mode)) === 'off') return composed
    return { ...composed, sections: [...composed.sections.filter((s) => s.id !== SECTION_ID), { id: SECTION_ID, text: SECTION, scope: 'session' as const }] }
  })

  // Spoken without waiting: the turn ends now, the voice goes on (and a toast that fails in speak's
  // catch is dropped, never left unhandled). A newer reply cuts the older voice even when it has
  // nothing to say itself.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && !e.isAborted && (await read($, mode)) !== 'off') {
      stopVoice('a newer reply')
      const text = spoken(e.answer)
      if (text) void speak($, text).catch(() => {})
    }
    return next(e)
  })

  // It only stops the voice: whatever happens here, the prompt goes on.
  on('prompt.submit', ($, e, next) => {
    if (e.origin.kind === 'composer') stopVoice('a typed prompt')
    return next(e)
  }).catch(($, e, next) => next(e))
}
