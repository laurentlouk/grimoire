// grimoire-voice · the band's meter (spec D12), ported from the voice prototype's visualizer. A
// Client module, drawn on the surface's own frame clock so it moves smoothly between the hooks
// module's polls: a scrolling trace of the microphone's level while you talk, a travelling wave while
// Claude speaks, and what the listener has heard so far. Its words come in its props (voice.ts,
// meterProps), so they are written once.
import type { ClientModule } from 'claude-code'

import type { MeterProps } from '../types'

type State = { trace: number[]; phase: number }

const BLOCKS = '▁▂▃▄▅▆▇█'
const TICK_MS = 80
const LABEL_COLUMNS = 26

const block = (v: number) => BLOCKS.charAt(Math.max(0, Math.min(7, Math.round(v * 7))))

// Claude's voice: two sines drifting against each other, so it never looks like a loop.
const speech = (width: number, phase: number) =>
  Array.from({ length: width }, (_, i) => {
    const a = Math.sin(i * 0.55 - phase * 0.7)
    const b = Math.sin(i * 0.17 + phase * 0.23)
    return block(0.15 + 0.85 * Math.abs(a * (0.55 + 0.45 * b)))
  }).join('')

// The props the hooks module handed over last, for the timer to read.
let latest: MeterProps = { mode: 'off', level: 0, heard: '', label: '', hint: '' }

const Meter: ClientModule<MeterProps, State> = (props, surface) => {
  latest = props
  const { Box, Text } = surface.elements

  // One timer for the instance: it moves the trace and the wave, and only while one of them shows.
  if (surface.state === undefined) {
    let cur: State = { trace: [], phase: 0 }
    surface.every(TICK_MS, () => {
      const isMic = latest.mode === 'listening' || latest.mode === 'hearing'
      if (!isMic && latest.mode !== 'speaking') return
      cur = { trace: isMic ? [...cur.trace, latest.level].slice(-96) : [], phase: cur.phase + 1 }
      surface.setState(cur)
    })
    surface.setState(cur)
  }

  const mode = props.mode
  const width = Math.max(12, Math.min(64, (surface.columns || 72) - LABEL_COLUMNS - 2))
  const state = surface.state ?? { trace: [], phase: 0 }

  let wave = ''
  let color = 'subtle'
  if (mode === 'speaking') {
    wave = surface.isMotionReduced ? BLOCKS.charAt(3).repeat(width) : speech(width, state.phase)
    color = 'claude'
  } else if (mode === 'listening' || mode === 'hearing') {
    const trace = state.trace.slice(-width)
    wave = BLOCKS.charAt(0).repeat(width - trace.length) + trace.map(block).join('')
    color = props.level > 0.12 || mode === 'hearing' ? 'success' : 'subtle'
  }

  const heard = props.heard.trim()

  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        <Box width={LABEL_COLUMNS}>
          <Text bold color={mode === 'error' ? 'error' : mode === 'speaking' ? 'claude' : undefined} wrap="truncate-end">
            {props.label}
          </Text>
        </Box>
        {wave !== '' && (
          <Text mono color={color}>
            {wave}
          </Text>
        )}
        {wave === '' && props.hint !== '' && (
          <Text dimColor wrap="truncate-end">
            {props.hint}
          </Text>
        )}
      </Box>
      {heard !== '' && (
        <Text dimColor italic wrap="truncate-start">
          “{heard}”
        </Text>
      )}
      {heard === '' && mode === 'listening' && props.hint !== '' && (
        <Text dimColor wrap="truncate-end">
          {props.hint}
        </Text>
      )}
    </Box>
  )
}

export default Meter
