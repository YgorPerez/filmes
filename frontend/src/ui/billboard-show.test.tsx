// @vitest-environment happy-dom
// The Cartaz of a Sessão of Séries de TV (#804) says série where a film
// Session says filme: the model's `kind` sets the words.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Billboard } from './billboard'
import { CHOSEN_OUTSIDE, CLOSED, MODEL } from './billboard.fixture'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const SHOW = { ...MODEL, kind: 'show' as const }
const card = (n: number) => within(screen.getAllByRole('article')[n - 1]!)
const expand = vi.fn<() => void>()

describe('a show Sessão’s Cartaz', () => {
  it('names each card’s marks after the série', () => {
    render(<Billboard billboard={SHOW} action="/x" />)
    expect(card(2).getByRole('group', { name: 'Já vi a série 2' })).toBeTruthy()
    expect(card(2).queryByRole('group', { name: 'Já vi o filme 2' })).toBeNull()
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

  it('inline, lists the séries and names the Série escolhida', () => {
    render(
      <Billboard
        billboard={{ ...CLOSED, kind: 'show' }}
        layout="inline"
        onExpand={expand}
      />,
    )
    expect(
      screen.getByRole('list', { name: 'As séries do Cartaz' }),
    ).toBeTruthy()
    expect(screen.getByText(/^Sessão fechada/u).textContent).toBe(
      'Sessão fechada · Série escolhida: As Horas Lentas',
    )
  })

  it('inline, with nothing passed, says no série passed', () => {
    render(
      <Billboard
        billboard={{ ...SHOW, films: [] }}
        layout="inline"
        onExpand={expand}
      />,
    )
    expect(
      screen.getByText(
        'Nenhuma série passou nos limites deste pedido (até 2h05 · leve). Peça no chat com mais tempo ou menos limites.',
      ),
    ).toBeTruthy()
  })
})
