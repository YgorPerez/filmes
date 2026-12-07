// @vitest-environment jsdom
// A streaming service's logo (#938): the initials stand in for a logo
// TMDB has none for, or one that fails to load.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { initialsOf } from './initials'
import { ServiceLogo } from './service-logo'

describe('ServiceLogo', () => {
  afterEach(cleanup)

  it('shows the logo, its name as the text when nothing writes it', () => {
    render(<ServiceLogo name="Netflix" logo="/netflix.png" labelled />)
    expect(screen.getByRole('img', { name: 'Netflix' }).tagName).toBe('IMG')
  })

  it('falls back to the initials when the logo fails to load', () => {
    const { container } = render(
      <ServiceLogo name="Amazon Prime Video" logo="/quebrado.png" labelled />,
    )
    fireEvent.error(container.querySelector('img')!)
    const initials = screen.getByRole('img', { name: 'Amazon Prime Video' })
    expect(initials.tagName).toBe('SPAN')
    expect(initials.dataset.initials).toBe('AP')
  })

  it('hides the initials beside a written name', () => {
    const { container } = render(<ServiceLogo name="Max" logo={null} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('')
    expect(
      container.querySelector<HTMLElement>('[data-logo]')?.dataset.initials,
    ).toBe('M')
  })

  it('takes the first letter of the first two words', () => {
    expect(initialsOf('Disney+')).toBe('D')
    expect(initialsOf('Claro TV+')).toBe('CT')
    expect(initialsOf('MUBI')).toBe('M')
    expect(initialsOf('Telecine Amazon Channel')).toBe('TA')
  })
})
