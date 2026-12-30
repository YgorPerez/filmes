// #5494. Generate the controlled fixture outside the checkout:
// ffmpeg -f lavfi -i "color=black:s=320x180:r=25,drawbox=color=white:t=fill:enable='gte(t,9)'" \
//   -f lavfi -i sine=frequency=880 -f lavfi -i sine=frequency=440 -map 0:v -map 1:a -map 2:a \
//   -metadata:s:a:0 language=eng -metadata:s:a:1 language=por -t 20 -c:v libx264 -g 25 -c:a aac sample.mp4
//
// After authorizing that file, provide RD_TEST_KEY and RD_TEST_DOWNLOAD (the
// unrestricted download ID) through a private environment, never arguments.
// Run node frontend/scripts/compare-converter.ts with FFmpeg 7 on PATH.
// RD_TEST_TRACK names the 440 Hz track in mediaInfos. RD_TEST_QUALITY must
// match exactly on both paths. Transcode has no documented audio parameter,
// so check its first audio against that same tone. Only count rows with
// decoded picture and sound and both markers correct, including after seek.
// A local decoder cannot demonstrate Chromecast playback.
import { spawn } from 'node:child_process'
import { pieceAddress } from '@filmes/finder/converted-file'

type Input = { key: string; download: string; track: string; quality: string }
type RequestMetadata = (url: string, init: RequestInit) => Promise<Response>
type Decode = (
  url: string,
  seek: number,
) => Promise<{
  result:
    | 'decoded'
    | 'timeout'
    | 'http'
    | 'decode'
    | 'unavailable'
    | 'decoder_exit'
  status?: number
  firstMediaMs?: number
  tone?: number
  brightness?: number
}>
const elapsed = (start: number) => Math.round(performance.now() - start)

function field(data: unknown, key: string): unknown {
  return data && typeof data === 'object' && Object.hasOwn(data, key)
    ? Reflect.get(data, key)
    : undefined
}

function inOrder<T, R>(
  inputs: readonly T[],
  measure: (input: T) => Promise<R>,
) {
  return inputs.reduce(
    (previous, input) =>
      previous.then(async (results) => {
        results.push(await measure(input))
        return results
      }),
    Promise.resolve<R[]>([]),
  )
}

export async function compareConverter(
  input: Input,
  request: RequestMetadata,
  decode: Decode,
) {
  const { key, download, track, quality } = input
  if (
    !key ||
    !/^[a-zA-Z0-9]+$/.test(download) ||
    !/^[a-z]{3}\d{1,2}$/.test(track) ||
    !/^[\w-]+$/.test(quality)
  )
    return { result: 'missing_input', metadata: [], samples: [] }
  // Each measurement gets the network and the decoder to itself. Fetch
  // the second set of signed URLs only when ready to use them.
  async function compareRoute(route: 'mediaInfos' | 'transcode') {
    const start = performance.now()
    const { data, ...answer } = await readMetadata(
      route,
      key,
      download,
      request,
    )
    const metadata = { route, ...answer, ms: elapsed(start) }
    if (answer.result !== 'ok') return { metadata, samples: [] }
    const measureFormat = (format: string) =>
      compareFormat(format, data, input, decode)
    const formats =
      route === 'mediaInfos' ? ['template'] : ['liveMP4', 'apple', 'dash']
    const samples = await inOrder(formats, measureFormat)
    return { metadata, samples: samples.flat() }
  }
  const routes = await inOrder(
    ['mediaInfos', 'transcode'] as const,
    compareRoute,
  )
  return {
    metadata: routes.map(({ metadata }) => metadata),
    samples: routes.flatMap(({ samples }) => samples),
    receiver: 'unmeasured',
  }
}

async function compareFormat(
  format: string,
  data: unknown,
  { key, download, track, quality }: Input,
  decode: Decode,
) {
  const template = format === 'template'
  if (template && !field(field(field(data, 'details'), 'audio'), track)) {
    return [{ format, result: 'missing_track' }]
  }
  const address = template
    ? field(data, 'modelUrl')
    : field(field(data, format), quality)
  if (typeof address !== 'string') {
    return [{ format, result: 'missing_quality' }]
  }
  if (
    !/^https:\/\/[\w.-]+\.real-debrid\.com\/[^'\s\\]+$/.test(address) ||
    address.includes(key)
  ) {
    return [{ format, result: 'unsafe' }]
  }
  const sample = async (at: number) => {
    const url = template
      ? pieceAddress(
          { download, url: address, quality, duration: 20, audio: [] },
          track,
          at,
        )
      : address
    const opened = performance.now()
    const { result, status, firstMediaMs, tone, brightness } = await decode(
      url,
      template ? 0 : at,
    )
    return {
      format,
      at,
      result,
      status,
      firstMediaMs,
      ms: elapsed(opened),
      audio: tone === undefined ? undefined : Math.abs(tone - 440) < 15,
      position:
        brightness === undefined
          ? undefined
          : at === 0
            ? brightness < 40
            : brightness > 215,
    }
  }

  return inOrder([0, 10], sample)
}

async function readMetadata(
  route: string,
  key: string,
  download: string,
  request: RequestMetadata,
) {
  try {
    const response = await request(
      'https://api.real-debrid.com/rest/1.0/streaming/' +
        route +
        '/' +
        download,
      {
        headers: { Authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
      },
    )
    const status = response.status
    if (!response.ok) {
      await response.body?.cancel()
      return { result: 'http', status }
    }
    const data: unknown = await response.json()
    return { data, result: 'ok', status }
  } catch (error) {
    return {
      result:
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : error instanceof SyntaxError
            ? 'invalid_json'
            : 'network',
    }
  }
}

// A controlled tone distinguishes a fallback to the wrong voice even after
// the converter strips language metadata. Count positive crossings at 8 kHz.
function frequency(pcm: Buffer) {
  let crossings = 0
  for (let i = 2; i < pcm.length; i += 2) {
    if (pcm.readInt16LE(i - 2) <= 0 && pcm.readInt16LE(i) > 0) crossings++
  }
  return (crossings * 16000) / pcm.length
}

// Feed the signed address through stdin, never argv. Only numeric HTTP status
// leaves stderr. Decode one second of both streams, discarding seek preroll.
const measure: Decode = (url, seek) =>
  new Promise((resolve) => {
    const start = performance.now()
    const child = spawn(
      'ffmpeg',
      [
        '-loglevel',
        'warning',
        '-copyts',
        '-protocol_whitelist',
        'pipe,https,tls,tcp,crypto',
        '-safe',
        '0',
        '-f',
        'concat',
        '-i',
        'pipe:0',
        '-map',
        '0:v:0',
        '-ss',
        '0',
        '-t',
        '1',
        '-vf',
        'scale=1:1',
        '-pix_fmt',
        'gray',
        '-f',
        'rawvideo',
        'pipe:1',
        '-map',
        '0:a:0',
        '-ss',
        '0',
        '-t',
        '1',
        '-ar',
        '8000',
        '-ac',
        '1',
        '-f',
        's16le',
        'pipe:3',
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: { PATH: process.env.PATH },
      },
    )
    const video: Buffer[] = []
    const audio: Buffer[] = []
    let firstMediaMs: number | undefined
    let status: number | undefined
    let timeout = false
    const timer = setTimeout(() => {
      timeout = true
      child.kill('SIGKILL')
    }, 20000)
    function collect(stream: Buffer[], bytes: Buffer) {
      stream.push(bytes)
      if (video.length && audio.length) firstMediaMs ??= elapsed(start)
    }
    child.stdout?.on('data', (bytes: Buffer) => collect(video, bytes))
    child.stdio[3]?.on('data', (bytes: Buffer) => collect(audio, bytes))
    child.stderr?.on('data', (bytes: Buffer) => {
      const match = /HTTP (?:error |server returned )?([45]\d\d)/i.exec(
        bytes.toString(),
      )
      if (match) status = Number(match[1])
    })
    child.on('error', () => resolve({ result: 'unavailable' }))
    child.stdin?.on('error', () => resolve({ result: 'decode' }))
    child.on('close', (code) => {
      clearTimeout(timer)
      const frames = Buffer.concat(video)
      const pcm = Buffer.concat(audio)
      if (
        timeout ||
        status ||
        code !== 0 ||
        frames.length < 20 ||
        pcm.length < 15000
      ) {
        resolve({
          result: timeout
            ? 'timeout'
            : status
              ? 'http'
              : code === null
                ? 'decoder_exit'
                : 'decode',
          status,
          firstMediaMs,
        })
        return
      }
      resolve({
        result: 'decoded',
        firstMediaMs,
        tone: frequency(pcm),
        brightness: frames[0],
      })
    })
    child.stdin?.end(
      "ffconcat version 1.0\nfile '" +
        url +
        "'\n" +
        (seek ? 'inpoint ' + seek + '\n' : ''),
    )
  })

if (import.meta.main) {
  const {
    RD_TEST_KEY: key = '',
    RD_TEST_DOWNLOAD: download = '',
    RD_TEST_TRACK: track = 'por1',
    RD_TEST_QUALITY: quality = 'full',
  } = process.env
  const report = await compareConverter(
    { key, download, track, quality },
    fetch,
    measure,
  )
  console.log(JSON.stringify(report))
  if ('result' in report) process.exitCode = 1
}
