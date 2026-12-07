// @vitest-environment happy-dom
// The 404 and the failed page: their way back.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { LoadFailed, NotFound } from './lost'
import { OutsideShell } from './outside-shell'

afterEach(cleanup)

describe('NotFound', () => {
  it('leads a Dono home and to her Sessões', () => {
    render(<NotFound />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Essa fita não está na prateleira',
    )
    expect(
      screen
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Ir para o início', '/'],
      ['Ver Sessões', '/sessoes'],
    ])
  })

  it('for a Sessão that does not exist, says so and leads to every Sessão', () => {
    render(<NotFound what="session" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Essa Sessão não está na prateleira',
    )
    expect(
      screen.getByRole('link', { name: 'Ver todas as Sessões' }),
    ).toHaveProperty('pathname', '/sessoes')
  })

  it('for a Casa she is not in, says no more than for one that does not exist', () => {
    render(<NotFound what="household" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Essa Casa não está na prateleira',
    )
    expect(screen.getByRole('link', { name: 'Ver as Casas' })).toHaveProperty(
      'pathname',
      '/casas',
    )
  })

  it('alone, leads in through Entrar, names no Sessão and ends with the credits', () => {
    render(
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>,
    )
    expect(
      screen
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Pular para o conteúdo', '#conteudo'],
      ['filmes', '/'],
      ['Entrar', '/entrar'],
      // The guest who came for a Sessão (#1037).
      ['Tenho um código de Sessão', '/participar'],
      ['Créditos das fontes', '/creditos'],
    ])
    // Only the guest's way in names one; the page lost none (#1037).
    expect(
      screen
        .getByRole('main')
        .textContent?.replace('Tenho um código de Sessão', ''),
    ).not.toContain('Sessão')
  })
})

describe('LoadFailed', () => {
  it('tries the page again', () => {
    const retry = vi.fn<() => void>()
    render(<LoadFailed onRetry={retry} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(retry).toHaveBeenCalledOnce()
  })
})
