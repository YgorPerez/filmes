// @vitest-environment jsdom
// The name page's part of hers (#1598): her elo weight on a role shows only
// when it changes the name's films for her, and says how.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NameScreen } from './name-page'
import { NAME_PAGE } from './name-page.copy'
import { NAME_PAGE_SAMPLE } from './name-page.fixture'

afterEach(cleanup)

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
