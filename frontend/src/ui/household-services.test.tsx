// @vitest-environment jsdom
// A Casa's Serviços (#494): the common services as toggles, the rest by
// search, one form with every marked one.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HouseholdServicesSection, HouseholdScreen } from './household'
import { HOUSEHOLD, STREAMING_SERVICES } from './households.fixture'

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
      ['servico', '8'],
      ['servico', '307'],
      ['servico', '227'],
      ['acao', 'servicos'],
    ])
    expect(screen.getByText('dados: JustWatch')).toBeTruthy()
  })
})

describe('HouseholdServicesSection, one name per service (#938)', () => {
  it('starts open, its line naming the Casa’s services (#1044)', () => {
    render(<HouseholdScreen household={HOUSEHOLD} self="bruno" />)
    const region = screen.getByRole('region', { name: 'Serviços' })
    expect(region.querySelector('details')?.open).toBe(true)
    expect(region.querySelector('summary')?.textContent).toBe(
      'ServiçosNetflix, Globoplay, Telecine Play',
    )
  })

  it('opens when its form came back', () => {
    render(
      <HouseholdScreen household={HOUSEHOLD} self="bruno" notice="servicos" />,
    )
    const region = screen.getByRole('region', { name: 'Serviços' })
    expect(region.querySelector('details')?.open).toBe(true)
  })

  it('shows a service TMDB lists under two ids once, under the one the Casa has', () => {
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{
          chosen: [{ id: 2, name: 'Apple TV', logo: null }],
          offered: STREAMING_SERVICES,
        }}
      />,
    )
    const apple = screen.getAllByRole('checkbox', { name: 'Apple TV' })
    expect(apple).toHaveLength(1)
    expect((apple[0] as HTMLInputElement).checked).toBe(true)
    expect(posted()).toEqual([
      ['servico', '2'],
      ['acao', 'servicos'],
    ])
  })

  it('draws a logo that fails as the service’s initials', () => {
    render(
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{ chosen: [], offered: STREAMING_SERVICES }}
      />,
    )
    const amazon = screen
      .getByRole('checkbox', { name: 'Amazon Prime Video' })
      .closest('label')!
    fireEvent.error(amazon.querySelector('img')!)
    expect(amazon.querySelector('img')).toBeNull()
    expect(
      amazon.querySelector<HTMLElement>('[data-logo="initials"]')?.dataset
        .initials,
    ).toBe('AP')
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
      'Claro TV+',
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
      ['servico', '1899'],
      ['servico', '227'],
      ['acao', 'servicos'],
    ])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Telecine Play' }))
    expect(
      screen.getByRole('checkbox', { name: 'Telecine Play' }),
    ).toHaveProperty('checked', false)
    expect(posted()).toEqual([
      ['servico', '1899'],
      ['acao', 'servicos'],
    ])
  })
})

describe('household service selection and keyboard input', () => {
  it('keeps the boxes changed before the page hydrates (#984)', async () => {
    const section = (
      <HouseholdServicesSection
        household="casa-do-bruno"
        services={{
          chosen: [STREAMING_SERVICES[0]!],
          offered: STREAMING_SERVICES,
        }}
        open
      />
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(section)
    document.body.append(container)
    // The server's page: Netflix unmarked and Max marked, which no React
    // hears; the search waits disabled.
    const box = (name: string) =>
      within(container).getByRole<HTMLInputElement>('checkbox', { name })
    box('Netflix').checked = false
    box('Max').checked = true
    expect(
      within(container).getByRole<HTMLInputElement>('searchbox').disabled,
    ).toBe(true)
    const root = await act(async () => hydrateRoot(container, section))
    try {
      // One more mark re-renders every box from the state.
      fireEvent.click(box('Amazon Prime Video'))
      expect(posted()).toEqual([
        ['servico', '119'],
        ['servico', '1899'],
        ['acao', 'servicos'],
      ])
      expect(
        within(container).getByRole<HTMLInputElement>('searchbox').disabled,
      ).toBe(false)
    } finally {
      act(() => root.unmount())
      container.remove()
    }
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
