// @vitest-environment happy-dom
// The Indicação page (#506): each film posts itself with the link, the
// engine's refusal shows, and a search that found nothing says so.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NominatePage } from './nominate'

afterEach(cleanup)

const LINK = { session: 's1', token: 'k', person: 'teo' }
const BASE = {
  link: LINK,
  query: 'cais',
  refusal: null,
  failed: false,
  back: '/participar?sessao=s1&chave=k&presente=teo',
}
const FILM = {
  id: 'tt9000301',
  title: 'Cais 3',
  brTitle: null,
  originalTitle: 'Cais 3',
  year: 2019,
  votes: 4000,
  rating: 7.4,
  directors: [],
  exact: false,
}
const found = (films: (typeof FILM)[]) => ({
  query: 'cais',
  found: {
    query: 'cais',
    films,
    people: [],
    genres: [],
    series: [],
    shows: [],
  },
})

describe('NominatePage', () => {
  it('posts the film with the link and the Presente', () => {
    render(<NominatePage {...BASE} answer={found([FILM])} />)
    const button = screen.getByRole('button', { name: 'Indicar Cais 3' })
    const form = button.closest('form')!
    expect(form.getAttribute('action')).toBe('/participar/indicar/enviar')
    expect(Object.fromEntries(new FormData(form))).toEqual({
      sessao: 's1',
      chave: 'k',
      presente: 'teo',
      filme: 'tt9000301',
    })
  })

  it('says why the film did not enter', () => {
    render(
      <NominatePage
        {...BASE}
        answer={null}
        refusal="Cais 3 tem o Veto de Iara (terror)"
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'Não deu para indicar: Cais 3 tem o Veto de Iara (terror).',
    )
  })

  it('says when nothing was found, the text is short or the search is off', () => {
    const { rerender } = render(<NominatePage {...BASE} answer={found([])} />)
    expect(
      screen.getByText('Nenhum filme do Catálogo com esse título.'),
    ).toBeTruthy()
    rerender(
      <NominatePage {...BASE} answer={{ query: 'c', refused: 'curta' }} />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'Digite pelo menos 2 letras.',
    )
    rerender(
      <NominatePage
        {...BASE}
        answer={{ query: 'cais', refused: 'indisponivel' }}
      />,
    )
    expect(screen.getByRole('alert').textContent).toMatch(/não está disponível/)
  })

  it('says when the nomination failed', () => {
    render(<NominatePage {...BASE} answer={null} failed />)
    expect(screen.getByRole('alert').textContent).toBe(
      'Não deu para indicar agora. Tente de novo.',
    )
  })
})
