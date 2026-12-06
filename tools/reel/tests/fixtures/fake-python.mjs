#!/usr/bin/env node
// The voice environment's Python, faked for reel's tests. Run as `python kokoro-say.py --home H --batch JOBS`,
// it answers kokoro-say.py's batch protocol with silent wavs: each sentence lasts 1 s, with the job's gap
// between two (0.22 s when it gives none), as kokoro-say.py leaves. A job whose two files exist is
// skipped. A line whose text holds "(fail)" fails; one that holds "(hang)" never ends: it writes its pid
// to <home>/hang.pid and waits. Each call is appended to <home>/calls.jsonl, with its arguments and its
// Python variables.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const after = (flag) => args[args.indexOf(flag) + 1]
const home = after('--home')
const jobsFile = after('--batch')
const env = Object.fromEntries(['PYTHONSAFEPATH', 'PYTHONNOUSERSITE', 'PYTHONPATH', 'PYTHONHOME'].map((k) => [k, process.env[k] ?? null]))
appendFileSync(path.join(home, 'calls.jsonl'), `${JSON.stringify({ args, env })}\n`)

const RATE = 24000
function silentWav(sec) {
  const n = Math.round(sec * RATE)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVE', 8, 'ascii')
  b.write('fmt ', 12, 'ascii')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20) // PCM
  b.writeUInt16LE(1, 22) // mono
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii')
  b.writeUInt32LE(n * 2, 40)
  return b
}

const sentences = (text) => text.split(/\s+/).filter(Boolean).join(' ').split(/(?<=[.!?…])\s+/).filter((s) => /\w/.test(s))

for (const job of JSON.parse(readFileSync(jobsFile, 'utf8'))) {
  if (existsSync(job.out) && existsSync(`${job.out}.json`)) {
    const parts = JSON.parse(readFileSync(`${job.out}.json`, 'utf8'))
    console.log(JSON.stringify({ out: job.out, sec: parts.at(-1)?.end ?? 0, parts, cached: true }))
    continue
  }
  if (job.text.includes('(fail)')) {
    console.log(JSON.stringify({ out: job.out, error: 'the fake voice fails on (fail)' }))
    continue
  }
  if (job.text.includes('(hang)')) {
    writeFileSync(path.join(home, 'hang.pid'), String(process.pid))
    setInterval(() => {}, 1000)
    break
  }
  const gap = job.gap ?? 0.22
  const parts = []
  let at = 0
  for (const s of sentences(job.text)) {
    if (parts.length) at += gap
    parts.push({ text: s, start: Math.round(at * 1000) / 1000, end: Math.round((at + 1) * 1000) / 1000 })
    at += 1
  }
  writeFileSync(job.out, silentWav(at))
  writeFileSync(`${job.out}.json`, JSON.stringify(parts))
  console.log(JSON.stringify({ out: job.out, sec: Math.round(at * 1000) / 1000, parts }))
}
