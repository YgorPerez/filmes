import { plainClick } from './came-from'
import { openStorage } from './billboard-marks'
import type { useRouter } from '@tanstack/react-router'

// Store text and internal destinations only. Never replay markup, form
// fields, hidden controls, server data or scripts from a previous visit.
const key = 'finder.pages.v1'
const week = 7 * 86400000
const eligible =
  /^\/(?:$|(?:explorar|filme|serie|nome|u|listas|sessoes|casas|lancamentos|amigos|voce)(?:\/|$))/u
type Saved = {
  path: string
  at: number
  title: string
  text: string
  links: [string, string][]
}
type Shelf = { person: string | null; pages: Saved[] }

function destinations(main: Element) {
  const links = new Map<string, string>()
  for (const link of main.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (!localPage(link)) continue
    const label =
      link.innerText.trim() ||
      link.getAttribute('aria-label') ||
      link.querySelector('img')?.alt
    if (label) links.set(link.pathname + link.search, label)
  }
  return [...links].slice(0, 150)
}

function capture(path: string): Saved | null {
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
function update(pages: Saved[], router: Router) {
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

export function listen(router: Router, person: string | null) {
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
