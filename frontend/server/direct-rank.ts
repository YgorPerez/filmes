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
  excess?: number
  uhdOrder: number
  /** The picture's own height. */
  picture: number
  delivery?: 'direct' | 'select' | 'remux' | 'converted'
  /** Only the debrid's converter opens it, and it is down (#4917): a link
   * never needs it. */
  needsConverter?: boolean
  /** The size of one that the device's network does not carry (#5448), or 0. */
  heaviness: number
  /** The debrid refused several files of the title, and no key holds this one
   * (#5112): a link is likelier to open. */
  likelyRefused?: boolean
  /** Its listing names no language, and it is read before it plays (#3778). */
  unstated: boolean
  /** How a file arrives: from a debrid that may have it ready, from one that
   * has to fetch it or from the device's peers, from one that refused it
   * lately (#5011), for a device with no decoder for it (#5014), or not at
   * all. */
  arrives: 'ready' | 'later' | 'refused' | 'unshown' | 'never'
}

/** Whether an unstated file is no better a picture than a link that names the
 * language. */
const isDoubted = (file: Place, link: Place) =>
  file.unstated && !link.unstated && file.picture <= link.picture

/** Selecting another track may need the converter. Prefer a known direct
 * copy, but keep that possibility ahead of a certain transcode. */
export const conversionCost = (way: Place['delivery']) =>
  way === 'converted' ? 2 : way === 'remux' || way === 'select' ? 1 : 0

const costsMore = (file: Place, link: Place) =>
  file.picture === link.picture &&
  file.delivery !== undefined &&
  link.delivery !== undefined &&
  conversionCost(file.delivery) > conversionCost(link.delivery)

/** Whether nothing shows the file here. */
const isDark = ({ arrives }: Place) =>
  arrives === 'never' || arrives === 'unshown'

/** Whether nothing brings the file now, what does refused it, or the device
 * does not show it. */
const isOut = (file: Place) => file.arrives === 'refused' || isDark(file)

/** Whether `file` is less of a picture, or a less certain one. */
function isLesser(file: Place, link: Place) {
  const difference = (file.excess ?? 0) - (link.excess ?? 0)
  if (difference) return difference > 0
  return file.uhdOrder !== link.uhdOrder
    ? file.uhdOrder > link.uhdOrder
    : file.height < link.height ||
        isDoubted(file, link) ||
        costsMore(file, link)
}

/** Whether `file`, which plays here, is further from what was asked than a link
 * at `link`, or comes later. */
const isWorse = (file: Place, link: Place) =>
  file.misses > link.misses ||
  (file.misses === link.misses &&
    (file.arrives === 'later' ||
      file.needsConverter === true ||
      file.likelyRefused === true ||
      (file.heaviness === link.heaviness
        ? isLesser(file, link)
        : file.heaviness > link.heaviness)))

/** Whether `file` goes after a link at `link`: never one that is ready and all
 * that was asked for. */
const isBehind = (file: Place, link: Place) =>
  isDark(link) ? isDark(file) : isOut(file) || isWorse(file, link)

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
