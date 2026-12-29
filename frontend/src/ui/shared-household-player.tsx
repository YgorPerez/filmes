import { showStateChoices } from '@filmes/finder/show-state'
import { reportFailure } from '@filmes/finder/failure-report'
import { siteFetch } from '@filmes/finder/web-profile'
import { REMOVE_CONTINUE } from '@filmes/finder/remove-continue'
import {
  episodeCounts,
  confirmEpisodes,
  episodeMark,
  MARK_WORDS,
  saveEpisodes,
  type Change,
  type Receipt,
} from '@filmes/finder/episode-marks'
import { cardInfo } from '@filmes/finder/title-card'
import { EpisodePicker, type Film } from '@filmes/finder/screens'
import {
  actionLabel,
  TITLE_PAGE,
  titleActions,
  type TitlePage,
} from '@filmes/finder/title-page'
import { useEarlySources } from '@filmes/finder/web-player'
import { useRouter } from '@tanstack/react-router'
import {
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react'
import type {
  SharedHouseholdAsk,
  SharedSelection,
} from '#/content/shared-household'
import { changeHistory, changeTitle } from '#/content/shared-household-actions'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { Stars } from './ds/stars'
import { FilmPlayer } from './film-watch'
import { SendToTv, SendsAs } from './send-to-tv'
import { ShowOnTv } from './show-on-tv'
import { MoreMenu } from './film-more'
import { usePlayNow } from './use-play-now'
import { CLEAR } from './film-tabs'
import { EpisodeCard, type EpisodePlay } from './episode-card'
import { MarkAction, type MarkPlace } from './episode-menu'
import { useSeason } from './season-previews'
import { CasaFace, CasaSections } from './shared-household-title'
import { activeViewer } from './shared-household-viewer'
import { useShowControls } from './show-controls'

// A title open on `/perfis`: its player, its episodes and, for who chooses,
// what the Casa has on it.

function CasaTitle({
  ask,
  initial,
  chooser,
  name,
}: {
  ask: SharedHouseholdAsk
  initial: TitlePage
  chooser: string
  name: string
}) {
  const [page, update] = useState(initial)
  const [status, setStatus] = useState('')
  async function save(action: string) {
    setStatus('Salvando…')
    const result = await changeTitle({
      data: { ...ask, film: page.id, chooser, action },
    }).catch(() => null)
    if (result) update(result)
    setStatus(result ? 'Salvo.' : TITLE_PAGE.failed)
  }
  const { you } = page
  return (
    <section aria-label="Sobre o título" className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h2 className="text-title-m">Para {name}</h2>
        {you?.rating != null && (
          <p className="text-body-m">
            Nota de {name} · <Stars rating={you.rating} />
          </p>
        )}
        {you?.predicted && (
          <p className="text-body-m">{you.predicted.caption}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {(you ? titleActions(you) : []).map((item) => {
            const key =
              item.kind === 'unveto' ? item.kind + ':' + item.id : item.kind
            return (
              <Button
                key={key}
                variant="secondary"
                disabled={status === 'Salvando…'}
                onClick={() => void save(key)}
              >
                {actionLabel(item)}
              </Button>
            )
          })}
          {you?.showState !== undefined &&
            showStateChoices(you.showState).map(({ label, on, action }) => (
              <Button
                key={label}
                variant="choice"
                icon={on ? 'check' : undefined}
                aria-pressed={on}
                disabled={status === 'Salvando…'}
                onClick={() => void save(action)}
              >
                {label}
              </Button>
            ))}
        </div>
        {status && <p role="status">{status}</p>}
      </div>
      <CasaSections page={page} />
    </section>
  )
}

const unfollowed = () => () => undefined

/** Whether the address still asks to play. The server, and the page as it
 * takes over from it, have only what the router read. */
const useInAddress = () =>
  useSyncExternalStore(
    unfollowed,
    () => new URLSearchParams(window.location.search).has('continuar'),
    () => true,
  )

type CasaPlayerProps = {
  household: string
  selected: SharedSelection
  item: Film
}

function PlayerActions({
  household,
  selected,
  item,
  chooser,
  continuing,
}: CasaPlayerProps & {
  chooser: CasaPlayerProps['selected']['viewers'][number]
  continuing: boolean
}) {
  return (
    <>
      {selected.viewers.length > 1 && (
        <p className="flex items-center gap-2 text-body-m">
          <CasaFace name={chooser.name} avatar={chooser.avatar} />
          Quem escolhe · {chooser.name}
        </p>
      )}
      {continuing && (
        <RemoveFromContinue
          household={household}
          selected={selected}
          film={item.id}
        />
      )}
    </>
  )
}

/** What she plays, below the title: the player, a series' seasons, and what
 * the Casa knows of it for who chooses. */
export function CasaPlayer(
  props: CasaPlayerProps & {
    title: TitlePage | null
    ask: SharedHouseholdAsk
    continuar: string | undefined
  },
) {
  const { title, household, selected, item, ask, continuar } = props
  // `continuar=sim` plays at once: where she stopped, or a film from the
  // start, as the hero's Assistir asks (#2103). Once (#3912): the router goes
  // on saying it after the address dropped it.
  const inAddress = useInAddress()
  const asked = usePlayNow(continuar === 'sim' && inAddress)
  const chooser = activeViewer(selected)
  if (!chooser) return null
  const details = title && (
    <CasaTitle
      ask={ask}
      initial={title}
      chooser={chooser.person}
      name={chooser.name}
    />
  )
  const continuing = cardInfo(item).continuing
  const personal = (
    <PlayerActions
      household={household}
      selected={selected}
      item={item}
      chooser={chooser}
      continuing={continuing}
    />
  )
  const playback = {
    household,
    shared: selected,
    person: chooser.person,
    film: item.id,
    details: {
      ...item,
      // A series' wide image comes with its page (#3178).
      backdrop:
        item.backdrop ??
        (item.kind === 'show' ? title?.about.backdrop : undefined),
      originalLanguages: title?.about.originalLanguages,
      brazilianRating: title?.about.brazilianRating,
    },
    position: 0,
    profile: chooser.playbackProfile,
  }
  return (
    <SendsAs household={household} person={chooser.person} shared={selected}>
      {item.kind === 'show' ? (
        <CasaShow
          key={chooser.person + item.id}
          ask={ask}
          viewer={title?.you ? chooser : undefined}
          details={details}
          selected={selected}
          playback={playback}
          resume={asked && continuing ? item.episode?.episode : undefined}
        />
      ) : (
        <CasaFilm
          {...playback}
          position={item.position ?? 0}
          resumeNow={asked}
        />
      )}
      {item.kind !== 'show' && details}
      {personal}
    </SendsAs>
  )
}

/** A film's player, with the ⋯ that has her own file and the download. */
function CasaFilm(playback: ComponentProps<typeof FilmPlayer>) {
  const [extras, mediaSlot] = useState<HTMLElement | null>(null)
  return (
    <div className="flex flex-col">
      <MoreMenu mediaSlot={mediaSlot} className="self-end" />
      <FilmPlayer {...playback} extras={extras} />
    </div>
  )
}

function CasaShow({
  ask,
  viewer,
  details,
  selected,
  playback,
  resume,
}: {
  ask: SharedHouseholdAsk
  selected: SharedSelection
  details: ReactNode
  /** The episode that plays as the page opens. */
  resume: string | undefined
  playback: ComponentProps<typeof CasaEpisodes>['playback']
  viewer?: { person: string; name: string }
}) {
  const item = playback.details
  if (!selected.seasons.length)
    return (
      <>
        {details}
        <p>Nenhum episódio disponível nesta Casa.</p>
        {item.synopsis && <p className="line-clamp-5">{item.synopsis}</p>}
      </>
    )
  return (
    <CasaEpisodes
      ask={ask}
      viewer={viewer}
      details={details}
      viewerProgress={selected.viewerProgress}
      playback={playback}
      seasons={selected.seasons}
      resume={resume}
    />
  )
}

/** Takes the title out of Continuar assistindo and goes back to the home,
 * whose row no longer has it (#1973). */
export function RemoveFromContinue({
  household,
  selected,
  film,
}: Omit<CasaPlayerProps, 'item'> & { film: string }) {
  const [failed, fail] = useState(false)
  async function dismiss() {
    const response = await siteFetch('/api/casa/posicao', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household,
        film,
        session: selected.session,
        attendees: selected.viewers.map((v) => v.person),
        dismiss: true,
      }),
    }).catch(() => null)
    if (!response?.ok) {
      reportFailure({
        operation: 'action',
        code: response ? `refused_${response.status}` : 'network_error',
      })
      fail(true)
      return
    }
    const home = new URL(window.location.href)
    home.searchParams.delete('filme')
    home.searchParams.delete('continuar')
    window.location.assign(home)
  }
  return (
    <>
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => void dismiss()}
      >
        {REMOVE_CONTINUE.remove}
      </Button>
      {failed && <p role="alert">{REMOVE_CONTINUE.failed}</p>}
    </>
  )
}

/** Looks for the sources of the episode the main button plays (#3241), until
 * one plays. */
function useMainEpisode(
  playback: ComponentProps<typeof CasaEpisodes>['playback'],
  main: CasaEpisode | undefined,
  playing: boolean,
) {
  useEarlySources(
    main && { ...playback, episode: played(main), position: 0 },
    playing,
  )
}

/** The series' buttons: play here, and on a TV (#4068). */
function useCasaControls(
  playback: ComponentProps<typeof CasaEpisodes>['playback'],
  episodes: readonly CasaEpisode[],
  progress: SharedSelection['viewerProgress'],
) {
  const item = playback.details
  const player = (episode: CasaEpisode) => ({
    ...playback,
    episode: played(episode),
    position: 0,
  })
  return useShowControls(
    episodes,
    player,
    progress && {
      ...progress,
      interrupted: item.position ? item.episode?.episode : undefined,
    },
    undefined,
    (episode) => <SendToTv title={player(episode)} />,
  )
}

/** A series' seasons, each episode with its play button. */
function CasaEpisodes({
  ask,
  viewer,
  details,
  viewerProgress,
  playback,
  seasons,
  resume,
}: {
  details: ReactNode
  viewer?: { person: string; name: string }
  viewerProgress: SharedSelection['viewerProgress']
  playback: Omit<EpisodePlay, 'playing' | 'select' | 'episode' | 'advance'> & {
    details: Film
  }
  seasons: SharedSelection['seasons']
  resume: string | undefined
  ask: SharedHouseholdAsk
}) {
  const item = playback.details
  const episodes = seasons.flatMap((s) => s.episodes)
  const show = useCasaControls(playback, episodes, viewerProgress)
  useMainEpisode(
    playback,
    episodes.find((e) => e.episode === show.main),
    Boolean(show.selection[0] ?? resume),
  )
  return (
    <>
      <ShowOnTv film={playback.film} show={show} />
      {details}
      {item.synopsis && <p className="line-clamp-5">{item.synopsis}</p>}
      <section
        data-seasons={show.seasons}
        tabIndex={-1}
        aria-label="Temporadas"
        className={cx('flex flex-col gap-4', CLEAR)}
      >
        <CasaEpisodePicker
          ask={ask}
          viewer={viewer}
          viewerProgress={viewerProgress}
          show={show}
          resume={resume}
          seasons={seasons}
          playback={playback}
        />
      </section>
    </>
  )
}

type CasaEpisode = SharedSelection['seasons'][number]['episodes'][number]

/** What an episode's card says and does in the Casa. */
function casaEpisode(
  episode: CasaEpisode,
  item: Film,
  progress: ComponentProps<typeof CasaEpisodes>['viewerProgress'],
) {
  const interrupted = item.position && item.episode?.episode === episode.episode
  return {
    art: item.backdrop ?? item.poster,
    show: item.title,
    status: interrupted
      ? 'Continuar'
      : progress?.next === episode.code
        ? 'A seguir'
        : null,
    seen: progress?.watched.includes(episode.episode),
    fraction: interrupted ? cardInfo(item).percent / 100 : undefined,
  }
}

/** The episode as the player names it. */
const played = ({ episode, season, number, code }: CasaEpisode) => ({
  episodeId: episode,
  season,
  episode: number,
  code,
})

function CasaEpisodePicker({
  ask,
  viewer,
  viewerProgress,
  show: { selection, recalls },
  resume,
  seasons,
  playback,
}: Omit<ComponentProps<typeof CasaEpisodes>, 'details'> & {
  show: Pick<ReturnType<typeof useShowControls>, 'selection' | 'recalls'>
}) {
  const item = playback.details
  const interrupted = item.position ? item.episode?.episode : undefined
  const { film } = playback
  const history = useEpisodeHistory(viewer, film, seasons, viewerProgress, ask)
  const browse = useSeason({
    show: film,
    seasons,
    access: ask,
    place: {
      selection: selection[0],
      resume,
      interrupted,
      next: viewerProgress?.next,
      recalls,
      returns: true,
    },
  })
  return (
    <>
      {browse.selector}
      {history.notice}
      <EpisodePicker
        selection={selection}
        resume={resume}
        seasons={browse.seasons}
        season={browse.list}
        row={(episode, playing, select, advance, _household, restart) => {
          const preview = browse.preview(episode)
          return (
            <EpisodeCard
              key={episode.episode}
              item={preview}
              settled={browse.settled}
              {...casaEpisode(episode, item, viewerProgress)}
              mark={history.mark(episode, browse.stay)}
              play={{
                ...playback,
                details: { ...item, episodeTitle: preview.title },
                playing,
                restart,
                select,
                episode: played(episode),
                advance: (id) => advance(id, playback.household),
              }}
            />
          )
        }}
      />
    </>
  )
}

function useEpisodeHistory(
  viewer: ComponentProps<typeof CasaEpisodes>['viewer'],
  film: string,
  seasons: ComponentProps<typeof CasaEpisodes>['seasons'],
  progress: ComponentProps<typeof CasaEpisodes>['viewerProgress'],
  ask: SharedHouseholdAsk,
) {
  const router = useRouter()
  const [receipt, remember] = useState<Receipt>()
  const [retry, setRetry] = useState<Change>()
  const [status, setStatus] = useState<'saving' | 'refresh' | 'saved'>()
  const [pressed, press] = useState<string>()
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  async function run(change: Change) {
    if (!viewer) return
    press(change.episode)
    setStatus('saving')
    setRetry(undefined)
    const result = await saveEpisodes(
      change,
      async (action) => {
        const done = await changeHistory({
          data: { ...ask, film, chooser: viewer.person, ...action },
        })
        if (!done) throw new Error('Episode change refused')
        return done.undo
      },
      () => router.invalidate(),
    )
    if (result.failed === 'write') {
      setRetry(change)
      setStatus(undefined)
      return
    }
    remember(result.receipt)
    setStatus(result.failed ? 'refresh' : 'saved')
  }
  async function refresh() {
    await router.invalidate()
    setStatus('saved')
  }
  const step = retry ? 'retry' : status === 'saved' ? undefined : status
  const undo =
    receipt &&
    (() =>
      void run({
        episode: receipt.episode,
        undo: receipt.token,
        requestId: crypto.randomUUID(),
      }))
  return {
    notice: viewer && progress && (
      <HistoryNotice
        status={status}
        retry={retry && (() => void run(retry))}
        refresh={() => void refresh()}
        undo={undo}
      />
    ),
    /** What an episode's sheet does with her Histórico, if anything. */
    mark({ episode, code }: CasaEpisode, stay: () => void) {
      if (!viewer || !progress) return undefined
      const { watched } = progress
      const undoes = receipt?.episode
      const state = episodeMark(episode, {
        watched,
        undo: undoes,
        pressed,
        step,
      })
      if (!state) return undefined
      const count = counts.get(episode) ?? 1
      const question =
        count > 1 ? confirmEpisodes(viewer.name, count) : undefined
      const act = {
        mark: () => void run({ episode, requestId: crypto.randomUUID() }),
        undo,
        retry: retry && (() => void run(retry)),
        refresh: () => void refresh(),
        saving: undefined,
      }[state]
      return (at: MarkPlace) => (
        <CasaMark {...{ at, state, code, question, act, stay }} />
      )
    },
  }
}

function CasaMark({
  at,
  state,
  code,
  question,
  act,
  stay,
}: Pick<ComponentProps<typeof MarkAction>, 'at' | 'state' | 'question'> & {
  code: string
  act?: () => void
  stay: () => void
}) {
  return (
    <MarkAction
      at={at}
      state={state}
      label={MARK_WORDS[state] + ', ' + code}
      question={question}
      onPress={() => {
        if (state === 'mark' && question && !at.asking) return at.ask(true)
        at.ask(false)
        stay()
        act?.()
      }}
    />
  )
}

/** How the last change to the Histórico went, and what she can do of it. */
function HistoryNotice({
  status,
  retry,
  refresh,
  undo,
}: {
  status: 'saving' | 'refresh' | 'saved' | undefined
  retry: (() => void) | undefined
  refresh: () => void
  undo: (() => void) | undefined
}) {
  return (
    <div role="status">
      {status === 'saving' && 'Salvando…'}
      {status === 'saved' && 'Diário atualizado. '}
      {retry && (
        <>
          Não foi possível confirmar a alteração.{' '}
          <Button variant="quiet" onClick={retry}>
            Tentar salvar novamente
          </Button>
        </>
      )}
      {status === 'refresh' && (
        <>
          Salvo. Não foi possível atualizar.{' '}
          <Button variant="quiet" onClick={refresh}>
            Atualizar
          </Button>
        </>
      )}
      {undo && (
        <Button
          variant="quiet"
          disabled={!!retry || status === 'saving'}
          onClick={undo}
        >
          Desfazer
        </Button>
      )}
    </div>
  )
}
