#!/usr/bin/env node
// grimoire-voice · the listener's test recordings, put together from voices `say -o` made at run
// time (the repository holds no recording of anyone's voice). Every input and the output are WAV,
// 16-bit PCM, one channel, 16 kHz: what `say -o x.wav --data-format=LEI16@16000` writes.
//
//   node mix.mjs OUT.wav PART...
//     FILE.wav            the recording
//     silence:SECONDS     silence
//     noise:SECONDS[:GAIN] noise (GAIN 0…1 of full scale, 0.08 by default), the same every run
//     over:A.wav:B.wav:SECONDS
//                         A with B laid over it from SECONDS in (one voice talking over another),
//                         as long as the longer of the two
//     quiet:FILE.wav:GAIN[:SECONDS]
//                         the recording at GAIN of its level (0.25 is 12 dB down), its first
//                         SECONDS only when given: Claude's voice as the microphone still hears it
//                         once the Mac's echo cancellation has removed most of it, until it was cut
//
// The parts follow one another. Node built-ins only.
import { readFileSync, writeFileSync } from 'node:fs'

const RATE = 16000

// The samples of a WAV file, after checking it is the format above.
export function readWav(path) {
  const b = readFileSync(path)
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${path} is not a WAV file`)
  let fmt = null
  for (let at = 12; at + 8 <= b.length; ) {
    const id = b.toString('ascii', at, at + 4)
    const size = b.readUInt32LE(at + 4)
    const body = at + 8
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(body), channels: b.readUInt16LE(body + 2), rate: b.readUInt32LE(body + 4), bits: b.readUInt16LE(body + 14) }
    if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.rate !== RATE || fmt.bits !== 16)
        throw new Error(`${path} is not 16-bit PCM, one channel, ${RATE} Hz (say -o … --data-format=LEI16@${RATE})`)
      const n = Math.floor(Math.min(size, b.length - body) / 2)
      const out = new Int16Array(n)
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(body + 2 * i)
      return out
    }
    at = body + size + (size % 2)
  }
  throw new Error(`${path} has no audio`)
}

export function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(36 + samples.length * 2, 4)
  b.write('WAVEfmt ', 8, 'ascii')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20) // PCM
  b.writeUInt16LE(1, 22) // one channel
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii')
  b.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(samples[i], 44 + 2 * i)
  return b
}

const seconds = (s, part) => {
  const v = Number(s)
  if (!Number.isFinite(v) || v < 0) throw new Error(`${part}: ${s} is not a number of seconds`)
  return Math.round(v * RATE)
}

// Noise from a fixed seed, so a failing run can be replayed: white noise with a slow swell, the
// way a fan or a room sounds, never words.
function noise(n, gain) {
  let seed = 0x2545f491
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const white = seed / 0x100000000 - 0.5
    const swell = 0.6 + 0.4 * Math.sin((2 * Math.PI * i) / (RATE * 1.7))
    out[i] = Math.round(white * 2 * gain * swell * 32767)
  }
  return out
}

function over(a, b, offset) {
  const out = new Int16Array(Math.max(a.length, offset + b.length))
  out.set(a)
  for (let i = 0; i < b.length; i++) out[offset + i] = Math.max(-32768, Math.min(32767, out[offset + i] + b[i]))
  return out
}

export function part(spec) {
  const [kind, ...rest] = spec.split(':')
  if (kind === 'silence') return new Int16Array(seconds(rest[0], spec))
  if (kind === 'noise') return noise(seconds(rest[0], spec), rest[1] === undefined ? 0.08 : Number(rest[1]))
  if (kind === 'quiet') {
    const gain = Number(rest[1])
    if (rest.length < 2 || !(gain >= 0 && gain <= 1)) throw new Error(`${spec}: quiet:FILE.wav:GAIN[:SECONDS], GAIN from 0 to 1`)
    const all = readWav(rest[0])
    return all.slice(0, rest[2] === undefined ? all.length : seconds(rest[2], spec)).map((v) => Math.round(v * gain))
  }
  if (kind === 'over') {
    if (rest.length !== 3) throw new Error(`${spec}: over:A.wav:B.wav:SECONDS`)
    return over(readWav(rest[0]), readWav(rest[1]), seconds(rest[2], spec))
  }
  return readWav(spec)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [out, ...parts] = process.argv.slice(2)
  if (!out || parts.length === 0) {
    process.stderr.write('usage: node mix.mjs OUT.wav PART... (FILE.wav, silence:S, noise:S[:GAIN], over:A.wav:B.wav:S, quiet:FILE.wav:GAIN[:S])\n')
    process.exit(2)
  }
  try {
    const pieces = parts.map(part)
    const all = new Int16Array(pieces.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of pieces) {
      all.set(p, at)
      at += p.length
    }
    writeFileSync(out, wav(all))
    process.stdout.write(`${out}: ${(all.length / RATE).toFixed(2)} s\n`)
  } catch (err) {
    process.stderr.write(`mix.mjs: ${err.message}\n`)
    process.exit(1)
  }
}
