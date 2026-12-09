// @vitest-environment jsdom
// The lists of who follows a Perfil and whom it follows.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { FollowListScreen } from './follow-list'

afterEach(cleanup)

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
