// @vitest-environment happy-dom
// The player's two bars, from its loading screen on (#3780).
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { FilmPlayer } from './film-watch'

const CLOSE = 'Fechar o player'
const series = {
  ...film,
  episode: { episodeId: 'tt1', season: 1, episode: 3, code: 'T1E3' },
  details: { title: 'Maxton Hall', episodeTitle: 'Expostos' },
  advance: () => undefined,
}
const listed = (number: number) => ({
  episode: 'tt' + number,
  season: 1,
  number,
  code: 'T1E' + number,
  title: 'Nome',
  label: 'T1E' + number,
  current: number === 3,
})
const SOURCE = {
  url: 'https://link.example/film.mp4',
  fileId: 'a'.repeat(64),
  next: 1,
  sources: [1],
  nextEpisode: listed(4),
  seasonEpisodes: [listed(3), listed(4)],
}

let upright: boolean
let answer: (source: object) => void
let dropped: boolean

beforeEach(() => {
  localStorage.clear()
  upright = false
  dropped = false
  Object.defineProperty(document, 'fullscreenElement', {
    value: null,
    configurable: true,
  })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('portrait')
      ? upright
      : query === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('posicao'))
      return Response.json({ position: 0, revisions: [1] })
    const { list } = JSON.parse(init.body as string) as { list?: boolean }
    if (!url.endsWith('resolver') || list)
      return Response.json({ subtitles: [], sources: [] })
    init.signal?.addEventListener('abort', () => (dropped = true))
    return new Promise<Response>(
      (resolve) => (answer = (source) => resolve(Response.json(source))),
    )
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fullscreenElement')
})

const play = () =>
  screen.getByRole('button', { name: /^(Assistir|Reproduzir)/ })
async function open() {
  // An episode she picked opens by itself.
  render(<FilmPlayer {...series} />)
  await screen.findByText('Procurando fonte')
}
const player = () => document.querySelector<HTMLElement>('[data-player]')!
const button = (name: string) => within(player()).getByRole('button', { name })
/** The film's first frame shows, paused. */
async function show(source: object = SOURCE) {
  await act(async () => answer(source))
  const video = await screen.findByLabelText('Reprodução de T1E3')
  Object.defineProperty(video, 'readyState', { value: 4 })
  await act(async () => {
    fireEvent(video, new Event('loadedmetadata'))
    fireEvent(video, new Event('loadeddata'))
  })
  await waitFor(() =>
    expect(document.querySelector('[data-cut-area]')).toBeNull(),
  )
}

it('the delayed search keeps keyboard focus on Close and accepts a tap', async () => {
  vi.useFakeTimers()
  upright = true
  render(<FilmPlayer {...film} />)
  fireEvent.click(play())
  await act(() => vi.advanceTimersByTimeAsync(0))
  const close = button(CLOSE)
  close.focus()
  await act(() => vi.advanceTimersByTimeAsync(8100))
  expect(screen.getAllByText('Ainda tentando · Procurando fonte')).toHaveLength(
    1,
  )
  expect(document.activeElement).toBe(close)
  fireEvent.click(close)
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(player()).toBeNull()
  expect(dropped).toBe(true)
})

for (const held of ['upright', 'sideways']) {
  it(`${held}, × closes the player while it loads, and drops the search`, async () => {
    upright = held === 'upright'
    await open()
    fireEvent.click(button(CLOSE))
    await waitFor(() => expect(player()).toBeNull())
    expect(play()).toBeTruthy()
    expect(dropped).toBe(true)
  })

  it(`${held}, × closes the player over the film`, async () => {
    upright = held === 'upright'
    await open()
    await show()
    fireEvent.click(button(CLOSE))
    await waitFor(() => expect(player()).toBeNull())
    expect(play()).toBeTruthy()
  })
}

const names = (within_: HTMLElement) =>
  within(within_)
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? b.textContent)
const bar = (part: 'top' | 'bottom') =>
  player().querySelector<HTMLElement>(`[data-controls-${part}]`)!

it('the top bar says what plays, and the bottom one is the panels’ and the next episode’s', async () => {
  await open()
  expect(names(bar('top'))).toEqual(['Detalhes', CLOSE])
  await show()
  expect(names(bar('top'))).toEqual(['Detalhes', CLOSE])
  expect(bar('top').textContent).toBe('Maxton Hall · T1E3 · Expostos')
  expect(bar('bottom').textContent).not.toContain('Maxton Hall')
  expect(names(bar('bottom')).slice(-7)).toEqual([
    'Qualidade: Auto',
    'Voz',
    'Legenda',
    'Próximo episódio',
    'Velocidade',
    'Opções',
    'Tela cheia',
  ])
})

it('the page has only the ×, and full screen only the arrow, from the loading screen on (#3941)', async () => {
  await open()
  fireEvent.click(button('Tela cheia'))
  await waitFor(() => expect(names(bar('top'))).toEqual(['Voltar', 'Detalhes']))
  await show()
  expect(names(bar('top'))).toEqual(['Voltar', 'Detalhes'])
  fireEvent.click(button('Voltar'))
  await waitFor(() => expect(names(bar('top'))).toEqual(['Detalhes', CLOSE]))
  // The arrow left with the focus in it.
  expect(focused()).toBe(button('Tela cheia'))
})

it('upright, the player takes the place of the episode’s picture (#3941)', async () => {
  upright = true
  render(<FilmPlayer {...series} still={() => <p>A imagem</p>} />)
  await screen.findByText('Procurando fonte')
  expect(screen.queryByText('A imagem')).toBeNull()
  expect(screen.getAllByRole('button', { name: CLOSE })).toHaveLength(1)
  fireEvent.click(button(CLOSE))
  expect(await screen.findByText('A imagem')).toBeTruthy()
})

it('upright, the title stays under the picture’s controls, and Detalhes in the page', async () => {
  upright = true
  await open()
  await show()
  expect(names(bar('top'))).toEqual([CLOSE])
  expect(bar('top').textContent).toBe('')
  expect(bar('bottom').textContent).toContain('T1E3 · Maxton Hall')
})

const panel = (name: string) =>
  waitFor(() => screen.getByRole('dialog', { name }))
const focused = () => document.activeElement!

it('Episódios is in Opções: back goes to its row, and closing it to the button', async () => {
  await open()
  await show()
  fireEvent.click(button('Opções'))
  fireEvent.click(
    within(await panel('Opções')).getByRole('button', { name: 'Episódios' }),
  )
  const episodes = await panel('Episódios')
  expect(focused().textContent).toContain('T1E3')
  fireEvent.click(
    within(episodes).getByRole('button', { name: 'Voltar ao menu' }),
  )
  await panel('Opções')
  expect(focused().textContent).toBe('Episódios')

  fireEvent.click(focused())
  await panel('Episódios')
  fireEvent.keyDown(focused(), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(focused()).toBe(button('Opções'))
})

it('upright, Opções leaves Episódios to the page under the player', async () => {
  upright = true
  await open()
  await show()
  fireEvent.click(button('Qualidade, voz e legenda'))
  fireEvent.click(
    within(await panel('Qualidade, voz e legenda')).getByRole('button', {
      name: 'Opções',
    }),
  )
  const options = await panel('Opções')
  expect(names(options)).toContainEqual(expect.stringMatching(/^Velocidade/))
  expect(names(options)).not.toContain('Episódios')
})

it('upright, the ways out of a slow search share the bottom bar with the choices', async () => {
  upright = true
  await open()
  await show({ ...SOURCE, sources: [1, 2] })
  const video = screen.getByLabelText('Reprodução de T1E3')
  await act(async () => fireEvent(video, new Event('error')))
  await screen.findByRole('button', { name: 'Cancelar' })
  expect(names(bar('bottom'))).toEqual([
    'Cancelar',
    'Assistir em outro idioma',
    'Escolher fonte',
    'Qualidade, voz e legenda',
    'Tela cheia',
  ])
})
