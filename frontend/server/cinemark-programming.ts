import type { Page } from 'playwright'
import type { Screening } from './cinemark-map.ts'
import { site } from './cinemark-public.ts'

export function programming(title: string) {
  const slug = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug || slug.length > 180) throw new Error('invalid screening')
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

function calendar(expected: Screening) {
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
  const weekday = days === 0 ? 'Hoje' : weekdays[date.getUTCDay()]
  return { tab: day + '/' + month, label: weekday + ', ' + day + ' ' + month }
}

// Match and activate the same rendered time atomically. The film slug only
// locates the listing. It never establishes the film or the session identity.
function choose({ expected, label }: { expected: Screening; label: string }) {
  const fold = (s: string) =>
    s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
  const visible = (node: HTMLElement) =>
    node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    node.getBoundingClientRect().width > 0
  const titles = [...document.querySelectorAll('button')].filter(
    (button) =>
      visible(button) && fold(button.innerText) === fold(expected.title),
  )
  if (titles.length !== 1) return false
  const languages = new Set(['legendado', 'dublado', 'nacional'])
  const projections = new Set(['2d', '3d'])
  const matchesRoom = (room: HTMLElement | null | undefined) => {
    const venue = room?.parentElement?.parentElement
    if (
      !venue ||
      !room ||
      fold(venue.innerText.split('\n')[0]!) !==
        'showtimes at: mooca plaza shopping'
    )
      return false
    const parts = fold(room.innerText.split('\n')[0]!).split(' · ')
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
    return matchesRoom(
      p.parentElement?.parentElement?.parentElement?.parentElement,
    )
  })
  if (matches.length !== 1) return false
  matches[0]!.click()
  return true
}

export async function openScreening(
  page: Page,
  target: URL,
  expected: Screening,
) {
  const { tab, label } = calendar(expected)
  if (expected.day !== expected.today) {
    const date = page.getByText(tab, { exact: true }).filter({ visible: true })
    await date.evaluate((element) => {
      if (
        !(element instanceof HTMLParagraphElement) ||
        !element.previousElementSibling?.matches('h2')
      )
        throw new Error('date')
      element.click()
    })
  }
  await page
    .getByText(label, { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  if (
    page.url() !== target.href ||
    !(await page.evaluate(choose, { expected, label }))
  )
    throw new Error('identity')
  await page.waitForURL((url) => mapAddress(target, url), {
    waitUntil: 'domcontentloaded',
  })
  const map = new URL(page.url())
  if (!mapAddress(target, map)) throw new Error('navigation')
  return map.href
}
