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
    render(<HouseholdHistorySection history={history} />)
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
    render(<HouseholdHistorySection history={history} />)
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
})

describe('HouseholdHistorySection, with nothing to show', () => {
  it('says when no Session started from the Casa, and when nobody reacted yet', () => {
    const { rerender } = render(
      <HouseholdHistorySection history={{ sessions: [], satisfaction: [] }} />,
    )
    expect(
      screen.getByText(/Nenhuma Sessão saiu desta Casa ainda/),
    ).toBeTruthy()
    rerender(
      <HouseholdHistorySection
        history={{ sessions: history.sessions.slice(0, 1), satisfaction: [] }}
      />,
    )
    expect(screen.getByText(/Ninguém disse ainda o que achou/)).toBeTruthy()
  })

  it('says when the Sessions did not open', () => {
    render(<HouseholdHistorySection history={null} />)
    expect(screen.getByRole('alert').textContent).toContain('não abriram')
  })

  it('sits on the Casa page after the Serviços', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(headings).toEqual(['Quem está', 'Serviços', 'Sessões da Casa'])
  })
})
