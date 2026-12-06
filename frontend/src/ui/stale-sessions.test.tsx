// @vitest-environment happy-dom
// Como foi? (#546): a card per open Sessão from before today, with
// "Contar como foi" and "Não vimos nada".
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { StaleSessions } from './stale-sessions'
import { STALE } from './stale-sessions.fixture'

afterEach(cleanup)

it('asks how each stale Sessão went, by its film or its day', () => {
  render(<StaleSessions sessions={STALE} today="2026-11-22" back="/" />)

  const [film, day] = screen.getAllByRole('article')
  expect(within(film!).getByRole('heading').textContent).toBe(
    'Como foi O Farol de Areia?',
  )
  expect(within(day!).getByRole('heading').textContent).toBe(
    'Como foi a Sessão de Quarta?',
  )
  expect(
    within(film!).getByRole('link', { name: 'Contar como foi' }),
  ).toHaveProperty(
    'href',
    expect.stringMatching(/\/sessoes\/2026-11-21-teo\/contar$/),
  )
})

it('"Não vimos nada" deletes the Sessão keeping taste, and comes back', () => {
  render(<StaleSessions sessions={STALE} today="2026-11-22" back="/" />)

  const button = screen.getAllByRole('button', { name: 'Não vimos nada' })[0]!
  const form = button.closest('form')!
  expect(form.getAttribute('action')).toBe('/sessoes/2026-11-21-teo/excluir')
  expect(Object.fromEntries(new FormData(form))).toEqual({
    modo: 'keep_taste',
    voltar: '/',
  })
})

it('shows nothing without a stale Sessão', () => {
  const { container } = render(
    <StaleSessions sessions={[]} today="2026-11-22" back="/" />,
  )
  expect(container.innerHTML).toBe('')
})
