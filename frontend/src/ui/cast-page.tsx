import { titleLine } from '@filmes/finder/title-card'
// `/transmitir` (#4030): the title that plays in the app, opened in Chrome from
// its point. One tap casts it to a Chromecast, by Finder's receiver (#4029),
// and the page is then its remote.
import type { FilmPage } from '@filmes/engine'
import type { TvTitle } from '@filmes/finder/live'
import { acceptPlaybackTerms } from '@filmes/finder/web-player'
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { BrowserLink, Viewer } from './browser-link'
import { useCastDevice } from './cast-device'
import { castLink } from './cast-link'
import type { CastContext } from './cast-sender'
import { Button } from './ds/button'
import { HandDialog } from './hand-to-tv'
import type { Shown } from './handing'
import { TextColumn } from './legal-page'
import { PlaybackTerms } from './playback-terms'
import { sending, type Sent } from './sending'
import { loadRemote } from './use-hand-to-tv'

const TvRemote = lazy(loadRemote)

export type CastPageProps = {
  page: FilmPage
  /** What the address names, with the point until it was cast. */
  title: TvTitle
  person: string
  /** The id of Finder's receiver. */
  receiver: string
  /** The Chromecast has it: from now on the server knows the point better
   * than the address. */
  sent: () => void
}

/** The title as the player says it, and the Casa of hers that plays it. */
function whatPlays(page: FilmPage, title: TvTitle) {
  const { film, episodeId, season, episode } = title
  const details = { title: titleLine(page) }
  const { playbackPosition, episodePlayback } = page.viewer ?? {}
  if (episodeId === undefined)
    return {
      sent: { film, details } as Sent,
      household: playbackPosition?.household,
    }
  const code = [...page.seasons, ...(page.placeholders ?? [])]
    .flatMap(({ episodes }) => episodes)
    .find((each) => each.episode === episodeId)?.code
  return {
    sent: {
      film,
      details,
      episode: { episodeId, season, episode, code: code ?? '' },
    } as Sent,
    code: code ?? undefined,
    household: episodePlayback?.households[`${season}:${episode}`],
  }
}

type Hears = {
  named: () => { title: string; code?: string }
  show: (shown?: Shown) => void
  /** The Cast session this browser already had, while it `resumes`. */
  found: (connection: BrowserLink) => void
  resumes: () => boolean
  ended: () => void
}
/** The connection to the Chromecast, and what sends a title by it. */
function chromecast(viewer: Viewer, context: CastContext, hears: Hears) {
  const through = castLink(viewer, context, hears.named)
  const { connection } = through
  const hand = sending(
    viewer,
    {
      show: hears.show,
      offer(open) {
        const [there] = connection.link.state().tvs ?? []
        if (!open || !there || !hears.resumes()) return
        hears.found(connection)
        connection.link.control(there.id)
      },
    },
    through,
  )
  const ends = connection.ends?.(hears.ended)
  return {
    ...hand,
    rest() {
      ends?.()
      hand.rest()
    },
  }
}

/** The connection while the page is open: what stands over the page, and the
 * remote once it has a title. */
function useCasting(
  viewer: Partial<Viewer>,
  context: CastContext | null | undefined,
  { sent, position }: { sent: Sent; position: number | undefined },
  accepted: () => void,
) {
  const { household, person } = viewer
  const [shown, show] = useState<Shown>()
  const [remote, setRemote] = useState<BrowserLink>()
  const [over, setOver] = useState(false)
  const current = useRef<ReturnType<typeof chromecast>>(undefined)
  // Opened again after it cast, the session it left is still this browser's.
  const resumes = useRef(position === undefined)
  const named = useEffectEvent(() => ({
    title: sent.details?.title ?? '',
    ...(sent.episode?.code && { code: sent.episode.code }),
  }))
  useEffect(() => {
    if (!context || household === undefined || person === undefined) return
    const hand = chromecast({ household, person }, context, {
      named: () => named(),
      show,
      resumes: () => resumes.current,
      found(connection) {
        resumes.current = false
        setRemote(connection)
      },
      ended() {
        setRemote(undefined)
        setOver(true)
      },
    })
    current.current = hand
    return () => {
      current.current = undefined
      hand.rest()
    }
  }, [context, household, person])
  /** From the tap itself: Chrome opens its choice of device in no other. */
  function start() {
    resumes.current = false
    setOver(false)
    const then = (connection: BrowserLink) => {
      setRemote(connection)
      accepted()
    }
    void current.current?.send(sent, then, position)
  }
  return {
    shown,
    remote,
    over,
    start,
    answer: (id: number) => current.current?.answer(id),
    cancel: () => current.current?.cancel(),
    close: () => setRemote(undefined),
  }
}

/** What the page says of casting from here. */
export type CastState =
  | 'looking'
  /** No Casa of hers plays it. */
  | 'no_household'
  /** This browser does not cast. */
  | 'no_cast'
  | 'no_device'
  | 'ready'

const SAYS: Record<CastState, string> = {
  looking: 'Procurando um Chromecast…',
  no_household:
    'Nenhuma Casa sua toca este título agora. Confira se a reprodução está liberada e se há um serviço de debrid na página da Casa.',
  no_cast:
    'Este navegador não transmite para o Chromecast. Abra esta página no Chrome, num celular Android ou num computador. Se você já está no Chrome, confira a conexão e recarregue a página.',
  no_device:
    'Nenhum Chromecast apareceu ainda. Confira se ele está ligado e no mesmo Wi-Fi que este aparelho.',
  ready:
    'Toque em Transmitir e escolha o seu Chromecast. Depois, esta página vira o controle.',
}

export function CastView({
  name,
  code,
  state,
  over = false,
  start,
  remote,
  children,
}: {
  name: string
  code?: string | undefined
  state: CastState
  /** The Chromecast ended what it played. */
  over?: boolean
  start: () => void
  /** The remote, in the place of the button. */
  remote?: ReactNode
  /** What stands over the page. */
  children?: ReactNode
}) {
  const offers = state !== 'no_cast' && state !== 'no_household'
  return (
    <TextColumn
      title={name}
      lead={[code, 'Transmitir para o Chromecast'].filter(Boolean).join(' · ')}
    >
      {remote || (
        <div className="flex flex-col items-start gap-4">
          <div role="status" className="flex flex-col gap-1 text-body-m">
            {over && <p>A transmissão terminou.</p>}
            <p className="max-w-[60ch] text-pretty">{SAYS[state]}</p>
          </div>
          {offers && (
            <Button
              variant="primary"
              size="lg"
              className="max-w-md"
              disabled={state !== 'ready'}
              onClick={start}
            >
              Transmitir
            </Button>
          )}
        </div>
      )}
      {children}
    </TextColumn>
  )
}

function stateOf(
  household: string | undefined,
  { context, device }: ReturnType<typeof useCastDevice>,
): CastState {
  if (household === undefined) return 'no_household'
  if (context === null) return 'no_cast'
  if (!context) return 'looking'
  return device ? 'ready' : 'no_device'
}

const CastRemote = ({
  connection,
  close,
}: {
  connection: BrowserLink
  close: () => void
}) => (
  <Suspense fallback={<p role="status">Abrindo o controle…</p>}>
    <TvRemote {...connection.viewer} connection={connection} close={close} />
  </Suspense>
)

export function CastPage({
  page,
  title,
  person,
  receiver,
  sent: accepted,
}: CastPageProps) {
  const { sent, code, household } = whatPlays(page, title)
  const cast = useCastDevice(receiver)
  const casting = useCasting(
    { household, person },
    cast.context,
    { sent, position: title.position },
    accepted,
  )
  const [terms, setTerms] = useState<'pending' | 'asked' | undefined>(
    page.viewer?.playbackTerms && 'pending',
  )
  const { remote, shown } = casting
  return (
    <CastView
      name={titleLine(page)}
      code={code}
      state={stateOf(household, cast)}
      over={casting.over}
      // The Chromecast would refuse to play as her (#2611).
      start={() => (terms ? setTerms('asked') : casting.start())}
      remote={
        remote && <CastRemote connection={remote} close={casting.close} />
      }
    >
      {shown && (
        <HandDialog
          shown={shown}
          answer={casting.answer}
          cancel={casting.cancel}
        />
      )}
      {household !== undefined && (
        <PlaybackTerms
          open={terms === 'asked'}
          people={[{ person }]}
          onAccept={(version, who) =>
            acceptPlaybackTerms({ household }, version, who)
          }
          // Her next tap casts: Chrome refuses one from before the answer.
          onAccepted={() => setTerms(undefined)}
          onDecline={() => setTerms('pending')}
        />
      )}
    </CastView>
  )
}
