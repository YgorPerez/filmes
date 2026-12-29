// Made-up films for the tests of the subtitle fit (#5459): when their lines
// are said, and what subtitles of other releases make of them.
import type { Span } from './align'

export const MINUTE = 60_000

/** Numbers from 0 to 1, the same every run. */
export function random(seed: number) {
  let last = (seed * 7919) % 2147483647
  const next = () => (last = (last * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < 5; i++) next()
  return next
}

/** How a film talks: lines per talk, the pause between lines and between
 * talks, in ms. */
const KINDS = [
  { talk: 14, pause: 5000, scene: 60_000 },
  // A comedy that hardly stops.
  { talk: 60, pause: 1500, scene: 15_000 },
  // An action film, with long scenes without a word.
  { talk: 9, pause: 4000, scene: 150_000 },
]

/** The lines of a film of `minutes`, as they are said. */
export function film(seed: number, minutes = 110) {
  const next = random(seed)
  const kind = KINDS[seed % KINDS.length]!
  const lines: Span[] = []
  let at = 20_000 + next() * 90_000
  while (at < minutes * MINUTE) {
    for (let left = 3 + next() * kind.talk; left > 0; left--) {
      const end = at + 900 + next() ** 2 * 4000
      lines.push({ start: Math.round(at), end: Math.round(end) })
      at = end + 80 + next() ** 3 * kind.pause
    }
    at += 3000 + next() ** 2 * kind.scene
  }
  return lines
}

/** The same film in another language: lines missing, joined and split, each
 * starting `off` ms away on average. */
export function translated(lines: Span[], seed: number, off = 120) {
  const next = random(seed + 500_000)
  const near = () => {
    const by = -Math.log(1 - next() * 0.99) * off
    return next() < 0.5 ? -by : by
  }
  const out: Span[] = []
  for (let i = 0; i < lines.length; i++) {
    const { start, end } = lines[i]!
    const chance = next()
    if (chance < 0.08) continue
    const at = Math.max(0, start + near())
    const following = lines[i + 1]
    if (chance < 0.25 && following && following.start - end < 1500) {
      out.push({ start: at, end: following.end })
      i++
    } else if (chance > 0.85 && end - start > 2200) {
      const middle = (start + end) / 2 + near()
      out.push({ start: at, end: middle - 80 }, { start: middle, end })
    } else out.push({ start: at, end: Math.max(at + 500, end + near()) })
  }
  return out
}

/** A line of a subtitle, and when it is said in the film that plays; null
 * when that film does not have it. */
export type Known = Span & { said: number | null }

/** A scene one of the two cuts lacks: at `at`, `length` long, in ms. */
type Scene = { at: number; length: number; missing: 'film' | 'subtitle' }

/** A subtitle of another release of the film: the `scenes` that differ, then
 * its rate, then how much `early` it is. `film` is the film that plays. */
export function release(
  lines: Span[],
  { ratio = 1, early = 0, scenes = [] as Scene[] },
) {
  const inside = (at: number, missing: Scene['missing']) =>
    scenes.some(
      (s) => s.missing === missing && at >= s.at && at < s.at + s.length,
    )
  const before = (at: number, missing: Scene['missing']) =>
    scenes
      .filter((s) => s.missing === missing && s.at + s.length <= at)
      .reduce((total, s) => total + s.length, 0)
  const cut = (at: number) => at - before(at, 'film')
  const subtitle: Known[] = lines
    .filter((l) => !inside(l.start, 'subtitle'))
    .map(({ start, end }) => {
      const by = before(start, 'subtitle') + early
      return {
        start: Math.round((start - by) / ratio),
        end: Math.round((end - by) / ratio),
        said: inside(start, 'film') ? null : cut(start),
      }
    })
    .filter((l) => l.start >= 0)
  const plays = lines
    .filter((l) => !inside(l.start, 'film'))
    .map(({ start, end }) => ({
      start: cut(start),
      end: cut(start) + end - start,
    }))
  return { film: plays, subtitle }
}

/** A subtitle whose opening or ending, `length` ms long, is not the film's:
 * other lines are said there, in another number. */
export function otherEnd(
  lines: Span[],
  end: 'opening' | 'ending',
  length: number,
  seed: number,
) {
  const next = random(seed + 600_000)
  const last = lines.at(-1)!.end
  const isOther = (l: Span) =>
    end === 'opening' ? l.start < length : l.start > last - length
  const kept = lines.filter((l) => !isOther(l))
  // How much longer the subtitle's is, at the opening.
  const later = end === 'opening' ? Math.round(next() * length) : 0
  const from = end === 'opening' ? 0 : last - length + 1000
  const talk = (by: number, room: number) =>
    film(seed + by, room / MINUTE)
      .filter((l) => l.end < room)
      .map((l) => ({ start: l.start + from, end: l.end + from }))
  const subtitle: Known[] = [
    ...talk(70_001, length + later).map((l) => ({ ...l, said: null })),
    ...kept.map((l) => ({
      start: l.start + later,
      end: l.end + later,
      said: l.start,
    })),
  ]
  const inOrder = <T extends Span>(all: T[]) =>
    all.sort((a, b) => a.start - b.start)
  return {
    film: inOrder([...talk(70_000, length), ...kept]),
    subtitle: inOrder(subtitle),
  }
}

/** Where scenes differ in another cut, `count` of them, spread over it. */
export function scenes(count: number, seed: number, minutes = 110): Scene[] {
  const next = random(seed + 300_000)
  return Array.from({ length: count }, (_, i) => ({
    at: ((i + 0.6 + 0.8 * next()) / (count + 1)) * minutes * MINUTE,
    length: 8000 + next() ** 2 * 200_000,
    missing: next() < 0.5 ? ('film' as const) : ('subtitle' as const),
  }))
}

/** What a device hears of the lines: some are lost, others break in two, they
 * end early, and music and noise pass for speech. */
export function heard(lines: Span[], noise = 0.3) {
  const next = random(5)
  const out: Span[] = []
  for (const line of lines) {
    if (next() < noise * 0.6) continue
    const start = line.start + (next() - 0.3) * 400
    const end = start + (line.end - line.start) * (0.55 + 0.4 * next())
    const pause = start + 500 + next() * 1800
    out.push({ start, end: Math.min(end, pause) })
    if (end > pause + 500) out.push({ start: pause + 350, end })
  }
  for (let at = 0; at < 110 * MINUTE; at += 4000 + next() * 16_000)
    if (next() < noise * 1.6)
      out.push({ start: at, end: at + 300 + next() * 3000 })
  const apart: number[][] = []
  for (const { start, end } of out.sort((a, b) => a.start - b.start))
    if (start > (apart.at(-1)?.[1] ?? -1))
      apart.push([Math.max(0, Math.round(start)), Math.round(end)])
  return apart
}
