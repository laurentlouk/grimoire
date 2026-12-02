// grimoire-voice · the values the mod keeps for the session.

// The session's voice: off, or read-only (Claude's replies are spoken, the microphone stays off).
export type VoiceMode = 'off' | 'read'

declare module 'claude-code' {
  interface PluginState {
    'grimoire-voice': {
      // per session, never across sessions: each one turns voice on for itself
      mode: VoiceMode
    }
  }
}
