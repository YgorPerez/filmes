// @vitest-environment happy-dom
// The Motor do filmes on a computer without it (#4919): offered at the first
// title, and the main way out of one that only plays with it.
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import {
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { browserLink, type BrowserLink } from './browser-link'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'
import { TvSends } from './tv-sends'

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0'
const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/142.0 Mobile'
const HASH = 'a'.repeat(40)

type Asked = { list?: boolean; motor?: boolean }

/** The Motor, once installed; without ffmpeg it does not remux. */
let motor: { remux: boolean } | undefined
/** What the resolver answers a page with no Motor. */
let answer: () => Response | Promise<Response>
let asked: Asked[]
let probes: number

function onLoopback(path: string) {
  if (path === 'filmes') probes++
  if (!motor) throw new TypeError('refused')
  return Response.json(
    path === 'filmes'
      ? { service: 'filmes-motor', ready: true, ...motor }
      : { files: [{}] },
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, {
      userAgent: { value: WINDOWS, configurable: true },
    }),
  )
  motor = undefined
  answer = torrentOnly
  asked = []
  probes = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('http://127.0.0.1'))
      return onLoopback(url.replace('http://127.0.0.1:11471/', ''))
    if (!url.endsWith('resolver'))
      return Response.json({ position: 620_000, revisions: [1] })
    const body = JSON.parse(init?.body as string) as Asked
    if (body.list) return Response.json({})
    asked.push(body)
    return body.motor ? throughMotor() : answer()
  })
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const torrentOnly = () =>
  Response.json(
    {
      error: 'torrent_only',
      torrents: [
        {
          next: 1,
          magnet: 'magnet:?xt=urn:btih:' + HASH,
          resolution: 1080,
          audio: ['pt-BR'],
          reason: 'peers',
        },
      ],
    },
    { status: 422 },
  )
const throughMotor = () =>
  Response.json({
    next: 1,
    fileId: 'f'.repeat(64),
    sources: [1],
    audio: ['pt-BR'],
    torrent: { infoHash: HASH, fileIdx: 0, trackers: [] },
  })
const byItself = () =>
  Response.json({
    next: 1,
    fileId: 'f'.repeat(64),
    sources: [1],
    audio: ['pt-BR'],
    url: 'https://link.example/film.mp4',
    selfSufficient: true,
  })

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const click = async (element: HTMLElement) => {
  // The page stays: a release is a download.
  element.addEventListener('click', (event) => event.preventDefault())
  await act(async () => element.click())
  await pass(50)
}

async function play(position = 0) {
  render(<FilmPlayer {...film} position={position} />)
  await click(
    screen.getByRole('button', { name: /^(Assistir filme|Continuar de)/u }),
  )
}

const offer = () => screen.queryByRole('region', { name: 'Motor do filmes' })
const picture = () => document.querySelector<HTMLElement>('[data-player]')!
const install = () =>
  within(picture()).getByRole('link', { name: 'Instalar o Motor do filmes' })
const video = () => document.querySelector('video')

it('offers it at the first title, which plays all the same, and asks this computer nothing', async () => {
  answer = byItself
  await play()
  expect(video()).toBeTruthy()
  const card = within(offer()!)
  expect(
    card
      .getByRole('link', { name: 'Baixar para Windows' })
      .getAttribute('href'),
  ).toMatch(/\.msi$/u)
  expect(offer()!.textContent).toContain('endereço IP')
  expect(
    card.getByRole('link', { name: /privacidade/u }).getAttribute('href'),
  ).toBe('/privacidade')
  expect(probes).toBe(0)
})

it('she says no once, and the film goes on with the focus in the player', async () => {
  answer = byItself
  await play()
  await click(within(offer()!).getByRole('button', { name: 'Agora não' }))
  expect(offer()).toBeNull()
  expect(video()).toBeTruthy()
  expect(document.activeElement?.contains(video())).toBe(true)
  expect(document.activeElement).not.toBe(document.body)
  cleanup()
  await play()
  expect(offer()).toBeNull()
})

it('installed beside a film that plays, it says so and leaves the film alone', async () => {
  answer = byItself
  await play()
  const playing = video()
  await click(
    within(offer()!).getByRole('link', { name: 'Baixar para Windows' }),
  )
  motor = { remux: true }
  await pass(4000)
  expect(within(offer()!).getByRole('status').textContent).toMatch(/pronto/u)
  expect(video()).toBe(playing)
  expect(asked).toHaveLength(1)
  cleanup()
  await play()
  expect(offer()).toBeNull()
})

it('leads the way out of a title only it plays, with the app beside it', async () => {
  await play()
  const ways = within(picture())
    .getAllByRole('link')
    .map((link) => link.textContent)
  expect(ways).toEqual(['Instalar o Motor do filmes', 'Abrir no app'])
  expect(within(picture()).getByRole('alert').textContent).toContain(
    'Com o Motor do filmes',
  )
  // In the open: nothing to unfold, and said once.
  expect(offer()!.closest('details')).toBeNull()
  expect(
    within(offer()!).queryByRole('button', { name: 'Agora não' }),
  ).toBeNull()
})

it('still leads there after she said no to the first offer', async () => {
  localStorage.setItem('finder-motor-declined', '1')
  await play()
  expect(install()).toBeTruthy()
})

it('starts the title from its point once the Motor answers, with no other press', async () => {
  await play(620_000)
  await click(install())
  await pass(6000)
  expect(asked.some((body) => body.motor)).toBe(false)
  motor = { remux: true }
  await pass(4000)
  expect(asked.at(-1)?.motor).toBe(true)
  expect(screen.queryByRole('alert')).toBeNull()
  const element = video()!
  expect(element.src || element.outerHTML).toContain('127.0.0.1:11471/' + HASH)
  await act(async () => element.dispatchEvent(new Event('loadedmetadata')))
  expect(element.currentTime).toBe(620)
})

/** The page around the player, whose TV takes what it is sent at once. */
function WithTv({ children }: { children: ReactNode }) {
  const [remote, setRemote] = useState<BrowserLink>()
  const viewer = { household: film.household, person: film.person }
  return (
    <QueryClientProvider client={new QueryClient()}>
      <RouterContextProvider
        router={createRouter({ routeTree: createRootRoute() })}
      >
        <TvSends
          value={{
            offered: film.household,
            send: (_, accepted = setRemote) => accepted(browserLink(viewer)),
            remote,
            setRemote,
          }}
        >
          {children}
          <button
            onClick={() => setRemote(remote ? undefined : browserLink(viewer))}
          >
            Do cartão
          </button>
        </TvSends>
      </RouterContextProvider>
    </QueryClientProvider>
  )
}

it.each([
  ['before it failed here', 'Assistir na TV', true],
  ['while the page waits for the Motor', 'Do cartão', false],
])(
  'a title the TV took %s does not start here once the Motor answers',
  async (_, sends, first) => {
    const toTv = () => click(screen.getByRole('button', { name: sends }))
    vi.stubGlobal(
      'WebSocket',
      class {
        close() {}
      },
    )
    render(<FilmPlayer {...film} />, { wrapper: WithTv })
    if (first) await toTv()
    await click(screen.getByRole('button', { name: 'Assistir filme' }))
    await click(install())
    if (!first) await toTv()
    const status = within(offer()!).getByRole('status')
    expect(status.textContent).not.toContain('começa sozinho')
    motor = { remux: true }
    await pass(4000)
    expect(status.textContent).toMatch(/pronto/u)
    expect(asked.some((body) => body.motor)).toBe(false)
    expect(video()).toBeNull()
  },
)

it('says what to check when it does not appear, and still finds it later', async () => {
  await play()
  await click(install())
  const status = within(offer()!).getByRole('status')
  expect(status.textContent).toContain('começa sozinho')
  await pass(95_000)
  expect(status.textContent).toContain('ainda não respondeu')
  expect(status.textContent).toContain('permissão')
  motor = { remux: true }
  await pass(4000)
  expect(asked.at(-1)?.motor).toBe(true)
})

it('is not offered on a phone', async () => {
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, {
      userAgent: { value: PHONE, configurable: true },
    }),
  )
  answer = byItself
  await play()
  expect(video()).toBeTruthy()
  expect(offer()).toBeNull()
  cleanup()
  answer = torrentOnly
  await play()
  expect(within(picture()).getByRole('link').textContent).toBe('Abrir no app')
  expect(offer()).toBeNull()
})

it('is not offered for an Episódio that has not aired, whose way on is the last one that did (#4920)', async () => {
  const last = 'Assistir ao último que estreou · T1E1'
  answer = () =>
    Response.json(
      {
        error: 'no_source',
        notAired: {
          message: 'Este episódio ainda não estreou · Estreia em 27 nov',
          last: {
            episode: 'tt9050711',
            season: 1,
            number: 1,
            code: 'T1E1',
            title: 'Chegada',
            label: last,
          },
        },
      },
      { status: 404 },
    )
  const advance = vi.fn<(id: string) => void>()
  render(<FilmPlayer {...film} advance={advance} />)
  await click(screen.getByRole('button', { name: 'Assistir filme' }))
  expect(picture().textContent).toContain('Este episódio ainda não estreou')
  expect(offer()).toBeNull()
  expect(screen.queryByRole('link', { name: /Motor/u })).toBeNull()
  const [first] = within(picture())
    .getAllByRole('button')
    .filter(({ textContent }) => textContent)
  expect(first!.textContent).toBe(last)
})
