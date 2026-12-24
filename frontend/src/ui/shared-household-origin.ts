import { useEffect } from 'react'
import {
  searchText,
  type SharedHouseholdView,
} from '#/content/shared-household'
import { plainClick } from './plain-click'

// Where a title opened from on `/perfis`, to come back to the same card.

const ORIGIN_KEY = 'finder:title-origin'
const rowOf = (card: HTMLAnchorElement) =>
  card.closest('section[aria-labelledby]')?.getAttribute('aria-labelledby') ??
  card.dataset.homeRow
const filmOf = (card: HTMLAnchorElement) =>
  new URL(card.href).searchParams.get('filme')
function cardsOf(row?: string) {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>(
      'a[data-reload][href*="filme="]',
    ),
  ).filter((card) => rowOf(card) === row)
}
function rememberTitle(event: MouseEvent, scope: string) {
  if (!plainClick(event) || !(event.target instanceof Element)) return
  const link = event.target.closest('a')
  if (!link) return
  const row = rowOf(link)
  const index = cardsOf(row).indexOf(link)
  if (index < 0) return
  try {
    sessionStorage.setItem(
      ORIGIN_KEY,
      JSON.stringify({
        scope,
        row,
        index,
        id: filmOf(link),
        x: link.closest('ol')?.scrollLeft,
        y: window.scrollY,
      }),
    )
  } catch {
    /* Storage may be disabled. */
  }
}

function readOrigin(scope: string) {
  try {
    const saved = sessionStorage.getItem(ORIGIN_KEY)
    if (!saved) return
    sessionStorage.removeItem(ORIGIN_KEY)
    const value = JSON.parse(saved)
    if (
      !value ||
      typeof value !== 'object' ||
      !('scope' in value) ||
      value.scope !== scope
    )
      return
    return titlePosition(value)
  } catch {
    /* A direct visit has no return target. */
  }
}

function titlePosition(value: object) {
  if (
    !('index' in value) ||
    typeof value.index !== 'number' ||
    !('y' in value) ||
    typeof value.y !== 'number' ||
    !('id' in value)
  )
    return
  return {
    index: value.index,
    y: value.y,
    id: value.id,
    row: 'row' in value ? searchText(value.row) : undefined,
    x: 'x' in value && typeof value.x === 'number' ? value.x : undefined,
  }
}

/** A Casa uses full document links. Restore only among links rendered
 * for the newly verified selection, even if a shelf changed meanwhile. */
function restoreTitle(scope: string) {
  const origin = readOrigin(scope)
  if (!origin) return
  const row = cardsOf(origin.row)
  const target =
    row.find((card) => filmOf(card) === origin.id) ??
    row[Math.min(origin.index, row.length - 1)]
  if (!target) return
  const track = target.closest('ol')
  if (track && origin.x !== undefined) track.scrollLeft = origin.x
  window.scrollTo(0, origin.y)
  target.focus({ preventScroll: true })
}

export function useTitleOrigin(
  data: SharedHouseholdView | null,
  { explorar, filme }: { explorar?: string; filme?: string },
) {
  const selected = data?.selected
  const scope =
    selected && !filme
      ? JSON.stringify([
          data?.household,
          selected.chooser,
          selected.session,
          selected.viewers.map((viewer) => viewer.person),
          explorar,
        ])
      : undefined
  useEffect(() => {
    if (!scope) return
    const restore = () => restoreTitle(scope)
    const remember = (event: MouseEvent) => rememberTitle(event, scope)
    restore()
    window.addEventListener('pageshow', restore)
    document.addEventListener('click', remember, true)
    return () => {
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('click', remember, true)
    }
  }, [scope])
}
