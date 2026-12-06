// @vitest-environment jsdom
// "Excluir minha conta" (#606): the page lists what goes and the date the
// backups keep her until, and posts her handle.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { AccountDeletionScreen } from './account-deletion'
import { ACCOUNT_DELETION } from './account-deletion.copy'

afterEach(cleanup)

const DELETION = {
  handle: 'iara',
  people: ['Caio'],
  backupsUntil: '2026-12-20',
}

describe('AccountDeletionScreen', () => {
  it('says the date, the Pessoas that go, and posts the handle', () => {
    render(
      <AccountDeletionScreen deletion={DELETION} action="/conta/excluir" />,
    )
    expect(screen.getByText(/até 20 de dezembro de 2026, quando/u)).toBeTruthy()
    expect(screen.getByText('As Pessoas que só você cuida: Caio.')).toBeTruthy()
    const input = screen.getByRole('textbox', {
      name: 'Para confirmar, digite iara',
    })
    expect(input.getAttribute('name')).toBe('confirmar')
    expect(input.closest('form')?.getAttribute('action')).toBe('/conta/excluir')
  })

  it('marks the field when the handle was wrong', () => {
    render(
      <AccountDeletionScreen
        deletion={DELETION}
        action="/conta/excluir"
        error="handle"
      />,
    )
    expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe(
      'true',
    )
    expect(screen.getByText(ACCOUNT_DELETION.errors.handle)).toBeTruthy()
  })

  it('says when this server cannot delete', () => {
    render(<AccountDeletionScreen deletion={null} action="/conta/excluir" />)
    expect(screen.getByRole('alert').textContent).toContain(
      ACCOUNT_DELETION.unavailable,
    )
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
