import { siteFetch } from '@filmes/finder/web-profile'
import { useWait } from './player-loading'
import type { FinderPlayerProps } from './finder-player'
import type { BrowserLink } from './browser-link'
import { comingTo } from './from-tv'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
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
import type { playbackLinks, PlaybackResume } from '@filmes/finder/handoff'
import { clockText, type TvTitle } from '@filmes/finder/live'
import { titleWord } from '@filmes/engine/title-word'
import { episodePlayLabel } from '@filmes/finder/play-labels'
import {
  POSITION_FAILURE,
  RECOVERY_LABELS,
  type RecoveryAction,
} from '@filmes/finder/playback-recovery'
import {
  acceptPlaybackTerms,
  useAudioMarkers,
  usePlayer,
  saveSubtitleAppearance,
  useCountdown,
  useEarlySources,
  useViewing,
  torrentLabel,
  TORRENT_REASONS,
  type FilmPlayerProps,
  type TorrentChoice,
  type Source,
  type SpeechReader,
  type Torrent,
} from '@filmes/finder/web-player'
import { VlcGuidance } from './vlc-guidance'
import { PlaybackTerms } from './playback-terms'
import { type MediaLook, SuppliedMedia } from './supplied-media'
import { OpenInFinder } from './continue-in-app'
import { PlayIcon } from './ds/icons'
import { useUpright } from './player-panel-shape'
import { StuckPlayer, useKeptHeight } from './stuck-player'
import { NextEpisodeCard } from './next-episode-card'
import { StarScale } from './ds/star-scale'
import { feedbackPath, AUDIO_PROFILE_PATH, signInPath } from '#/content/paths'
import { brDay } from '#/content/form-fields'
import { WATCH_TEXT_MAX } from '#/content/person-action'
import { buttonClass, HEAD_COLUMN } from './ds/button-class'
import { cx } from './ds/cx'
import { TextField } from './ds/field'
import { TextArea } from './ds/text-area'
import { FormButton, AppLink, Button, BusyLabel } from './ds/button'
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

// The skin (#1939) and its engines load only when a source arrives to play.
const FinderPlayer = lazy(() => import('./finder-player'))
const Searching = lazy(async () => ({
  default: (await import('./player-loading-screen')).Searching,
}))

/** The player from the tap on (#3237): its loading screen while its chunk
 * arrives, then the player, which goes on with the same game and panel. */
function OpenedPlayer(props: Omit<FinderPlayerProps, 'wait'>) {
  const wait = useWait()
  return (
    <Suspense
      fallback={
        <Suspense
          fallback={
            <div className="aspect-video w-full rounded-md bg-sunken" />
          }
        >
          <Searching {...props} wait={wait} />
        </Suspense>
      }
    >
      <FinderPlayer {...props} wait={wait} />
    </Suspense>
  )
}

/** Saves each Aparência da legenda Legenda picks, in the order picked. */
function useAppearanceSave(props: FilmPlayerProps) {
  const [unsaved, setUnsaved] = useState(false)
  const saving = useRef<Promise<void>>(undefined)
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })
  const save = useCallback((appearance: object) => {
    const target = latest.current
    saving.current = (saving.current ?? Promise.resolve()).then(async () => {
      const ok = await saveSubtitleAppearance(target, appearance)
      if (target.person === latest.current.person) setUnsaved(!ok)
    })
  }, [])
  const notice = unsaved && (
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
      <p>{details?.title}</p>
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

/** In an episode's card (#2976), what stands in the picture's place while
 * nothing plays: the still again, or, at the same size, what failed and the
 * ways out of it. */
function InPicture({
  player,
  still,
  children,
}: {
  player: ReturnType<typeof usePlayer>
  still: Still
  children: ReactNode
}) {
  if (!toldFailure(player) && !player.torrents)
    return still(() => void player.play(0))
  return (
    <div className="flex aspect-video w-full flex-col items-start justify-center gap-group rounded-md bg-sunken p-gutter">
      {children}
    </div>
  )
}

/** Draws an episode's picture, with its play button. */
type Still = (play?: () => void) => ReactNode

export type FilmPlayerSlots = {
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

/** Once "Fechar o player" closed the player, from its place in the page
 * (#3654), the focus goes to the play button that comes back there. Nothing
 * scrolls. */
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

/** What the page has in the place of a player at the top of the screen
 * (#3654): an episode's picture, or the row Assistir was in, and the way to
 * close it, which the small player leaves out. */
function PlaceOfPlayer({
  still,
  fullWidth,
  close,
}: {
  still?: Still
  fullWidth?: boolean
  close: () => void
}) {
  const button = (
    <Button
      variant="secondary"
      size={fullWidth ? 'lg' : 'md'}
      className={fullWidth ? 'w-full' : undefined}
      onClick={close}
    >
      Fechar o player
    </Button>
  )
  if (!still)
    return <div className={fullWidth ? HEAD_COLUMN : undefined}>{button}</div>
  return (
    <div className="relative w-full">
      {still()}
      <div className="absolute inset-0 grid place-items-center">{button}</div>
    </div>
  )
}

/** The player, in its place or, on an upright phone, at the top of the screen. */
function PlayerPlace({
  stuck,
  children,
  ...place
}: Parameters<typeof PlaceOfPlayer>[0] & {
  stuck: boolean
  children: ReactNode
}) {
  return (
    <>
      <StuckPlayer stuck={stuck}>{children}</StuckPlayer>
      {stuck && <PlaceOfPlayer {...place} />}
    </>
  )
}

/** Whether there is a player, where it is, and what its place in the page
 * does as it leaves. */
function usePlace(player: ReturnType<typeof usePlayer>) {
  // A Fonte she tries from the list waits there, not in a player.
  const opened = player.source
    ? !player.failure?.mediaFailed
    : player.pending && !player.torrents
  const stuck = useUpright()
  const root = useKeptHeight(opened && stuck)
  useFocusOnClose(root, player.left)
  // The small player was at the top of the screen; what failed is said in its
  // place, which she may have scrolled away from (#3654).
  const told = stuck && !opened && Boolean(toldFailure(player))
  useEffect(() => {
    if (told) root.current?.scrollIntoView({ block: 'nearest' })
  }, [root, told])
  return { opened, stuck, root }
}

const TvRemote = lazy(() => import('./tv-remote'))

/** The remote of the TV the film went on on (#3768), where the player was. A
 * small player was at the top of the screen, and its place may be off it. */
const RemoteInPlace = (props: ComponentProps<typeof TvRemote>) => (
  <Suspense fallback={<p role="status">Abrindo o controle…</p>}>
    <div
      className="w-full scroll-mt-22"
      ref={(place) => place?.scrollIntoView({ block: 'nearest' })}
    >
      <TvRemote {...props} />
    </div>
  </Suspense>
)

type RemoteHere = ReturnType<typeof useState<BrowserLink>>

/** Ver na TV (#3768): who watches, for the player to send the film as, and the
 * remote once the TV has it. */
function useOnTv(
  { household, person, ...props }: FilmPlayerProps,
  { comeAndPlay }: Pick<ReturnType<typeof usePlayer>, 'comeAndPlay'>,
  opened: boolean,
  [onTv, setOnTv]: RemoteHere,
  root: RefObject<HTMLDivElement | null>,
) {
  const handed = useMemo(
    () => ({ viewer: { household, person }, accepted: setOnTv }),
    [household, person, setOnTv],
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
  const remote = onTv && !opened && (
    <RemoteInPlace
      {...handed.viewer}
      connection={onTv}
      here={here}
      close={() => {
        flushSync(() => setOnTv(undefined))
        // Fechar was under the focus: the play button takes it.
        root.current?.querySelector('button')?.focus()
      }}
    />
  )
  return { handed, remote }
}

export function FilmPlayer({
  fullWidth,
  extras,
  still,
  extrasLook: look = still ? 'sheet' : 'menu',
  outcome,
  onSupplied,
  ...props
}: FilmPlayerProps & FilmPlayerSlots & { fullWidth?: boolean }) {
  const viewing = useViewing(props)
  const onTv = useState<BrowserLink>()
  const [fromTv] = useState(() => comingTo(props, onTv[1]))
  const player = usePlayer({ ...props, fromTv }, viewing.progress, readSpeech)
  // An episode's player is there only once she picked it: its page looks.
  useEarlySources(
    props.episode ? undefined : props,
    player.pending || player.source !== undefined,
  )
  const removal = useRemoval(props, player.left)
  const { source } = player
  const markers = useAudioMarkers(props, source)
  const { save: saveAppearance, notice } = useAppearanceSave(props)
  const { profile } = player.viewing
  const { opened, stuck, root } = usePlace(player)
  const inPicture = !opened && still
  const { handed, remote } = useOnTv(props, player, opened, onTv, root)
  const actions = (
    <SourceActions
      fullWidth={fullWidth}
      player={player}
      household={props.household}
      episode={props.episode?.code}
      anime={props.details?.anime}
      {...removal}
    />
  )
  return (
    <div
      ref={root}
      data-playing={source || player.pending ? true : undefined}
      className="flex w-full flex-col items-start gap-3"
    >
      {opened && (
        <PlayerPlace
          stuck={stuck}
          {...{ still, fullWidth }}
          close={player.leave}
        >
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
            overlay={nextOffer(source, profile.autoplay, props.advance)}
            tv={handed}
          />
        </PlayerPlace>
      )}
      {remote}
      {inPicture && (
        <InPicture player={player} still={inPicture}>
          {actions}
        </InPicture>
      )}
      {notice}
      {!inPicture && actions}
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
 * assistindo (#2030): once removed, it plays from the start. */
function useRemoval(
  props: FilmPlayerProps,
  /** Where she closed the player since. */
  left?: { position: number },
) {
  const [removed, setRemoved] = useState<{ left: typeof left }>()
  const start =
    removed && removed.left === left ? 0 : (left?.position ?? props.position)
  if (props.shared || props.episode) return { start }
  const onRemove = async () => {
    const done = await removeFromContinue(props)
    setRemoved(done ? { left } : undefined)
    return done
  }
  return { start, onRemove }
}

function recoveryControl(
  player: ReturnType<typeof usePlayer>,
  play: PlayRowProps,
  retry: () => void,
) {
  const { failure, source, pending } = player
  if (failure?.discoverAgain)
    return <Button onClick={retry}>Buscar novas fontes</Button>
  if (!failure?.actions) return
  if (!failure.actions.length) return null
  const { actions, mediaFailed } = failure
  if (actions.includes('settings'))
    return <PlayRow {...play} settings play={retry} />
  if (actions.includes('sources') || (source && !mediaFailed)) return
  return pending ? null : (
    <Button onClick={retry}>{RECOVERY_LABELS.retry}</Button>
  )
}

/** The failure the play tells: the terms (#2611) are asked in their own
 * dialog instead. */
const toldFailure = ({ failure }: ReturnType<typeof usePlayer>) =>
  failure?.terms ? undefined : failure

type SourceActionsProps = PlayRowProps & {
  player: ReturnType<typeof usePlayer>
  household: string
}

function SourceActions(props: SourceActionsProps) {
  const { player } = props
  const failure = toldFailure(player)
  if (failure?.position)
    return <PositionFailure player={player} message={failure.message} />
  if (player.torrents)
    return <TorrentActions {...props} choice={player.torrents} />
  return <StreamActions {...props} />
}

/** The torrent list (#2639): play again, and each Fonte to try. */
function TorrentActions({
  player,
  choice,
  ...play
}: SourceActionsProps & { choice: TorrentChoice }) {
  return (
    <>
      {!player.pending && (
        <PlayRow {...play} play={() => void player.play(0)} />
      )}
      <TorrentSources
        choice={choice}
        busy={player.pending || !player.failure}
        choose={(next) => void player.chooseSource(next)}
      />
    </>
  )
}

function StreamActions({ player, household, ...play }: SourceActionsProps) {
  const { source, pending } = player
  const failure = toldFailure(player)
  const retry = () => void player.play(0)
  const notice = failure && (
    <SourceFailure
      failure={failure}
      household={household}
      episode={play.episode}
    />
  )
  const control = recoveryControl(player, play, retry)
  if (control !== undefined)
    return (
      <>
        {notice}
        {control}
      </>
    )
  const choices = !source
    ? // While it looks, the player says the step (#1972).
      !pending && <PlayRow {...play} play={retry} />
    : failure?.mediaFailed && <SourceChoices player={player} source={source} />
  // The way that works comes ahead of the files that did not (#2762).
  if (failure?.mediaFailed)
    return (
      <>
        {notice}
        {choices}
      </>
    )
  return (
    <>
      {choices}
      {notice}
    </>
  )
}

/** The source was found, but not where she stopped (#2092): she reads it
 * again or starts over, and the saved position stays either way. */
function PositionFailure({
  player,
  message,
}: {
  player: ReturnType<typeof usePlayer>
  message?: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <p role="alert">{message}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={player.pending}
          onClick={() => void player.settle(false)}
        >
          {POSITION_FAILURE.retry}
        </Button>
        <Button
          variant="secondary"
          disabled={player.pending}
          onClick={() => void player.settle(true)}
        >
          {POSITION_FAILURE.start}
        </Button>
      </div>
    </div>
  )
}

type PlayRowProps = {
  fullWidth?: boolean
  episode?: string
  /** Only on an anime film, which play names (#3189). */
  anime?: boolean
  start: number
  /** Remover de Continuar assistindo, true once it did (#2030). */
  onRemove?: () => Promise<boolean>
}

/** Play, from where she stopped when she did, and beside it the removal. */
function PlayRow({
  fullWidth,
  episode,
  anime,
  start,
  onRemove,
  play,
  settings,
}: PlayRowProps & { play: () => void; settings?: boolean }) {
  const actions = useRef<HTMLDivElement>(null)
  return (
    <div ref={actions} className="flex w-full flex-wrap items-center gap-2">
      {settings ? (
        <>
          <AppLink href={AUDIO_PROFILE_PATH} className={buttonClass()}>
            {RECOVERY_LABELS.settings}
          </AppLink>
          <Button variant="secondary" onClick={play}>
            {RECOVERY_LABELS.retry}
          </Button>
        </>
      ) : (
        <div className={fullWidth ? HEAD_COLUMN : 'contents'}>
          <Button
            size={fullWidth ? 'lg' : 'md'}
            className={fullWidth ? 'w-full' : undefined}
            onClick={play}
          >
            <PlayIcon />
            {start
              ? 'Continuar de ' + clockText(start)
              : episode
                ? episodePlayLabel({ code: episode })
                : `Assistir ${titleWord({ anime }).toLowerCase()}`}
          </Button>
        </div>
      )}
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
 * and on the TV, and the page offers to play from the start. */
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
  if (!resumes)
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

function SourceFailure({
  episode,
  failure,
  household,
}: {
  episode?: string
  failure: NonNullable<ReturnType<typeof usePlayer>['failure']>
  household: string
}) {
  const { links, message, installers, actions, blocked } = failure
  return (
    <>
      {links ? (
        <PlayerHandoff
          links={links}
          resume={failure.resume}
          continueInApp={failure.continueInApp}
          installers={installers}
        />
      ) : (
        installers && <MotorInstallers installers={installers} />
      )}
      {/* The hand-off to a player already says it could not play. */}
      <FailureMessage
        message={message}
        episode={episode}
        alert={!links?.some(external)}
      />
      {blocked && <p>{blockedLine(blocked)}</p>}
      {/* Retrying and the other sources are the play row and the source
          choices. */}
      {actions && <RecoveryLinks actions={actions} household={household} />}
    </>
  )
}

const blockedLine = (count: number) =>
  count === 1
    ? 'O serviço de debrid bloqueou 1 fonte deste título.'
    : `O serviço de debrid bloqueou ${count} fontes deste título.`

/** The next steps that leave the player: a refused account is fixed in the
 * Casa (#2092), and a browser that left the account signs in again, back on
 * this page (#2171). */
function RecoveryLinks({
  actions,
  household,
}: {
  actions: readonly RecoveryAction[]
  household: string
}) {
  const wanted = new Set(actions)
  const links: [RecoveryAction, string][] = [
    ['casa', '/casas/' + encodeURIComponent(household)],
    [
      'signin',
      signInPath(
        typeof window === 'undefined' ? '/' : window.location.pathname,
      ),
    ],
  ]
  return links
    .filter(([action]) => wanted.has(action))
    .map(([action, href]) => (
      <AppLink
        key={action}
        href={href}
        className={buttonClass({ variant: 'secondary' })}
      >
        {RECOVERY_LABELS[action]}
      </AppLink>
    ))
}

/** What failed, with the episode's code when an episode failed (#2121). */
function FailureMessage({
  message,
  episode,
  alert,
}: {
  message?: string
  episode?: string
  alert: boolean
}) {
  if (!message) return null
  return (
    <p role={alert ? 'alert' : undefined}>
      {episode && <strong>{episode} · </strong>}
      {message}
    </p>
  )
}

type Installer = { label: string; href: string }

/** The downloads of the Motor do filmes for this computer (#1938), folded
 * and last: nothing that needs no install is left by then (#2880). */
function MotorInstallers({ installers }: { installers: readonly Installer[] }) {
  if (installers.length === 0) return null
  return (
    <details>
      <summary className={buttonClass({ variant: 'quiet' })}>
        Tocar com um programa neste computador
      </summary>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {installers.map(({ label, href }, i) => (
          <AppLink
            key={label}
            href={href}
            className={buttonClass({ variant: i ? 'quiet' : 'secondary' })}
          >
            {label}
          </AppLink>
        ))}
      </div>
      <p className="pt-2 text-caption text-fg-2">
        Com o Motor do filmes instalado neste computador, ele toca aqui. O Motor
        fica ao lado do relógio e abre quando você entra no computador. Se o
        navegador perguntar, permita o acesso aos apps deste aparelho.
      </p>
    </details>
  )
}

/** A Casa without Real-Debrid, and no torrent engine on this computer: the
 * page offers the Motor do filmes (#1938), hands off to the app and lists the
 * ranked torrents. A Fonte she taps plays in the Finder player (#2639): it is
 * marked at once, loads, and plays or says under it why it did not; each says
 * its audio and why it may not play here, and the magnet stays beside it. */
function TorrentSources({
  choice,
  busy,
  choose,
}: {
  choice: TorrentChoice
  /** The chosen Fonte is still loading. */
  busy: boolean
  choose: (next: number) => void
}) {
  const { message, links = [], torrents, installers = [] } = choice.failure
  return (
    <div id="player" className="flex w-full flex-col gap-2">
      {message && <p role="alert">{message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {links.map(({ label, href }) => (
          <AppLink
            key={label}
            href={href}
            rel="noreferrer"
            className={buttonClass({ variant: 'primary' })}
          >
            {label}
          </AppLink>
        ))}
      </div>
      <details open={choice.chosen ? true : undefined} className="w-full">
        <summary className={buttonClass({ variant: 'quiet' })}>
          Trocar fonte
        </summary>
        <ol className="flex w-full flex-col gap-2 pt-2">
          {torrents.map((t) => (
            <TorrentRow
              key={t.next}
              torrent={t}
              chosen={choice.chosen === t.next}
              busy={busy && !choice.error}
              error={choice.error}
              choose={choose}
            />
          ))}
        </ol>
      </details>
      <MotorInstallers installers={installers} />
    </div>
  )
}

function TorrentRow({
  torrent,
  chosen,
  busy,
  error,
  choose,
}: {
  torrent: Torrent
  chosen: boolean
  busy: boolean
  error?: string
  choose: (next: number) => void
}) {
  const name = 'Fonte ' + torrent.next
  const loading = chosen && busy
  return (
    <li className="flex flex-col items-start gap-1">
      <FormButton
        type="button"
        aria-pressed={chosen}
        onClick={() => {
          if (!loading) choose(torrent.next)
        }}
        variant="row"
        className="w-full"
      >
        <BusyLabel busy={loading} label={name} pending={'Abrindo ' + name} />
        <span className="text-caption font-normal text-fg-2">
          {torrentLabel(torrent)}
        </span>
        {torrent.reason && !(chosen && error) && (
          <span className="text-caption font-normal text-fg-2">
            {TORRENT_REASONS[torrent.reason]}
          </span>
        )}
      </FormButton>
      {chosen && error && (
        <p role="alert" className="text-body-m text-error">
          {name} · {error}
        </p>
      )}
      <AppLink
        href={torrent.magnet}
        rel="noreferrer"
        className={buttonClass({ variant: 'quiet' })}
      >
        Abrir em app de torrent
      </AppLink>
    </li>
  )
}

/** A link to another player that gets the file itself: VLC. */
const external = ({ label }: { label: string }) => label !== 'Abrir no Finder'

/** The browser's options ran out: first the Finder app on a phone
 * (#2577, #2762). VLC with the authorized file and, last, the Motor on a
 * computer without it (#2880) come after, folded. */
function PlayerHandoff({
  links,
  resume,
  continueInApp,
  installers = [],
}: {
  links: ReturnType<typeof playbackLinks>
  resume?: PlaybackResume
  continueInApp?: (plain: string) => Promise<string>
  installers?: readonly Installer[]
}) {
  const app = links.find((link) => !external(link))
  const players = links.filter(external)
  return (
    <div id="player" className="flex flex-col gap-2">
      {players.length > 0 && (
        <p role="alert">
          Não foi possível reproduzir neste navegador.
          {app && ' ' + appWayOut(resume)}
        </p>
      )}
      {app && (
        <div className="flex flex-wrap gap-2">
          <OpenInFinder
            href={app.href}
            label={continueInApp ? 'Continuar no app' : app.label}
            continueInApp={continueInApp}
            primary
          />
        </div>
      )}
      <OtherPlayers
        players={players}
        resume={resume}
        folded={Boolean(app) || installers.length > 0}
      />
      {!app && <MotorInstallers installers={installers} />}
    </div>
  )
}

/** VLC with the authorized file, behind a button when another way leads. */
function OtherPlayers({
  players,
  resume,
  folded,
}: {
  players: ReturnType<typeof playbackLinks>
  resume?: PlaybackResume
  folded: boolean
}) {
  if (!players.length) return null
  const others = (
    <>
      <VlcGuidance resume={resume} />
      <div className="flex flex-wrap gap-2">
        {players.map(({ label, href }) => (
          <AppLink
            key={label}
            href={href}
            rel="noreferrer"
            className={buttonClass({ variant: 'secondary' })}
          >
            {label}
          </AppLink>
        ))}
      </div>
    </>
  )
  if (!folded) return others
  return (
    <details>
      <summary className={buttonClass({ variant: 'quiet' })}>
        Usar outro player
      </summary>
      <div className="flex flex-col gap-2 pt-2">{others}</div>
    </details>
  )
}

/** What the app does, with the place it keeps. */
function appWayOut(resume?: PlaybackResume) {
  return resume?.position
    ? `O app do Finder continua de ${clockText(resume.position)}.`
    : 'O app do Finder toca este título.'
}

/** The browser could not open the file: the player is gone, so the other
 * sources wait here. While it plays, they are in the player's side panel. */
function SourceChoices({
  player,
  source,
}: {
  player: ReturnType<typeof usePlayer>
  source: Source
}) {
  const { pending, play } = player
  return (
    <div className="flex flex-wrap items-center gap-2">
      {source.sources.length > 0 &&
        source.sources.map((n) => (
          <Button
            key={n}
            variant="secondary"
            disabled={pending}
            onClick={() => void player.chooseSource(n)}
          >
            Fonte {n}
          </Button>
        ))}
      <Button variant="quiet" disabled={pending} onClick={() => void play(0)}>
        {RECOVERY_LABELS.retry}
      </Button>
    </div>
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
        {next.code} · {next.title}.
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

/** What comes after the episode, when there is one to go to. */
const nextOffer = (
  source: Source | undefined,
  autoplay: boolean,
  advance: FilmPlayerProps['advance'],
) =>
  source?.nextEpisode &&
  advance && (
    <NextEpisode
      next={source.nextEpisode}
      autoplay={autoplay}
      advance={advance}
    />
  )

function NextEpisode({
  next,
  autoplay,
  advance,
}: {
  next: Next
  autoplay: boolean
  advance: (id: string) => void
}) {
  const { seconds, cancel, start } = useCountdown(
    next,
    autoplay && !next.missing,
    advance,
  )
  const [closed, setClosed] = useState(false)
  if (next.missing)
    return <EpisodeGap missing={next.missing} next={next} start={start} />
  return closed ? null : (
    <NextEpisodeCard
      code={next.code}
      title={next.title}
      seconds={seconds}
      onPlay={start}
      onCancel={cancel}
      onClose={() => setClosed(true)}
    />
  )
}
