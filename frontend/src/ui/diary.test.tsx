// @vitest-environment jsdom
// The Diário page (#593): the search that picks the film, the form that
// registers it, her entries newest first, each with Editar and its form in
// place, a spoiler Resenha folded, and the next page of a long one (#895).
import type { FilmCard } from '@filmes/engine'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { DiaryScreen, type DiaryPage } from './diary'
import { DIARY } from './diary.copy'
import type { DiaryListEntry } from './diary-list'
import { leave } from './kit/leave'

vi.mock('./kit/leave', () => ({ leave: vi.fn<(href: string) => void>() }))

afterEach(cleanup)

const entry = (over: Partial<DiaryListEntry> = {}): DiaryListEntry => ({
  id: '2026-11-20-1',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  watched: '2026-11-18',
  rating: 9,
  rewatched: false,
  writeup: null,
  spoiler: false,
  visibility: 'public',
  ...over,
})

const DIARY_PAGE: DiaryPage = {
  total: 3,
  entries: [
    entry({ writeup: 'O farol no fim.' }),
    entry({
      id: '2026-11-19-1',
      film: 'tt9000102',
      title: 'Maré Baixa',
      watched: null,
      rating: null,
      rewatched: true,
      writeup: 'A maré leva o irmão.',
      spoiler: true,
      visibility: 'private',
    }),
    entry({ id: '2026-11-18-1', title: 'Fronteira', rating: null }),
  ],
}

const CARD: FilmCard = {
  id: 'tt9000101',
  title: 'O Farol de Areia',
  originalTitle: null,
  kind: 'film',
  year: 2012,
  endYear: null,
  seasons: null,
  runtime: null,
  directors: [],
  poster: null,
  synopsis: null,
  attributions: [],
}

const show = (props: Partial<Parameters<typeof DiaryScreen>[0]> = {}) =>
  render(
    <DiaryScreen diary={DIARY_PAGE} search={null} picked={null} {...props} />,
  )

const region = (name: string) => screen.getByRole('region', { name })

const rows = () => within(region(DIARY.listTitle)).getAllByRole('listitem')

// her entries:
it('lists each with its day, Nota, Revisão and who sees it', () => {
  show()
  const [farol, mare, fronteira] = rows()
  expect(farol?.textContent).toContain('visto em 18 nov 2026 · 9 de 10')
  expect(farol?.textContent).toContain('O farol no fim.')
  expect(mare?.textContent).toContain('dia não lembrado · revisão · só você')
  expect(fronteira?.textContent).not.toContain('nota')
  expect(region(DIARY.listTitle).textContent).toContain('3 entradas')
  expect(
    within(farol as HTMLElement)
      .getByRole('link', { name: DIARY.editLabel('O Farol de Areia') })
      .getAttribute('href'),
  ).toBe('/diario?editar=2026-11-20-1#entrada-2026-11-20-1')
})

it('says imported films live in Meu gosto, not in the Diário (#1108)', () => {
  show()
  const note = within(region(DIARY.listTitle)).getByText(/importou/)
  expect(note.textContent).toBe(
    'Os filmes que você importou (Letterboxd, Trakt, IMDb…) ficam em Meu gosto. O Diário é o que você registra aqui.',
  )
  expect(
    within(note).getByRole('link', { name: 'Meu gosto' }).getAttribute('href'),
  ).toBe('/meu-gosto')
})

it('folds a spoiler Resenha behind "Mostrar spoiler"', () => {
  show()
  const mare = rows()[1] as HTMLElement
  const fold = within(mare).getByText(DIARY.showSpoiler).closest('details')
  expect(fold?.open).toBe(false)
  expect(fold?.textContent).toContain('A maré leva o irmão.')
})

it('says when there is none, and one entry in the singular', () => {
  show({ diary: { total: 0, entries: [] } })
  expect(screen.getByText(DIARY.empty)).toBeTruthy()
  cleanup()
  show({ diary: { total: 1, entries: [entry()] } })
  expect(region(DIARY.listTitle).textContent).toContain('1 entrada')
})

it('opens the form of the entry being edited, in its place, with what it says', () => {
  show({ editing: '2026-11-19-1' })
  const form = screen.getByRole('form', { name: DIARY.editing('Maré Baixa') })
  const values = new FormData(form as HTMLFormElement)
  expect(Object.fromEntries(values)).toEqual({
    acao: 'editar',
    id: '2026-11-19-1',
    data: '',
    'nao-lembro': 'sim',
    nota: '',
    revisao: 'sim',
    resenha: 'A maré leva o irmão.',
    spoiler: 'sim',
    visibilidade: 'privada',
  })
  expect(
    within(form).getByRole('button', { name: DIARY.saveEdit }),
  ).toBeTruthy()
  expect(
    screen.getByRole('link', { name: DIARY.cancel }).getAttribute('href'),
  ).toBe('/diario')
  const remove = screen.getByRole('form', { name: DIARY.remove })
  expect(Object.fromEntries(new FormData(remove as HTMLFormElement))).toEqual({
    acao: 'apagar',
    id: '2026-11-19-1',
  })
})

it('asks for more entries by hand, and Editar opens the form in place (#895)', () => {
  const more = vi.fn<() => void>()
  const onEdit = vi.fn<(id: string) => void>()
  show({
    diary: { ...DIARY_PAGE, total: 45 },
    more: { more, loading: false, failed: false },
    onEdit,
  })
  fireEvent.click(screen.getByRole('button', { name: DIARY.more }))
  expect(more).toHaveBeenCalled()
  const edit = screen.getByRole('link', {
    name: DIARY.editLabel('O Farol de Areia'),
  })
  // Without the JavaScript the link opens the form; with it, the page
  // stays, with the pages it read.
  expect(edit.getAttribute('href')).toBe(
    '/diario?editar=2026-11-20-1#entrada-2026-11-20-1',
  )
  fireEvent.click(edit)
  expect(onEdit).toHaveBeenCalledWith('2026-11-20-1')
})

it('has no button once every entry is on the page', () => {
  show({ more: { more: vi.fn<() => void>(), loading: false, failed: false } })
  expect(screen.queryByRole('button', { name: DIARY.more })).toBeNull()
})

describe('registering a film', () => {
  it('searches the Catálogo, each film picked into the form', () => {
    const search: SearchAnswer = {
      query: 'farol',
      found: {
        query: 'farol',
        films: [
          {
            id: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            votes: 1000,
            rating: 7.5,
            directors: [],
            brTitle: null,
            originalTitle: null,
            exact: false,
          },
        ],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    }
    show({ search })
    expect(screen.queryByRole('form', { name: /Registrar/ })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /^O Farol de Areia/ }))
    expect(leave).toHaveBeenCalledWith(
      '/diario?filme=tt9000101&buscar=farol#registrar',
    )
  })

  it('registers the picked film, today and public unless she says otherwise', () => {
    show({ picked: CARD })
    const form = screen.getByRole('form', {
      name: DIARY.register('O Farol de Areia (2012)'),
    })
    expect(Object.fromEntries(new FormData(form as HTMLFormElement))).toEqual({
      acao: 'registrar',
      filme: 'tt9000101',
      data: '',
      nota: '',
      resenha: '',
      visibilidade: 'publica',
    })
    expect(within(form).getByRole('button', { name: DIARY.save })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: DIARY.otherFilm }).getAttribute('href'),
    ).toBe('/diario')
    expect(screen.queryByRole('search')).toBeNull()
  })

  it('names the film by its shown title, and without a year when it has none', () => {
    show({ picked: { ...CARD, title: 'Farol', year: null } })
    expect(
      screen.getByRole('form', { name: DIARY.register('Farol') }),
    ).toBeTruthy()
  })
})

describe('what the last post did', () => {
  it('says what went through, and why not', () => {
    show({ notice: 'registrado', refusal: 'pedido' })
    expect(screen.getByRole('status').textContent).toBe(
      DIARY.notices.registrado,
    )
    expect(screen.getByText(DIARY.refusals.pedido)).toBeTruthy()
  })

  it('says when the engine cannot run, with no form', () => {
    show({ diary: null })
    expect(screen.getByText(DIARY.unavailable)).toBeTruthy()
    expect(screen.queryByRole('search')).toBeNull()
  })
})

it('says where her Nota came from in words: a Session by its day, never its id', () => {
  const hint = (source: string) => {
    show({
      picked: CARD,
      current: { rating: 8, source, date: '2026-11-20' },
    })
    const text = screen.getByText(/Sua Nota atual/).textContent
    cleanup()
    return text
  }
  expect(hint('Feedback da Sessão 2026-11-20')).toContain(
    'Sua Nota atual: 8 (da Sessão de sex, 20 nov).',
  )
  expect(hint('cartaz 2026-11-20-bruno-iara')).toContain(
    '(da Sessão de sex, 20 nov)',
  )
  expect(hint('diário')).toContain('(do Diário)')
  expect(hint('Trakt de Bruno')).toContain('(Trakt de Bruno)')
})
