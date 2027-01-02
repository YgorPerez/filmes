import {
  AudioSampleSink,
  Input,
  MATROSKA,
  MP4,
  UrlSource,
  VideoSampleSink,
  WEBM,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny'
import { audioRole, isAside } from '@filmes/finder/audio-role'
import { languageBase } from '@filmes/finder/language-lists'
import { isMetered, onWifi } from '@filmes/finder/playback-outcome'
import type { PreviewEvidence } from '@filmes/finder/slow-file'
import type { ReadAlignment } from '@filmes/finder/slow-change'

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

async function pictures(track: InputVideoTrack, start: number) {
  const context = new OffscreenCanvas(8, 6).getContext('2d', {
    willReadFrequently: true,
  })
  if (!context) return []
  const frames: { ms: number; luma: string }[] = []
  for await (const sample of new VideoSampleSink(track).samples(
    start,
    start + 2.25,
  )) {
    try {
      sample.draw(context, 0, 0, 8, 6)
      const pixels = context.getImageData(0, 0, 8, 6).data
      const y = new Uint8Array(48)
      for (let i = 0; i < y.length; i++) {
        const p = 4 * i
        y[i] = Math.round(
          0.299 * pixels[p]! + 0.587 * pixels[p + 1]! + 0.114 * pixels[p + 2]!,
        )
      }
      if (!y.some(Boolean)) return []
      frames.push({ ms: Math.round(sample.timestamp * 1000), luma: hex(y) })
    } finally {
      sample.close()
    }
  }
  return frames
}

// Preserve presentation timestamps. Missing audio, discontinuities and
// unsupported sample rates must never turn into zero-filled matching PCM.
async function samplesOf(track: InputAudioTrack, start: number) {
  const points = new Map<number, number>()
  let nextTime: number | undefined
  for await (const sample of new AudioSampleSink(track).samples(
    start,
    start + 2.5,
  )) {
    try {
      const step = sample.sampleRate / 8000
      if (!Number.isInteger(step) || !step) return
      const data = new Int16Array(
        sample.numberOfFrames * sample.numberOfChannels,
      )
      sample.copyTo(data, { format: 's16', planeIndex: 0 })
      // AAC packets have 1024 frames. Keep phase across packet boundaries
      // when the packet length is not a multiple of the decimation step.
      const first = Math.round(sample.timestamp * sample.sampleRate)
      if (
        nextTime !== undefined &&
        first !== Math.round(nextTime * sample.sampleRate)
      )
        return
      nextTime = (first + sample.numberOfFrames) / sample.sampleRate
      for (
        let i = ((-first % step) + step) % step;
        i < sample.numberOfFrames;
        i += step
      ) {
        const index = (first + i) / step
        if (points.has(index)) return
        let sum = 0
        for (let ch = 0; ch < sample.numberOfChannels; ch++)
          sum += data[i * sample.numberOfChannels + ch]!
        points.set(index, Math.round(sum / sample.numberOfChannels))
      }
    } finally {
      sample.close()
    }
  }
  return points
}

/** What a file says of itself in the header is there even when its pictures
 * and sound cannot be compared: `samples` is empty then. */
export async function decodeWindow(
  input: Input,
  at: number,
): Promise<PreviewEvidence | null> {
  const tags = (await input.getMetadataTags()).raw
  const edition = typeof tags?.EDITION === 'string' ? tags.EDITION.trim() : ''
  const tracks = await input.getAudioTracks()
  const videos = await input.getVideoTracks()
  const [audio] = tracks
  const [video] = videos
  // Which voice plays would not be known: no time will prove it.
  if (!audio || !video || tracks.length !== 1 || videos.length !== 1)
    return { edition: '', language: '', role: '', captions: null, samples: [] }
  const disposition = await audio.getDisposition()
  const language = languageBase(await audio.getLanguageCode())
  const name = await audio.getName()
  // ISO BMFF has no Matroska FlagOriginal. An explicit mdta declaration
  // can identify the dialogue only when the file has exactly one audio track.
  const original =
    (await input.getFormat()) === MP4
      ? tags?.AUDIO_ROLE === 'original'
      : disposition.original
  const kind = audioRole({ language, disposition, name })
  const said: PreviewEvidence = {
    edition,
    language,
    role: isAside({ role: kind }) ? kind : original ? 'original' : '',
    captions: null,
    samples: [],
  }
  if (!edition || !original || kind !== 'main') return said
  const start = at / 1000
  const picturesAt = await pictures(video, start)
  if (picturesAt.length < 3) return said
  const points = await samplesOf(audio, Math.max(0, start - 0.25))
  if (!points) return said
  const decoded = decodedSamples(picturesAt, points)
  return { ...said, ...decoded }
}

export function decodedSamples(
  picturesAt: { ms: number; luma: string }[],
  points: ReadonlyMap<number, number>,
) {
  // The shared 4 ms probes remain available to older readers. Verify every
  // intervening 8 kHz sample too, including the final probe. A missing point
  // is unknown even when both files lack it at exactly the same time.
  const first = picturesAt[0]?.ms
  const last = picturesAt.at(-1)?.ms
  if (first === undefined || last === undefined) return null
  const length = (last - first) * 8 + 32
  if (length < 32 || length > points.size) return null
  const pcm = new Int16Array(length)
  for (let i = 0; i < length; i++) {
    const point = points.get(first * 8 + i)
    if (point === undefined) return null
    pcm[i] = point
  }
  const continuousPcm = hex(new Uint8Array(pcm.buffer))
  const samples = picturesAt.map(({ ms, luma }) => {
    const offset = (ms - first) * 8 * 4
    return {
      ms,
      luma,
      audioMs: ms,
      pcm: continuousPcm.slice(offset, offset + 128),
    }
  })
  return { samples, continuousPcm }
}

export const decodeAlignment: ReadAlignment = async (video, at, signal) => {
  if (signal.aborted || !onWifi() || isMetered()) return null
  const input = new Input({
    formats: [MATROSKA, WEBM, MP4],
    source: new UrlSource(video.currentSrc, {
      maxCacheSize: 4 * 1024 * 1024,
      parallelism: 1,
      getRetryDelay: () => null,
      fetchFn: (url, options) => {
        if (signal.aborted || !onWifi() || isMetered())
          throw new Error('alignment_cancelled')
        return fetch(url, options)
      },
      handleUnhandledError: () => {
        if (!signal.aborted) console.warn('alignment_read_failed')
      },
    }),
  })
  const dispose = () => input.dispose()
  signal.addEventListener('abort', dispose, { once: true })
  try {
    return await decodeWindow(input, at)
  } finally {
    signal.removeEventListener('abort', dispose)
    dispose()
  }
}
