import { plainClick } from './plain-click'
import { openStorage } from './open-storage'
import { watchSpeed } from './page-speed'
import type { useRouter } from '@tanstack/react-router'

// Store text and internal destinations only. Never replay markup, form
// fields, hidden controls, server data or scripts from a previous visit.
const key = 'finder.pages.v1'
const week = 7 * 86400000
const eligible =
  /^\/(?:$|(?:explorar|filme|serie|nome|u|listas|sessoes|casas|lancamentos|amigos|voce|para-ver)(?:\/|$))/u
type SavedPage = {
  path: string
  at: number
  title: string
  text: string
  links: [string, string, string?][]
}
type Shelf = { person: string | null; pages: SavedPage[] }

function destinations(main: Element) {
  const links = new Map<string, [string, string, string?]>()
  for (const link of main.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (!localPage(link)) continue
    const label = cardLabel(link)
    const href = link.pathname + link.search
    const facts = [...link.querySelectorAll<HTMLElement>('[data-card-fact]')]
      .map((node) => node.innerText.trim())
      .filter(Boolean)
      .join(' · ')
    if (label && (facts || !links.has(href)))
      links.set(href, facts ? [href, label, facts] : [href, label])
  }
  return [...links.values()].slice(0, 150)
}

function capture(path: string): SavedPage | null {
  const main =
    document.querySelector('main') ?? document.querySelector('#conteudo')
  if (!main || !eligible.test(location.pathname)) return null
  const copy = main.cloneNode(true) as HTMLElement
  copy
    .querySelectorAll(
      'script,style,form,a,button,svg,[hidden],[aria-hidden=true],.sr-only',
    )
    .forEach((node) => node.remove())
  const text = [...copy.querySelectorAll('h2,h3,p,dt,dd,li')]
    .map((node) => node.textContent.trim())
    .filter(Boolean)
    .join('\n')
  return {
    path,
    at: Date.now(),
    title: document.title,
    text: text.slice(0, 24000),
    links: destinations(main),
  }
}

type Router = ReturnType<typeof useRouter>
function update(pages: SavedPage[], router: Router) {
  const { matches } = router.state
  if (matches.some((match) => match.status === 'notFound'))
    return pages.filter((item) => item.path.split('?')[0] !== location.pathname)
  if (matches.some((match) => match.status !== 'success')) return pages
  const path = location.pathname + location.search
  const page = capture(path)
  if (!page) return pages
  const others = pages.filter(
    (item) => item.path !== path && Date.now() - item.at < week,
  )
  return [page, ...others].slice(0, 50)
}
function persist(storage: Storage, shelf: Shelf) {
  while (shelf.pages.length) {
    try {
      return storage.setItem(key, JSON.stringify(shelf))
    } catch {
      shelf.pages.pop()
    }
  }
  storage.removeItem(key)
}
function openOffline(event: MouseEvent, person: string | null) {
  if (navigator.onLine || !plainClick(event)) return
  const link = event.target instanceof Element && event.target.closest('a')
  if (!link || !localPage(link)) return
  event.preventDefault()
  event.stopPropagation()
  // A single offline navigation from a verified tab. A cold start
  // cannot unlock a private shelf by reading its account identifier.
  const path = link.pathname + link.search
  sessionStorage.setItem(key, JSON.stringify({ person, path, at: Date.now() }))
  location.assign(link.href)
}
function localPage(link: HTMLAnchorElement) {
  return (
    link.origin === location.origin &&
    !link.target &&
    !link.download &&
    eligible.test(link.pathname)
  )
}

function listen(router: Router, person: string | null) {
  const storage = openStorage()
  if (!storage) return
  const controller = new AbortController()
  const { signal } = controller
  const stop = () => controller.abort()
  sessionStorage.removeItem(key)
  const read = () => JSON.parse(storage.getItem(key) ?? 'null') as Shelf | null
  if (read()?.person !== person) storage.removeItem(key)
  const save = () => {
    if (signal.aborted || !navigator.onLine) return
    const saved = read()
    if (saved && saved.person !== person) return stop()
    persist(storage, { person, pages: update(saved?.pages ?? [], router) })
  }
  save()
  const unsubscribe = router.subscribe('onRendered', save)
  signal.addEventListener('abort', unsubscribe)
  window.addEventListener(
    'storage',
    (event) => {
      if (event.key === key && !event.newValue) stop()
    },
    { signal },
  )
  document.addEventListener('click', (event) => openOffline(event, person), {
    signal,
    capture: true,
  })
  document.addEventListener(
    'submit',
    (event) => {
      if (
        event.target instanceof HTMLFormElement &&
        new URL(event.target.action).pathname === '/auth/logout'
      ) {
        stop()
        storage.removeItem(key)
      }
    },
    { signal, capture: true },
  )
  return stop
}

function cardLabel(link: HTMLAnchorElement) {
  return (
    link.dataset.cardTitle ||
    link.innerText.trim() ||
    link.getAttribute('aria-label') ||
    link.querySelector('img')?.alt
  )
}

/** Takes a waiting version between two pages. Its code loads only once
 * there is another version than the active one. */
function nextVersion(router: Router) {
  const stop = new AbortController()
  const { signal } = stop
  void navigator.serviceWorker?.ready.then((reg) => {
    const load = () => {
      void import('./next-version')
        .then(({ takeNextVersion }) => takeNextVersion(router, reg, signal))
        .catch(() => {})
    }
    if (reg.installing || reg.waiting) load()
    else reg.addEventListener('updatefound', load, { once: true, signal })
  })
  return () => stop.abort()
}

/** What a page behind the service worker keeps up: how fast it was, the
 * pages saved for the offline reader, and the next version. */
export function keepUp(router: Router, person: string | null) {
  // Entering or leaving a profile loads the page anew, so this holds.
  const borrowed = router.state.matches[0]?.context.owner?.borrowed
  watchSpeed(router)
  // A profile someone else opened leaves no page on this device (#3677), and
  // finds none of hers.
  if (borrowed) openStorage()?.removeItem(key)
  const stops = [
    borrowed ? undefined : listen(router, person),
    nextVersion(router),
  ]
  return () => stops.forEach((stop) => stop?.())
}
