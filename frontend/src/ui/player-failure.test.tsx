// @vitest-environment happy-dom
// A play that ends without a film keeps the player's place (#3777).
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'

const titled = {
  ...film,
  details: { title: 'O Irlandês', backdrop: '/imagem/larga.jpg' },
}

type Asked = { refresh?: boolean; list?: boolean }

/** What the resolver answers each time; it holds the ones past the last. */
let answers: (() => Response | Promise<Response>)[]
let asked: Asked[]
let upright: boolean

beforeEach(() => {
  answers = []
  asked = []
  upright = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: upright && /portrait|coarse/u.test(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('http://127.0.0.1')) throw new TypeError('refused')
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init?.body as string) as Asked
    if (body.list) return Response.json({})
    asked.push(body)
    const answer = answers.shift()
    return answer ? answer() : new Promise<Response>(() => undefined)
  })
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const refused = (error: string, status: number) => () =>
  Response.json({ error }, { status })
/** Real-Debrid blocked the title's one file. */
const blocked = () =>
  Response.json(
    {
      advance: {
        next: 1,
        fileId: 'file1',
        remaining: 0,
        reason: 'file_restricted',
      },
    },
    { status: 202 },
  )
const torrents = () =>
  Response.json(
    {
      error: 'torrent_only',
      torrents: [
        {
          next: 1,
          magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
          resolution: 1080,
          audio: ['de'],
          reason: 'peers',
        },
      ],
    },
    { status: 422 },
  )

const picture = () => document.querySelector<HTMLElement>('[data-player]')!
const box = () => document.querySelector('[data-whole]')

/** Presses play, which fails. */
async function fail(props: Parameters<typeof FilmPlayer>[0] = titled) {
  const user = userEvent.setup()
  render(<FilmPlayer {...props} />)
  await user.click(screen.getByRole('button', { name: 'Assistir filme' }))
  await screen.findByRole('alert')
  return user
}

it('says what failed in the picture, once, with the way on and the way to close it', async () => {
  answers = [refused('provider_unavailable', 502)]
  await fail()
  const inside = within(picture())
  expect(inside.getByRole('alert').textContent).toMatch(
    /^O serviço de debrid não respondeu/u,
  )
  expect(inside.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy()
  expect(inside.getByRole('button', { name: 'Fechar o player' })).toBeTruthy()
  expect(picture().querySelector('img')?.getAttribute('src')).toBe(
    '/imagem/larga.jpg',
  )
  // The page says none of it again, and its own play button waits.
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getAllByText(/não respondeu/u)).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Assistir filme' })).toBeNull()
})

it('Buscar novas fontes searches in the same picture and keeps the focus there', async () => {
  answers = [blocked]
  const user = await fail()
  const before = box()
  await user.click(
    within(picture()).getByRole('button', { name: 'Buscar novas fontes' }),
  )
  expect(asked.at(-1)?.refresh).toBe(true)
  expect(await screen.findByText('Buscando novas fontes')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(box()).toBe(before)
  expect(before?.contains(document.activeElement)).toBe(true)
})

it('closed, the page is as before the play', async () => {
  answers = [torrents]
  const user = await fail()
  expect(screen.getByText('Trocar fonte')).toBeTruthy()
  await user.click(
    within(picture()).getByRole('button', { name: 'Fechar o player' }),
  )
  expect(picture()).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('Trocar fonte')).toBeNull()
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Assistir filme' }),
  )
})

it('at the top of an upright phone it stays there, and leads to the list in the page', async () => {
  upright = true
  answers = [torrents]
  const user = await fail()
  const stuck = document.querySelector('[data-stuck]')!
  expect(stuck.contains(screen.getByRole('alert'))).toBe(true)
  // The list is long: it is in the page.
  const list = screen.getByText('Trocar fonte')
  expect(stuck.contains(list)).toBe(false)
  await user.click(
    within(picture()).getByRole('button', { name: 'Mais opções' }),
  )
  expect(document.activeElement?.contains(list)).toBe(true)
})

it('in its place in the page, with the list right under it, has no button for it', async () => {
  answers = [torrents]
  await fail()
  expect(screen.queryByRole('button', { name: 'Mais opções' })).toBeNull()
})

it('while she tries a Fonte from the list, the picture stays', async () => {
  answers = [torrents]
  const user = await fail()
  const before = picture()
  await user.click(screen.getByRole('button', { name: /^Fonte 1/u }))
  expect(picture()).toBe(before)
  expect(
    screen.getByRole('button', { name: /Fonte 1/u }).getAttribute('aria-busy'),
  ).toBe('true')
})

it('an episode fails in the player’s picture, not in its card’s', async () => {
  answers = [refused('gateway_error', 502), refused('gateway_error', 502)]
  // An episode she picked plays at once.
  render(
    <FilmPlayer
      {...titled}
      episode={{ episodeId: 'tt1', season: 1, episode: 2, code: 'T1E2' }}
      still={(play) => <button onClick={play}>Reproduzir T1E2</button>}
    />,
  )
  const alert = await screen.findByRole('alert')
  expect(picture().contains(alert)).toBe(true)
  expect(alert.textContent).toMatch(/^T1E2 · /u)
  expect(screen.queryByRole('button', { name: 'Reproduzir T1E2' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Fechar o player' }))
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Reproduzir T1E2' }),
  )
})

it('a panel open as the search failed is closed in the next one', async () => {
  const held = Promise.withResolvers<Response>()
  answers = [() => held.promise]
  const user = userEvent.setup()
  render(<FilmPlayer {...titled} />)
  await user.click(screen.getByRole('button', { name: 'Assistir filme' }))
  await user.click(await screen.findByRole('button', { name: 'Voz' }))
  expect(screen.getByRole('dialog', { name: 'Voz' })).toBeTruthy()
  await act(async () => held.resolve(refused('provider_unavailable', 502)()))
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  await screen.findByText('Procurando fonte')
  expect(screen.queryByRole('dialog', { name: 'Voz' })).toBeNull()
})
