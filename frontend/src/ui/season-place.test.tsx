// @vitest-environment happy-dom
// What Back finds of a long Temporada (#3474), and what choosing one again does not. The page is drawn twice over one
// router, which is what Back does to it.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import type { FilmPage } from '@filmes/engine'
import { afterEach, expect, test } from 'vite-plus/test'
import { ShowSeasons } from './film-seasons'
import { LONG_SHOW } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'

afterEach(cleanup)

function Seasons({ page }: { page: FilmPage }) {
  const show = useShowControls([], () => undefined)
  return <ShowSeasons show={show} page={page} />
}

/** The page of a visitor, at an entry of the history of its own. */
function visit() {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  Object.assign(router.state.location.state, {
    __TSR_key: crypto.randomUUID(),
  })
  return () =>
    render(
      <RouterContextProvider router={router}>
        <Seasons page={{ ...LONG_SHOW, viewer: null }} />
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
