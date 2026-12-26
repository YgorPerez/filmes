// @vitest-environment happy-dom
// Escolher episódio (#3474, spec #3469 story 9): it takes her to her Episódio, whatever she is browsing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { ShowSeasons } from './film-seasons'
import { LONG_SHOW } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'

vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readSeason: async () => null,
}))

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

function Page({ page }: { page: FilmPage }) {
  const show = useShowControls(
    page.seasons.flatMap((s) => s.episodes),
    () => undefined,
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
const drawn = (page: FilmPage) => (
  <QueryClientProvider client={client}>
    <Page page={page} />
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
