import { Modal } from './ds/modal'
import { resolutionLabel } from '@filmes/finder/source-details'
import { titleLine } from '@filmes/finder/title-card'
import { siteFetch } from '@filmes/finder/web-profile'
import { useWait } from './player-loading'
import { pacedSave } from './paced-save'
import { WholePlayer } from './whole-player'
import type { FinderPlayerProps } from './finder-player'
import type { Searching } from './player-loading-screen'
import { onDemand, useArrived } from './ds/on-demand'
import { whenRests } from './when-rests'
import type { BrowserLink } from './browser-link'
import { comingTo, takesEpisode } from './from-tv'
import { SendToTv } from './send-to-tv'
import { TvSends } from './tv-sends'
import {
  lazy,
  Suspense,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  PairedDownload,
  type DownloadPreview,
} from '@filmes/finder/paired-download'
import type { FilmPageWatch } from '@filmes/engine'
import { ViewerRating } from '@filmes/finder/screens'
import { clockText, type TvTitle } from '@filmes/finder/live'
import { titleWord } from '@filmes/engine/title-word'
import { startOverLabel } from '@filmes/finder/title-page'
import { episodePlayLabel } from '@filmes/finder/play-labels'
import {
  acceptPlaybackTerms,
  useAudioMarkers,
  usePlayer,
  saveSubtitleAppearance,
  useCountdown,
  useEarlySources,
  useViewing,
  useWithheld,
  type FilmPlayerProps,
  type Source,
  type SpeechReader,
} from '@filmes/finder/web-player'
import { PlaybackTerms } from './playback-terms'
import { type MediaLook, SuppliedMedia } from './supplied-media'
import { FailureOptions } from './failure-options'
import { endingFailure, refusedSwitch, type Failure } from './failure-ways'
import { FailedPlayer, PlayingFailure, RefusedOverFilm } from './player-failure'
import { focusPlayer } from './player-frame'
import { useMotorInstall, type MotorInstall } from './motor-install'
import { FirstMotorOffer } from './motor-offer'
import { PlayIcon } from './ds/icons'
import { NextEpisodeCard } from './next-episode-card'
import { StarScale } from './ds/star-scale'
import { feedbackPath } from '#/content/paths'
import { brDay } from '#/content/form-fields'
import { WATCH_TEXT_MAX } from '#/content/person-action'
import { buttonClass, HEAD_COLUMN } from './ds/button-class'
import { cx } from './ds/cx'
import { TextField } from './ds/field'
import { TextArea } from './ds/text-area'
import { Button, BusyLabel } from './ds/button'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { filmActionSubmit } from '#/content/gallery'
import { REMOVE_CONTINUE } from '@filmes/finder/remove-continue'
import { FILM_WATCH } from './watch-labels'
import { removeFromContinue } from '#/content/continue-watching'

// The watch of her Nota (#1742, map #1740): a Nota given on the page is a watch of today in her Histórico; under the scale
// she says another day (dd/mm/aaaa, as the Diário asks it, never the browser's date field) or "Não lembro", "Já tinha visto
// antes" for a first watch here of a film she had seen, what she thought with its spoiler mark, and "Só eu". The form posts
// `acao=vez` with the Nota's fato_id, which the edit keeps. Only a Nota of her file has it: an import's watch is not hers to
// edit.

export function FilmWatchForm({
  action,
  id,
  watch,
}: {
  /** Where the film page's forms post. */
  action: string
  /** Her Nota's fato_id. */
  id?: string
  watch?: FilmPageWatch
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      action={action}
      label={FILM_WATCH.title}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <h3 className="text-title-s">{FILM_WATCH.title}</h3>
          <input type="hidden" name="acao" value={id ? 'vez' : 'registrar'} />
          {id && <input type="hidden" name="id" value={id} />}
          <WatchDate watch={watch} />
          <TextArea
            name="achou"
            rows={3}
            maxLength={WATCH_TEXT_MAX}
            label={FILM_WATCH.text}
            hint={FILM_WATCH.textHint}
            defaultValue={watch?.text ?? ''}
          />
          <div className="flex flex-wrap gap-2">
            <Option name="spoiler" defaultChecked={watch?.spoiler}>
              {FILM_WATCH.spoiler}
            </Option>
            <Option name="so-eu" defaultChecked={watch?.private}>
              {FILM_WATCH.onlyMe}
            </Option>
          </div>
          <p className="text-caption text-fg-2">{FILM_WATCH.onlyMeHint}</p>
          <div>
            <Button type="submit" disabled={busy} variant="secondary">
              <BusyLabel
                busy={busy}
                label={FILM_WATCH.save}
                pending={FILM_WATCH.saving}
              />
            </Button>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

function ViewingPrompt({
  viewing,
}: {
  viewing: ReturnType<typeof useViewing>
}) {
  return (
    <>
      {viewing.message && <p role="status">{viewing.message}</p>}
      {viewing.retry && (
        <Button variant="quiet" onClick={() => void viewing.record()}>
          Registrar de novo
        </Button>
      )}
      {viewing.viewer && (
        <div className="w-full" inert={viewing.saving}>
          <ViewerRating
            viewer={viewing.viewer}
            scale={(label) => (
              <StarScale
                label={label}
                onRate={(rating) => void viewing.record(rating)}
              />
            )}
            skip={(label) => (
              <Button variant="quiet" onClick={viewing.skip}>
                {label}
              </Button>
            )}
          />
        </div>
      )}
    </>
  )
}

function WatchDate({ watch }: { watch?: FilmPageWatch }) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-[200px]">
          <TextField
            name="dia"
            label={FILM_WATCH.day}
            hint={FILM_WATCH.dayHint}
            inputMode="numeric"
            autoComplete="off"
            placeholder={FILM_WATCH.dayFormat}
            pattern="\d{1,2}/\d{1,2}/\d{4}"
            defaultValue={watch?.watched ? brDay(watch.watched) : ''}
          />
        </div>
        <Option name="nao-lembro" defaultChecked={watch?.watched === null}>
          {FILM_WATCH.forgot}
        </Option>
      </div>
      <div className="self-start">
        <Option name="revisto" defaultChecked={watch?.rewatch}>
          {FILM_WATCH.rewatch}
        </Option>
      </div>
    </>
  )
}

// The skin (#1939) and its engines load only when a play is on its way.
const wholePlayer = onDemand<FinderPlayerProps>(
  async () => (await import('./finder-player')).default,
)
const searching = onDemand<ComponentProps<typeof Searching>>(
  async () => (await import('./player-loading-screen')).Searching,
)

/** What a play needs before its tap: its sources, once the page is open for a
 * second (#3241), and the loading screen, once the browser rests, to stand
 * with the tap (#4827). The player, far heavier, still waits for the press
 * (`pressed`). */
export function useEarlyPlay(
  props: FilmPlayerProps | undefined,
  playing: boolean,
) {
  useEarlySources(props, playing)
  const waits = props !== undefined && !playing
  useEffect(() => {
    if (!waits) return
    // One that does not come is asked for again by the play, which says why.
    return whenRests(() => void searching.preload().catch(() => undefined))
  }, [waits])
}

const bringPlayer = () =>
  // One that does not come is asked for again by the play, which says why.
  void wholePlayer.preload().catch(() => undefined)

/** Asks for the player as the finger or the key goes down on a button that
 * plays (#4827): the time until it comes up is the player's to load, and its
 * click has that much less to do. */
const pressed = {
  onPointerDown: bringPlayer,
  onKeyDown: ({ key }: { key: string }) => {
    if (key === 'Enter' || key === ' ') bringPlayer()
  },
}

/** The loading screen's place, empty until its chunk arrives. */
function LoadingPlace(props: ComponentProps<typeof Searching>) {
  const arrived = useArrived(searching)
  const empty = <div className="aspect-video w-full rounded-md bg-sunken" />
  return arrived ? searching.draw(arrived === 'now', props, empty) : empty
}

/** The player, or its loading screen until its chunk arrives. */
function PlayerPlace(props: FinderPlayerProps) {
  const arrived = useArrived(wholePlayer)
  const loading = <LoadingPlace {...props} />
  return arrived ? wholePlayer.draw(arrived === 'now', props, loading) : loading
}

/** The player from the tap on (#3237): its loading screen while its chunk
 * arrives, then the player, which goes on with the same game and panel. */
function OpenedPlayer({
  failed,
  onRefused,
  ...props
}: Omit<FinderPlayerProps, 'wait'> & {
  /** Voz is open and says what `refused` does. */
  onRefused: () => void
  /** What the picture shows once the play ended without a film (#3777). */
  failed?: ReactNode
}) {
  const wait = useWait()
  const { fail } = wait
  const { resumes, video } = props.player
  const over = failed !== undefined
  useEffect(() => {
    if (over) fail()
  }, [over, fail])
  const inVoice =
    props.refused !== undefined &&
    wait.panel?.kind === 'voice' &&
    props.player.selectedSource !== undefined
  const heard = useEffectEvent(onRefused)
  useEffect(() => {
    if (inVoice) heard()
  }, [inVoice])
  return (
    <WholePlayer
      plays={(opening) => (opening ? resumes() : video()?.paused === false)}
      covered={over || wait.panel !== undefined}
    >
      {failed ?? <PlayerPlace key={props.film} {...props} wait={wait} />}
    </WholePlayer>
  )
}

/** Saves the Aparência da legenda Legenda picks, once a slider rests. */
function useAppearanceSave(props: FilmPlayerProps) {
  /** Whose look the profile did not keep. */
  const [unsaved, setUnsaved] = useState<string>()
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })
  const [send] = useState(() =>
    pacedSave(async (pick: { target: FilmPlayerProps; appearance: object }) => {
      const ok = await saveSubtitleAppearance(pick.target, pick.appearance)
      setUnsaved(ok ? undefined : pick.target.person)
    }),
  )
  const save = useCallback(
    (appearance: object) => send({ target: latest.current, appearance }),
    [send],
  )
  const notice = unsaved !== undefined && unsaved === props.person && (
    <p role="status">
      A aparência da legenda vale só para esta reprodução. Não foi possível
      salvar no perfil.
    </p>
  )
  return { save, notice }
}

async function sendSharedRating(
  { shared, film, person, household }: FilmPlayerProps,
  rating: number,
) {
  if (!shared) return false
  try {
    const response = await siteFetch('/api/casa/sessao-contar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: shared.session,
        film,
        person,
        household,
        attendees: shared.viewers.map((v) => v.person),
        rating,
      }),
    })
    return response.ok
  } catch {
    return false
  }
}

export function AfterFilm(props: FilmPlayerProps) {
  const { responseSession, shared, person, details } = props
  const [closed, dismiss] = useState(false)
  const [status, show] = useState<'ready' | 'saving' | 'saved' | 'failed'>(
    'ready',
  )
  if (closed || (!responseSession && !shared?.session)) return null
  const viewer = shared?.viewers.find((v) => v.person === person)
  async function tell(rating: number) {
    show('saving')
    show((await sendSharedRating(props, rating)) ? 'saved' : 'failed')
  }
  if (status === 'saved') return <p role="status">Resposta gravada.</p>
  return (
    <section className="grid gap-2">
      <p>{details && titleLine(details)}</p>
      {responseSession ? (
        <a
          className={buttonClass({ variant: 'secondary' })}
          href={feedbackPath(responseSession)}
        >
          Contar como foi
        </a>
      ) : (
        viewer && (
          <details>
            <summary>Contar como foi</summary>
            <div inert={status === 'saving'}>
              <StarScale
                label={'Nota de ' + viewer.name}
                onRate={(rating) => void tell(rating)}
              />
            </div>
            {status === 'failed' && (
              <p role="alert">Não deu para gravar. Tente de novo.</p>
            )}
          </details>
        )
      )}
      <Button variant="quiet" onClick={() => dismiss(true)}>
        Agora não
      </Button>
    </section>
  )
}

/** What the player says once the episode or the film is over. */
function seenLine(
  player: ReturnType<typeof usePlayer>,
  viewing: ReturnType<typeof useViewing>,
  playback: FilmPlayerProps,
) {
  if (player.finished) return 'Episódio visto.'
  // Without a retry there is nothing to press: only the line.
  return playback.episode && !viewing.retry && viewing.message
}

function Seen({
  slot,
  children,
}: {
  slot?: HTMLElement | null
  children: ReactNode
}) {
  if (!slot) return <p role="status">{children}</p>
  return createPortal(<span role="status">{children}</span>, slot)
}

function ViewingOutcome({
  player,
  viewing,
  playback,
  slot,
}: {
  player: ReturnType<typeof usePlayer>
  viewing: ReturnType<typeof useViewing>
  playback: FilmPlayerProps
  slot?: HTMLElement | null
}) {
  if (
    player.ended &&
    !playback.episode &&
    (playback.responseSession || playback.shared?.session)
  )
    return <AfterFilm {...playback} />
  const seen = seenLine(player, viewing, playback)
  if (seen) return <Seen slot={slot}>{seen}</Seen>
  return <ViewingPrompt viewing={viewing} />
}

/** The speech of what plays, read by the page only when a subtitle is synced
 * by the audio (#2641): Mediabunny and the WASM detector load then. */
const readSpeech: SpeechReader = (request) =>
  import('./speech-reading').then((reading) => reading.readSpeech(request))

/** What the player offers besides Assistir, in the page's ⋯ (#2948: `slot`,
 * null until it is drawn), never under the video (#3186). */
const Extras = ({
  slot,
  children,
}: {
  slot: HTMLElement | null | undefined
  children: ReactNode
}) => (slot ? createPortal(children, slot) : null)

/** Draws an episode's picture, with its play button. */
type Still = (play?: () => void) => ReactNode

export type FilmPlayerSlots = {
  discuss?: () => void
  /** Where her own media and the download go (`Extras`). */
  extras?: HTMLElement | null
  /** How that place draws them. */
  extrasLook?: MediaLook
  /** An episode's card: its picture, whose place the video takes. */
  still?: Still
  /** Where the card says the episode was seen, on a line it already has. */
  outcome?: HTMLElement | null
  /** Her own file or link took the picture's place. */
  onSupplied?: () => void
}

/** Once the × closed the player, the focus goes to the play button that comes
 * back in its place. Nothing scrolls. */
function useFocusOnClose(
  root: RefObject<HTMLDivElement | null>,
  left: ReturnType<typeof usePlayer>['left'],
) {
  useEffect(() => {
    // The TV's remote took the player's place, and the focus with it.
    if (left && !left.onTv)
      root.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [root, left])
}

/** From the whole screen, to what the page has under it. */
function showOptions(root: HTMLElement | null) {
  const options = root?.querySelector<HTMLElement>('#player')
  options?.scrollIntoView({ block: 'start' })
  options?.focus({ preventScroll: true })
}

/** Whether there is a player, or what `ended` its play in its picture
 * (#3777), and what its place in the page does as it leaves. */
function usePlace(player: ReturnType<typeof usePlayer>) {
  // A Fonte she tries from the list waits there, not in a player.
  const opened = player.source
    ? !player.failure?.mediaFailed
    : player.pending && !player.torrents
  const ended = opened ? undefined : endingFailure(player)
  const root = useRef<HTMLDivElement>(null)
  useFocusOnClose(root, player.left)
  const close = () => {
    // A failure's list of torrents goes too: the page is as before the play.
    player.dismissFailure()
    player.leave()
  }
  // Back to a page the browser kept whole, its film with it, does not start
  // it (#3912).
  const comeBack = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (persisted && (opened || ended)) close()
  })
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => comeBack(event)
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])
  return { opened, ended, root, close }
}

/** A change of source that failed while the film goes on (#3777): `over` it,
 * and `under` it in the page once the picture, or Voz, has said it. */
function useRefused(
  player: ReturnType<typeof usePlayer>,
  opened: boolean,
  { household, episode }: FilmPlayerProps,
) {
  const refused = opened ? refusedSwitch(player) : undefined
  const [heard, setHeard] = useState<Failure>()
  if (!refused || refused === heard)
    return { under: refused, over: undefined, hear: () => undefined }
  return {
    under: undefined,
    over: (
      <RefusedOverFilm
        player={player}
        failure={refused}
        household={household}
        episode={episode?.code}
        gone={setHeard}
      />
    ),
    hear: () => setHeard(refused),
  }
}

const TvRemote = lazy(() => import('./tv-remote'))

/** The remote of the TV the film went on on (#3768), where the player was, which
 * may be off the screen. */
export const RemoteInPlace = ({
  below,
  ...props
}: ComponentProps<typeof TvRemote> & {
  /** What failed here stands over it, and stays in view. */
  below: boolean
}) => (
  <Suspense fallback={<p role="status">Abrindo o controle…</p>}>
    <div
      className="w-full scroll-mt-22"
      ref={(place) => {
        if (!below) place?.scrollIntoView({ block: 'nearest' })
      }}
    >
      <TvRemote {...props} />
    </div>
  </Suspense>
)

type RemoteHere = ReturnType<typeof useState<BrowserLink>>

/** Whether the Chromecast it was on ended its session (#4029), and how another
 * TV takes its place. */
function useCastOver([onTv, setOnTv]: RemoteHere) {
  const [castOver, setCastOver] = useState(false)
  useEffect(
    () =>
      onTv?.ends?.(() => {
        setCastOver(true)
        setOnTv(undefined)
      }),
    [onTv, setOnTv],
  )
  const accepted = useCallback(
    (connection: BrowserLink) => {
      setCastOver(false)
      setOnTv(connection)
    },
    [setOnTv],
  )
  return { castOver, accepted }
}
const CastOver = () => <p role="status">A transmissão terminou.</p>

/** Ver na TV (#3768): who watches, for the player to send the film as, and the
 * remote once the TV has it. A play that failed here (#3777) leaves the title
 * on the TV: the remote stands under what it says. */
function useOnTv(
  { household, person, ...props }: FilmPlayerProps,
  { comeAndPlay }: Pick<ReturnType<typeof usePlayer>, 'comeAndPlay'>,
  { opened, failed }: { opened: boolean; failed: boolean },
  [onTv, setOnTv]: RemoteHere,
  root: RefObject<HTMLDivElement | null>,
) {
  const { castOver, accepted } = useCastOver([onTv, setOnTv])
  const handed = useMemo(
    () => ({ viewer: { household, person }, accepted }),
    [household, person, accepted],
  )
  const comes = useEffectEvent(comeAndPlay)
  const waits = props.idle ? undefined : props.episode?.episodeId
  useEffect(
    () => (waits ? takesEpisode(waits, () => comes()) : undefined),
    [waits],
  )
  /** Ver aqui (#3767): this title, or another episode of the page's show. */
  function here({ film, episodeId }: TvTitle) {
    if (film !== props.film) return false
    if (episodeId === props.episode?.episodeId) {
      comeAndPlay()
      return true
    }
    if (!episodeId || !props.advance) return false
    setOnTv(undefined)
    props.advance(episodeId)
    return true
  }
  const remote =
    !opened &&
    (onTv ? (
      <RemoteInPlace
        {...handed.viewer}
        below={failed}
        connection={onTv}
        here={here}
        close={() => {
          flushSync(() => setOnTv(undefined))
          // Fechar was under the focus: the play button takes it.
          root.current?.querySelector('button')?.focus()
        }}
      />
    ) : (
      castOver && <CastOver />
    ))
  return { handed, remote }
}

/** Assistir na TV (#4023), of a film: an episode has it in its card. */
const FilmToTv = ({
  accepted,
  ...title
}: FilmPlayerProps & { accepted: (connection: BrowserLink) => void }) =>
  !title.episode && <SendToTv title={title} accepted={accepted} />

/** The install of the Motor from this player (#4919), which starts nothing here
 * while a TV has the title. */
function useInstall(
  player: ReturnType<typeof usePlayer>,
  ended: Failure | undefined,
  onTv: BrowserLink | undefined,
) {
  // An episode's is the page's (`show-on-tv.tsx`).
  const sentOn = use(TvSends)?.remote
  return useMotorInstall(player, ended, Boolean(onTv ?? sentOn))
}

/** The Motor's offer while a film is in the player, but for her own file, which
 * needs none (#4919). */
function MotorUnderPlayer({
  opened,
  source,
  install,
  root,
}: {
  opened: boolean
  source?: Source
  install: MotorInstall
  root: RefObject<HTMLDivElement | null>
}) {
  if (!opened || source?.supplied) return null
  return (
    <FirstMotorOffer
      install={install}
      declined={() =>
        focusPlayer(root.current?.querySelector<HTMLElement>('[data-whole]'))
      }
    />
  )
}

function QualityOffer({
  offer,
}: {
  offer: ReturnType<typeof usePlayer>['qualityOffer']
}) {
  const automatic = useRef<HTMLButtonElement>(null)
  if (!offer) return null
  const quality = resolutionLabel(offer.height)
  return (
    <Modal
      open
      look="question"
      label="Qualidade indisponível"
      initialFocus={automatic}
      onClose={offer.dismiss}
    >
      <div className="flex flex-col gap-3 p-5">
        <h2 className="text-title-m">Nenhuma fonte em {quality} abriu.</h2>
        <p>Na qualidade automática, o Finder pode tentar outras resoluções.</p>
        <Button size="lg" ref={automatic} onClick={offer.accept}>
          Usar qualidade automática
        </Button>
        <Button size="lg" variant="secondary" onClick={offer.dismiss}>
          Manter {quality}
        </Button>
      </div>
    </Modal>
  )
}

export function FilmPlayer({
  fullWidth,
  extras,
  still,
  extrasLook: look = still ? 'sheet' : 'menu',
  outcome,
  onSupplied,
  discuss,
  ...props
}: FilmPlayerProps & FilmPlayerSlots & { fullWidth?: boolean }) {
  const viewing = useViewing(props)
  const onTv = useState<BrowserLink>()
  const [fromTv] = useState(() => comingTo(props, onTv[1]))
  const player = usePlayer({ ...props, fromTv }, viewing.progress, readSpeech)
  // An episode's player is there only once she picked it: its page looks.
  useEarlyPlay(
    props.episode ? undefined : props,
    player.pending || player.source !== undefined,
  )
  const removal = playbackActions(props, player.left)
  const { source } = player
  const markers = useAudioMarkers(props, source)
  const { save: saveAppearance, notice } = useAppearanceSave(props)
  const { profile } = player.viewing
  const { opened, ended, root, close } = usePlace(player)
  const install = useInstall(player, ended, onTv[0])
  const episode = props.episode?.code
  const refused = useRefused(player, opened, props)
  const { handed, remote } = useOnTv(
    props,
    player,
    { opened, failed: ended !== undefined },
    onTv,
    root,
  )
  return (
    <div
      ref={root}
      data-playing={source || player.pending ? true : undefined}
      className="flex w-full flex-col items-start gap-3"
    >
      {(opened || ended) && (
        <OpenedPlayer
          key={props.film}
          film={props.film}
          source={source}
          player={player}
          profile={profile}
          onAppearance={saveAppearance}
          details={props.details}
          episode={props.episode}
          advance={props.advance}
          ended={player.ended}
          markers={markers}
          overlay={nextOffer(player, profile.autoplay, props, discuss)}
          onRefused={refused.hear}
          refused={refused.over}
          failed={
            ended && (
              <FailedPlayer
                player={player}
                failure={ended}
                details={props.details}
                household={props.household}
                advance={props.advance}
                episode={episode}
                install={install}
                showOptions={() => showOptions(root.current)}
                close={close}
              />
            )
          }
          tv={handed}
        />
      )}
      <QualityOffer offer={player.qualityOffer} />
      {remote}
      {!opened && !ended && still?.(() => void player.play(0))}
      {notice}
      <MotorUnderPlayer
        opened={opened}
        source={source}
        install={install}
        root={root}
      />
      {(opened || ended || !still) && (
        <UnderPlayer
          install={install}
          fullWidth={fullWidth}
          player={player}
          ended={ended}
          refused={refused.under}
          household={props.household}
          episode={episode}
          anime={props.details?.anime}
          tv={<FilmToTv {...props} accepted={onTv[1]} />}
          {...removal}
        />
      )}
      <Extras slot={extras}>
        <SuppliedMedia
          playing={source?.url}
          look={look}
          supply={(url) => {
            player.supply(url)
            onSupplied?.()
          }}
        />
        {/* An episode's sheet has its own, before the player is there. */}
        {!still && <PhoneDownload {...props} look={look} />}
      </Extras>
      <ViewingOutcome
        player={player}
        viewing={viewing}
        playback={props}
        slot={outcome}
      />
      <PlaybackTerms
        open={player.failure?.terms === true}
        people={props.shared?.viewers ?? [{ person: props.person }]}
        onAccept={(version, person) =>
          acceptPlaybackTerms(props, version, person)
        }
        onAccepted={() => {
          player.dismissFailure()
          void player.play(0)
        }}
        onDecline={player.dismissFailure}
      />
    </div>
  )
}

export function PhoneDownload({
  look,
  ...props
}: FilmPlayerProps & {
  look: MediaLook
}) {
  return (
    <PairedDownload
      season={props.episode?.season}
      key={JSON.stringify([
        props.household,
        props.person,
        props.film,
        props.episode?.episodeId,
        props.shared?.session,
      ])}
      button={(label, run) => (
        <Button
          variant={look === 'menu' ? 'menu' : 'secondary'}
          icon={look === 'menu' ? 'install' : undefined}
          className={cx(look === 'sheet' && 'min-h-12', 'w-full')}
          onClick={run}
        >
          {label}
        </Button>
      )}
      message={(text) => (
        <p role="status" className={look === 'menu' ? 'px-3 py-2' : undefined}>
          {text}
        </p>
      )}
      request={async (body) => {
        const { household, person, film, episode, shared } = props
        const result = await siteFetch(
          (shared ? '/api/casa/' : '/api/tv/') + 'baixar',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...body,
              household,
              person,
              film,
              season: episode?.season,
              episodeId: body.whole ? undefined : episode?.episodeId,
              session: shared?.session,
              attendees: shared?.viewers.map((v) => v.person),
            }),
          },
        )
        if (!result.ok) throw new Error('Phone unavailable')
        return result.json() as Promise<DownloadPreview>
      }}
    />
  )
}

/** Where play starts and, for her own film, Remover de Continuar
 * assistindo (#5188): hiding keeps the start. */
function playbackActions(
  props: FilmPlayerProps,
  /** Where she closed the player since. */
  left?: { position: number },
) {
  const start = left?.position ?? props.position
  if (props.shared || props.episode) return { start }
  const onRemove = () => removeFromContinue(props)
  return { start, onRemove }
}

/** The play button; under a player that goes on, what failed in it and the
 * torrents it was picked from; and under a failure's picture, the rest of what
 * it offers. */
function UnderPlayer({
  player,
  ended,
  refused,
  household,
  install,
  ...play
}: PlayRowProps & {
  install: MotorInstall
  player: ReturnType<typeof usePlayer>
  ended?: Failure
  refused?: Failure
  household: string
}) {
  if (ended)
    return <FailureOptions player={player} failure={ended} install={install} />
  const { source, pending, torrents } = player
  const under = torrents?.failure ?? refusedSwitch(player)
  return (
    <>
      {!pending && (!source || torrents) && (
        <PlayRow
          {...play}
          play={() => void player.play(0)}
          restart={() => void player.restart()}
        />
      )}
      {refused && (
        <PlayingFailure
          player={player}
          failure={refused}
          household={household}
          episode={play.episode}
        />
      )}
      {under && <FailureOptions player={player} failure={under} />}
    </>
  )
}

type PlayRowProps = {
  fullWidth?: boolean
  episode?: string
  /** Only on an anime film, which play names (#3189). */
  anime?: boolean
  start: number
  /** Assistir na TV (#4023), on a film's page. */
  tv?: ReactNode
  /** Remover de Continuar assistindo, true once it did (#2030). */
  onRemove?: () => Promise<boolean>
}

/** Only Assistir filme gives up native double-tap zoom. Pan and pinch stay
 * available. */
const playsFilm = (start: number, episode?: string, anime?: boolean) =>
  !start && !episode && !anime

/** Play, from where she stopped when she did, and beside it the removal. */
function PlayRow({
  fullWidth,
  episode,
  anime,
  start,
  tv,
  onRemove,
  play,
  restart,
}: PlayRowProps & { play: () => void; restart: () => void }) {
  const actions = useRef<HTMLDivElement>(null)
  return (
    <div ref={actions} className="flex w-full flex-wrap items-center gap-2">
      <div
        className={
          fullWidth
            ? HEAD_COLUMN + ' flex flex-col gap-2'
            : 'flex flex-col gap-2'
        }
      >
        <Button
          size={fullWidth ? 'lg' : 'md'}
          className={cx(
            fullWidth && 'w-full',
            playsFilm(start, episode, anime) && 'touch-manipulation',
          )}
          {...pressed}
          onClick={play}
        >
          <PlayIcon />
          {start
            ? 'Continuar de ' + clockText(start)
            : episode
              ? episodePlayLabel({ code: episode })
              : `Assistir ${titleWord({ anime }).toLowerCase()}`}
        </Button>
        {start > 0 && (
          <Button variant="secondary" {...pressed} onClick={restart}>
            {startOverLabel}
          </Button>
        )}
      </div>
      {tv}
      {onRemove && (
        <RemoveFromContinue
          resumes={start > 0}
          onRemove={onRemove}
          removed={() => actions.current?.querySelector('button')?.focus()}
        />
      )}
    </div>
  )
}

/** Beside "Continuar de": takes the film out of Continuar assistindo, here
 * and on the TV, without changing the play button. */
function RemoveFromContinue({
  resumes,
  onRemove,
  removed,
}: {
  resumes: boolean
  onRemove: () => Promise<boolean>
  removed: () => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>(
    'idle',
  )
  if (!resumes || state === 'done')
    return state === 'done' ? (
      <p role="status" className="text-body-m text-fg-2">
        {REMOVE_CONTINUE.done}
      </p>
    ) : null
  return (
    <>
      <Button
        variant="quiet"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy')
          const done = await onRemove()
          setState(done ? 'done' : 'failed')
          if (done) removed()
        }}
      >
        {REMOVE_CONTINUE.remove}
      </Button>
      {state === 'failed' && (
        <p role="alert" className="w-full text-body-m text-fg">
          {REMOVE_CONTINUE.failed}
        </p>
      )}
    </>
  )
}

type Next = NonNullable<Source['nextEpisode']>

function EpisodeGap({
  missing,
  next,
  start,
}: {
  missing: NonNullable<Next['missing']>
  next: Next
  start: () => void
}) {
  const [dismissed, setDismissed] = useState(false)
  return dismissed ? null : (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <p role="status">
        {missing.code} indisponível nesta Casa. O próximo disponível é{' '}
        {[next.code, next.title].filter(Boolean).join(' · ')}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            const row = document.getElementById(missing.episode)
            row?.scrollIntoView({ block: 'center' })
            row?.focus({ preventScroll: true })
            setDismissed(true)
          }}
        >
          Procurar {missing.code}
        </Button>
        <Button variant="secondary" onClick={start}>
          Pular para {next.code}
        </Button>
        <Button variant="secondary" onClick={() => setDismissed(true)}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}

type Discussion = { episode: string; discuss: () => void }

/** Alone, with no next episode over the picture, it leaves a small picture to
 * the controls: the page has Comentários right under it. */
function Discuss({
  discussion,
  cancel,
}: {
  discussion: Discussion
  cancel?: () => void
}) {
  return (
    <Button
      className="mb-2 @max-lg:only:hidden"
      variant="secondary"
      icon="comment"
      onClick={() => {
        cancel?.()
        discussion.discuss()
      }}
    >
      Comentar {discussion.episode}
    </Button>
  )
}

/** What comes after the episode, when there is one to go to. Comments are
 * there even on the final episode. */
function nextOffer(
  { source, ended, aired }: ReturnType<typeof usePlayer>,
  autoplay: boolean,
  props: FilmPlayerProps,
  discuss?: Discussion['discuss'],
) {
  const episode = props.episode?.code
  const discussion = discuss && episode ? { episode, discuss } : undefined
  const { nextEpisode, stillToAir } = (props.advance && source) || {}
  if (nextEpisode)
    return (
      <NextEpisode
        discussion={discussion}
        next={nextEpisode}
        autoplay={autoplay}
        player={props}
      />
    )
  return (
    <>
      {discussion && <Discuss discussion={discussion} />}
      {stillToAir && (
        <WithheldEpisode
          key={stillToAir + (ended ? ' ended' : ' credits')}
          episode={stillToAir}
          aired={aired}
          player={props}
        />
      )}
    </>
  )
}

/** Shows nothing: once the day of `episode` arrives, `NextEpisode` takes its
 * place (#4691). */
function WithheldEpisode({
  episode,
  aired,
  player,
}: {
  episode: string
  aired: (next: Next) => void
  player: FilmPlayerProps
}) {
  useWithheld(episode, player, aired)
  return null
}

function NextEpisode({
  discussion,
  next,
  autoplay,
  player,
}: {
  discussion?: Discussion
  next: Next
  autoplay: boolean
  player: FilmPlayerProps
}) {
  const { seconds, cancel, start } = useCountdown(
    next,
    autoplay && !next.missing,
    player,
  )
  const [closed, setClosed] = useState(false)
  return (
    <>
      {discussion && <Discuss discussion={discussion} cancel={cancel} />}
      {next.missing ? (
        <EpisodeGap missing={next.missing} next={next} start={start} />
      ) : (
        !closed && (
          <div className="relative">
            <NextEpisodeCard
              code={next.code}
              title={next.title}
              seconds={seconds}
              onPlay={start}
              onCancel={cancel}
              onClose={() => setClosed(true)}
            />
          </div>
        )
      )}
    </>
  )
}
