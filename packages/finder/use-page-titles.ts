// Reads a page of titles in the app: the first ones from what the device keeps and from the site, the next as she
// scrolls, and the first again when she comes back to it. A studio's, a country's and a language's are
// `use-facet-titles.ts`, and a person's `use-name-titles.ts`.
import {
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { listRead } from './app-openings'
import { pages } from './app-device'
import { limited } from './app-reads'
import { readFailed } from './failure-report'
import {
  extended,
  opened,
  refreshed,
  type PageTitles,
  type TitlesAnswer,
} from './facet-titles'
import { PageSeen } from './page-seen'

/** Asks the site, whatever the device keeps. */
export const live = limited((action, body, wait) =>
  pages.request(action, body, wait, true),
)

/** Where a read takes its answer from. */
export type ReadFrom = 'kept' | 'live'

/** Whether what she waits for is the page, or what follows it; it holds until she tries again. */
type Waiting = {
  read: string
  attempt: number
  what: 'page' | 'more'
  failed: boolean
}

/** `read` names the list, and `key` its kept page. `ask` stays the same while
 * `read` does. */
export function usePageTitles<A extends TitlesAnswer>({
  read,
  key,
  ask,
  asked = true,
  page = true,
  before,
  held,
}: {
  read: string
  key: string | undefined
  ask: (from: ReadFrom, cursor?: string) => Promise<A>
  /** Whether to read them yet: the Parecidos of a title (#3841) wait for her
   * to come to them. */
  asked?: boolean
  /** Whether the answer has a header. */
  page?: boolean
  /** The answer the screen had when she left it for its filters: what it says
   * of the whole page still holds. */
  before?: A
  /** The titles she left on the TV, which mounts the page again (#4518): they
   * are there at once, and take the new marks. */
  held?: PageTitles<A>
}) {
  const [shown, setShown] = useState<
    { read: string; titles: PageTitles<A> } | undefined
  >(held && { read, titles: held })
  const [returning] = useState(held)
  const [waiting, setWaiting] = useState<Waiting>()
  const [attempt, retry] = useState(0)
  const titles = shown?.read === read ? shown.titles : undefined
  const change = useCallback(
    (next: (titles: PageTitles<A>) => PageTitles<A>) =>
      setShown((now) =>
        now?.read === read ? { read, titles: next(now.titles) } : now,
      ),
    [read],
  )
  useEffect(() => {
    if (!asked) return
    let active = true
    const answer = ask(returning ? 'live' : 'kept')
      .then((first) => opened(first, page))
      .catch(readFailed)
    void answer.then(
      (titles) => {
        if (active)
          setShown((now) => ({
            read,
            titles:
              now?.read === read ? refreshed(now.titles, titles.first) : titles,
          }))
      },
      // `readFailed` said why, here and below.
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
  }, [ask, read, attempt, asked, page, returning])
  /** The first titles again; the page she sees stays when they do not come. */
  const again = useEffectEvent((from: ReadFrom) => {
    if (titles)
      void ask(from)
        .catch(readFailed)
        .then(
          (now) => change((titles) => refreshed(titles, now)),
          () => undefined,
        )
  })
  // The kept copy came first, and the site has just sent a newer one.
  useEffect(() => {
    return pages.listen((event) => {
      if (event.kind === 'fresh' && event.key === key) again('kept')
    })
  }, [key])
  const focused = use(PageSeen)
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
    void ask('kept', next)
      .catch(readFailed)
      .then(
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
