// @vitest-environment jsdom
// The Diário page (#593): the search that picks the film, the form that
// registers it, her entries newest first, each with Editar and its form in
// place, a spoiler Resenha folded, and the pages of a long Diário.
import type { FilmCard } from '@filmes/engine'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import { DiaryScreen, type DiaryPage } from './diary'
import { DIARY } from './diary.copy'
import type { DiaryListEntry } from './diary-list'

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
  page: 1,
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
  titlePt: null,
  brTitle: null,
  originalTitle: 'O Farol de Areia',
  year: 2012,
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

describe('her entries', () => {
  it('lists each with its day, Nota, Revisão and who sees it', () => {
    show()
    const [farol, mare, fronteira] = rows()
    expect(farol?.textContent).toContain('visto em 18 nov 2026 · nota 9')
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

  it('folds a spoiler Resenha behind "Mostrar spoiler"', () => {
    show()
    const mare = rows()[1] as HTMLElement
    const fold = within(mare).getByText(DIARY.showSpoiler).closest('details')
    expect(fold?.open).toBe(false)
    expect(fold?.textContent).toContain('A maré leva o irmão.')
  })

  it('says when there is none, and one entry in the singular', () => {
    show({ diary: { page: 1, total: 0, entries: [] } })
    expect(screen.getByText(DIARY.empty)).toBeTruthy()
    cleanup()
    show({ diary: { page: 1, total: 1, entries: [entry()] } })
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
    expect(Object.fromEntries(new FormData(remove as HTMLFormElement))).toEqual(
      { acao: 'apagar', id: '2026-11-19-1' },
    )
  })

  it('goes by pages, and an edit keeps the page', () => {
    show({
      diary: { ...DIARY_PAGE, page: 2, total: 45 },
      editing: '2026-11-20-1',
    })
    const pages = screen.getByRole('navigation', {
      name: DIARY.pages(2, 3),
    })
    const href = (name: string) =>
      within(pages).getByRole('link', { name }).getAttribute('href')
    expect(href(DIARY.newer)).toBe('/diario')
    expect(href(DIARY.older)).toBe('/diario?pagina=3')
    const form = screen.getByRole('form', {
      name: DIARY.editing('O Farol de Areia'),
    })
    expect(new FormData(form as HTMLFormElement).get('pagina')).toBe('2')
    expect(new FormData(form as HTMLFormElement).get('nota')).toBe('9/10')
    expect(new FormData(form as HTMLFormElement).get('visibilidade')).toBe(
      'publica',
    )
    expect(
      new FormData(
        screen.getByRole('form', { name: DIARY.remove }) as HTMLFormElement,
      ).get('pagina'),
    ).toBe('2')
    expect(
      screen.getByRole('link', { name: DIARY.cancel }).getAttribute('href'),
    ).toBe('/diario?pagina=2')
  })

  it('has no pages on the last one, only the way back', () => {
    show({ diary: { ...DIARY_PAGE, page: 3, total: 45 } })
    const pages = screen.getByRole('navigation', { name: DIARY.pages(3, 3) })
    expect(within(pages).queryByRole('link', { name: DIARY.older })).toBeNull()
    expect(
      within(pages)
        .getByRole('link', { name: DIARY.newer })
        .getAttribute('href'),
    ).toBe('/diario?pagina=2')
  })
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
            exact: false,
            brTitle: null,
            originalTitle: null,
          },
        ],
        people: [],
        genres: [],
        series: [],
      },
    }
    show({ search })
    expect(
      screen
        .getByRole('link', { name: DIARY.pickLabel('O Farol de Areia (2012)') })
        .getAttribute('href'),
    ).toBe('/diario?filme=tt9000101&buscar=farol#registrar')
    expect(screen.queryByRole('form', { name: /Registrar/ })).toBeNull()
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

  it('names the film by its Portuguese title, and without a year when it has none', () => {
    show({ picked: { ...CARD, titlePt: 'Farol', year: null } })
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
