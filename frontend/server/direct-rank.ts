// Where the links go among the files of a play (#3602): after what a debrid
// has ready in the wanted language and quality, and before what has a lower
// quality or comes from the device's own peers. The files keep their order.

/** What decides the place of a file or a link. */
export type Place = {
  /** 0 in the wanted language and not a recording of a screen; the higher, the
   * further from what was asked. */
  misses: number
  /** The picture's height, no more than what is enough. */
  height: number
  /** The picture's own height. */
  picture: number
  delivery?: 'direct' | 'converted'
  /** Its listing names no language, and it is read before it plays (#3778). */
  unstated: boolean
  /** How a file arrives: from a debrid that may have it ready, from one that
   * has to fetch it or from the device's peers, from one that refused it
   * lately (#5011), or not at all. */
  arrives: 'ready' | 'later' | 'refused' | 'never'
}

/** Whether an unstated file is no better a picture than a link that names the
 * language. */
const isDoubted = (file: Place, link: Place) =>
  file.unstated && !link.unstated && file.picture <= link.picture

/** Whether nothing brings the file now, or what does refused it. */
const isOut = ({ arrives }: Place) =>
  arrives === 'never' || arrives === 'refused'

/** Whether `file` goes after a link at `link`: never one that is ready and all
 * that was asked for. */
const isBehind = (file: Place, link: Place) =>
  isOut(file) ||
  file.misses > link.misses ||
  (file.misses === link.misses &&
    (file.arrives === 'later' ||
      file.height < link.height ||
      isDoubted(file, link) ||
      (file.picture === link.picture &&
        file.delivery === 'converted' &&
        link.delivery === 'direct')))

/** `files`, best first, with `links`, best first too, each ahead of the first
 * file that goes after it. A browser may have a lower quality the debrid holds
 * ahead of a better one it has to ask for: the link goes ahead of both
 * (#3660). */
export function withLinks<T>(
  files: readonly T[],
  links: readonly T[],
  placeOf: (one: T) => Place,
) {
  const places = files.map(placeOf)
  // The links that go before each file, and after the last.
  const before = Array.from({ length: files.length + 1 }, (): T[] => [])
  for (const link of links) {
    const place = placeOf(link)
    const at = places.findIndex((file) => isBehind(file, place))
    before[at < 0 ? files.length : at]!.push(link)
  }
  return before.flatMap((some, i) => [...some, ...files.slice(i, i + 1)])
}
