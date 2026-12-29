// @vitest-environment happy-dom
// Escolher episódio (#3474, spec #3469 story 9): it takes her to her Episódio, whatever she is browsing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { receiveFailures } from '@filmes/finder/failure-report'
import { ShowSeasons } from './film-seasons'
import { partsOver, SPLIT_COURS } from '../../../packages/finder/story-parts'
import { ANIME_SHOW, LONG_SHOW } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'

vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readSeason: async () => null,
}))

vi.mock('#/content/show-parts', () => ({
  readShowParts: async () => ({
    show: ANIME_SHOW.id,
    parts: partsOver(ANIME_SHOW.seasons, SPLIT_COURS),
  }),
}))

// The choices load at the first press. On a busy machine that took longer than a query waits (#3677).
beforeAll(() => import('./ds/overlay-parts'))

/** What was brought into view. */
const shown: string[] = []
beforeEach(() => {
  shown.length = 0
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
    this: Element,
  ) {
    shown.push(this.id)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** With `next`, its main button plays that one. */
function Page({ page, next }: { page: FilmPage; next?: string }) {
  const show = useShowControls(
    page.seasons.flatMap((s) => s.episodes),
    () => undefined,
    next === undefined ? undefined : { next, watched: [] },
  )
  return (
    <>
      {show.controls}
      <ShowSeasons show={show} page={page} />
    </>
  )
}
const at = (n: number): FilmPage => ({
  ...LONG_SHOW,
  viewer: {
    ...LONG_SHOW.viewer!,
    progress: {
      ...LONG_SHOW.viewer!.progress!,
      next: {
        ...LONG_SHOW.seasons[0]!.episodes[n - 1]!,
        code: `T1E${n}`,
        number: n,
      },
    },
  },
})
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})
const drawn = (page: FilmPage, next?: string) => (
  <QueryClientProvider client={client}>
    <Page page={page} next={next} />
  </QueryClientProvider>
)
const press = async (name: string | RegExp) => {
  const button = await screen.findByRole('button', { name })
  await act(async () => button.click())
}
const list = (name: string) => screen.queryByRole('list', { name })
const first = (name: string) =>
  within(list(name)!).getAllByRole('listitem')[0]!.textContent

const HERS = 'Temporada 1, episódios 101 a 200'

test('restart chooses only the interrupted episode, while Continue keeps its place', async () => {
  function Controls() {
    const show = useShowControls(
      [
        { episode: 'first', code: 'T1E1' },
        { episode: 'second', code: 'T1E2' },
      ],
      () => undefined,
      { next: 'T1E2', interrupted: 'first', watched: [] },
    )
    const selected = show.selection[0]
    return (
      <>
        {show.controls}
        <output>
          {selected?.id} {selected?.restart ? 'restart' : 'resume'}
        </output>
      </>
    )
  }
  render(<Controls />)
  await press('Começar do início')
  expect(screen.getByRole('status').textContent).toBe('first restart')
  await press('Continuar T1E1')
  expect(screen.getByRole('status').textContent).toBe('first resume')
})

test('from another range or Temporada, it opens hers at her next Episódio', async () => {
  render(drawn(LONG_SHOW))
  await press(/^Escolher faixa/)
  await press('Episódios 1 a 100')
  expect(list(HERS)).toBeNull()
  await press('Escolher episódio')
  expect(first(HERS)).toMatch(/T1E150/)
  expect(shown).toEqual(['tt9100150'])

  await press(/^Escolher temporada/)
  await press('Temporada 2')
  await press('Escolher episódio')
  expect(first(HERS)).toMatch(/T1E150/)
  expect(shown).toEqual(['tt9100150', 'tt9100150'])
})

test('the main button brings back the one playing, wherever she went since', async () => {
  render(drawn(LONG_SHOW, 'T1E150'))
  expect(screen.queryByText('Começar do início')).toBeNull()
  const play = 'Assistir T1E150'
  await press(play)
  const card = document.getElementById('tt9100150')!
  await press(/^Escolher faixa/)
  await press('Episódios 201 a 250')
  expect(card.hidden).toBe(true)
  await press(play)
  expect(card.hidden).toBe(false)
  expect(document.getElementById('tt9100150')).toBe(card)
})

test('in her range, it reaches one that was not drawn yet, or was folded', async () => {
  const page = render(drawn(LONG_SHOW))
  page.rerender(drawn(at(190)))
  expect(document.getElementById('tt9100190')).toBeNull()
  await press('Escolher episódio')
  expect(document.getElementById('tt9100190')).not.toBeNull()

  page.rerender(drawn(at(110)))
  await press('Escolher episódio')
  expect(shown).toEqual(['tt9100190', 'tt9100110'])
})

test('with no place in the show, it goes to the top of the seasons', async () => {
  render(drawn({ ...LONG_SHOW, viewer: null }))
  await press('Escolher episódio')
  expect(shown).toEqual(['temporadas'])
})

test('Partes retries a failed download in place, returns focus and reopens', async () => {
  const send = vi.fn<(failure: object) => void>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  vi.doMock('./show-parts-dialog', () => {
    throw new TypeError('private chunk address')
  })
  onTestFinished(() => {
    vi.doUnmock('./show-parts-dialog')
  })
  render(drawn(ANIME_SHOW))
  const parts = { name: 'Partes' }
  const button = await screen.findByRole('button', {
    ...parts,
    expanded: false,
  })
  expect(send).not.toHaveBeenCalled()
  button.focus()
  await act(async () => button.click())
  await act(() => vi.dynamicImportSettled())
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Não foi possível abrir as partes',
  )
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(send.mock.calls.map(([failure]) => failure)).toEqual([
    { operation: 'page', code: 'parts_dialog_load' },
  ])
  vi.doUnmock('./show-parts-dialog')
  await act(async () => button.click())
  await act(() => vi.dynamicImportSettled())
  const sheet = await screen.findByRole('dialog', parts)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(within(sheet).getAllByRole('listitem')).toHaveLength(5)
  expect(sheet.contains(document.activeElement)).toBe(true)
  await press('Fechar')
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-expanded')).toBe('false')
  await act(async () => button.click())
  expect(
    (await screen.findByRole('dialog', parts)).contains(document.activeElement),
  ).toBe(true)
})
