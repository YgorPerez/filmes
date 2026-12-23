// @vitest-environment happy-dom
// A play that fails says so to the server, and plays, recovers and fails the
// same whether or not a report leaves (#2924).
import { receiveFailures } from '@filmes/finder/failure-report'
import { siteFailures } from '@filmes/finder/web-failure-report'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

const file = (next: number, id: string) => ({
  next,
  fileId: id.repeat(64),
  release: `Mare.Baixa.${id}.1080p.mkv`,
  codec: 'HEVC',
  size: 1000,
  resolution: 1080,
  audio: ['pt-BR'],
  addons: ['torrentio'],
})
const FILES = [file(1, 'a'), file(2, 'b')]
const LINK = 'https://link.example/d/T0K3N'

type Body = Record<string, unknown>
let posted: Body[]
let asked: number
/** The address the question went to: who was watching is in it. */
let askedFor: string
/** What `/api/falhas` answers: to the question, and to a report. */
let reports: { ask: () => Promise<Response>; keep: () => Promise<Response> }
let resolver: (body: Body) => Response

beforeEach(() => {
  localStorage.clear()
  posted = []
  asked = 0
  reports = {
    ask: async () => Response.json({ automatic: true }),
    keep: async () => new Response(null, { status: 204 }),
  }
  resolver = ({ failedFiles = [] }) => {
    const left = FILES.find(
      (f) => !(failedFiles as string[]).includes(f.fileId),
    )
    return left
      ? Response.json({
          ...left,
          url: `${LINK}/${left.next}`,
          linkId: 'link',
          sources: [1, 2],
          sourceDetails: FILES,
          remaining: 2 - left.next,
        })
      : Response.json({ error: 'no_source' }, { status: 404 })
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/falhas')) {
      if (!init) {
        asked++
        askedFor = url
        return reports.ask()
      }
      posted.push(JSON.parse(init.body as string) as Body)
      return reports.keep()
    }
    if (url.endsWith('resolver'))
      return resolver(JSON.parse(init!.body as string) as Body)
    return Response.json({ position: 0, revisions: [1] })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const settled = () => act(() => new Promise((done) => setTimeout(done)))

function open(props: FilmPlayerProps = film) {
  const { result } = renderHook(() => usePlayer(props, () => {}))
  return {
    player: () => result.current,
    /** The file on the screen breaks. */
    breaks: async () => {
      const { next } = result.current.source!
      await act(() => result.current.play(next, true))
    },
  }
}

/** Plays, breaks both files, and tells what she saw at each step. */
async function brokenPlay() {
  const { player, breaks } = open()
  const seen = () => {
    const { source, pending, failure } = player()
    return {
      url: source?.url,
      note: source?.note,
      pending,
      message: failure?.message,
      actions: failure?.actions,
    }
  }
  const steps = []
  await act(() => player().play(0))
  steps.push(seen())
  await breaks()
  steps.push(seen())
  await breaks()
  steps.push(seen())
  await settled()
  steps.push(seen())
  return steps
}

function reporting() {
  const stop = receiveFailures(siteFailures('20261120.101500-7ac8dd0a4'))
  return { [Symbol.dispose]: stop }
}

it('says the title, the last file, the version and the steps once the play ends, not on a recovery', async () => {
  using _ = reporting()
  const steps = await brokenPlay()
  expect(steps[1]).toMatchObject({ url: `${LINK}/2` })
  expect(steps[2]!.message).toContain('As tentativas automáticas terminaram')

  expect(askedFor).toBe('/api/falhas?quem=bruno')
  expect(posted).toHaveLength(1)
  expect(posted[0]).toMatchObject({
    watchers: ['bruno'],
    report: {
      client: 'site',
      operation: 'playback',
      code: 'media_error',
      version: '20261120.101500-7ac8dd0a4',
      film: film.film,
      file: {
        id: 'b'.repeat(64),
        name: 'Mare.Baixa.b.1080p.mkv',
        container: 'mkv',
        codec: 'hevc',
        provider: 'torrentio',
        route: 'debrid',
      },
      audio: 'pt-BR',
    },
  })
  const { report } = posted[0] as { report: { steps: Body[] } }
  expect(report.steps.map((s) => s.step)).toEqual([
    'start',
    'media',
    'replacement',
    'media',
  ])
  expect(JSON.stringify(posted)).not.toContain('T0K3N')
})

it('plays, recovers and fails the same with the reports on, off, refused or out of reach', async () => {
  const without = await brokenPlay()
  cleanup()
  expect(asked).toBe(0)
  const never = () => new Promise<Response>(() => {})
  const down = () => Promise.reject(new TypeError('offline'))
  const cases = {
    on: {},
    off: { ask: async () => Response.json({ automatic: false }) },
    refused: { keep: async () => Response.json({}, { status: 403 }) },
    broken: { ask: async () => new Response('<html>', { status: 502 }) },
    down: { ask: down },
    'down after asking': { keep: down },
    silent: { ask: never },
  }
  const usual = { ...reports }
  using _ = reporting()
  for (const [name, answers] of Object.entries(cases)) {
    localStorage.clear()
    posted = []
    reports = { ...usual, ...answers }
    expect({ name, steps: await brokenPlay() }).toEqual({
      name,
      steps: without,
    })
    cleanup()
    // Nothing leaves without a yes, and a report that fails raises no other.
    expect({ name, sent: posted.length }).toEqual({
      name,
      sent: 'ask' in answers ? 0 : 1,
    })
  }
})

it('says nothing of a file or link of her own, not even that one broke', async () => {
  using _ = reporting()
  const { player, breaks } = open()
  await act(async () => player().supply('https://media.example/own.webm'))
  await breaks()
  await settled()
  expect(player().failure?.message).toContain('escolhido parou de tocar')
  expect(asked).toBe(0)

  // A later play of the title that fails tells its own steps only.
  await act(async () => player().supply('https://media.example/own.webm'))
  await act(() => player().play(0))
  await breaks()
  await breaks()
  await settled()
  expect(posted).toHaveLength(1)
  expect(JSON.stringify(posted)).not.toContain('media.example')
})

it.each([
  ['playback_terms', 403],
  ['playback_off', 403],
  ['forbidden', 403],
])(
  'a play the server refuses on purpose (%s) is no failure',
  async (error, status) => {
    using _ = reporting()
    resolver = () => Response.json({ error }, { status })
    const { player } = open()
    await act(() => player().play(0))
    await settled()
    expect(player().failure).toBeDefined()
    expect(asked).toBe(0)
  },
)

it('a play with no source says why, with the status and no file', async () => {
  using _ = reporting()
  resolver = () => Response.json({ error: 'no_source' }, { status: 404 })
  const { player } = open()
  await act(() => player().play(0))
  await settled()
  expect(posted[0]).toMatchObject({
    report: { code: 'no_source', status: 404 },
  })
  expect(posted[0]!.report).not.toHaveProperty('file')
})
