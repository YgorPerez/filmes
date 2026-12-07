// @vitest-environment jsdom
// A Casa's Sessões (#492): each member's Satisfação over the Casa's
// Sessions, and the Sessions, the latest first, each a link with the film
// and what each one said.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HouseholdScreen } from './household'
import { HouseholdHistorySection } from './household-history'
import { HOUSEHOLD } from './households.fixture'

afterEach(cleanup)

const history = HOUSEHOLD.history!

describe('HouseholdHistorySection', () => {
  it('says each member’s Satisfação over the Casa’s Sessions', () => {
    render(
      <HouseholdHistorySection household="casa-do-bruno" history={history} />,
    )
    const list = screen.getByRole('list', {
      name: 'Satisfação nas Sessões da Casa',
    })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Bruno: 44% nas últimas 2 Sessões da Casa',
      'Iara: 100% nas últimas 2 Sessões da Casa',
      'Teo: 75% na última Sessão da Casa',
    ])
  })

  it('links each Session, the latest first, with the film and the reactions', () => {
    render(
      <HouseholdHistorySection household="casa-do-bruno" history={history} />,
    )
    const links = within(
      screen.getByRole('list', { name: 'Sessões da Casa' }),
    ).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/sessoes/2026-11-27-bruno-iara-teo',
      '/sessoes/2026-11-20-bruno-iara-teo',
      '/sessoes/2026-11-13-bruno-iara',
      '/sessoes/2026-11-06-bruno-iara',
    ])
    expect(links.map((a) => a.textContent)).toEqual([
      'Sessão abertasex, 27 nov',
      'Pequenos Milagressex, 20 nov · Bruno deu 2 de 10 · Iara deu 10 de 10 · Teo achou neutro',
      'As Horas Lentassex, 13 nov · Bruno deu 8 de 10 · Iara gostou',
      'Não viram nadasex, 6 nov · Bruno não gostou',
    ])
  })

  it('links the Casa’s Retrospectivas on offer (#625)', () => {
    render(
      <HouseholdHistorySection household="casa-do-bruno" history={history} />,
    )
    expect(
      screen
        .getByRole('link', { name: 'Retrospectiva de 2025' })
        .getAttribute('href'),
    ).toBe('/casas/casa-do-bruno/retrospectiva/2025')
  })
})

describe('HouseholdHistorySection, more', () => {
  it('says when no Session started from the Casa, and when nobody reacted yet', () => {
    const { rerender } = render(
      <HouseholdHistorySection
        household="casa-do-bruno"
        history={{ sessions: [], satisfaction: [], reviewYears: [] }}
      />,
    )
    expect(
      screen.getByText(/Nenhuma Sessão saiu desta Casa ainda/),
    ).toBeTruthy()
    // A Session of the same people without the Casa is not one (#973):
    // the way to one opens Nova Sessão filled from the Casa.
    expect(
      screen
        .getByRole('link', { name: 'Abrir uma Sessão pela Casa' })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?casa=casa-do-bruno')
    rerender(
      <HouseholdHistorySection
        household="casa-do-bruno"
        history={{
          sessions: history.sessions.slice(0, 1),
          satisfaction: [],
          reviewYears: [],
        }}
      />,
    )
    expect(screen.getByText(/Ninguém disse ainda o que achou/)).toBeTruthy()
  })

  it('says when the Sessions did not open', () => {
    render(<HouseholdHistorySection household="casa-do-bruno" history={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      'Não deu para carregar as Sessões da Casa',
    )
  })

  it('sits on the Casa page after the Serviços', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(headings).toEqual(['Quem está', 'Serviços', 'Sessões da Casa'])
  })
})
