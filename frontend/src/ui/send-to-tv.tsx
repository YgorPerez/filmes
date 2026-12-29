// Assistir na TV (#4023), on a title's page: beside its play and in the menu
// of each episode, while Finder is open on a TV that remembers this browser, or
// this computer has a Motor that opens it on one (#4937). What it needs loads after the page (`sending.ts`).
import { reportFailure } from '@filmes/finder/failure-report'
import type { FilmPage } from '@filmes/engine'
import {
  acceptPlaybackTerms,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { BrowserLink, Viewer } from './browser-link'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { HandDialog } from './hand-to-tv'
import type { Shown } from './handing'
import { PlaybackTerms } from './playback-terms'
import type { Accepted, sending, Sent } from './sending'
import { TvSends } from './tv-sends'
import { loadRemote } from './use-hand-to-tv'

const loadSending = () => import('./sending')

/** The Casa that plays the page's title. */
const householdOf = ({ viewer }: FilmPage) =>
  viewer?.playbackPosition?.household ??
  Object.values(viewer?.episodePlayback?.households ?? {})[0]

/** The connection while the page is open, whether it has a TV, and what
 * stands over the page. */
function useSending(
  household?: string,
  person?: string,
  shared?: FilmPlayerProps['shared'],
) {
  const [offered, setOffered] = useState<boolean>()
  const [shown, show] = useState<Shown>()
  const current = useRef<ReturnType<typeof sending>>(undefined)
  const latest = useRef(shared)
  useEffect(() => {
    latest.current = shared
  })
  useEffect(() => {
    if (household === undefined || person === undefined) return
    const tv = { available: false, disposed: false, loading: false }
    async function offer(now: boolean) {
      if (tv.disposed) return
      tv.available = now
      if (!now) return setOffered(false)
      // Several availability updates can arrive during the same download.
      if (tv.loading) return
      tv.loading = true
      try {
        // The question and the remote come first: a tap needs both.
        await loadRemote()
        if (tv.disposed) return
        if (tv.available) setOffered(true)
      } catch {
        if (tv.disposed) return
        // Import errors can contain the chunk URL.
        reportFailure({ operation: 'page', code: 'tv_remote_load' })
        setOffered(false)
      }
      tv.loading = false
    }
    async function connect(viewer: Viewer) {
      try {
        const { sending } = await loadSending()
        if (!tv.disposed) {
          current.current = sending(
            viewer,
            { offer: (now) => void offer(now), show },
            undefined,
            latest.current,
          )
        }
      } catch {
        if (tv.disposed) return
        reportFailure({ operation: 'page', code: 'tv_sending_connect' })
        setOffered(false)
      }
    }
    void connect({ household, person })
    return () => {
      tv.disposed = true
      current.current?.rest()
      current.current = undefined
      setOffered(undefined)
    }
  }, [household, person])
  return { offered, shown, current }
}

/** Around the title's page. */
export function SendsToTv({
  page,
  children,
}: {
  page: FilmPage
  children: ReactNode
}) {
  const { person, playbackTerms } = page.viewer ?? {}
  return (
    <SendsAs
      household={householdOf(page)}
      person={person}
      owes={!!playbackTerms}
    >
      {children}
    </SendsAs>
  )
}

/** The same around what the Casa's own page plays (#4068), as who chooses. */
export function SendsAs({
  household,
  person,
  owes = false,
  shared,
  children,
}: {
  household: string | undefined
  person: string | undefined
  /** She has the Termos de reprodução to accept. */
  owes?: boolean
  shared?: FilmPlayerProps['shared']
  children: ReactNode
}) {
  const { offered, shown, current } = useSending(household, person, shared)
  const [accepted, setAccepted] = useState(false)
  const accepts = accepted || !owes
  /** What waits for her to accept the Termos de reprodução. */
  const [waiting, setWaiting] = useState<() => void>()
  const [remote, setRemote] = useState<BrowserLink>()
  // A Chromecast's session ends for good; a TV of the Casa comes back.
  useEffect(() => remote?.ends?.(() => setRemote(undefined)), [remote])
  const send = useCallback(
    (title: Sent, then: Accepted = setRemote) => {
      const go = () => void current.current?.send(title, then)
      // The TV would refuse to play as her (#2611).
      if (accepts) go()
      else setWaiting(() => go)
    },
    [accepts, current],
  )
  const at = offered ? household : undefined
  const pending =
    offered === undefined && person !== undefined ? household : undefined
  const sends = useMemo(
    () => ({ offered: at, pending, send, remote, setRemote }),
    [at, pending, send, remote],
  )
  return (
    <TvSends value={sends}>
      {children}
      {shown && (
        <HandDialog
          shown={shown}
          app={() => void current.current?.app()}
          pick={(picked) => current.current?.pick(picked)}
          code={(typed) => current.current?.code(typed)}
          guide={() => current.current?.cancel()}
          answer={(id) => current.current?.answer(id)}
          cancel={() => current.current?.cancel()}
        />
      )}
      {household !== undefined && person !== undefined && (
        <PlaybackTerms
          open={waiting !== undefined}
          people={[{ person }]}
          onAccept={(version, who) =>
            acceptPlaybackTerms({ household, shared }, version, who)
          }
          onAccepted={() => {
            setAccepted(true)
            setWaiting(undefined)
            waiting?.()
          }}
          onDecline={() => setWaiting(undefined)}
        />
      )}
    </TvSends>
  )
}

export function SendToTv({
  title,
  accepted,
  leave,
  inSheet = false,
}: {
  title: Sent & { household: string }
  /** Opens the remote; without it, the page's own place does. */
  accepted?: Accepted
  /** Closes the sheet it is in: what it asks opens over the page. */
  leave?: () => void
  inSheet?: boolean
}) {
  const sends = use(TvSends)
  // Only Android phones always offer the app. Keep the button's natural
  // flex size from first paint, without a focus or tap target while it loads.
  const pending = !inSheet && sends?.pending === title.household
  if (!sends || (!pending && sends.offered !== title.household)) return null
  return (
    <Button
      variant="secondary"
      disabled={pending}
      aria-hidden={pending || undefined}
      className={cx(
        inSheet ? 'min-h-12 w-full' : 'min-h-control-lg max-[559px]:grow',
        pending && 'invisible hidden [[data-finder-app]_&]:inline-flex',
      )}
      onClick={() => {
        leave?.()
        sends.send(title, accepted)
      }}
    >
      Assistir na TV
    </Button>
  )
}
