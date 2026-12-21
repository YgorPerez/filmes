// @vitest-environment happy-dom
import { usePlayer } from '@filmes/finder/web-player'
import { holdContinuation, type PlaybackResume } from '@filmes/finder/handoff'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { HeldContinuation } from './continue-in-app'

const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/130.0 Mobile'
const handoff = 'h'.repeat(32)
const place = { position: 13000, paused: false, subtitles: null }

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

function queries({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  )
}

/** The resolver's answers by action; the stable APK by `apk`. */
function server(
  resolver: (from: number) => Response | Promise<Response>,
  apk = true,
) {
  const sent: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('Finder.apk'))
      return apk
        ? new Response(null, {
            headers: {
              'content-type': 'application/vnd.android.package-archive',
              'content-length': '1000',
            },
          })
        : new Response(null, { status: 404 })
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

it('puts the Finder app before VLC once the browser runs out, and keeps the continuation for the return', async () => {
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
  // Back in the browser: one tap opens the same place, never on its own.
  render(
    <HeldContinuation
      target={{ film: 'tt9000101' }}
      continueAgain={() => undefined}
    />,
    { wrapper: queries },
  )
  expect(
    screen.getByRole('link', { name: 'Continuar no app' }).getAttribute('href'),
  ).toBe(link)
  expect(
    await screen.findByRole('link', { name: 'Instalar o Finder' }),
  ).toHaveProperty('pathname', '/android/estavel/Finder.apk')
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

it('asks for a new hold once the kept one expired, and forgets it on Agora não', async () => {
  server(() => Response.json({}), false)
  holdContinuation(
    localStorage,
    { film: 'tt9000101' },
    {
      handoff,
      expiresAt: new Date(Date.now() - 1).toISOString(),
      place,
    },
  )
  const again = vi.fn<(held: PlaybackResume) => undefined>(() => undefined)
  render(
    <HeldContinuation target={{ film: 'tt9000101' }} continueAgain={again} />,
    { wrapper: queries },
  )
  expect(screen.getByText(/expirou/)).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Continuar no app' })).toBeNull()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Continuar no app' }))
  expect(again).toHaveBeenCalledWith(place)
  // No stable APK to download: no Instalar o Finder.
  expect(screen.queryByRole('link', { name: 'Instalar o Finder' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByRole('region', { name: 'Continuar no app' })).toBeNull()
  expect(localStorage.length).toBe(0)
})

it('shows nothing on a TV or a computer', () => {
  holdContinuation(
    localStorage,
    { film: 'tt9000101' },
    {
      handoff,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      place,
    },
  )
  for (const agent of [
    'Mozilla/5.0 (Linux; Android 12; Android TV) Chrome/130.0',
    'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0',
  ]) {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    const { container } = render(
      <HeldContinuation
        target={{ film: 'tt9000101' }}
        continueAgain={() => undefined}
      />,
      { wrapper: queries },
    )
    expect(container.textContent).toBe('')
    cleanup()
  }
})
