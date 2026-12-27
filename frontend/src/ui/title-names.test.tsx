// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { SearchResultRow } from './catalog-combobox'
import { filmItem } from './film-search'

import { Billboard } from './billboard'
import { MODEL } from './billboard.fixture'

import { FilmListScreen } from './film-list'
import { WriteupsList } from './feed'
import { DiaryEntry } from './diary-entry'
afterEach(cleanup)

const found = {
  id: 'tt9000104',
  title: 'The Lighthouse',
  brTitle: 'O Farol',
  originalTitle: 'Original',
  mainTitle: 'Toudai',
  year: null,
  directors: [],
  votes: 2000,
  rating: null,
  exact: true,
}

it('uses the chosen names in search even when neither is the original', () => {
  render(
    <a href="/filme">
      <SearchResultRow item={filmItem({ ...found, secondTitle: 'O Farol' })} />
    </a>,
  )
  expect(screen.getByRole('link', { name: /^Toudai O Farol/ })).toBeTruthy()
  expect(screen.getByText('O Farol')).toBeTruthy()
  expect(screen.queryByText('Original')).toBeNull()
})

it('names the film with both names on the Cartaz button', () => {
  const films = MODEL.films.map((film, i) =>
    i === 0 ? { ...film, secondTitle: 'Toudai' } : film,
  )
  render(<Billboard billboard={{ ...MODEL, films }} />)
  expect(
    screen.getByRole('button', { name: /As Horas Lentas Toudai/ }),
  ).toBeTruthy()
})

it('shows a pair in a public list under the title poster', () => {
  render(
    <FilmListScreen
      viewer="visitor"
      name="Lia"
      covers={{}}
      list={{
        id: 'l',
        owner: 'lia',
        title: 'Lista',
        visibility: 'public',
        description: null,
        ranked: false,
        createdOn: '2026-11-20',
        editedOn: '2026-11-20',
        clonedFrom: null,
        items: [
          {
            film: found.id,
            kind: 'film',
            title: 'O Farol',
            secondTitle: 'Toudai',
            year: 2026,
            note: null,
          },
        ],
      }}
    />,
  )
  expect(
    screen.getByRole('heading', { name: 'O Farol (2026) Toudai' }),
  ).toBeTruthy()
})

it('uses the second name instead of the raw original in a diary entry', async () => {
  render(
    <DiaryEntry
      open
      onClose={() => undefined}
      onPosted={() => undefined}
      item={{
        id: 'watch',
        film: found.id,
        title: 'O Farol',
        secondTitle: 'Toudai',
        originalTitle: 'The Lighthouse',
        year: 2026,
        kind: 'film',
        day: null,
        recorded: '2026-11-20',
        rating: null,
        text: null,
        spoiler: false,
        rewatch: false,
        editable: false,
        visibility: 'public',
        target: '',
        facts: [],
        source: { kind: 'app', name: 'Finder', session: null },
        poster: null,
      }}
    />,
  )
  expect(await screen.findByText('Toudai')).toBeTruthy()
  expect(screen.queryByText('The Lighthouse')).toBeNull()
})

it('links a public review under the names the reader chose', () => {
  render(
    <WriteupsList
      page={{
        next: null,
        items: [
          {
            kind: 'watch',
            person: { name: 'Lia', handle: 'lia' },
            at: '2026-11-20',
            target: 'watch',
            popular: false,
            poster: null,
            watch: {
              id: 'watch',
              film: found.id,
              title: 'O Farol',
              secondTitle: 'Toudai',
              originalTitle: null,
              year: 2026,
              kind: 'film',
              day: null,
              recorded: '2026-11-20',
              rating: null,
              text: 'Gostei.',
              spoiler: false,
              rewatch: false,
              target: 'watch',
              source: { kind: 'app', name: 'Finder', session: null },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.getByRole('link', { name: 'O Farol · Toudai' })).toBeTruthy()
})
