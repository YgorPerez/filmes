// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Filters, Option } from '@filmes/finder/discovery'
import type { FindOptions } from '@filmes/finder/filter-page'
import type { ReadTags } from '@filmes/finder/tag-menu'
import { FiltersPanel } from '../filter-panel'
import {
  FILTER_GROUPS,
  FILTER_NAMES,
  findSample,
  readSampleTags,
} from './filter-samples.fixture'

// Filtros on the site (#3176): what she reads and taps, over a draft.

describe('Filtros', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  const apply = vi.fn<(next: Filters) => void>()

  const open = (
    applied: Filters = {},
    count: (filters: Filters) => Promise<number | null> = async () => 12,
    find: FindOptions = findSample,
    readTags: ReadTags = readSampleTags,
  ) =>
    render(
      <FiltersPanel
        groups={FILTER_GROUPS}
        initial={applied}
        names={(filters) =>
          FILTER_NAMES.filter(({ value }) => filters.com === value)
        }
        count={count}
        words={(n) => (n === 0 ? 'Nenhum filme' : `Ver ${n} filmes`)}
        find={find}
        readTags={readTags}
        onApply={apply}
      />,
    )

  const dialog = () => within(screen.getByRole('dialog'))
  const button = (name: string | RegExp) =>
    dialog().getByRole('button', { name })
  const tap = (name: string | RegExp) => userEvent.click(button(name))

  it('says each chip’s own state, and explains the taps until one is excluded', async () => {
    const hint =
      'Toque uma vez para querer, duas para evitar, três para limpar.'
    open()
    expect(dialog().getByText(hint)).toBeTruthy()
    await tap('Drama')
    expect(button(/^Drama\s*, incluído$/)).toBeTruthy()
    await tap(/^Drama/)
    expect(button(/^Drama\s*, excluído$/)).toBeTruthy()
    expect(dialog().queryByText(hint)).toBeNull()
    await tap(/^Drama/)
    expect(button('Drama')).toBeTruthy()
    cleanup()
    // On this device, for good.
    open()
    expect(dialog().queryByText(hint)).toBeNull()
  })

  it('applies the draft, and only then', async () => {
    open({ ordem: 'nota' })
    await tap('Comédia')
    // The radios load with the first control drawn (#2747).
    await userEvent.click(
      await dialog().findByRole('radio', { name: 'Não vi' }),
    )
    expect(apply).not.toHaveBeenCalled()
    await userEvent.click(
      await dialog().findByRole('button', { name: 'Ver 12 filmes' }),
    )
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        ordem: 'nota',
        genero: 'Comédia',
        visto: 'nao',
      }),
    )
  })

  it('refuses to show nothing', async () => {
    open({}, async () => 0)
    expect(
      await dialog().findByRole('button', { name: 'Nenhum filme' }),
    ).toHaveProperty('disabled', true)
  })

  it('keeps Limpar in the header: every filter there, a page’s own on its page', async () => {
    open({ genero: 'Drama', pais: 'Brasil' })
    await tap(/^País e idioma/)
    await tap('Limpar')
    expect(button('Limpar')).toHaveProperty('disabled', true)
    await tap('Voltar')
    expect(button(/^Drama\s*, incluído$/)).toBeTruthy()
    expect(button('País e idioma')).toBeTruthy()
    await tap('Limpar')
    expect(button('Limpar')).toHaveProperty('disabled', true)
    expect(button('Drama')).toBeTruthy()
  })

  it('opens a row, says on it what is on, and gives the focus back', async () => {
    open()
    await tap('Votos e classificação')
    expect(
      screen.getByRole('dialog', { name: 'Votos e classificação' }),
    ).toBeTruthy()
    await tap('1 mil ou mais')
    await tap('Voltar')
    const row = button(/^Votos e classificação.*1 mil\+ votos/)
    expect(document.activeElement).toBe(row)
  })

  it('finds a person or a composer in one search, and keeps the name', async () => {
    open()
    await tap('Pessoas, saga e estúdio')
    await userEvent.type(
      dialog().getByRole('searchbox', {
        name: 'Buscar pessoa, saga ou estúdio',
      }),
      'fernand',
    )
    const composers = await dialog().findByRole('group', { name: 'Compositor' })
    expect(
      within(composers).getByRole('button', { name: 'Fernando Velázquez' }),
    ).toBeTruthy()
    await tap('Fernanda Torres')
    await tap('Voltar')
    expect(button(/^Pessoas, saga e estúdio.*Fernanda Torres/)).toBeTruthy()
  })

  it('keeps the name of a person she takes off', async () => {
    open({ com: 'Q1' })
    await tap(/^Pessoas, saga e estúdio.*Fernanda Montenegro/)
    await tap(/^Fernanda Montenegro/)
    await tap(/^Fernanda Montenegro/)
    expect(button('Fernanda Montenegro')).toBeTruthy()
    expect(dialog().queryByRole('group', { name: 'Compositor' })).toBeNull()
  })

  it('opens a page on what was chosen, and moves nothing after', async () => {
    open({ genero: 'Esporte' })
    await tap('Ver todos, Gênero')
    const names = () =>
      within(dialog().getByRole('group', { name: 'Gênero' }))
        .getAllByRole('button')
        .map((chip) => chip.textContent?.replace(/\s*, .*/, ''))
    const before = names()
    expect(before.slice(0, 2)).toEqual(['Esporte', 'Drama'])
    await tap(/^Esporte/)
    await tap('Histórico')
    expect(names()).toEqual(before)
  })

  /** Filtros on `row`, with the searches answered by hand. */
  const openRow = async (row: string) => {
    const asked = new Map<string, PromiseWithResolvers<readonly Option[]>[]>()
    open({}, undefined, (_key, text) => {
      const answer = Promise.withResolvers<readonly Option[]>()
      asked.set(text, [...(asked.get(text) ?? []), answer])
      return answer.promise
    })
    await tap(row)
    return async (text: string) => {
      await waitFor(() => expect(asked.has(text)).toBe(true))
      return asked.get(text)!
    }
  }
  const field = () => dialog().getByRole('searchbox')
  const searching = () => dialog().queryByText('Buscando…') !== null
  const bones = () =>
    screen.getByRole('dialog').querySelectorAll('[data-searching] > *').length

  it('shows chips on their way from the first letter, and never an old answer under new text', async () => {
    const answers = await openRow('Pessoas, saga e estúdio')
    expect(searching()).toBe(false)
    await userEvent.type(field(), 'f')
    expect(searching()).toBe(true)
    expect(bones()).toBeGreaterThan(0)
    await userEvent.type(field(), 'er')
    const [people, ...others] = await answers('fer')
    expect(searching()).toBe(true)
    people!.resolve([{ value: 'Q1', label: 'Fernanda Montenegro' }])
    for (const other of others) other.resolve([])
    await dialog().findByRole('button', { name: 'Fernanda Montenegro' })
    expect(searching()).toBe(false)
    expect(bones()).toBe(0)
    await userEvent.type(field(), 'r')
    expect(
      dialog().queryByRole('button', { name: 'Fernanda Montenegro' }),
    ).toBeNull()
    expect(searching()).toBe(true)
  })

  it('says when nothing came, when the connection failed and when it is too short', async () => {
    const answers = await openRow('Pessoas, saga e estúdio')
    await userEvent.type(field(), 'x')
    await dialog().findByText('Digite pelo menos 2 letras.')
    await userEvent.type(field(), 'y')
    for (const each of await answers('xy')) each.resolve([])
    await dialog().findByText('Nada encontrado com “xy”.')
    await userEvent.type(field(), 'z')
    const [lost, ...empty] = await answers('xyz')
    lost!.reject(new Error('offline'))
    for (const each of empty) each.resolve([])
    // One of its filters could not be asked: nothing found would be a guess.
    await dialog().findByText('Não deu para buscar agora.')
    expect(searching()).toBe(false)
  })

  it('keeps what the page lists while it looks for more, and no search for a page that lists it all', async () => {
    await openRow('Tags')
    await userEvent.type(field(), 'lo')
    expect(button('loop temporal')).toBeTruthy()
    expect(bones()).toBeGreaterThan(0)
    cleanup()
    await openRow('Ver todos, Gênero')
    await userEvent.type(field(), 'dra')
    expect(button('Drama')).toBeTruthy()
    expect(searching()).toBe(false)
  })

  it('shows every tag in its group, and brings more of one with a tap (#3371)', async () => {
    open()
    await tap('Tags')
    const themes = within(await dialog().findByRole('group', { name: 'Temas' }))
    expect(dialog().getByText(/^43 tags ao todo/)).toBeTruthy()
    expect(themes.queryByRole('button', { name: 'psicologia' })).toBeNull()
    await userEvent.click(
      themes.getByRole('button', { name: 'Ver mais 7, Temas' }),
    )
    await userEvent.click(
      await themes.findByRole('button', { name: 'psicologia' }),
    )
    expect(
      themes.getByRole('button', { name: /^psicologia\s*, incluído$/ }),
    ).toBeTruthy()
    // The keyboard goes on from the first tag that came.
    expect(themes.queryByRole('button', { name: /^Ver mais/ })).toBeNull()
  })

  it('asks for the tags under the other filters, and says when none is left', async () => {
    const read = vi.fn<ReadTags>(async () => ({
      total: 0,
      top: [],
      groups: [],
    }))
    open({ genero: 'Drama', tag: 'fuga' }, undefined, undefined, read)
    await tap(/^Tags/)
    await waitFor(() =>
      expect(read).toHaveBeenCalledWith({ genero: 'Drama' }, { limit: 8 }),
    )
    // The one on stays, to take off.
    expect(await dialog().findByRole('button', { name: /^fuga/ })).toBeTruthy()
    cleanup()
    open({ genero: 'Drama' }, undefined, undefined, read)
    await tap('Tags')
    expect(
      await dialog().findByText(
        'Nenhuma tag tem título com os filtros que você escolheu.',
      ),
    ).toBeTruthy()
  })

  it('keeps the most used tags when the rest cannot be read', async () => {
    open({}, undefined, undefined, async () => {
      throw new Error('offline')
    })
    await tap('Tags')
    expect(
      await dialog().findByText('Não deu para carregar todas as tags agora.'),
    ).toBeTruthy()
    expect(button('assalto')).toBeTruthy()
  })
})
