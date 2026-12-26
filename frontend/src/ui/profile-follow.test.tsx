// @vitest-environment happy-dom
// Each tab of the browser stays in the profile it has open (#3678), and what
// the last one left on the device is not for the next.
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { leaving, useProfileFollow } from './profile-follow'

const OPEN = 'finder.profile'
const PAGES = 'finder.pages.v1'
const reload = vi.fn<() => void>()

function PageOf({ person }: { person: string }) {
  useProfileFollow(person)
  return null
}

const hidden = () => document.documentElement.style.display === 'none'
const hears = (event: string, on: EventTarget = window) =>
  on.dispatchEvent(new Event(event))
/** Another tab wrote `key`. */
const written = (key: string) =>
  window.dispatchEvent(new StorageEvent('storage', { key }))
/** What her pages keep on the device. */
function keep() {
  localStorage.setItem(PAGES, 'hers')
  localStorage.setItem('finder:links', '[]')
  sessionStorage.setItem('filmes-came-from', 'hers')
  sessionStorage.setItem('finder-intro', '1')
}
const kept = () => [
  localStorage.getItem(PAGES),
  localStorage.getItem('finder:links'),
  sessionStorage.getItem('filmes-came-from'),
  sessionStorage.getItem('finder-intro'),
]
const NOTHING = [null, null, null, '1']
const ALL = ['hers', '[]', 'hers', '1']

beforeEach(() => {
  vi.spyOn(window.location, 'reload').mockImplementation(reload)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  reload.mockReset()
  localStorage.clear()
  sessionStorage.clear()
  document.documentElement.style.display = ''
})

it.each([
  ['another tab changes', () => written(OPEN)],
  ['Back brings the page as it was', () => hears('pageshow')],
  ['she comes back to the tab', () => hears('visibilitychange', document)],
])('hides her page and loads it again when %s', (_, happens) => {
  render(<PageOf person="vera" />)
  keep()
  happens()
  expect(reload).not.toHaveBeenCalled()
  expect(kept()).toEqual(ALL)

  localStorage.setItem(OPEN, 'iara')
  happens()
  expect(hidden()).toBe(true)
  expect(reload).toHaveBeenCalledOnce()
  expect(kept()).toEqual(NOTHING)
})

it('closes the other tabs with the profile, and opens the picker with the next one', () => {
  const page = render(<PageOf person="vera" />)
  localStorage.setItem(OPEN, '')
  written(OPEN)
  expect(reload).toHaveBeenCalledOnce()
  page.unmount()

  render(<PageOf person="" />)
  localStorage.setItem(OPEN, 'vera')
  written(OPEN)
  expect(reload).toHaveBeenCalledTimes(2)
})

it('stays after Sair, which /entrar follows, and keeps what she came to sign in for', () => {
  const page = render(<PageOf person="vera" />)
  localStorage.removeItem(OPEN)
  written(OPEN)
  expect(reload).not.toHaveBeenCalled()
  page.unmount()
  keep()
  render(<PageOf person="bruno" />)
  expect(kept()).toEqual(ALL)
})

it('a page of another profile finds nothing of the last one', () => {
  localStorage.setItem(OPEN, 'vera')
  keep()
  render(<PageOf person="iara" />)
  expect(kept()).toEqual(NOTHING)
  expect(localStorage.getItem(OPEN)).toBe('iara')
})

it('a change leaves nothing behind, and one refused leaves the page as it is', async () => {
  render(<PageOf person="vera" />)
  keep()
  const refused = leaving(async () => ({ error: 'pin' as const }))
  await refused({ person: 'iara' }, '0000')
  hears('pagehide')
  expect(hidden()).toBe(false)
  expect(kept()).toEqual(ALL)

  await leaving(async () => ({ href: '/' }))({ person: 'iara' })
  expect(kept()).toEqual(NOTHING)
  expect(localStorage.getItem(OPEN)).toBe('iara')
  expect(hidden()).toBe(false)
  // Back finds it hidden, and loads it again.
  hears('pagehide')
  expect(hidden()).toBe(true)
  hears('pageshow')
  expect(reload).toHaveBeenCalledOnce()
})

it('goes on to the page of the profile she opened while the other tabs clean up', async () => {
  render(<PageOf person="vera" />)
  await leaving(async () => ({ href: '/' }))({ person: 'iara' })
  written(PAGES)
  written('finder:links')
  expect(reload).not.toHaveBeenCalled()
  expect(hidden()).toBe(false)
})

it('on a Casa’s browser the page that opens the profile is the one that tells the others (#3679)', async () => {
  render(<PageOf person="vera" />)
  const change = leaving(async () => ({ href: '/perfis?pessoa=iara' }), {
    later: true,
  })
  await change({ person: 'iara' })
  expect(localStorage.getItem(OPEN)).toBe('vera')
  hears('pagehide')
  expect(hidden()).toBe(true)
})
