// @vitest-environment happy-dom
// Como foi? on step 1 of Pedir filme is a thin line, not Hoje's cards
// (#1655), and leaves with step 1.
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { goTo, OPTIONS } from './new-session.fixture'
import { STALE } from './stale-sessions.fixture'

afterEach(cleanup)

describe('Como foi? on Pedir filme (#1655)', () => {
  it('is one line with Contar on step 1, and gone on the next step', async () => {
    render(
      <NewSession
        options={OPTIONS}
        stale={{ sessions: STALE.slice(0, 1), today: '2026-11-22' }}
      />,
    )
    expect(screen.queryByRole('heading', { name: /^Como foi/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Não vimos nada/ })).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Contar' }).getAttribute('href'),
    ).toMatch(/\/sessoes\/2026-11-21-teo\/contar$/u)
    await goTo(userEvent.setup({ delay: null }), 'tipo')
    expect(screen.queryByRole('link', { name: 'Contar' })).toBeNull()
  })
})
