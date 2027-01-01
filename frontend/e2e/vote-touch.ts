import type { Page } from '@playwright/test'

// Pin the synthetic deck. Both choices become "yes" on a link, so a draft
// alone cannot tell which control received the gesture.
export const deck = ['Dia de Feira', 'Sessão Maldita', 'Quermesse']
export const voteIds = ['tt9001101', 'tt9001106', 'tt9001109']

type VoteWindow = Window & {
  voteEvents?: {
    type: string
    button: string
    at: number
    capture: number
    valid: boolean
  }[]
}

export function armVotes(change: boolean | 'auto' | 'manipulation') {
  const buttons = Array.from(document.querySelectorAll('dialog[open] button'))
  const targets = ['Topo', 'Quero']
  const expected = typeof change === 'string' ? change : 'auto'
  if (typeof change === 'string') {
    const neighbors = buttons.filter(
      (b) => !targets.includes(b.textContent?.trim() ?? ''),
    )
    if (
      ['Não', 'Já vi'].some(
        (label) =>
          neighbors.filter((b) => b.textContent?.trim() === label).length !== 1,
      ) ||
      neighbors.some((b) => getComputedStyle(b).touchAction !== 'auto')
    )
      throw new Error('Unexpected neighboring vote policy')
  }
  for (const label of targets) {
    const matches = buttons.filter((b) => b.textContent?.trim() === label)
    const button = matches[0]
    if (
      matches.length !== 1 ||
      !(button instanceof HTMLButtonElement) ||
      button.disabled ||
      getComputedStyle(button).touchAction !== expected
    )
      throw new Error('Unexpected vote control')
    if (change === true) button.style.touchAction = 'manipulation'
  }
  const events: NonNullable<VoteWindow['voteEvents']> = []
  ;(window as VoteWindow).voteEvents = events
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
    addEventListener(
      type,
      (event) => {
        const capture = performance.now()
        const button =
          event.target instanceof Element
            ? event.target.closest('button')
            : null
        events.push({
          type,
          button: button?.textContent?.trim() ?? '',
          at: event.timeStamp,
          capture,
          valid:
            event.isTrusted &&
            event instanceof PointerEvent &&
            event.pointerType === 'touch' &&
            button !== null &&
            buttons.includes(button) &&
            (type !== 'click' || document.activeElement === button),
        })
      },
      { capture: true, passive: true },
    )
  }
  return performance.now()
}

export function votePoint({
  label,
  action,
}: {
  label: string
  action: string
}) {
  const matches = Array.from(
    document.querySelectorAll('dialog[open] button'),
  ).filter((b) => b.textContent?.trim() === label)
  const button = matches[0]
  if (
    matches.length !== 1 ||
    !(button instanceof HTMLButtonElement) ||
    button.disabled ||
    getComputedStyle(button).touchAction !== action ||
    visualViewport?.scale !== 1
  )
    throw new Error('Invalid vote policy or scale')
  const box = button.getBoundingClientRect()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  if (document.elementFromPoint(x, y)?.closest('button') !== button)
    throw new Error('Vote target covered')
  return { x, y, now: performance.now() }
}

export async function checkDeck(page: Page, count: number) {
  const ok = await page.evaluate(
    ({ expected, title, place }) => {
      const card = document.querySelector(
        'dialog[open] article:not([aria-hidden])',
      )
      const heading = card?.querySelector('h2')
      const image = card?.querySelector('img')
      const entries = Object.entries(localStorage).filter(([key]) =>
        key.startsWith('filmes-votos:'),
      )
      const votes = JSON.parse(entries[0]?.[1] ?? '{}') as Record<
        string,
        unknown
      >
      const position = /Título (\d+) de /u.exec(
        card?.closest('dialog')?.textContent ?? '',
      )
      return (
        Number(position?.[1]) === place &&
        heading?.textContent === title &&
        document.activeElement === heading &&
        !!image?.complete &&
        image.naturalWidth > 0 &&
        entries.length <= 1 &&
        Object.keys(votes).length === expected.length &&
        expected.every((id) => votes[id] === 'yes')
      )
    },
    { expected: voteIds.slice(0, count), title: deck[count], place: count + 1 },
  )
  if (!ok) throw new Error('Unexpected vote title, focus, image or draft')
}

export async function voteEvents(
  page: Page,
  label: string,
  cancel = false,
  observe?: (events: NonNullable<VoteWindow['voteEvents']>) => void,
) {
  const events = await page.evaluate(
    () => (window as VoteWindow).voteEvents?.splice(0) ?? [],
  )
  observe?.(events)
  const expected = cancel
    ? 'pointerdown pointercancel'
    : 'pointerdown pointerup click'
  if (
    events.map((e) => e.type).join(' ') !== expected ||
    events.some((e) => !e.valid || e.button !== label)
  )
    throw new Error('Unexpected vote gesture')
  return events[0]!.at
}
