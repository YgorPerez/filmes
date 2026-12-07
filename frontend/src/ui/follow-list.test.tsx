// @vitest-environment jsdom
// Whom a Perfil follows and who follows it (#599): her own empty list
// talks to her and leads to the people search (#1039); another's stays in
// the third person.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { FollowListScreen } from './follow-list'

afterEach(cleanup)

const EMPTY = { people: [], total: 0, more: false }

it('her own empty Seguindo says so to her, with the people search', () => {
  render(
    <FollowListScreen
      side="following"
      handle="nova"
      name="Nova"
      list={EMPTY}
      own
    />,
  )
  expect(
    screen.getByRole('heading', { level: 1, name: 'Quem você segue' }),
  ).toBeTruthy()
  expect(screen.getByText('Você ainda não segue ninguém.')).toBeTruthy()
  const search = screen.getByRole('search')
  expect(search.getAttribute('action')).toBe('/feed')
})

it('another Perfil’s empty list names her, with no search', () => {
  render(
    <FollowListScreen
      side="following"
      handle="nova"
      name="Nova"
      list={EMPTY}
    />,
  )
  expect(screen.getByText('Nova não segue ninguém ainda.')).toBeTruthy()
  expect(screen.queryByRole('search')).toBeNull()
  expect(
    screen.getByRole('link', { name: 'Perfil de Nova' }).getAttribute('href'),
  ).toBe('/u/nova')
})
