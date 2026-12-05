// grimoire · tests for cutting and encoding a raw device video
//   Run:  node tools/sigma/tests/capture-transcode.test.mjs
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { parseLeadingFreeze, transcodeClip } = sigma

describe('parseLeadingFreeze', () => {
  it('is the end of a freeze that starts with the video: the screen did not move before the story was mounted again', () => {
    const out = [
      'frame:0 pts:0 pts_time:0',
      'lavfi.freezedetect.freeze_start=0',
      'frame:31 pts:31 pts_time:1.03333',
      'lavfi.freezedetect.freeze_duration=1.03333',
      'lavfi.freezedetect.freeze_end=1.03333',
      'frame:90 pts:90 pts_time:3',
      'lavfi.freezedetect.freeze_start=2.5',
    ].join('\n')

    assert.deepEqual(parseLeadingFreeze(out), { kind: 'lead', seconds: 1.03333 })
  })

  it('is no lead when the first frames already move', () => {
    const out = [
      'frame:0 pts:0 pts_time:0',
      'lavfi.freezedetect.freeze_start=1.5',
      'lavfi.freezedetect.freeze_end=2.5',
    ].join('\n')

    assert.deepEqual(parseLeadingFreeze(out), { kind: 'lead', seconds: 0 })
  })

  it('is frozen when the freeze never ends: nothing moved in the whole recording', () => {
    const out = ['frame:0 pts:0 pts_time:0', 'lavfi.freezedetect.freeze_start=0'].join(
      '\n',
    )

    assert.deepEqual(parseLeadingFreeze(out), { kind: 'frozen' })
  })
})

const log = []

const scratch = (name) => ({
  path: `/scratch/${name}`,
  take: async () => {
    log.push(`take /scratch/${name}`)
    return Buffer.from(`bytes of ${name}`)
  },
})

const runner =
  (answers) =>
  async (cmd, args) => {
    log.push([cmd, ...args].join(' '))
    if (args.some((arg) => arg.includes('freezedetect'))) {
      return Buffer.from(answers.freeze)
    }
    return Buffer.from(cmd === 'ffprobe' ? answers.probe : '')
  }

beforeEach(() => {
  log.length = 0
})

describe('transcodeClip', () => {
  it('trims what came before the remount, then encodes H.264 yuv420p faststart at half the pixels, no audio', async () => {
    const raw = scratch('raw.mov')
    const probe = JSON.stringify({
      streams: [{ width: 602, height: 1310 }],
      format: { duration: '3.000000' },
    })

    const clip = await transcodeClip({
      raw,
      motion: { duration: 3, trigger: 'mount' },
      run: runner({
        freeze:
          'lavfi.freezedetect.freeze_start=0\nlavfi.freezedetect.freeze_end=1.2\n',
        probe,
      }),
      scratch,
    })

    assert.deepEqual(log, [
      'ffmpeg -v error -i /scratch/raw.mov -an -vf fps=30,freezedetect=n=-90dB:d=0.15,metadata=mode=print:file=- -f null -',
      'ffmpeg -v error -y -ss 1.05 -i /scratch/raw.mov -t 3 -an -vf fps=30,scale=trunc(iw/4)*2:trunc(ih/4)*2 -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -movflags +faststart /scratch/clip-out.mp4',
      'ffprobe -v error -select_streams v:0 -show_entries stream=width,height:format=duration -of json /scratch/clip-out.mp4',
      'take /scratch/clip-out.mp4',
      'take /scratch/raw.mov',
    ])
    assert.deepEqual(clip, {
      mp4: Buffer.from('bytes of clip-out.mp4'),
      duration: 3,
      width: 602,
      height: 1310,
    })
  })

  it('fails when nothing moved in the whole recording', async () => {
    await assert.rejects(transcodeClip({
        raw: scratch('raw.mov'),
        motion: { duration: 3, trigger: 'mount' },
        run: runner({ freeze: 'lavfi.freezedetect.freeze_start=0\n', probe: '' }),
        scratch,
      }), { message: 'nothing moved in the recording: is reduced motion still forced, or does the story only animate after a trigger?' })
    assert.deepEqual(log, [
      'ffmpeg -v error -i /scratch/raw.mov -an -vf fps=30,freezedetect=n=-90dB:d=0.15,metadata=mode=print:file=- -f null -',
      'take /scratch/raw.mov',
    ])
  })

  it('reports the length the clip really has when the recording was cut short', async () => {
    const clip = await transcodeClip({
      raw: scratch('raw.mov'),
      motion: { duration: 8, trigger: 'mount' },
      run: runner({
        freeze: '',
        probe: JSON.stringify({
          streams: [{ width: 540, height: 1200 }],
          format: { duration: '6.4670' },
        }),
      }),
      scratch,
    })

    assert.deepEqual(clip, { mp4: Buffer.from('bytes of clip-out.mp4'), duration: 6.47, width: 540, height: 1200 })
  })
})
