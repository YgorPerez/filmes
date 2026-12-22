import {
  episodeCounts,
  confirmEpisodes,
  saveEpisodes,
  type Change,
  type Receipt,
} from '@filmes/finder/episode-marks'
import { cardInfo } from '@filmes/finder/home'
import { EpisodePicker, type Film } from '@filmes/finder/screens'
import {
  actionLabel,
  offerGroups,
  TITLE_PAGE,
  titleShortcuts,
  type TitlePage,
} from '@filmes/finder/title-page'
import { useRouter } from '@tanstack/react-router'
import { useState, type ComponentProps, type ReactNode } from 'react'
import type {
  SharedHouseholdAsk,
  SharedSelection,
} from '#/content/shared-household'
import { changeHistory, changeTitle } from '#/content/shared-household-actions'
import { Avatar } from './ds/avatar'
import { buttonClass } from './ds/button-class'
import { EpisodeAction, FilmPlayer } from './film-watch'
import { EpisodePreview, useSeason } from './season-previews'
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
    <section aria-label="Sobre o título" className="flex flex-col gap-3">
      <h2 className="text-title-s">Para {name}</h2>
      {you?.rating != null && (
        <p>
          Nota de {name} · {you.rating}/10
        </p>
      )}
      {you?.predicted && <p>{you.predicted.caption}</p>}
      <div className="flex flex-wrap gap-2">
        {you?.actions.map((item) => {
          const key =
            item.kind === 'unveto' ? item.kind + ':' + item.id : item.kind
          return (
            <button
              key={key}
              className={buttonClass({ variant: 'secondary' })}
              disabled={status === 'Salvando…'}
              onClick={() => void save(key)}
            >
              {actionLabel(item)}
            </button>
          )
        })}
      </div>
      {status && <p role="status">{status}</p>}
      <CasaShortcuts page={page} />
    </section>
  )
}

function CasaOffers({ watch }: { watch: TitlePage['watch'] }) {
  if (!watch) return TITLE_PAGE.unavailable
  const groups = offerGroups(watch)
  return (
    <>
      {groups.length
        ? groups.map((group) => (
            <p key={group.label}>
              {group.label} ·{' '}
              {group.offers.map((offer) => offer.name).join(', ')}
            </p>
          ))
        : TITLE_PAGE.noOffer}
      <p className="text-caption text-fg-2">
        {TITLE_PAGE.checked(watch.checkedOn)}
      </p>
    </>
  )
}

function CasaShortcuts({ page }: { page: TitlePage }) {
  const { about, you } = page
  const content = {
    why: you?.why.length
      ? you.why.map((line) => <p key={line.text}>{line.text}</p>)
      : TITLE_PAGE.noReasons,
    watch: <CasaOffers watch={page.watch} />,
    cast: about.cast?.map((person) => person.name).join(', '),
    ficha: about.ficha?.map((row) => (
      <p key={row.label}>
        {row.label} · {row.value}
      </p>
    )),
  }
  return titleShortcuts(page).map((key) => (
    <details key={key}>
      <summary className="cursor-pointer py-2 text-control-m text-brand-ink">
        {TITLE_PAGE[key]}
      </summary>
      {content[key]}
    </details>
  ))
}

function playsImmediately(continuar: string | undefined, item: Film) {
  return (
    continuar === 'sim' && (cardInfo(item).continuing || item.kind !== 'show')
  )
}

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
          <Avatar
            person={{
              ...chooser.avatar,
              color: chooser.avatar.color ?? 0,
              name: chooser.name,
            }}
          />
          Quem escolhe · {chooser.name}
        </p>
      )}
      {continuing && (
        <RemoveFromContinue
          household={household}
          selected={selected}
          item={item}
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
  // `continuar=sim` plays at once: where she stopped, or a film from the
  // start, as the hero's Assistir asks (#2103).
  const resumeNow = playsImmediately(continuar, item)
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
    resumeNow,
    household,
    shared: selected,
    person: chooser.person,
    film: item.id,
    details: item,
    position: 0,
    profile: chooser.playbackProfile,
  }
  return (
    <>
      {item.kind === 'show' ? (
        <CasaShow
          key={chooser.person + item.id}
          ask={ask}
          viewer={title?.you ? chooser : undefined}
          details={details}
          selected={selected}
          playback={playback}
        />
      ) : (
        <FilmPlayer {...playback} />
      )}
      {item.kind !== 'show' && details}
      {personal}
    </>
  )
}

function CasaShow({
  ask,
  viewer,
  details,
  selected,
  playback,
}: {
  ask: SharedHouseholdAsk
  selected: SharedSelection
  details: ReactNode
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
      resume={playback.resumeNow ? item.episode?.episode : undefined}
    />
  )
}

/** Takes the title out of Continuar assistindo and goes back to the home,
 * whose row no longer has it (#1973). */
function RemoveFromContinue({ household, selected, item }: CasaPlayerProps) {
  const [failed, fail] = useState(false)
  async function dismiss() {
    const response = await fetch('/api/casa/posicao', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household,
        film: item.id,
        session: selected.session,
        attendees: selected.viewers.map((v) => v.person),
        dismiss: true,
      }),
    }).catch(() => null)
    if (!response?.ok) {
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
      <button
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
        onClick={() => void dismiss()}
      >
        Remover de Continuar assistindo
      </button>
      {failed && <p role="alert">Não foi possível remover. Tente novamente.</p>}
    </>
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
  playback: Omit<
    ComponentProps<typeof EpisodeAction>,
    'playing' | 'select' | 'episode' | 'advance'
  > & {
    details: Film
  }
  seasons: SharedSelection['seasons']
  resume: string | undefined
  ask: SharedHouseholdAsk
}) {
  const item = playback.details
  const show = useShowControls(
    seasons.flatMap((s) => s.episodes),
    viewerProgress && {
      ...viewerProgress,
      interrupted: item.position ? item.episode?.episode : undefined,
    },
  )
  return (
    <>
      {show.controls}
      {details}
      {item.synopsis && <p className="line-clamp-5">{item.synopsis}</p>}
      <section
        data-seasons={show.seasons}
        tabIndex={-1}
        aria-label="Temporadas"
        className="flex flex-col gap-4"
      >
        <CasaEpisodePicker
          ask={ask}
          viewer={viewer}
          viewerProgress={viewerProgress}
          selection={show.selection}
          resume={resume}
          seasons={seasons}
          playback={playback}
        />
      </section>
    </>
  )
}

type CasaEpisodeRowProps = {
  history: ReactNode
  viewerProgress: ComponentProps<typeof CasaEpisodes>['viewerProgress']
  interrupted?: string
  playback: ComponentProps<typeof CasaEpisodes>['playback']
  playing: boolean
  select: () => void
  advance: (id: string, household: string) => void
  episode: ComponentProps<
    typeof CasaEpisodes
  >['seasons'][number]['episodes'][number]
  preview: ComponentProps<typeof EpisodePreview>['item']
}

function casaEpisodeRow({
  history,
  viewerProgress,
  interrupted,
  playback,
  playing,
  select,
  advance,
  episode,
  preview,
}: CasaEpisodeRowProps) {
  return (
    <li
      id={episode.episode}
      key={episode.episode}
      className="flex flex-col gap-2 border-b border-line py-2"
    >
      <EpisodePreview
        item={preview}
        image={playback.details.backdrop ?? playback.details.poster}
        status={
          interrupted === episode.episode
            ? 'Continuar'
            : viewerProgress?.next === episode.code
              ? 'A seguir'
              : null
        }
      >
        {viewerProgress?.watched.includes(episode.episode) && (
          <span>visto</span>
        )}
      </EpisodePreview>
      <div>
        <EpisodeAction
          {...playback}
          details={{
            ...playback.details,
            episodeTitle: preview.title,
          }}
          playing={playing}
          select={select}
          episode={{
            episodeId: episode.episode,
            season: episode.season,
            episode: episode.number,
            code: episode.code,
          }}
          advance={(id) => advance(id, playback.household)}
        />
        {history}
      </div>
    </li>
  )
}

function CasaEpisodePicker({
  ask,
  viewer,
  viewerProgress,
  selection,
  resume,
  seasons,
  playback,
}: Omit<ComponentProps<typeof CasaEpisodes>, 'details'> & {
  selection: ReturnType<typeof useShowControls>['selection']
}) {
  const item = playback.details
  const interrupted = item.position ? item.episode?.episode : undefined
  const history = useEpisodeHistory(
    viewer,
    playback.film,
    seasons,
    viewerProgress,
    ask,
  )
  const browse = useSeason(
    playback.film,
    seasons,
    selection[0],
    resume,
    interrupted,
    viewerProgress?.next,
    ask,
  )
  return (
    <>
      {browse.selector}
      {history.notice}
      <EpisodePicker
        selection={selection}
        resume={resume}
        seasons={browse.seasons}
        season={browse.list}
        row={(episode, playing, select, advance) =>
          casaEpisodeRow({
            history: history.action(episode.episode, episode.code),
            viewerProgress,
            interrupted,
            playback,
            episode,
            preview: browse.preview(episode),
            playing,
            select,
            advance,
          })
        }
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
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  async function run(change: Change) {
    if (!viewer) return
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
  function mark(episode: string, count: number) {
    if (
      viewer &&
      (count === 1 || window.confirm(confirmEpisodes(viewer.name, count)))
    )
      void run({ episode, requestId: crypto.randomUUID() })
  }
  async function refresh() {
    await router.invalidate()
    setStatus('saved')
  }
  const disabled = status === 'saving' || !!retry || status === 'refresh'
  const style = buttonClass({ variant: 'quiet' })
  function notice() {
    if (!viewer || !progress) return null
    return (
      <div role="status">
        {status === 'saving' && 'Salvando…'}
        {status === 'saved' && 'Histórico atualizado. '}
        {retry && (
          <>
            Não foi possível confirmar a alteração.{' '}
            <button className={style} onClick={() => void run(retry)}>
              Tentar salvar novamente
            </button>
          </>
        )}
        {status === 'refresh' && (
          <>
            Salvo. Não foi possível atualizar.{' '}
            <button className={style} onClick={() => void refresh()}>
              Atualizar
            </button>
          </>
        )}
        {receipt && (
          <button
            className={style}
            disabled={!!retry || status === 'saving'}
            onClick={() =>
              void run({
                episode: receipt.episode,
                undo: receipt.token,
                requestId: crypto.randomUUID(),
              })
            }
          >
            Desfazer
          </button>
        )}
      </div>
    )
  }
  return {
    notice: notice(),
    action(episode: string, code: string) {
      const count = counts.get(episode)
      if (!viewer || !progress || !count) return null
      const button = (
        <button
          className={style}
          disabled={disabled}
          onClick={() => mark(episode, count)}
        >
          Vi até aqui
        </button>
      )
      return progress.next === code || (!progress.next && count === 1) ? (
        button
      ) : (
        <details>
          <summary className="cursor-pointer py-2">
            Mais opções de {code}
          </summary>
          {button}
        </details>
      )
    },
  }
}
