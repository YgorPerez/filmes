import { setTimeout as sleep } from 'node:timers/promises'
import type { CDPSession, Page } from '@playwright/test'
import { armVotes, checkDeck, deck, voteIds, votePoint } from './vote-touch'
import type { Gesture } from '../scripts/phone-timing/gestures'

type Contact = { id: number; at: number; x: number; y: number; target: boolean }
type Trace = {
  starts: Contact[]
  ends: { id: number; at: number; type: 'touchend' | 'touchcancel' }[]
  pointers: {
    id: number
    at: number
    type: 'pointerdown' | 'pointerup' | 'pointercancel'
  }[]
  clicks: { at: number; target: boolean }[]
  peak: number
}
type Observed = Window & { gesture?: Trace }

function observe(label: string) {
  const trace: Trace = {
    starts: [],
    ends: [],
    pointers: [],
    clicks: [],
    peak: visualViewport!.scale,
  }
  ;(window as Observed).gesture = trace
  const target = (node: EventTarget | null) =>
    node instanceof Element &&
    node.closest('dialog[open] button')?.textContent?.trim() === label
  visualViewport!.addEventListener('resize', () => {
    trace.peak = Math.max(trace.peak, visualViewport!.scale)
  })
  const options = { capture: true, passive: true }
  addEventListener(
    'touchstart',
    (event) => {
      if (event.isTrusted)
        for (const touch of Array.from(event.changedTouches))
          trace.starts.push({
            id: touch.identifier,
            at: event.timeStamp,
            x: touch.clientX,
            y: touch.clientY,
            target: target(touch.target),
          })
    },
    options,
  )
  for (const type of ['touchend', 'touchcancel'] as const)
    addEventListener(
      type,
      (event) => {
        if (event.isTrusted)
          for (const touch of Array.from(event.changedTouches))
            trace.ends.push({ id: touch.identifier, at: event.timeStamp, type })
      },
      options,
    )
  // Pointer IDs and Touch identifiers have separate namespaces. Chrome may
  // cancel pointer delivery during zoom and still deliver a normal touchend.
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
    addEventListener(
      type,
      (event) => {
        if (event.isTrusted && event.pointerType === 'touch')
          trace.pointers.push({
            id: event.pointerId,
            at: event.timeStamp,
            type,
          })
      },
      options,
    )
  addEventListener(
    'click',
    (event) => {
      if (event.isTrusted)
        trace.clicks.push({ at: event.timeStamp, target: target(event.target) })
    },
    options,
  )
  return trace.peak
}

async function state(page: Page) {
  return page.evaluate(
    ({ deck, voteIds }) => {
      const dialog = document.querySelector('dialog[open]')
      const advanced =
        Number(/Título (\d+) de /u.exec(dialog?.textContent ?? '')?.[1]) - 1
      const entries = Object.entries(localStorage).filter(([key]) =>
        key.startsWith('filmes-votos:'),
      )
      const draft: unknown = JSON.parse(entries[0]?.[1] ?? '{}')
      if (!draft || typeof draft !== 'object' || Array.isArray(draft))
        throw new Error('Invalid vote draft')
      const answers = new Map(Object.entries(draft))
      const votes = answers.size
      const undo = Array.from(
        document.querySelectorAll('dialog[open] button'),
      ).filter((b) => b.textContent?.trim() === 'Desfazer')
      if (
        entries.length > 1 ||
        votes > 2 ||
        !voteIds.slice(0, votes).every((id) => answers.get(id) === 'yes') ||
        dialog?.querySelector('article:not([aria-hidden]) h2')?.textContent !==
          deck[advanced] ||
        undo.length !== 1 ||
        !(undo[0] instanceof HTMLButtonElement) ||
        undo[0].disabled !== (votes === 0)
      )
        throw new Error('Unexpected gesture deck')
      return { advanced, votes }
    },
    { deck, voteIds },
  )
}

async function dispatch(
  cdp: CDPSession,
  { x, y }: { x: number; y: number },
  gap: Gesture['gap'],
) {
  // The phone adapter's send returns early for input. Keep the real receipts
  // without letting their round trips set the interval between contacts.
  const raw = (
    cdp as CDPSession & {
      raw?: (method: string, params: object) => Promise<unknown>
    }
  ).raw
  const receipts: Promise<boolean>[] = []
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    offsets: number[],
  ) => {
    const params = {
      type,
      touchPoints: offsets.map((dx, id) => ({ x: x + dx, y, id })),
    }
    const sent = raw
      ? raw.call(cdp, 'Input.dispatchTouchEvent', params)
      : cdp.send('Input.dispatchTouchEvent', params)
    receipts.push(
      sent.then(
        () => true,
        () => false,
      ),
    )
  }
  if (gap === 'pinch') {
    // Topo is next to the right edge. Spread farther to the left so both
    // fingers stay on screen and cross Chrome's minimum pinch span.
    send('touchStart', [-12, 12])
    for (const dx of [32, 52, 72, 92, 112, 132, 152]) {
      await sleep(32)
      send('touchMove', [-dx, 26])
    }
    send('touchEnd', [])
  } else {
    const tap = async () => {
      send('touchStart', [0])
      await sleep(50)
      send('touchEnd', [])
    }
    const start = performance.now()
    await tap()
    if (gap !== null) {
      await sleep(Math.max(0, start + gap - performance.now()))
      await tap()
    }
  }
  if (!(await Promise.all(receipts)).every(Boolean))
    throw new Error('Gesture command rejected')
}

export async function measureGesture(
  page: Page,
  action: 'auto' | 'manipulation',
  gesture: Gesture,
) {
  await checkDeck(page, 0)
  await page.evaluate(armVotes, action)
  const { label, gap } = gesture
  const { x, y } = await page.evaluate(votePoint, { label, action })
  const cdp = await page.context().newCDPSession(page)
  // Once the synthetic deck is ready, no request may leave this tab.
  await cdp.send('Network.enable')
  await cdp.send('Network.setBlockedURLs', { urls: ['*'] })
  if (
    gap === 'pinch' &&
    (x <= 152 || x + 26 >= (await page.evaluate(() => innerWidth)))
  )
    throw new Error('Pinch outside viewport')
  const before = await page.evaluate(observe, label)
  await dispatch(cdp, { x, y }, gap)
  // Include delayed clicks and the end of Chrome's zoom animation.
  await sleep(1000)
  const trace = await page.evaluate(() => {
    const observed = (window as Observed).gesture!
    const after = visualViewport!.scale
    return { ...observed, after, peak: Math.max(observed.peak, after) }
  })
  const result = await state(page)
  const undo = []
  for (let left = result.votes; left > 0; left--) {
    // Keyboard activation also works when zoom has moved the toolbar off screen.
    await page
      .locator('dialog')
      .getByRole('button', { name: 'Desfazer' })
      .focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      (place) =>
        document
          .querySelector('dialog[open]')
          ?.textContent?.includes('Título ' + place + ' de '),
      left,
    )
    undo.push(await state(page))
  }
  const [first, second] = trace.starts
  const interval =
    typeof gap === 'number' && first && second ? second.at - first.at : null
  return { ...gesture, x, y, before, ...trace, interval, ...result, undo }
}
export type Reading = Awaited<ReturnType<typeof measureGesture>>
