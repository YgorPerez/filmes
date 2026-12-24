// Runs in the worker's cached fallback, without the app or its bundles.
const key = 'finder.pages.v1'
const main = document.querySelector('main')
const retry = main.querySelector('button')
retry.type = 'button'
retry.onclick = () => location.reload()
const back = main.querySelector('button[type=button]:last-child')
back.onclick = () => history.back()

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
  if (page && location.pathname === '/explorar') {
    const offer = () => {
      retry.textContent = 'Ver ordem atualizada'
    }
    window.addEventListener('online', offer)
    if (navigator.onLine) offer()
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
    document.title = 'Finder'
    main.replaceChildren('Esta cópia não está mais disponível.', retry, back)
  })
}
try {
  restore()
} catch {
  // Storage may be disabled or a previous version unreadable. The
  // recovery buttons work independently of the saved copy.
}
