// @vitest-environment happy-dom
// The tab landings each are the page's one `main` (#1060), as the home,
// the Galeria and the results page are, so a screen reader jumps to them.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ExploreLanding, FriendsLanding, YouLanding } from './tab-landings'

afterEach(cleanup)

describe('tab landings', () => {
  it.each([
    ['Explorar', <ExploreLanding key="e" search={null} />],
    ['Amigos', <FriendsLanding key="f" handle="bruno" />],
    [
      'Bruno',
      <YouLanding
        key="y"
        name="Bruno"
        email="bruno@example.org"
        handle="bruno"
        stats="/pessoas/bruno/estatisticas"
        admin={false}
        pushFailing={false}
      />,
    ],
  ])('%s has one main landmark, with its title', (title, landing) => {
    render(landing)
    const main = screen.getAllByRole('main')
    expect(main).toHaveLength(1)
    expect(main[0]?.querySelector('h1')?.textContent).toBe(title)
  })
})
