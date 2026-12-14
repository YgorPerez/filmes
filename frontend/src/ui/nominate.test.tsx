// @vitest-environment happy-dom
// The Indicação page (#506): each film posts itself with the link, the
// engine's refusal shows on the page, the films the check refused say why
// before anyone taps (#1077), and a search that found nothing says so.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { NominatePage } from './nominate'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
  it('posts the film with the link in the background and goes to the film list', async () => {
    const sent: Record<string, FormDataEntryValue>[] = []
    const went: string[] = []
    render(
      <NominatePage
        {...BASE}
        answer={found([FILM])}
        check={() => Promise.resolve({})}
        send={(form) => {
          sent.push(Object.fromEntries(form))
          return Promise.resolve({ next: '/participar?indicado=tt9000301' })
        }}
        go={(href) => went.push(href)}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Indicar Cais 3' }))
    await waitFor(() =>
      expect(went).toEqual(['/participar?indicado=tt9000301']),
    )
    expect(sent).toEqual([
      { sessao: 's1', chave: 'k', presente: 'teo', filme: 'tt9000301' },
    ])
  })

  it('answers a refusal on the page, with no reload (#1077)', async () => {
    const went: string[] = []
    render(
      <NominatePage
        {...BASE}
        answer={found([FILM])}
        check={() => Promise.resolve({})}
        send={() => Promise.resolve({ refused: 'Cais 3: Iara já viu' })}
        go={(href) => went.push(href)}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Indicar Cais 3' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Não deu para indicar Cais 3: Iara já viu.',
    )
    expect(went).toEqual([])
  })
})

describe('NominatePage network retries', () => {
  it('posts to the server itself, and says to try again when it does not answer', async () => {
    const asked: { url: string; film: FormDataEntryValue | null }[] = []
    const replies = [
      () => Promise.reject(new Error('offline')),
      () => Promise.resolve(new Response('', { status: 500 })),
      () => Promise.resolve(Response.json({ next: '/participar?indicado=x' })),
    ]
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      asked.push({
        url,
        film: (init.body as FormData).get('filme'),
      })
      return replies[asked.length - 1]!()
    })
    const went: string[] = []
    render(
      <NominatePage
        {...BASE}
        answer={found([FILM])}
        check={() => Promise.resolve({})}
        go={(href) => went.push(href)}
      />,
    )
    const indicar = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Indicar Cais 3' }))
    for (let i = 0; i < 2; i++) {
      indicar()
      expect((await screen.findByRole('alert')).textContent).toBe(
        'Não deu para indicar agora. Tente de novo daqui a pouco.',
      )
    }
    indicar()
    await waitFor(() => expect(went).toEqual(['/participar?indicado=x']))
    expect(asked).toEqual(
      Array(3).fill({
        url: '/participar/indicar/enviar',
        film: FILM.id,
      }),
    )
  })
})

describe('NominatePage eligibility', () => {
  it('marks the films the check refused, before anyone taps (#1077)', async () => {
    const checked: (readonly string[])[] = []
    render(
      <NominatePage
        {...BASE}
        query=""
        answer={null}
        search={() => Promise.resolve(found([FILM]))}
        check={(films) => {
          checked.push(films)
          return Promise.resolve({ tt9000301: 'Veto de Iara a terror' })
        }}
      />,
    )
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'cais' },
    })
    expect(await screen.findByText('Veto de Iara a terror')).toBeTruthy()
    const button = screen.getByRole('button', {
      name: 'Cais 3 não entra',
    }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Não entra')
    // Each search is checked once.
    expect(checked).toEqual([['tt9000301']])
  })

  it('says why the film did not enter', () => {
    render(
      <NominatePage
        {...BASE}
        answer={null}
        refusal="Cais 3: Veto de Iara a terror"
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'Não deu para indicar Cais 3: Veto de Iara a terror.',
    )
  })

  it('renders each film found with no id shown', () => {
    plain(<NominatePage {...BASE} answer={found([FILM])} />)
    const button = screen.getByRole('button', { name: 'Indicar Cais 3' })
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(document.body.textContent).not.toMatch(/tt\d{7}/u)
  })
})

describe('NominatePage refusals and empty states', () => {
  it('before the JavaScript, marks a refused film and turns its Indicar off', () => {
    plain(
      <NominatePage
        {...BASE}
        answer={found([FILM])}
        refusals={{ tt9000301: 'Teo já viu' }}
      />,
    )
    expect(screen.getByText('Teo já viu')).toBeTruthy()
    const button = screen.getByRole('button', {
      name: 'Cais 3 não entra',
    }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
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
