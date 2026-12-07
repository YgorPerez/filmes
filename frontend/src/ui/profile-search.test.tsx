// @vitest-environment happy-dom
// Finding Perfis on `/feed` (#929): the search's results, its refusals,
// and the suggestions only on the empty Feed.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PROFILE_SEARCH } from './follow.copy'
import { ProfileSearch } from './profile-search'

afterEach(cleanup)

const ANA = { handle: 'ana', name: 'Ana', following: true }
const TEO = { handle: 'teo', name: 'Teo', following: false }

it('lists the Perfis found, each a link, marking the one she follows', () => {
  render(
    <ProfileSearch query="a" results={[]} suggestions={[]} suggest={false} />,
  )
  // One letter is too short to search.
  expect(screen.getByText(PROFILE_SEARCH.short)).toBeTruthy()
  cleanup()

  render(
    <ProfileSearch
      query="an"
      results={[ANA, TEO] as never}
      suggestions={[]}
      suggest={false}
    />,
  )
  const list = screen.getByRole('list', { name: PROFILE_SEARCH.results })
  const links = within(list).getAllByRole('link')
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['/u/ana', '/u/teo'])
  expect(within(list).getAllByText(PROFILE_SEARCH.following)).toHaveLength(1)
  expect((screen.getByRole('searchbox') as HTMLInputElement).defaultValue).toBe(
    'an',
  )
})

it('says no one has the name searched', () => {
  render(
    <ProfileSearch query="zé" results={[]} suggestions={[]} suggest={false} />,
  )
  expect(screen.getByText(PROFILE_SEARCH.none('zé'))).toBeTruthy()
})

it('suggests the Pessoas of her Sessões and Casas only on the empty Feed', () => {
  const suggestions = [
    { handle: 'ana', name: 'Ana', sessions: 2, household: true },
    { handle: 'teo', name: 'Teo', sessions: 0, household: true },
    { handle: 'rui', name: 'Rui', sessions: 1, household: false },
  ] as never
  const { container } = render(
    <ProfileSearch query="" results={[]} suggestions={suggestions} suggest />,
  )
  expect(container.querySelector('details')!.open).toBe(true)
  const list = screen.getByRole('list', {
    name: PROFILE_SEARCH.suggestions.title,
  })
  expect(list.textContent).toContain(
    `${PROFILE_SEARCH.suggestions.sessions(2)} · ${PROFILE_SEARCH.suggestions.household}`,
  )
  expect(list.textContent).toContain(PROFILE_SEARCH.suggestions.sessions(1))
  cleanup()

  const folded = render(
    <ProfileSearch
      query=""
      results={[]}
      suggestions={suggestions}
      suggest={false}
    />,
  )
  expect(folded.container.querySelector('details')!.open).toBe(false)
  expect(
    screen.queryByRole('list', { name: PROFILE_SEARCH.suggestions.title }),
  ).toBeNull()
})
