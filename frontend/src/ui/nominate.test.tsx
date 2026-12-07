// @vitest-environment happy-dom
// The Indicação page (#506): each film posts itself with the link, the
// engine's refusal shows, and a search that found nothing says so.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NominatePage } from './nominate'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

/** The page as the server sends it, before the JavaScript. */
const plain = (node: ReactElement) => {
  document.body.innerHTML = renderToString(node)
}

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
  year: 2019,
  votes: 4000,
  rating: 7.4,
  directors: [],
  brTitle: null,
  originalTitle: null,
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
    // The combobox offers the search's films; the one picked has Indicar.
    fireEvent.click(screen.getByRole('option', { name: /^Cais 3/ }))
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

  it('before the JavaScript, posts each film found with no id shown', () => {
    plain(<NominatePage {...BASE} answer={found([FILM])} />)
    const button = screen.getByRole('button', { name: 'Indicar Cais 3' })
    expect(button.closest('form')?.getAttribute('action')).toBe(
      '/participar/indicar/enviar',
    )
    expect(document.body.textContent).not.toMatch(/tt\d{7}/u)
  })

  it('says when nothing was found, the text is short or the search is off', () => {
    plain(<NominatePage {...BASE} answer={found([])} />)
    expect(
      screen.getByText('Nenhum filme do Catálogo com esse título.'),
    ).toBeTruthy()
    plain(<NominatePage {...BASE} answer={{ query: 'c', refused: 'curta' }} />)
    expect(screen.getByRole('alert').textContent).toBe(
      'Digite pelo menos 2 letras.',
    )
    plain(
      <NominatePage
        {...BASE}
        answer={{ query: 'cais', refused: 'indisponivel' }}
      />,
    )
    expect(screen.getByRole('alert').textContent).toMatch(
      /Não deu para buscar agora/,
    )
  })

  it('says when the nomination failed', () => {
    render(<NominatePage {...BASE} answer={null} failed />)
    expect(screen.getByRole('alert').textContent).toBe(
      'Não deu para indicar agora. Tente de novo daqui a pouco.',
    )
  })
})
