// @vitest-environment happy-dom
// Each tab of the browser stays in the profile it has open (#3678), and what
// the last one left on the device is not for the next.
import { cleanup, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { startOutbox } from '@filmes/finder/playback-start-report'
import { leaving, useProfileFollow, useProfileOpened } from './profile-follow'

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
  vi.unstubAllGlobals()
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

const posts = vi.fn<typeof fetch>()
/** A play the server did not get, by the player of whoever is in this page. */
function play(id: string, scope: 'site' | 'shared' = 'site') {
  const day = new Date().toISOString().slice(0, 10)
  const outbox = startOutbox(scope, async () => false, localStorage)
  const keep = () =>
    outbox.keep({
      id,
      sample: 'real',
      mode: 'computer',
      events: [],
      timeline: { day, entries: [{ type: 'ended', at: 3, order: 1 }] },
    })
  keep()
  return keep
}
/** Of whoever is in the page: her first letter. */
const codeOf = (person: string) => person.slice(0, 1).repeat(32)
const plays = () =>
  Object.keys(localStorage).filter((key) => key.includes('pending-start'))

it.each([
  ['answers', async () => new Response(null, { status: 204 })],
  ['is not reached', () => Promise.reject(new TypeError('offline'))],
])(
  'a change sends her starts once before it, by her profile, and keeps none when the server %s',
  async (_, answer) => {
    vi.stubGlobal('fetch', posts.mockReset().mockImplementation(answer))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    render(<PageOf person="vera" />)
    const again = play('a'.repeat(32))
    const opened = vi.fn<() => Promise<{ href: string }>>(async () => {
      expect(posts).toHaveBeenCalledOnce()
      return { href: '/' }
    })
    await leaving(opened)({ person: 'iara' })
    expect(plays()).toEqual([])
    expect(posts).toHaveBeenCalledOnce()
    const [url, init] = posts.mock.calls[0]!
    expect(url).toBe('/api/tv/desfecho')
    // By hers, which is still open: the server would refuse iara's.
    expect(new Headers(init?.headers).get('x-finder-profile')).toBe('vera')
    expect(opened).toHaveBeenCalledOnce()
    // What the page on its way out still says stays nowhere.
    again()
    expect(plays()).toEqual([])
  },
)

it('the starts of a login that ended by itself are not of the next profile, whose own stay', () => {
  vi.stubGlobal('fetch', posts.mockReset())
  render(<PageOf person="vera" />).unmount()
  play('a'.repeat(32))
  function Player() {
    useState(() => play('b'.repeat(32)))
    return null
  }
  function Film() {
    useProfileFollow('iara')
    return <Player />
  }
  render(<Film />)
  expect(plays()).toEqual([expect.stringContaining('b'.repeat(32))])
  expect(posts).not.toHaveBeenCalled()
})

it('a tab of the last profile that comes back leaves the next one’s starts', () => {
  render(<PageOf person="vera" />)
  localStorage.setItem(OPEN, 'iara')
  play('b'.repeat(32))
  hears('pageshow')
  expect(reload).toHaveBeenCalledOnce()
  expect(plays()).toHaveLength(1)
})

it('the picker of a browser opened again keeps her starts, and so does picking herself', async () => {
  vi.stubGlobal('fetch', posts.mockReset())
  render(<PageOf person="vera" />).unmount()
  play('a'.repeat(32))
  render(<PageOf person="" />).unmount()
  await leaving(async () => ({ href: '/' }))({ person: 'vera' })
  render(<PageOf person="vera" />)
  expect(plays()).toHaveLength(1)
  expect(posts).not.toHaveBeenCalled()
})

it('a PIN that does not open the next profile loses none of her starts', async () => {
  vi.stubGlobal('fetch', posts.mockReset().mockRejectedValue(new TypeError()))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  render(<PageOf person="vera" />)
  play('a'.repeat(32))
  await leaving(async () => ({ error: 'pin' as const }))({ person: 'iara' })
  expect(plays()).toHaveLength(1)
})

it.each(['site', 'shared'] as const)(
  'on a Casa’s browser the page that opens another profile sends the last one’s %s starts by the Casa',
  (scope) => {
    vi.stubGlobal(
      'fetch',
      posts.mockReset().mockResolvedValue(new Response(null, { status: 204 })),
    )
    function CasaPage({ person }: { person: string | undefined }) {
      useProfileOpened(person, true)
      useState(() => person && play(codeOf(person), scope))
      return null
    }
    render(<CasaPage person="ana" />).unmount()
    // "Quem vai assistir?" opens nobody.
    render(<CasaPage person={undefined} />).unmount()
    expect(posts).not.toHaveBeenCalled()
    render(<CasaPage person="bia" />)
    expect(posts).toHaveBeenCalledOnce()
    const [url, init] = posts.mock.calls[0]!
    expect(url).toBe('/api/casa/desfecho')
    expect(new Headers(init?.headers).get('x-finder-profile')).toBeNull()
    expect(init?.body).toContain(codeOf('ana'))
    // Her own, of a player that opened with the page.
    expect(plays()).toEqual([expect.stringContaining(codeOf('bia'))])
  },
)

it('a page that changes profile without loading again opens its player with the next one', () => {
  vi.stubGlobal(
    'fetch',
    posts.mockReset().mockResolvedValue(new Response(null, { status: 204 })),
  )
  function Player({ person }: { person: string }) {
    useState(() => play(codeOf(person), 'shared'))
    return null
  }
  function CasaPage({ person }: { person: string }) {
    useProfileOpened(person, true)
    return <Player key={person} person={person} />
  }
  const page = render(<CasaPage person="ana" />)
  page.rerender(<CasaPage person="bia" />)
  expect(plays()).toEqual([expect.stringContaining(codeOf('bia'))])
})

it('sends her starts as "Esqueci o PIN" leaves for Google, which opens another', () => {
  vi.stubGlobal('fetch', posts.mockReset().mockRejectedValue(new TypeError()))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const { container } = render(<PageOf person="bia" />)
  play('a'.repeat(32))
  const form = document.createElement('form')
  form.innerHTML = '<button formaction="/auth/pin"></button>'
  container.append(form)
  form.dispatchEvent(
    new SubmitEvent('submit', {
      bubbles: true,
      submitter: form.querySelector('button'),
    }),
  )
  expect(posts).toHaveBeenCalledOnce()
  render(<PageOf person="ana" />)
  expect(plays()).toEqual([])
})
