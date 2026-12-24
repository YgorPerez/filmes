// @vitest-environment happy-dom
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/130.0 Mobile'
const handoff = 'h'.repeat(32)

const film = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  details: { title: 'O Irlandês' },
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 720,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
} as const

/** The resolver's answers by action. */
function server(resolver: (from: number) => Response | Promise<Response>) {
  const sent: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {}
    if (url.endsWith('continuar')) {
      sent.push(body)
      return Response.json({
        handoff,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      })
    }
    if (url.endsWith('resolver')) return resolver(body.from as number)
    return Response.json({ position: 13 })
  })
  return sent
}

beforeEach(() => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(PHONE)
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('puts the Finder app before VLC once the browser runs out, at her place', async () => {
  const sent = server((from) =>
    Response.json({
      url: 'https://fixture.test/' + from,
      next: from + 1,
      sources: [1],
      manualFallback: true,
    }),
  )
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  await act(() => result.current.play(1, true))
  const failure = result.current.failure!
  expect(failure.links?.map((l) => l.label)).toEqual([
    'Abrir no Finder',
    'Abrir no VLC',
  ])
  const link = await failure.continueInApp!(failure.links![0].href)
  expect(link).toMatch(/^intent:\/\/play\/tt9000101\?continuar=h{32}#Intent/)
  expect(sent).toEqual([
    expect.objectContaining({ film: 'tt9000101', position: 13 }),
  ])
  // Nothing of it stays in the browser (#3186).
  expect(JSON.stringify(localStorage)).not.toContain(handoff)
})

it.each([
  ['a refused play', 403, { error: 'forbidden' }],
  ['a title with no source', 404, { error: 'not_found' }],
  ['no source in her audio or quality', 200, { error: 'no_source' }],
])('never offers the app for %s', async (_, status, body) => {
  server(() => Response.json(body, { status }))
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  expect(result.current.failure?.message).toBeTruthy()
  expect(result.current.failure?.links).toBeUndefined()
})

it('offers the app, at the saved position, when she ends the search', async () => {
  server(() => new Promise<Response>(() => {}))
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(async () => {
    void result.current.play(0)
  })
  await act(async () => result.current.stopRecovery(true))
  const failure = result.current.failure!
  expect(failure.links?.map((l) => l.label)).toEqual(['Abrir no Finder'])
  // Nothing played here: the app opens the title where she last stopped.
  expect(failure.continueInApp).toBeUndefined()
})
