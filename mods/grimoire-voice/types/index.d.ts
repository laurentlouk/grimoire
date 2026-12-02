// grimoire-voice · the values the mod keeps: per session in $.state, across sessions in $.store.

// The session's voice: off; read-only (Claude's replies are spoken, the microphone stays off); or
// talk (the replies are spoken, then the Mac listens for the answer and sends it as the user's words).
export type VoiceMode = 'off' | 'read' | 'talk'

// What speaks: Kokoro, the natural voice, once it is installed; the Mac's own voice (`say`) before,
// and for any reply Kokoro cannot make.
export type VoiceEngine = 'kokoro' | 'say'

// What $.store holds for every session (each key absent until it is first set).
export type VoiceStore = {
  engine: VoiceEngine
  // Kokoro's voice (af_heart until the user picks another)
  voice: string
  // the Mac voice's exact name (the system's default voice until the user picks one)
  macVoice: string
  // the answer to the first-time question about the Kokoro download; after a no it is never asked
  // again, and /talk setup asks on demand
  kokoroAnswer: 'yes' | 'no'
}

declare module 'claude-code' {
  interface PluginState {
    'grimoire-voice': {
      // per session, never across sessions: each one turns voice on for itself
      mode: VoiceMode
    }
  }
}
