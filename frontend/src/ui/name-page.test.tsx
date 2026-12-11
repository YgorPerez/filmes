// @vitest-environment jsdom
// The name page's part of hers (#1598): her elo weight on a role shows only
// when it changes the name's films for her, and says how.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FILM_PAGE } from './film-page.copy'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import { NameScreen } from './name-page'
import { NAME_PAGE } from './name-page.copy'
import { NAME_PAGE_SAMPLE, NAME_PAGE_VISITOR } from './name-page.fixture'
import { SessionFilmSheetView } from './session-film-sheet'
import { OWNER_DECK } from './session-votes.fixture'

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

const viewerPart = () => screen.queryByRole('region', { name: NAME_PAGE.you })

describe('ViewerPart', () => {
  it('says each weight that moves a film she rated, and not the others', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    const part = within(viewerPart()!)
    expect(
      part.getByText(
        'Direção conta mais para você: sua nota em 1 filme dirigido por Helena Prado pesa mais na escolha dos outros.',
      ),
    ).toBeTruthy()
    expect(
      part.getByText(
        'Elenco não conta para você: sua nota em 1 filme com Helena Prado no elenco não pesa na escolha dos outros.',
      ),
    ).toBeTruthy()
    expect(part.queryByText(/^Roteiro/u)).toBeNull()
    expect(part.queryByText(/todo nome/u)).toBeNull()
    expect(
      part.getByRole('link', { name: NAME_PAGE.changeLinks }),
    ).toHaveProperty('href', expect.stringContaining('/meu-gosto/como-escolhe'))
  })

  it('has no part of hers when no weight changes the name’s films', () => {
    render(
      <NameScreen
        page={{
          ...NAME_PAGE_SAMPLE,
          viewer: {
            person: 'bruno',
            links: [{ role: 'writer', factor: 0.5 }],
            statements: [],
          },
        }}
      />,
    )
    expect(viewerPart()).toBeNull()
  })
})

describe('ViewerPart, second part', () => {
  it('counts every rated film of the role, in the plural', () => {
    const director = NAME_PAGE_SAMPLE.roles[0]!
    render(
      <NameScreen
        page={{
          ...NAME_PAGE_SAMPLE,
          roles: [
            {
              ...director,
              films: director.films.map((f) => ({
                ...f,
                viewer: { rating: 7, seen: true },
              })),
            },
          ],
          viewer: {
            person: 'bruno',
            links: [{ role: 'director', factor: 0.5 }],
            statements: [],
          },
        }}
      />,
    )
    expect(
      screen.getByText(
        'Direção conta menos para você: suas notas em 4 filmes dirigidos por Helena Prado pesam menos na escolha dos outros.',
      ),
    ).toBeTruthy()
  })
})

describe('a guest of the Link da Sessão (#1633)', () => {
  const newSession = () =>
    screen.queryByRole('link', {
      name: NAME_PAGE.newSession(NAME_PAGE_SAMPLE.name),
    })

  it('reads the films with nothing of a Dono: no mark, no Sessão, no way into the app', () => {
    render(<NameScreen page={NAME_PAGE_VISITOR} visitor />)
    expect(screen.getByRole('heading', { name: 'Helena Prado' })).toBeTruthy()
    expect(newSession()).toBeNull()
    expect(viewerPart()).toBeNull()
    expect(screen.queryByText(/sua nota|você já viu/u)).toBeNull()
    expect(document.querySelector('[data-back]')).toBeNull()
  })

  it('a Dono still has "Nova Sessão com" and the way back', () => {
    render(<NameScreen page={NAME_PAGE_SAMPLE} />)
    expect(newSession()).not.toBeNull()
    expect(document.querySelector('[data-back]')).not.toBeNull()
  })

  it('from a vote’s card, leads back to it (#1585)', () => {
    const stay = (event: Event) => event.preventDefault()
    document.addEventListener('click', stay)
    try {
      render(
        <SessionFilmSheetView
          id={FILM_PAGE_SAMPLE.id}
          onClose={() => {}}
          presentes={{ people: OWNER_DECK.people, sheet: null }}
          vote
          state={{
            status: 'ready',
            data: { page: FILM_PAGE_SAMPLE, friends: null, providers: null },
          }}
        />,
      )
      fireEvent.click(
        screen.getByRole('link', { hidden: true, name: FILM_PAGE.openPage }),
      )
    } finally {
      document.removeEventListener('click', stay)
    }
    cleanup()

    render(<NameScreen page={NAME_PAGE_VISITOR} visitor />)
    expect(
      screen
        .getByRole('link', { name: FILM_PAGE.backToVote })
        .getAttribute('href'),
    ).toBe(`${location.pathname}${location.search}`)
  })
})
