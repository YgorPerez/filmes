import type { Page } from 'playwright'
import type { ExpectedShowtime } from './cinemark-map.ts'
import { site } from './cinemark-public.ts'

export function programming(title: string) {
  const slug = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug || slug.length > 180) throw new Error('invalid showtime')
  return new URL('/filme/' + slug, site)
}

export function mapAddress(target: URL, url: URL) {
  return (
    /^\/filme\/[a-z0-9-]+$/.test(target.pathname) &&
    url.origin === site &&
    !url.username &&
    !url.password &&
    !url.hash &&
    url.pathname === target.pathname + '/assentos' &&
    /^\?sessionId=[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(url.search)
  )
}

export function calendar(expected: ExpectedShowtime) {
  const days =
    (Date.parse(expected.day) - Date.parse(expected.today)) / 86400000
  if (!Number.isInteger(days) || days < 0 || days >= 90)
    throw new Error('identity')
  const date = new Date(expected.day + 'T12:00:00Z')
  const month = 'Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez'.split(' ')[
    date.getUTCMonth()
  ]
  const weekdays = [
    'Domingo',
    'Segunda',
    'Terça',
    'Quarta',
    'Quinta',
    'Sexta',
    'Sábado',
  ]
  const day = expected.day.slice(8)
  const weekday = weekdays[date.getUTCDay()]!
  const heading = days === 0 ? 'Hoje' : weekday
  return {
    days,
    weekday,
    day,
    month,
    tab: day + '/' + month,
    label: heading + ', ' + day + ' ' + month,
  }
}

function programmingTools() {
  const fold = (s: string) =>
    s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
  const visible = (node: HTMLElement) =>
    node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    node.getBoundingClientRect().width > 0
  // Locate the time list by its own preceding header, never by a fixed
  // number of wrappers or a heading from another room.
  const timeList = (time: HTMLElement) => {
    let list = time.parentElement
    while (
      list &&
      !/\bROOM \d+/i.test(list.previousElementSibling?.textContent ?? '')
    )
      list = list.parentElement
    return list
  }
  const roomHeading = (time: HTMLElement) => {
    const list = timeList(time)
    if (!list || list.nextElementSibling) return
    const header = list.previousElementSibling
    if (
      !(header instanceof HTMLElement) ||
      header.previousElementSibling ||
      !visible(header)
    )
      return
    const venue = list.parentElement?.parentElement?.previousElementSibling
    if (!atMooca(venue)) return
    return header.innerText
  }
  function atMooca(venue: Element | null | undefined) {
    return (
      venue instanceof HTMLElement &&
      visible(venue) &&
      /^showtimes at: mooca plaza shopping(?: [0-9]+(?:[.,][0-9]+)?km away)?(?: pricing)?$/.test(
        fold(venue.innerText),
      )
    )
  }
  return { fold, visible, roomHeading }
}
// Match and activate the same rendered time atomically. The film slug only
// locates the listing. It never establishes the film or the session identity.
function choose(
  tools: ReturnType<typeof programmingTools>,
  {
    expected,
    label,
  }: {
    expected: ExpectedShowtime
    label: string
  },
) {
  const { fold, visible, roomHeading } = tools
  const titles = [...document.querySelectorAll('button')].filter(
    (button) =>
      visible(button) && fold(button.innerText) === fold(expected.title),
  )
  if (titles.length !== 1) return false
  const languages = new Set(['legendado', 'dublado', 'nacional'])
  const projections = new Set(['2d', '3d'])
  const matchesRoom = (time: HTMLElement) => {
    const heading = roomHeading(time)
    if (!heading) return false
    const parts = fold(heading).split(' · ')
    if (parts.pop() !== fold(expected.room).replace(/^sala /, 'room '))
      return false
    const features = new Set(parts)
    return (
      expected.features.every((f) => features.has(fold(f))) &&
      parts.filter((f) => languages.has(f)).length <= 1 &&
      parts.filter((f) => projections.has(f)).length <= 1
    )
  }
  const matches = [...document.querySelectorAll('p')].filter((p) => {
    if (!visible(p) || p.innerText.trim() !== expected.time.replace(':', 'h'))
      return false
    const day = p.previousElementSibling
    if (
      !(day instanceof HTMLElement) ||
      !visible(day) ||
      fold(day.innerText) !== fold(label)
    )
      return false
    return matchesRoom(p)
  })
  if (matches.length !== 1) return false
  matches[0]!.click()
  return true
}

export async function openShowtime(
  page: Page,
  target: URL,
  expected: ExpectedShowtime,
) {
  const { tab, label } = calendar(expected)
  if (expected.day !== expected.today) {
    const date = page.getByText(tab, { exact: true }).filter({ visible: true })
    const activated = await date.evaluate((element) => {
      if (
        !(element instanceof HTMLParagraphElement) ||
        !element.previousElementSibling?.matches('h2')
      )
        return false
      element.click()
      return true
    })
    if (!activated) throw new Error('date')
  }
  await page
    .getByText(label, { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  const tools = await page.evaluateHandle(programmingTools)
  if (
    page.url() !== target.href ||
    !(await tools.evaluate(choose, { expected, label }))
  )
    throw new Error('identity')
  await page.waitForURL((url) => mapAddress(target, url), {
    waitUntil: 'domcontentloaded',
  })
  const map = new URL(page.url())
  if (!mapAddress(target, map)) throw new Error('navigation')
  return map.href
}
