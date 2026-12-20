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

function read(storage: Storage, person: string | null): Shelf {
  const shelf = JSON.parse(storage.getItem(key) ?? 'null') as Shelf | null
  if (shelf?.person !== person) {
    storage.removeItem(key)
    return { person, pages: [] }
  }
  return {
    person,
    pages: shelf.pages.filter((page) => Date.now() - page.at < week),
  }
}

function destinations(main: Element) {
  const links = new Map<string, string>()
  for (const link of main.querySelectorAll('a[href]')) {
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.origin !== location.origin ||
      !eligible.test(link.pathname)
    )
      continue
    const label =
      link.innerText.trim() ||
      link.getAttribute('aria-label') ||
      link.querySelector('img')?.alt
    if (label) links.set(link.pathname + link.search, label)
  }
  return [...links].slice(0, 150)
}

function capture(path: string, at: number): Saved | null {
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
    at,
    title: document.title,
    text: text.slice(0, 24000),
    links: destinations(main),
  }
}

type Router = ReturnType<typeof useRouter>
function save(storage: Storage, shelf: Shelf, router: Router) {
  if (!navigator.onLine) return
  const path = location.pathname + location.search
  if (router.state.matches.some((match) => match.status === 'notFound')) {
    // A denied page also invalidates its filtered and paged variants.
    shelf.pages = shelf.pages.filter(
      (item) => item.path.split('?')[0] !== location.pathname,
    )
    try {
      storage.setItem(key, JSON.stringify(shelf))
    } catch {
      storage.removeItem(key)
    }
    return
  }
  if (router.state.matches.some((match) => match.status !== 'success')) return
  const page = capture(path, Date.now())
  if (!page) return
  shelf.pages = [
    page,
    ...shelf.pages.filter((item) => item.path !== path),
  ].slice(0, 50)
  persist(storage, shelf)
}
function persist(storage: Storage, shelf: Shelf) {
  while (shelf.pages.length) {
    try {
      storage.setItem(key, JSON.stringify(shelf))
      break
    } catch {
      shelf.pages.pop()
    }
  }
}
function openOffline(event: MouseEvent, person: string | null) {
  if (navigator.onLine || modified(event)) return
  const link = event.target instanceof Element && event.target.closest('a')
  if (!link || !localPage(link)) return
  event.preventDefault()
  event.stopPropagation()
  // A single offline navigation from a verified tab. A cold start
  // cannot unlock a private shelf by reading its account identifier.
  sessionStorage.setItem(
    key,
    JSON.stringify({
      person,
      path: link.pathname + link.search,
      at: Date.now(),
    }),
  )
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
function modified(event: MouseEvent) {
  return (
    event.button ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
}

export function listen(router: Router, person: string | null) {
  const storage = openStorage()
  if (!storage) return
  let shelf: Shelf
  try {
    sessionStorage.removeItem(key)
    shelf = read(storage, person)
  } catch {
    return
  }
  let active = true
  let frame = 0
  function ready() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (active && storage) save(storage, shelf, router)
    })
  }
  function purge() {
    active = false
    storage?.removeItem(key)
    sessionStorage.removeItem(key)
  }
  function changed(event: StorageEvent) {
    if (event.key !== key) return
    if (!event.newValue) {
      active = false
      return
    }
    const next = JSON.parse(event.newValue) as Shelf
    if (next.person !== person) active = false
    else shelf = next
  }
  function submit(event: SubmitEvent) {
    if (
      event.target instanceof HTMLFormElement &&
      new URL(event.target.action).pathname === '/auth/logout'
    )
      purge()
  }
  function click(event: MouseEvent) {
    if (active) openOffline(event, person)
  }
  save(storage, shelf, router)
  const unsubscribe = router.subscribe('onResolved', ready)
  window.addEventListener('storage', changed)
  document.addEventListener('click', click, true)
  document.addEventListener('submit', submit, true)
  return () => {
    unsubscribe()
    cancelAnimationFrame(frame)
    window.removeEventListener('storage', changed)
    document.removeEventListener('click', click, true)
    document.removeEventListener('submit', submit, true)
  }
}
