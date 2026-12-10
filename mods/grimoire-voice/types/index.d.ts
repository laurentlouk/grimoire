// grimoire-voice · the values the mod keeps: per session in $.state, across sessions in $.store.

// The session's voice: off; read-only (Claude's replies are spoken, the microphone stays off); or
// talk (the replies are spoken, then the Mac listens for the answer and sends it as the user's words).
export type VoiceMode = 'off' | 'read' | 'talk'

// What speaks: the natural voice once it is installed (Kitten); the Mac's own voice (`say`) before,
// and for any reply the natural voice cannot make.
export type VoiceEngine = 'kitten' | 'say'

// What $.store holds for every session (each key absent until it is first set).
export type VoiceStore = {
  // 'kokoro' is left by grimoire-voice before 0.5.0, whose other natural voice is gone: it is read
  // as the Mac voice, and its user is asked once about Kitten
  engine: VoiceEngine | 'kokoro'
  // Kitten's voice (grace until the user picks another)
  kittenVoice: string
  // the Mac voice's exact name (the system's default voice until the user picks one)
  macVoice: string
  // the answer to the first-time question about the natural voice's download (Kitten); after a no it
  // is never asked again, and /talk setup asks on demand
  kittenAnswer: 'yes' | 'no'
  // the answer to that question when it offered Kokoro (before 0.4.0): a no is kept, and Kitten is
  // not asked about either
  kokoroAnswer: 'yes' | 'no'
  // seconds of pause that send an answer (2.5 until set), and when the sentence is left open (5)
  pause: number
  openPause: number
  // the band above the prompt, hidden with /talk band off (shown until then)
  isBandHidden: boolean
  // "Don't ask again" in the roast's dialog: no roast offers voice until /talk ask-on-roast
  isRoastOfferOff: boolean
  // always on (spec D1): /talk always turns voice on, speaking and listening, at the start of every
  // session a person is at; /talk always off stops that
  isAlwaysOn: boolean
}

// Who holds the microphone, with voice on in several sessions (spec D7): state/mic.json. The session
// taking it writes session, pid and since, and hearing false; hearing is written by the session it
// names, and by no other.
export type Mic = {
  // the session's id ($.session.id())
  session: string
  // Claude Code's process for that session: once it has ended, the microphone is free
  pid: number
  // when it was taken, in milliseconds
  since: number
  // its listener is capturing words that will be sent: an answer from its first word until it is
  // sent or dropped, or an interruption until its turn has ended
  hearing: boolean
}

// Whose voice plays now, of every session's: state/voice.json, written by the voice that takes it and
// removed by it once it ends.
export type Speaker = {
  session: string
  pid: number
  since: number
}

// What the band above the prompt shows (spec D12): nothing; the listener starting, listening,
// hearing words, listening for interruption words only while Claude works (spec D8), paused from
// its menu, held (another app has the microphone), or failed; Claude's voice speaking; or, with
// voice on in several sessions, the microphone in another one (spec D7).
export type BandMode = 'off' | 'starting' | 'listening' | 'hearing' | 'working' | 'paused' | 'held' | 'speaking' | 'error' | 'elsewhere'

export type Band = {
  mode: BandMode
  // the microphone's level, 0 to 1, rounded to a twentieth
  level: number
  // what the listener has heard of this answer so far
  heard: string
  // the listener runs without Apple's voice processing: the mod reads replies aloud, and talking
  // over them does not stop them on speakers
  isPlain?: boolean
}

// What the band's Client module (hooks/meter.tsx) is handed: the band and its words.
export type MeterProps = {
  mode: BandMode
  level: number
  heard: string
  label: string
  hint: string
}

declare module 'claude-code' {
  interface PluginState {
    'grimoire-voice': {
      // per session, never across sessions: each one turns voice on for itself
      mode: VoiceMode
      // what the band shows in this session, polled from the listener and the voice
      band: Band
      // always on has been looked at in this session: it turns voice on once, and a reload, or a
      // client attaching again, never turns it back on after /talk off
      isAlwaysChecked: boolean
    }
  }
}
