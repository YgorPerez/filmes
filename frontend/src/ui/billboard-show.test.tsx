// @vitest-environment happy-dom
// The Cartaz of a Sessão of Séries de TV (#804) says série where a film
// Session says filme: the model's `kind` sets the words.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { Billboard } from './billboard'
import { CHOSEN_OUTSIDE, MODEL } from './billboard.fixture'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const SHOW = { ...MODEL, kind: 'show' as const }
const card = (n: number) => within(screen.getAllByRole('article')[n - 1]!)

describe('a show Sessão’s Cartaz', () => {
  it('names each card’s marks after the série', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={SHOW} action="/x" />)
    // Já vi opens a sheet with Todos and each Presente (#1409).
    await user.click(card(2).getByRole('button', { name: /^Já vi( · \d+)?$/u }))
    expect(screen.getByRole('group', { name: 'Já vi a série 2' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Já vi o filme 2' })).toBeNull()
  })

  it('says no série passed the Restrições', () => {
    render(<Billboard billboard={{ ...SHOW, films: [] }} />)
    expect(
      screen.getByText(
        'Nenhuma série passou nas Restrições. Abra outra Sessão com menos limites.',
      ),
    ).toBeTruthy()
  })

  it('calls the chosen one the Série escolhida', () => {
    render(<Billboard billboard={{ ...CHOSEN_OUTSIDE, kind: 'show' }} />)
    expect(screen.getByRole('region', { name: 'Série escolhida' })).toBeTruthy()
  })
})
