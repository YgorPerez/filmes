import { expect, it } from 'vite-plus/test'
import { compareConverter } from './compare-converter.ts'

const input = {
  key: 'private',
  download: 'SAMPLE',
  track: 'por1',
  quality: 'full',
}
const origin = 'https://1.stream.real-debrid.com'
const info = {
  duration: 20,
  details: { audio: { eng1: {}, por1: {} } },
  modelUrl:
    origin + '/secret/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
}
const links = {
  liveMP4: { full: origin + '/secret.mp4' },
  apple: { full: origin + '/secret.m3u8' },
  dash: { full: origin + '/secret.mpd' },
}

it('checks the same download and positions in each format without revealing the links', async () => {
  const calls: string[] = []
  const requests: string[] = []
  const report = await compareConverter(
    input,
    async (url) => {
      requests.push(url)
      return Response.json(url.includes('mediaInfos') ? info : links)
    },
    async (url, seek) => {
      calls.push(url + '#' + seek)
      return {
        result: 'decoded',
        firstMediaMs: 5,
        tone: 440,
        brightness: seek || url.endsWith('=10') ? 255 : 0,
      }
    },
  )
  expect(requests.map((url) => url.split('/').slice(-2).join('/'))).toEqual([
    'mediaInfos/SAMPLE',
    'transcode/SAMPLE',
  ])
  expect(calls).toEqual([
    origin + '/secret/por1/none/aac/full.mp4?t=0#0',
    origin + '/secret/por1/none/aac/full.mp4?t=10#0',
    ...Object.values(links).flatMap(({ full }) => [full + '#0', full + '#10']),
  ])
  expect(report.samples).toHaveLength(8)
  for (const sample of report.samples)
    expect(sample).toMatchObject({
      result: 'decoded',
      audio: true,
      position: true,
      firstMediaMs: 5,
    })
  expect(JSON.stringify(report)).not.toMatch(/private|SAMPLE|https|secret/)
})

it('finishes both samples before starting another format or requesting new links', async () => {
  const events: string[] = []
  await compareConverter(
    input,
    async (url) => {
      const template = url.includes('mediaInfos')
      events.push(template ? 'template' : 'transcode')
      return Response.json(template ? info : links)
    },
    async () => {
      events.push('start')
      await Promise.resolve()
      events.push('finish')
      return { result: 'decoded' }
    },
  )
  const pair = ['start', 'finish', 'start', 'finish']
  expect(events).toEqual([
    'template',
    ...pair,
    'transcode',
    ...pair,
    ...pair,
    ...pair,
  ])
})

it('keeps a metadata timeout apart from a media HTTP error, mismatches and unavailable quality', async () => {
  const report = await compareConverter(
    input,
    async (url) => {
      if (url.includes('mediaInfos'))
        throw new DOMException('secret', 'TimeoutError')
      return Response.json({ ...links, dash: { low: links.dash.full } })
    },
    async (url, seek) => {
      if (url.endsWith('.mp4')) return { result: 'http', status: 503 }
      if (!seek) return { result: 'timeout', firstMediaMs: 20 }
      return { result: 'decoded', firstMediaMs: 50, tone: 880, brightness: 0 }
    },
  )
  expect(report.metadata).toMatchObject([
    { route: 'mediaInfos', result: 'timeout' },
    { route: 'transcode', result: 'ok' },
  ])
  expect(report.samples).toMatchObject([
    { result: 'http', status: 503 },
    { result: 'http', status: 503 },
    { result: 'timeout', firstMediaMs: 20 },
    { result: 'decoded', audio: false, position: false },
    { format: 'dash', result: 'missing_quality' },
  ])
  expect(JSON.stringify(report)).not.toContain('secret')
})

it('rejects an absent track and unsafe media addresses before handing them to a decoder', async () => {
  let opened = 0
  const report = await compareConverter(
    { ...input, track: 'spa1' },
    async (url) =>
      Response.json(
        url.includes('mediaInfos')
          ? info
          : {
              liveMP4: { full: origin + '/private' },
              apple: { full: 'https://other.invalid/private-token' },
              dash: { full: origin + "/file'\nfile 'file:/tmp/private-token" },
            },
      ),
    async () => {
      opened++
      return { result: 'decode' }
    },
  )
  expect(opened).toBe(0)
  expect(report.samples.map((sample) => sample.result)).toEqual([
    'missing_track',
    'unsafe',
    'unsafe',
    'unsafe',
  ])
})

it('does not call the provider without an explicit controlled download', async () => {
  let requested = false
  await expect(
    compareConverter(
      { ...input, download: '' },
      async () => {
        requested = true
        return new Response(null, { status: 403 })
      },
      async () => ({ result: 'decode' }),
    ),
  ).resolves.toMatchObject({ result: 'missing_input' })
  expect(requested).toBe(false)
})
