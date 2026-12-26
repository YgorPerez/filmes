// Which Faixa de episódios is before her as she scrolls a long Temporada, for its selector to say: the last whose
// cards passed a line across the screen, or, over them all, the first. Only the lists of the ranges are watched, never
// each card, and only the selector draws again.

/** The line, as a share of the screen from its top: under the selectors. */
const LINE = 0.4

export function createReading() {
  /** The first number of the range each list drawn is of. */
  const lists = new Map<Element, number>()
  const told = new Set<() => void>()
  let now: number | undefined
  let observer: IntersectionObserver | undefined
  const read = () => {
    const line = window.innerHeight * LINE
    const drawn = [...lists]
      .map(([list, range]) => ({ range, box: list.getBoundingClientRect() }))
      .filter(({ box }) => box.height > 0)
      .sort((a, b) => a.box.top - b.box.top)
    const next = drawn.findLast(({ box }) => box.top <= line) ?? drawn[0]
    if (next?.range === now) return
    now = next?.range
    for (const tell of told) tell()
  }
  return {
    read,
    now: () => now,
    subscribe: (tell: () => void) => {
      told.add(tell)
      return () => void told.delete(tell)
    },
    watch: (range: number, list: Element) => {
      observer ??= new IntersectionObserver(read, {
        rootMargin: `-${LINE * 100}% 0px -${(1 - LINE) * 100}% 0px`,
      })
      lists.set(list, range)
      observer.observe(list)
      return () => {
        lists.delete(list)
        observer?.unobserve(list)
      }
    },
  }
}

export type Reading = ReturnType<typeof createReading>
