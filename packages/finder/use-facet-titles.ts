// Reads the page of a studio, a country or a language on the phone (#3818): the first titles from what the device keeps
// and from the site, the next as she scrolls, and the first again when she comes back to it.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useIsFocused } from 'expo-router'
import { listRead } from './app-openings'
import { pages, request } from './app-device'
import { limited } from './app-reads'
import { finderClient } from './client'
import type { Filters } from './discovery'
import {
  extended,
  opened,
  refreshed,
  type FacetAnswer,
  type FacetTitles,
} from './facet-titles'
import type { Within } from './similar-list'
import { pageKey } from './page-cache'

type Request = typeof request

/** Explorar's reads, all `within` the page. */
const readsWithin = (facet: Within, ask: Request) =>
  finderClient((action, body) => ask(action, { ...body, within: facet }))

/** Asks the site, whatever the device keeps. */
const live = limited((action, body) => pages.request(action, body, true))

const made = new Map<
  string,
  Record<'kept' | 'live', ReturnType<typeof readsWithin>>
>()

/** The reads of a page, the same ones at each drawing. */
export function facetReads({ kind, id }: Within) {
  const key = `${kind}/${id}`
  const facet = { kind, id } as Within
  const reads = made.get(key) ?? {
    kept: readsWithin(facet, request),
    live: readsWithin(facet, live),
  }
  made.set(key, reads)
  return reads
}

/** Whether what she waits for is the page, or what follows it; it holds until she tries again. */
type Waiting = {
  read: string
  attempt: number
  what: 'page' | 'more'
  failed: boolean
}

/** `asked`, whether to read them yet: the Parecidos of a title (#3841) wait for
 * her to come to them. `before`, the answer the screen had when she left it for
 * its filters: what it says of the whole page still holds. */
export function useFacetTitles(
  facet: Within,
  person: string,
  filters: Filters,
  asked = true,
  before?: FacetAnswer,
) {
  const { kind, id } = facet
  const read = JSON.stringify({ person, filters, within: { kind, id } })
  const [shown, setShown] = useState<{ read: string; titles: FacetTitles }>()
  const [waiting, setWaiting] = useState<Waiting>()
  const [attempt, retry] = useState(0)
  const titles = shown?.read === read ? shown.titles : undefined
  const change = useCallback(
    (next: (titles: FacetTitles) => FacetTitles) =>
      setShown((now) =>
        now?.read === read ? { read, titles: next(now.titles) } : now,
      ),
    [read],
  )
  const ask = useCallback(
    ({
      cursor,
      from = 'kept',
    }: {
      cursor?: string
      from?: 'kept' | 'live'
    }) => {
      const body = JSON.parse(read) as { person: string; filters: Filters }
      return facetReads({ kind, id } as Within)[from].explore(body.person, {
        ...body.filters,
        ...(cursor && { cursor }),
      }) as Promise<FacetAnswer>
    },
    [read, kind, id],
  )
  const page = kind !== 'similar'
  useEffect(() => {
    if (!asked) return
    let active = true
    const answer = ask({}).then((first) => opened(first, page))
    void answer.then(
      (titles) => {
        if (active) setShown({ read, titles })
      },
      () => {
        if (active) setWaiting({ read, attempt, what: 'page', failed: true })
      },
    )
    const leave = listRead(answer)
    return () => {
      active = false
      // What she asked for in this list says nothing of the next one.
      setWaiting(undefined)
      leave()
    }
  }, [ask, read, attempt, asked, page])
  /** The first titles again; the page she sees stays when they do not come. */
  const again = useEffectEvent((from: 'kept' | 'live') => {
    if (titles)
      void ask({ from }).then(
        (now) => change((titles) => refreshed(titles, now)),
        () => undefined,
      )
  })
  // The kept copy came first, and the site has just sent a newer one.
  useEffect(() => {
    const body = JSON.parse(read) as Record<string, unknown>
    const key = pageKey('explorar', body)
    return pages.listen((event) => {
      if (event.kind === 'fresh' && event.key === key) again('kept')
    })
  }, [read])
  const focused = useIsFocused()
  const left = useRef(false)
  useEffect(() => {
    // Back from a title, which she may have marked.
    if (focused && left.current) again('live')
    left.current = !focused
  }, [focused])
  const now =
    waiting?.read === read && waiting.attempt === attempt ? waiting : undefined
  const next = titles?.next
  const more = () => {
    if (!next) return
    const asking: Waiting = { read, attempt, what: 'more', failed: false }
    /** Only while she still waits for these: the answer may come after she
     * left for another list. */
    const settle = (then?: Waiting) =>
      setWaiting((now) => (now === asking ? then : now))
    setWaiting(asking)
    void ask({ cursor: next }).then(
      (answer) => {
        change((titles) =>
          titles.next === next ? extended(titles, answer) : titles,
        )
        settle()
      },
      () => settle({ ...asking, failed: true }),
    )
  }
  return {
    titles,
    /** The last answer, of other filters too: its header holds for them. */
    last: shown?.titles.first ?? before,
    failed: !titles && now?.what === 'page' && now.failed,
    more: next ? more : undefined,
    reading: now?.what === 'more' && !now.failed,
    stopped: now?.what === 'more' && now.failed,
    retry: () => retry((n) => n + 1),
    reorder: () =>
      change((titles) =>
        titles.offered ? opened(titles.offered, page) : titles,
      ),
  }
}
