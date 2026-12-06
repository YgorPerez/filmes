// @vitest-environment jsdom
// A Casa's Serviços (#494): the common services as toggles, the rest by
// search, one form with every marked one.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HouseholdServicesSection } from './household-services'
import { HOUSEHOLD, STREAMING_SERVICES } from './households.fixture'
import { HouseholdScreen } from './household'

afterEach(cleanup)

const posted = () =>
  [
    ...new FormData(
      screen.getByRole('form', { name: 'Serviços' }) as HTMLFormElement,
    ),
  ].map(([k, v]) => [k, v])

const names = (list: HTMLElement) =>
  within(list)
    .getAllByRole('checkbox')
    .map((c) => c.closest('label')?.textContent)

describe('HouseholdServicesSection', () => {
  it('sits on the Casa page, posting the Casa’s services', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    const form = screen.getByRole('form', { name: 'Serviços' })
    expect(form.getAttribute('action')).toBe('/casas/casa-do-bruno/acao')
    expect(posted()).toEqual([
      ['acao', 'servicos'],
      ['servico', '8'],
      ['servico', '307'],
      ['servico', '227'],
    ])
    expect(screen.getByText('dados: JustWatch')).toBeTruthy()
  })
})

describe('HouseholdServicesSection (2)', () => {
  it('shows the 12 most common as toggles, and the rest by search', () => {
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{ chosen: [], offered: STREAMING_SERVICES }}
      />,
    )
    const common = screen.getByRole('list', { name: 'Os mais comuns' })
    expect(names(common)).toHaveLength(12)
    expect(names(common).slice(0, 2)).toEqual(['Netflix', 'Amazon Prime Video'])
    expect(screen.queryByRole('list', { name: 'Outro serviço' })).toBeNull()

    fireEvent.click(within(common).getByRole('checkbox', { name: 'Max' }))
    const search = screen.getByRole('searchbox', { name: /Outro serviço/ })
    fireEvent.change(search, { target: { value: 'telecine' } })
    const others = screen.getByRole('list', { name: 'Outro serviço' })
    expect(names(others)).toEqual(['Telecine Amazon Channel', 'Telecine Play'])
    fireEvent.click(
      within(others).getByRole('checkbox', { name: 'Telecine Play' }),
    )
    // What is typed is text, not a pattern.
    fireEvent.change(search, { target: { value: 'TV+' } })
    expect(names(screen.getByRole('list', { name: 'Outro serviço' }))).toEqual([
      'Telecine Play',
      'Claro tv+',
    ])
    // A common one is no search result.
    fireEvent.change(search, { target: { value: 'Netflíx' } })
    expect(
      screen.getByText('Nenhum serviço do Brasil com “Netflíx”.'),
    ).toBeTruthy()
    // The one marked stays, even after the search changed.
    expect(names(screen.getByRole('list', { name: 'Outro serviço' }))).toEqual([
      'Telecine Play',
    ])
    expect(posted()).toEqual([
      ['acao', 'servicos'],
      ['servico', '1899'],
      ['servico', '227'],
    ])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Telecine Play' }))
    expect(
      screen.getByRole('checkbox', { name: 'Telecine Play' }),
    ).toHaveProperty('checked', false)
    expect(posted()).toEqual([
      ['acao', 'servicos'],
      ['servico', '1899'],
    ])
  })

  it('keeps Enter in the search from sending the form', () => {
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{ chosen: [], offered: STREAMING_SERVICES }}
      />,
    )
    const search = screen.getByRole('searchbox', { name: /Outro serviço/ })
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(search, { key: 'a' })).toBe(true)
  })
})

describe('HouseholdServicesSection, saving', () => {
  it('without the list, shows the Casa’s own to take out, by name or id', () => {
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{
          chosen: [{ id: 8, name: null, logo: null }],
          offered: null,
        }}
      />,
    )
    expect(
      screen.getByText(/A lista de serviços do Brasil não abriu/),
    ).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Serviço 8' })).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByText('dados: JustWatch')).toBeNull()
    cleanup()
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{ chosen: [], offered: null }}
      />,
    )
    expect(
      screen.getByText(/não pôr\. A Casa ainda não tem nenhum serviço\./),
    ).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
