// @vitest-environment happy-dom
// The name page (#474): the films by role linked to their pages, the
// Dono's marks and what she set about the name, the sort by votes, and the
// pages for a failed engine and an unknown name.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NameScreen, UnknownName } from './name-page'
import { NAME_PAGE } from './name-page.copy'
import { NAME_PAGE_SAMPLE } from './name-page.fixture'

afterEach(cleanup)

const titlesIn = (role: string) =>
  within(screen.getByRole('region', { name: role }))
    .getAllByRole('link')
    .map((link) => link.textContent)

describe('NameScreen', () => {
  it('lists each role’s films newest first, each linked to its page', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Helena Prado' }),
    ).toBeTruthy()
    expect(titlesIn('Direção')).toEqual([
      'Sal e Ferrugem',
      'As Horas Lentas',
      'Cidade de Vidro',
      'O Farol de Areia',
    ])
    expect(screen.getByRole('link', { name: 'Voo Noturno' })).toHaveProperty(
      'href',
      expect.stringMatching(/\/filme\/tt9001902$/),
    )
    expect(screen.getByText('The Slow Hours')).toBeTruthy()
    // #930: the IMDb as the film page and the Cartaz say it.
    expect(
      screen.getByText('2021 · IMDb · 8 mil votos · 2º no elenco'),
    ).toBeTruthy()
  })

  it('opens a new Sessão with the name in "Com" (#650, #930)', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    expect(
      screen.getByRole('link', {
        name: NAME_PAGE.newSession('Helena Prado'),
      }),
    ).toHaveProperty(
      'href',
      expect.stringMatching(/\/sessoes\/nova\?com=Q9000001$/),
    )
  })

  it('marks the Dono’s Nota and Já visto, and shows her Ajuste and Declarado', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    expect(screen.getByText(/sua nota: 10 de 10$/)).toBeTruthy()
    expect(screen.getByText(/· você já viu$/)).toBeTruthy()
    const you = within(screen.getByRole('list', { name: NAME_PAGE.you }))
    expect(you.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Seu Ajuste de direção: muito',
      'Você disse: “adoro os filmes dela”',
    ])
  })

  it('sorts by votes with the switch, and back', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    fireEvent.click(screen.getByRole('radio', { name: NAME_PAGE.byVotes }))
    expect(titlesIn('Direção')).toEqual([
      'Cidade de Vidro',
      'O Farol de Areia',
      'As Horas Lentas',
      'Sal e Ferrugem',
    ])
    fireEvent.click(screen.getByRole('radio', { name: NAME_PAGE.newest }))
    expect(titlesIn('Direção')[0]).toBe('Sal e Ferrugem')
  })

  it('has no viewer part without a viewer or with nothing set', () => {
    render(
      <NameScreen
        page={{
          ...NAME_PAGE_SAMPLE,
          viewer: { person: 'bruno', adjustments: [], statements: [] },
        }}
      />,
    )
    expect(screen.queryByRole('list', { name: NAME_PAGE.you })).toBeNull()
    cleanup()
    render(<NameScreen page={{ ...NAME_PAGE_SAMPLE, viewer: null }} />)
    expect(screen.queryByRole('list', { name: NAME_PAGE.you })).toBeNull()
  })

  it('says the engine failed', () => {
    render(<NameScreen page={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      NAME_PAGE.unavailable,
    )
  })
})

describe('UnknownName', () => {
  it('is the 404 in Portuguese with a way home', () => {
    render(<UnknownName />)
    expect(
      screen.getByRole('heading', { name: NAME_PAGE.unknown.title }),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: NAME_PAGE.unknown.home }),
    ).toBeTruthy()
  })
})
