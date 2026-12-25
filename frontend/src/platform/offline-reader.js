// Runs in the worker's cached fallback, without the app or its bundles.
const key = 'finder.pages.v1'
const main = document.querySelector('main')
const [update, back] = main.querySelectorAll('button')
const reload = () => location.reload()
update.onclick = reload
/** When she last began to leave. A connection that returns before the next
 * page is here must not reload this one: that would cancel her way out. */
let left = 0
/** A way out that takes longer than this led nowhere. */
const LEAVING = 10000
const leave = () => {
  left = Date.now()
}
addEventListener('beforeunload', leave)
back.onclick = () => {
  // The browser goes back a moment later, and not all say `beforeunload`.
  leave()
  history.back()
}

/** The page opens when the connection returns (#3169). The browser does not
 * always know that it is gone, so the site is asked too. */
const waiting = new AbortController()
/** The site may answer while this page still does not open: then it tries
 * once a minute, not at every answer. */
const TRIED = 'finder.reopened'
function reopen() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(TRIED)) < 60000) return
    sessionStorage.setItem(TRIED, String(Date.now()))
  } catch {
    // Without storage it cannot tell, and tries each time.
  }
  reload()
}
let returned = reopen
function watchConnection() {
  const { signal } = waiting
  const ask = () => {
    if (!navigator.onLine) return
    fetch('/manifest.webmanifest', { method: 'HEAD', cache: 'no-store' })
      .then(({ ok }) => {
        if (ok && !signal.aborted && Date.now() - left > LEAVING) returned()
      })
      .catch(() => {})
  }
  const pulse = setInterval(ask, 5000)
  signal.addEventListener('abort', () => clearInterval(pulse))
  addEventListener(
    'online',
    () => {
      try {
        sessionStorage.removeItem(TRIED)
      } catch {
        // Nothing was kept there either.
      }
      ask()
    },
    { signal },
  )
}

function authorized() {
  const path = location.pathname + location.search
  const grant = JSON.parse(sessionStorage.getItem(key) ?? 'null')
  sessionStorage.removeItem(key)
  const shelf = JSON.parse(openStorage()?.getItem(key) ?? 'null')
  if (!shelf) return
  const { person } = shelf
  if (
    person &&
    (grant?.person !== person ||
      grant.path !== path ||
      Date.now() - grant.at > 10000)
  )
    return
  const pages = shelf.pages.filter(
    (item) => Date.now() - item.at < 7 * 86400000,
  )
  return { pages, person }
}
/** Lets each link open her saved copy once, as a link of the app does. Only
 * for the `person` this navigation verified; a public shelf needs none. */
function grantOnClick(links, person) {
  if (!person) return
  for (const link of links)
    link.onclick = () => {
      const path = link.pathname + link.search
      sessionStorage.setItem(
        key,
        JSON.stringify({ person, path, at: Date.now() }),
      )
    }
}
function restore() {
  const path = location.pathname + location.search
  const shelf = authorized()
  if (!shelf) return
  const { pages, person } = shelf
  // The tabs, whether or not this address has a copy.
  grantOnClick(document.querySelectorAll('nav a[href]'), person)
  const page = pages.find((item) => item.path === path)
  const source =
    page ??
    (/^\/(?:filme|serie)\//u.test(path) &&
      pages.find((item) => item.links.some(([href]) => href === path)))
  if (!source) return
  const card = source.links.find(([href]) => href === path)
  const title = page?.title ?? card?.[1]
  if (!title) return
  show(title, page, source, person, card)
}
function show(title, page, source, person, card) {
  document.title = title
  main.querySelector('h1').textContent = title.replace(/ · Finder$/u, '')
  main.querySelector('p').textContent =
    (page ? 'Cópia salva' : 'Dados do cartão') +
    ' em ' +
    new Date(source.at).toLocaleString('pt-BR') +
    ' · Somente leitura'
  renderContent(page, person, card)
  monitor(source, person, page)
}
function renderContent(page, person, card) {
  const content = document.createElement('section')
  content.style.whiteSpace = 'pre-line'
  if (page) content.append(page.text)
  else if (card?.[2]) content.append(card[2])
  content.style.overflowWrap = 'anywhere'
  for (const [href, label] of page?.links ?? []) {
    const url = new URL(href, location.origin)
    if (url.origin !== location.origin) continue
    const link = document.createElement('a')
    link.href = url.href
    link.textContent = label
    link.style.cssText =
      'display:block;padding:12px 0;text-decoration:underline'
    grantOnClick([link], person)
    content.append(link)
  }
  main.append(content)
}
function monitor(source, person, page) {
  // Keep the reader's place when connectivity returns. Only an explicit
  // request replaces the saved order with today's results.
  if (page && location.pathname === '/explorar')
    returned = () => {
      waiting.abort()
      update.hidden = false
    }
  window.addEventListener('storage', (event) => {
    if (event.key !== key) return
    const next = JSON.parse(event.newValue ?? 'null')
    if (
      next?.person === person &&
      next.pages.some((item) => item.path === source.path)
    )
      return
    // Do not race an in-flight logout by fetching the private page again.
    waiting.abort()
    document.title = 'Finder'
    main.replaceChildren('Esta cópia não está mais disponível.', back)
  })
}
try {
  restore()
} catch {
  // Storage may be disabled or a previous version unreadable. The page
  // still opens when the connection returns.
}
watchConnection()
