// @vitest-environment happy-dom
// The Galeria's filters on the filter sheet (#989): with the script, the
// band of what is on and the sheet, three states a value, the count on the
// button, Desfazer after a tap on the band; without it, a GET form whose
// two boxes a value are the address's two fields.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { readGalleryCount } from '#/content/gallery'
import { GalleryFilterBar } from './gallery-filter-bar'
import { GALLERY_OPTIONS } from './gallery.fixture'

vi.mock('#/content/gallery', () => ({
  readGalleryCount: vi.fn<() => Promise<number>>(async () => 312),
}))

beforeEach(() => vi.mocked(readGalleryCount).mockClear())
afterEach(cleanup)

const plain = (search: GallerySearch) =>
  render(<GalleryFilterBar options={GALLERY_OPTIONS} search={search} />)

const live = (search: GallerySearch) => {
  const onSearch = vi.fn<(next: GallerySearch) => void>()
  render(
    <GalleryFilterBar
      options={GALLERY_OPTIONS}
      search={search}
      onSearch={onSearch}
    />,
  )
  return onSearch
}

const sheet = () =>
  within(screen.getByRole('dialog', { name: 'Filtros', hidden: true }))

it('without the script, is a GET form to the Galeria with the address checked', () => {
  plain({ genero: 'Comedy', 'sem-genero': 'Horror', visto: 'nao' })
  const form = screen.getByRole('search', { name: 'Filtros', hidden: true })
  const box = (name: string) =>
    within(form).getByRole('radio', { name, hidden: true })

  expect(form.getAttribute('action')).toBe('/explorar')
  expect(form.getAttribute('method')).toBe('get')
  expect(box('Incluir Comédia')).toHaveProperty('checked', true)
  expect(box('Excluir Terror')).toHaveProperty('checked', true)
  expect(box('Excluir Drama')).toHaveProperty('checked', false)
  expect(screen.getByText('Filtros · 3', { selector: 'summary' })).toBeTruthy()
  // Each value on is its own three-way field; one never touched sends
  // nothing (#1294).
  const sent = new FormData(form as HTMLFormElement)
  expect(sent.get('genero~Comedy')).toBe('so')
  expect(sent.get('genero~Horror')).toBe('sem')
  expect(sent.has('genero~Drama')).toBe(false)
  expect(sent.get('visto')).toBe('nao')
})

it('with the script, shows what is on in the band, and a tap takes it out with Desfazer', async () => {
  const onSearch = live({ genero: 'Drama', 'sem-clima': 'tenso' })

  expect(screen.getByRole('button', { name: /^Filtros/ }).textContent).toBe(
    'Filtros· 2',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Tirar sem tenso' }))
  expect(onSearch).toHaveBeenLastCalledWith({ genero: 'Drama' })
  expect(screen.getByRole('status').textContent).toContain('Tirei sem tenso.')
  await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
  expect(onSearch).toHaveBeenLastCalledWith({
    genero: 'Drama',
    'sem-clima': 'tenso',
  })
})

it('includes on a tap, excludes on the next, counts, and applies only on the button', async () => {
  const onSearch = live({})
  await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))

  await userEvent.click(sheet().getByRole('button', { name: /^Drama/ }))
  await userEvent.click(sheet().getByRole('button', { name: /^Terror/ }))
  await userEvent.click(sheet().getByRole('button', { name: /^Terror/ }))
  expect(onSearch).not.toHaveBeenCalled()
  const apply = await sheet().findByRole('button', { name: 'Ver 312 filmes' })
  expect(vi.mocked(readGalleryCount)).toHaveBeenLastCalledWith({
    data: { search: { genero: 'Drama', 'sem-genero': 'Horror' } },
  })
  await userEvent.click(apply)
  expect(onSearch).toHaveBeenCalledExactlyOnceWith({
    genero: 'Drama',
    'sem-genero': 'Horror',
  })
})

it('closing the sheet drops the draft', async () => {
  const onSearch = live({ genero: 'Drama' })
  await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
  await userEvent.click(sheet().getByRole('button', { name: /^Comédia/ }))
  await userEvent.click(sheet().getByRole('button', { name: 'Fechar' }))

  expect(onSearch).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Tirar Comédia' })).toBeNull()
})

it('edits the order and the minimums in the same draft', async () => {
  const onSearch = live({})
  await userEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
  await userEvent.selectOptions(sheet().getByLabelText('Ordem'), 'ano')
  await userEvent.click(sheet().getByRole('radio', { name: 'Não vi' }))
  await userEvent.click(
    await sheet().findByRole('button', { name: 'Ver 312 filmes' }),
  )

  expect(onSearch).toHaveBeenCalledWith({ visto: 'nao', ordem: 'ano' })
})

it('says each language in lower case without "língua", and no tag another group offers (#1043)', () => {
  render(
    <GalleryFilterBar
      options={{
        ...GALLERY_OPTIONS,
        languages: [
          { id: 'Q1571', label: 'língua hindi', films: 4 },
          { id: 'Q5885', label: 'Língua tâmil', films: 2 },
        ],
        tags: [
          ...GALLERY_OPTIONS.tags,
          { name: 'drama', label: 'drama', films: 40 },
        ],
      }}
      search={{}}
    />,
  )
  const form = screen.getByRole('search', { name: 'Filtros', hidden: true })
  const box = (name: string) =>
    within(form).queryByRole('radio', { name, hidden: true })
  expect(box('Incluir hindi')).toBeTruthy()
  expect(box('Incluir tâmil')).toBeTruthy()
  expect(box('Incluir língua hindi')).toBeNull()
  // "drama" is the genre's: the tags leave it to the genres.
  expect(
    within(form).getAllByRole('radio', {
      name: /^Incluir drama$/iu,
      hidden: true,
    }),
  ).toHaveLength(1)
})

it('gives every filter that is no list’s value a chip, which takes it out with Desfazer (#1102)', async () => {
  const onSearch = live({
    genero: 'Drama',
    nota: 7.5,
    votos: 10000,
    classificacao: 'L',
    visto: 'sim',
    lista: 'sim',
    maior_nota: 'sim',
  })

  for (const name of [
    'Tirar Nota 7,5+',
    'Tirar 10 mil+ votos',
    'Tirar Livre',
    'Tirar Já vi',
    'Tirar Na minha lista',
    'Tirar Os 250 de maior nota',
  ])
    expect(screen.getByRole('button', { name })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Tirar Livre' }))

  expect(onSearch).toHaveBeenLastCalledWith({
    genero: 'Drama',
    nota: 7.5,
    votos: 10000,
    visto: 'sim',
    lista: 'sim',
    maior_nota: 'sim',
  })
  await userEvent.click(await screen.findByRole('button', { name: 'Desfazer' }))
  expect(onSearch).toHaveBeenLastCalledWith(
    expect.objectContaining({ classificacao: 'L' }),
  )
})

it('names a minimum under a thousand votes and an age, and says Não vi', () => {
  live({ votos: 500, classificacao: 14, visto: 'nao' })

  expect(screen.getByRole('button', { name: 'Tirar 500+ votos' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar Até 14 anos' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tirar Não vi' })).toBeTruthy()
})
