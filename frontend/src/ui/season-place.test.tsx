// @vitest-environment happy-dom
// What Back finds of a long Temporada (#3474), and what choosing one again does not. The page is drawn twice over one
// router, which is what Back does to it.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import { afterEach, expect, onTestFinished, test } from 'vite-plus/test'
import { ShowSeasons, useLinkedSeason } from './film-seasons'
import { LONG_SHOW } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'

afterEach(cleanup)

function Seasons({
  page: given,
  returns,
}: {
  page: FilmPage
  returns?: boolean
}) {
  const page = useLinkedSeason(given)
  const show = useShowControls(
    page.seasons.flatMap((s) => s.episodes),
    () => undefined,
  )
  return (
    <>
      {show.controls}
      <ShowSeasons show={show} page={page} returns={returns} />
    </>
  )
}

/** The page of a visitor, at an entry of the history of its own. */
function visit(shown: FilmPage = LONG_SHOW) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  Object.assign(router.state.location.state, {
    __TSR_key: crypto.randomUUID(),
  })
  return (returns = true) =>
    render(
      <RouterContextProvider router={router}>
        <Seasons page={{ ...shown, viewer: null }} returns={returns} />
      </RouterContextProvider>,
    )
}

const press = async (name: string | RegExp) => {
  const button = await screen.findByRole('button', { name })
  await act(async () => button.click())
}
const first = (name: string) =>
  within(screen.getByRole('list', { name })).getAllByRole('listitem')[0]!
    .textContent

const LAST = 'Temporada 1, episódios 201 a 250'

test('Back finds the range she had chosen, and the ones before it as she opened them', async () => {
  const open = visit()
  const page = open()
  await press(/^Escolher faixa/)
  await press('Episódios 201 a 250')
  await press('Ver os 100 episódios anteriores')
  page.unmount()
  open()
  expect(first('Temporada 1, episódios 101 a 200')).toMatch(/T1E101 /)

  // Another visit opens as the page does.
  cleanup()
  visit()()
  expect(first('Temporada 1, episódios 1 a 100')).toMatch(/T1E1 /)
})

test('a Temporada she chooses again opens at its start, not where she had been in it', async () => {
  visit()()
  await press(/^Escolher faixa/)
  await press('Episódios 201 a 250')
  expect(first(LAST)).toMatch(/T1E201 /)
  await press(/^Escolher temporada/)
  await press('Temporada 2')
  await press(/^Escolher temporada/)
  await press('Temporada 1')
  expect(first('Temporada 1, episódios 1 a 100')).toMatch(/T1E1 /)
})

test('Back finds what she chose last, before or after Escolher episódio', async () => {
  const open = visit()
  const page = open()
  await press(/^Escolher temporada/)
  await press('Temporada 2')
  await press('Escolher episódio')
  page.unmount()
  const again = open()
  expect(first('Temporada 1, episódios 1 a 100')).toMatch(/T1E1 /)

  await press('Escolher episódio')
  await press(/^Escolher temporada/)
  await press('Temporada 2')
  again.unmount()
  open()
  expect(first('Temporada 2')).toMatch(/T2E1 /)
})

test('a sheet opened anew is no return, on the same page of the Galeria', async () => {
  const open = visit()
  const sheet = open(false)
  await press(/^Escolher faixa/)
  await press('Episódios 201 a 250')
  sheet.unmount()
  open(false)
  expect(first('Temporada 1, episódios 1 a 100')).toMatch(/T1E1 /)
})

test('the focus comes back to the selector from a long Temporada to a short one', async () => {
  visit()()
  await press(/^Escolher temporada/)
  await press('Temporada 2')
  await waitFor(() =>
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Escolher temporada. Temporada 2',
    ),
  )
})

test('a season to come is listed only for who comes by a link to its Episódio (#4950)', async () => {
  const [season, ...rest] = LONG_SHOW.seasons.toReversed()
  const page = {
    ...LONG_SHOW,
    seasons: rest.toReversed(),
    placeholders: [season!],
  }
  const name = `Temporada ${season!.number}`
  visit(page)()
  expect(document.body.textContent).not.toMatch(name)
  cleanup()

  window.location.hash = season!.episodes[0]!.episode
  onTestFinished(() => {
    window.location.hash = ''
  })
  visit(page)()
  expect(first(name)).toMatch(new RegExp(`T${season!.number}E1 `))
})
