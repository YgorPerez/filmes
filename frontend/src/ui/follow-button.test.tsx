// @vitest-environment jsdom
// The follow button on another's Perfil, and the lists of who follows it.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FollowButton } from './follow-button'
import { FollowListScreen } from './follow-list'

afterEach(cleanup)

describe('FollowButton', () => {
  it('follows by POST while she does not follow', () => {
    render(<FollowButton handle="beto" name="Beto" following={false} />)
    const button = screen.getByRole('button', { name: 'Seguir' })
    const form = button.closest('form')
    expect(form?.getAttribute('action')).toBe('/u/beto/seguir')
    expect(form?.getAttribute('aria-label')).toBe('Seguir Beto')
    expect(
      form?.querySelector<HTMLInputElement>('input[name="acao"]')?.value,
    ).toBe('seguir')
  })

  it('right after Seguir, says she follows in one line, and stops', () => {
    render(
      <FollowButton handle="beto" name="Beto" following notice="seguindo" />,
    )
    const status = screen.getByRole('status')
    expect(status.textContent).toMatch(/^Você segue Beto\. .*seu Feed/)
    // One confirmation: no second "Você segue Beto." beside it.
    expect(screen.getAllByText(/Você segue Beto\./)).toHaveLength(1)
    const button = screen.getByRole('button', { name: 'Deixar de seguir' })
    expect(
      button
        .closest('form')
        ?.querySelector<HTMLInputElement>('input[name="acao"]')?.value,
    ).toBe('deixar')
  })

  it('right after Deixar de seguir, says so over Seguir (#1044)', () => {
    render(
      <FollowButton
        handle="beto"
        name="Beto"
        following={false}
        notice="deixou"
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      'Você deixou de seguir Beto.',
    )
    expect(screen.getByRole('button', { name: 'Seguir' })).toBeTruthy()
  })

  it('later, the state line alone says she follows', () => {
    render(<FollowButton handle="beto" name="Beto" following />)
    expect(screen.getByText('Você segue Beto.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says when it failed', () => {
    render(
      <FollowButton
        handle="beto"
        name="Beto"
        following={false}
        notice="falha"
      />,
    )
    expect(screen.getByRole('alert').textContent).toMatch(/Não deu/)
  })
})

describe('FollowListScreen', () => {
  const list = (people: number, page = 1, more = false) => ({
    handle: 'beto',
    page,
    total: people,
    more,
    people: Array.from({ length: people }, (_, i) => ({
      handle: `p${i}`,
      name: `Pessoa ${i}`,
      since: '2026-11-20',
    })),
  })

  it('names each follower with a link to her Perfil and the day it began', () => {
    render(
      <FollowListScreen
        side="followers"
        handle="beto"
        name="Beto"
        list={list(2)}
      />,
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Quem segue Beto' }),
    ).toBeTruthy()
    expect(screen.getByText('2 pessoas')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /^Pessoa 1/ }).getAttribute('href'),
    ).toBe('/u/p1')
    expect(
      screen.getByRole('link', { name: 'Perfil de Beto' }).getAttribute('href'),
    ).toBe('/u/beto')
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('is empty, and asks for the next page of a long list by hand (#895)', () => {
    render(
      <FollowListScreen
        side="following"
        handle="beto"
        name="Beto"
        list={list(0)}
      />,
    )
    expect(screen.getByText('Beto não segue ninguém ainda.')).toBeTruthy()
    cleanup()
    const more = vi.fn<() => void>()
    render(
      <FollowListScreen
        side="following"
        handle="beto"
        name="Beto"
        list={{ ...list(1, 1, true), total: 101 }}
        more={{ more, loading: false, failed: false }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Mais pessoas' }))
    expect(more).toHaveBeenCalled()
  })
})
