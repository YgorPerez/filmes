// @vitest-environment jsdom
// A Casa's Coleção (#656): its films with how the Casa has them and
// "Tirar", and the form that puts one more in.
import '#/ui/mutation.fixture'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { BillboardCard } from './billboard-card'
import { MODEL } from './billboard.fixture'
import { HouseholdScreen } from './household'
import { HouseholdCollectionSection } from './household-collection'
import { COLLECTION_FILMS } from './household-collection.fixture'
import { HOUSEHOLD } from './households.fixture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const posted = (name: string) =>
  [...new FormData(screen.getByRole('form', { name }) as HTMLFormElement)].map(
    ([k, v]) => [k, v],
  )

test('sits on the Casa page, after the Serviços', () => {
  render(
    <HouseholdScreen
      household={HOUSEHOLD}
      self="bruno"
      collection={{ films: COLLECTION_FILMS }}
    />,
  )
  const headings = screen
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent)
  expect(headings.indexOf('Coleção')).toBe(headings.indexOf('Serviços') + 1)
})

test('lists each film with its format, and "Tirar" posts it', () => {
  render(
    <HouseholdCollectionSection
      household="casa-do-bruno"
      films={COLLECTION_FILMS}
    />,
  )
  const list = screen.getByRole('list', { name: 'Coleção' })
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  ).toEqual([
    // The row's quiet Tirar, then its confirmation (#1428).
    'Sal e Ferrugem (2023)discoTirar Sal e Ferrugem (2023)Tirar Sal e Ferrugem da Coleção',
    'Noite de Estreia (2022)arquivoTirar Noite de Estreia (2022)Tirar Noite de Estreia da Coleção',
  ])
  const remove = screen.getByRole('form', {
    name: 'Tirar Sal e Ferrugem da Coleção',
  })
  expect(remove.getAttribute('action')).toBe('/casas/casa-do-bruno/colecao')
  expect(posted('Tirar Sal e Ferrugem da Coleção')).toEqual([
    ['acao', 'tirar'],
    ['filme', 'tt9000105'],
  ])
})

test('the add form posts the film and disco by default', () => {
  render(<HouseholdCollectionSection household="casa-do-bruno" films={[]} />)
  expect(
    screen.getByText('A Casa ainda não tem nenhum filme na Coleção.'),
  ).toBeTruthy()
  expect(screen.getByRole('radio', { name: /Em disco/ })).toHaveProperty(
    'checked',
    true,
  )
  expect(posted('Pôr um filme na Coleção')).toEqual(
    expect.arrayContaining([
      ['acao', 'por'],
      ['formato', 'disco'],
    ]),
  )
})

test('says what the last post did, and when the Coleção did not open', () => {
  const { rerender } = render(
    <HouseholdCollectionSection
      household="casa-do-bruno"
      films={COLLECTION_FILMS}
      notice="posto"
    />,
  )
  expect(screen.getByText('Filme na Coleção.')).toBeTruthy()
  rerender(
    <HouseholdCollectionSection
      household="casa-do-bruno"
      films={null}
      refusal="catalogo"
    />,
  )
  expect(screen.getByText('Esse filme não está no Catálogo.')).toBeTruthy()
  expect(screen.getByText(/Não deu para abrir a Coleção agora/)).toBeTruthy()
  expect(screen.queryByRole('form')).toBeNull()
})

test('says a film came in from the Casa’s Coleção', () => {
  const film = { ...MODEL.films[0]!, collection: 'na coleção da Casa' }
  render(<BillboardCard film={film} people={MODEL.attendees} first />)
  expect(screen.getByText('na coleção da Casa')).toBeTruthy()
})

test('"Tirar" and "Pôr na Coleção" say what they do and wait', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
  )
  render(
    <HouseholdCollectionSection
      household="casa-do-bruno"
      films={[
        { film: 'tt9000999', title: 'Sem Ano', year: null, format: 'disc' },
      ]}
    />,
  )
  const user = userEvent.setup()
  expect(screen.getAllByText('Sem Ano')).toHaveLength(2)
  await user.click(
    screen.getByRole('button', { name: 'Tirar Sem Ano da Coleção' }),
  )
  expect(
    (screen.getByRole('button', { name: 'Salvando…' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  const add = screen.getByRole('form', {
    name: 'Pôr um filme na Coleção',
  }) as HTMLFormElement
  add.requestSubmit()
  expect(
    await within(add).findByRole('button', { name: 'Salvando…' }),
  ).toHaveProperty('disabled', true)
})
