// Finds what the suite touches by what the phone's screen says (#5895). A
// fixed place missed the lab app's screens and measured another page.
//
// Plain `node` runs files that import this, so only erasable TypeScript syntax
// is used.

import type { DeviceSession } from './devq.ts'

export type ScreenTarget = {
  /** Names the target in the output when it is missing. */
  readonly name: string
  /** What a screen reader says of it: its description, or its text. */
  readonly words: RegExp
  /** Only one that ends above this y, such as over the tab bar. */
  readonly above?: number
  /** Only a row to pick: neither a heading nor the one in play. */
  readonly pickable?: boolean
}

export type ScreenPoint = { readonly x: number; readonly y: number }

/** The words name a control of the app, never what a person wrote. */
export class TargetMissing extends Error {
  constructor(name: string) {
    super(`not on the screen: ${name}`)
    this.name = 'TargetMissing'
  }
}

const plain = (text: string) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/** The middle of the first match in a `uiautomator` dump. */
export function findTarget(
  dump: string,
  target: ScreenTarget,
): ScreenPoint | null {
  for (const [node] of dump.matchAll(/<node [^>]*>/g)) {
    const field = (name: string) =>
      plain(new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? '')
    if (!target.words.test(field('content-desc') || field('text'))) continue
    if (
      target.pickable &&
      (field('clickable') !== 'true' || field('selected') === 'true')
    )
      continue
    const [left, top, right, bottom] = (
      field('bounds').match(/-?\d+/g) ?? []
    ).map(Number)
    if (
      left === undefined ||
      top === undefined ||
      right === undefined ||
      bottom === undefined
    )
      continue
    if (right <= left || bottom <= top) continue
    if (target.above !== undefined && bottom > target.above) continue
    return {
      x: Math.round((left + right) / 2),
      y: Math.round((top + bottom) / 2),
    }
  }
  return null
}

const DUMP = '/data/local/tmp/device-suite.xml'
const READS = 3

/** Reads the screen up to three times. `uiautomator` writes nothing while the
 * screen keeps changing, so the old file goes first. */
export async function waitForTarget(
  session: DeviceSession,
  target: ScreenTarget,
  sleep: (ms: number) => Promise<void>,
  betweenMs: number,
): Promise<ScreenPoint> {
  for (let read = 0; read < READS; read++) {
    if (read > 0) await sleep(betweenMs)
    const res = await session.shell(
      `rm -f ${DUMP}; uiautomator dump ${DUMP} >/dev/null 2>&1; cat ${DUMP} 2>/dev/null; rm -f ${DUMP}`,
    )
    const point = findTarget(res.stdout, target)
    if (point) return point
  }
  throw new TargetMissing(target.name)
}
