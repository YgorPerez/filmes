// Assistir na TV (#4023), on a title's page: beside its play and in the menu
// of each episode, only while Finder is open on a TV that remembers this
// browser. What it needs loads after the page (`sending.ts`).
import type { FilmPage } from '@filmes/engine'
import { acceptPlaybackTerms } from '@filmes/finder/web-player'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { BrowserLink } from './browser-link'
import { Button } from './ds/button'
import { HandDialog, loadRemote } from './hand-to-tv'
import type { Shown } from './handing'
import { PlaybackTerms } from './playback-terms'
import type { Accepted, sending, Sent } from './sending'

const loadSending = () => import('./sending')

type Sends = {
  /** The Casa with a TV open. */
  offered?: string
  /** Without `accepted`, `remote` is what comes of it. */
  send: (title: Sent, accepted?: Accepted) => void
  /** The TV that has an episode of the page, for `show-on-tv.tsx`. */
  remote?: BrowserLink
  setRemote: (connection?: BrowserLink) => void
}
export const TvSends = createContext<Sends | undefined>(undefined)

/** The Casa that plays the page's title. */
const householdOf = ({ viewer }: FilmPage) =>
  viewer?.playbackPosition?.household ??
  Object.values(viewer?.episodePlayback?.households ?? {})[0]

/** The connection while the page is open, whether it has a TV, and what
 * stands over the page. */
function useSending(household?: string, person?: string) {
  const [offered, setOffered] = useState(false)
  const [shown, show] = useState<Shown>()
  const current = useRef<ReturnType<typeof sending>>(undefined)
  useEffect(() => {
    if (household === undefined || person === undefined) return
    const shut = new AbortController()
    let open = false
    // Offline, or a page of before a deploy: there is no TV to offer.
    const without = () => undefined
    function offer(now: boolean) {
      open = now
      if (!now) return setOffered(false)
      // The question and the remote come first: a tap needs both.
      loadRemote().then(() => {
        if (open && !shut.signal.aborted) setOffered(true)
      }, without)
    }
    loadSending().then((loaded) => {
      if (shut.signal.aborted) return
      current.current = loaded.sending({ household, person }, { offer, show })
    }, without)
    return () => {
      shut.abort()
      current.current?.rest()
      current.current = undefined
      setOffered(false)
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
  const household = householdOf(page)
  const person = page.viewer?.person
  const { offered, shown, current } = useSending(household, person)
  const [accepts, setAccepts] = useState(!page.viewer?.playbackTerms)
  /** What waits for her to accept the Termos de reprodução. */
  const [waiting, setWaiting] = useState<() => void>()
  const [remote, setRemote] = useState<BrowserLink>()
  const send = useCallback(
    (title: Sent, accepted: Accepted = setRemote) => {
      const go = () => void current.current?.send(title, accepted)
      // The TV would refuse to play as her (#2611).
      if (accepts) go()
      else setWaiting(() => go)
    },
    [accepts, current],
  )
  const sends = useMemo(
    () => ({
      offered: offered ? household : undefined,
      send,
      remote,
      setRemote,
    }),
    [offered, household, send, remote],
  )
  return (
    <TvSends value={sends}>
      {children}
      {shown && (
        <HandDialog
          shown={shown}
          answer={(id) => current.current?.answer(id)}
          cancel={() => current.current?.cancel()}
        />
      )}
      {household !== undefined && person !== undefined && (
        <PlaybackTerms
          open={waiting !== undefined}
          people={[{ person }]}
          onAccept={(version, who) =>
            acceptPlaybackTerms({ household }, version, who)
          }
          onAccepted={() => {
            setAccepts(true)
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
  if (!sends || sends.offered !== title.household) return null
  return (
    <Button
      variant="secondary"
      className={
        inSheet ? 'min-h-12 w-full' : 'min-h-control-lg max-[559px]:grow'
      }
      onClick={() => {
        leave?.()
        sends.send(title, accepted)
      }}
    >
      Assistir na TV
    </Button>
  )
}
