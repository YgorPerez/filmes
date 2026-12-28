import type { ShowPageProgress, PageEpisode, FilmPage } from '@filmes/engine'
import { type ReactNode, useState, useSyncExternalStore } from 'react'
import { episodeCommentTarget } from '@filmes/finder/social-views'
import { CARD_ACTION } from './ds/button-class'
import { cx } from './ds/cx'
import { ValidatedForm } from './post-form'
import { ShowDoneStatus, UndoMarked } from './stale-sessions'
import { personTarget } from './show-form'
import {
  SHOW_MARK_PATH,
  type ShowDone,
  SEASONS_ANCHOR,
} from '#/content/person-action'
import {
  confirmEpisodes,
  episodeCounts,
  MARK_WORDS,
} from '@filmes/finder/episode-marks'
import { MarkAction, type MarkPlace } from './episode-menu'
import { useEpisodeSubmit } from './episode-submit'
import { ShowParts } from './show-parts'
import { type Preview, useSeason } from './season-previews'
import { absoluteText } from '@filmes/finder/show-parts'
import { emptySeason, withSeason } from '@filmes/finder/title-page'
import { EpisodeCard } from './episode-card'
import { playerOf } from './episode-player'
import { useDropPlayNow } from './use-play-now'
import { EpisodePicker as FinderEpisodePicker } from '@filmes/finder/screens'
import { useEarlySources } from '@filmes/finder/web-player'

type MarkedEpisodes = Extract<ShowDone, { kind: 'marked' }>

const SHOW_SEASONS = {
  title: 'Temporadas',
  /** Where she is: the next episode, or the first before she starts. */
  next: (code: string | null, title: string) =>
    `A seguir: ${[code ?? 'próximo episódio', title].filter(Boolean).join(' · ')}`,
  stopped: (code: string) => `Você parou em ${code}.`,
  notStarted: 'Você ainda não começou esta série.',
  /** A show whose episodes the Catálogo lacks (#1042): no place to say. */
  noEpisodes:
    'Ainda não temos os episódios desta série, então não dá para marcar o que você viu.',
  finished: (code: string | null) =>
    code ? `Você terminou a série em ${code}.` : 'Você terminou a série.',
  /** The button's name for a screen reader: up to which episode of which
   * show. */
  markLabel: (code: string | null, show: string) =>
    `Marcar até ${code ?? 'este episódio'} de ${show}`,
} as const

// A Série de TV's seasons on its title page (#529): each season's episodes as cards (`episode-card.tsx`, #2976), the ones
// the viewer watched marked, where she stopped and the next episode, and in the sheet of each episode from the next one
// on (`episode-menu.tsx`, #2977) a "Vi até aqui" that marks every episode up to it, "sem data" (#520's route, coming
// back here), and then takes it back. Specials are not listed: the
// Progresso leaves them out, and nothing marks up to one. A show the Catálogo has no episodes of says so, never that she
// finished it (#1042).

/** Where she is in the show, beside the season's button. With no next episode she
 * finished it only if she saw one: no episode at all is a Catálogo with
 * none, never "terminou" (#1042). */
function Where({
  progress,
  nextTitle,
  apart,
  children,
}: {
  progress: ShowPageProgress | null
  /** The selectors take a row of their own, which stays as she scrolls. */
  apart: boolean
  /** The next episode's title as its card says it. */
  nextTitle: string | null | undefined
  /** The season's button. */
  children: ReactNode
}) {
  return (
    <div
      className={
        apart ? 'contents' : 'flex flex-wrap items-center gap-x-4 gap-y-3'
      }
    >
      {children}
      {progress && (
        <Place
          {...progress}
          nextTitle={nextTitle}
          className={apart ? undefined : 'flex-1 basis-36'}
        />
      )}
    </div>
  )
}

function Place({
  caughtUp,
  last,
  next,
  nextTitle,
  className,
}: ShowPageProgress & {
  nextTitle: string | null | undefined
  className?: string
}) {
  if (next === null && last === null)
    return <p className="text-body-m text-fg-2">{SHOW_SEASONS.noEpisodes}</p>
  if (caughtUp && next === null)
    return <p className="text-title-s">Você está em dia até {last}.</p>
  if (next === null)
    return <p className="text-title-s">{SHOW_SEASONS.finished(last)}</p>
  return (
    <div className={cx('flex min-w-0 flex-col', className)}>
      <p className="text-caption text-fg-2">
        {last === null ? SHOW_SEASONS.notStarted : SHOW_SEASONS.stopped(last)}
      </p>
      <p className="text-title-s">
        {SHOW_SEASONS.next(next.code, nextTitle ?? next.title)}
      </p>
    </div>
  )
}

type Marking = {
  page: FilmPage
  episode: PageEpisode
  at: MarkPlace
}

/** The form that marks every episode up to `episode` for the viewer. */
function MarkUpTo({
  episode,
  person,
  page,
  viewerName,
  count,
  at,
  stay,
}: Marking & {
  person: string
  viewerName?: string
  count: number
  stay: () => void
}) {
  const { saved, submit } = useEpisodeSubmit(() => {
    at.ask(false)
    stay()
  })
  const question =
    count > 1 ? confirmEpisodes(viewerName ?? person, count) : undefined
  if (saved)
    return (
      <a className={at.compact ? undefined : CARD_ACTION} href={saved}>
        Marcação salva. Atualizar progresso
      </a>
    )
  return (
    <ValidatedForm
      submit={submit}
      check={() => {
        if (!question || at.asking) return true
        at.ask(true)
        return false
      }}
      values={{
        ...personTarget(person, 'titulo').fields,
        serie: page.id,
        ate: episode.episode,
      }}
      action={SHOW_MARK_PATH}
    >
      {(busy) => (
        <MarkAction
          at={at}
          state={busy ? 'saving' : 'mark'}
          question={question}
          label={SHOW_SEASONS.markLabel(episode.code, page.title)}
        />
      )}
    </ValidatedForm>
  )
}

/** Takes back the mark that went up to `episode`. */
function UnmarkUpTo({
  episode,
  person,
  done,
  at,
}: Pick<Marking, 'episode' | 'at'> & {
  person: string
  done: MarkedEpisodes
}) {
  return (
    <UndoMarked done={done} target={personTarget(person, 'titulo')}>
      {(busy) => (
        <MarkAction
          at={at}
          state={busy ? 'saving' : 'undo'}
          label={[MARK_WORDS.undo, episode.code].filter(Boolean).join(', ')}
        />
      )}
    </UndoMarked>
  )
}

/** Where she stands in an episode. */
function standing(page: FilmPage, episode: PageEpisode, next: boolean) {
  const interrupted =
    page.viewer?.episodePlayback?.interrupted === episode.episode
  return {
    status: interrupted ? 'Continuar' : next ? 'A seguir' : null,
    absolute: absoluteText(episode.absolute, page.seasons.length),
    fraction: interrupted ? page.viewer?.playbackFraction : undefined,
  }
}

type PageEpisodeCardProps = {
  preview: Preview
  settled: boolean
  episode: PageEpisode
  page: FilmPage
  seen: boolean
  viewerName?: string
  count: number
  next: boolean
  /** What takes back the last mark, on the episode it went up to. */
  undo?: MarkedEpisodes
  /** Whether Vi até aqui applies: not to one she watched, nor to a visitor. */
  markable: boolean
  stay: () => void
  restart?: number
  playing: boolean
  select: () => void
  advance: (id: string, household: string) => void
  currentHousehold?: string
}

/** What marks her Histórico up to an episode, or takes that back. */
function historyOf({
  page,
  episode,
  undo,
  markable,
  ...mark
}: Pick<
  PageEpisodeCardProps,
  'page' | 'episode' | 'undo' | 'markable' | 'stay' | 'count' | 'viewerName'
>) {
  const person = page.viewer?.person
  if (!person || !(undo || markable)) return undefined
  return (at: MarkPlace) =>
    undo ? (
      <UnmarkUpTo episode={episode} person={person} done={undo} at={at} />
    ) : (
      <MarkUpTo
        {...mark}
        episode={episode}
        person={person}
        page={page}
        at={at}
      />
    )
}

/** One episode as the page draws it: what she may play, and what marks it. */
function PageEpisodeCard({
  preview,
  settled,
  episode,
  page,
  seen,
  next,
  undo,
  markable,
  stay,
  count,
  viewerName,
  playing,
  restart,
  select,
  advance,
  currentHousehold,
}: PageEpisodeCardProps) {
  const mark = historyOf({
    page,
    episode,
    undo,
    markable,
    stay,
    count,
    viewerName,
  })
  const player = playerOf(page, episode, preview.title, currentHousehold)
  return (
    <EpisodeCard
      item={preview}
      comments={
        page.viewer?.episodeComments
          ? {
              target: episodeCommentTarget(page.id, episode),
              viewer: page.viewer.person,
              back: '/serie/' + page.id,
            }
          : undefined
      }
      settled={settled}
      art={page.details.backdrop ?? page.poster}
      show={page.title}
      {...standing(page, episode, next)}
      seen={seen}
      play={
        player && {
          ...player,
          restart,
          playing,
          select,
          advance: (id) => advance(id, player.household),
        }
      }
      mark={mark}
    />
  )
}

function episodeMarking(
  page: FilmPage,
  watched: ReadonlySet<string>,
  done: ShowDone | undefined,
  stay: () => void,
) {
  const next = page.viewer?.progress?.next
  const counts = episodeCounts(page.seasons, watched)
  const order = page.seasons.flatMap((s) => s.episodes.map((e) => e.episode))
  const after = next ? order.indexOf(next.episode) : -1
  const positions = new Map(order.map((id, i) => [id, i]))
  const marked = done?.kind === 'marked' ? done : undefined
  const added = new Set(marked?.episodes)
  const upTo = order.findLast((id) => added.has(id))
  return (episode: string) => {
    const place = positions.get(episode) ?? -1
    return {
      seen: watched.has(episode),
      count: counts.get(episode) ?? 0,
      next: after >= 0 && place === after,
      markable: counts.has(episode) && after >= 0 && place >= after,
      undo: episode === upTo ? marked : undefined,
      stay,
    }
  }
}

type ShowSeasonsProps = {
  show: ReturnType<typeof import('./show-controls').useShowControls>
  page: FilmPage
  done?: ShowDone
  viewerProgress?: { name: string; watched: readonly string[] }
  /** The season the page was opened at (#4085); none, hers. */
  season?: number
  /** False in a sheet opened anew: not one that Back opened again. */
  returns?: boolean
}

function usePageSeason(
  page: ShowSeasonsProps['page'],
  show: ShowSeasonsProps['show'],
  resume: ReturnType<typeof useLinkedEpisode>,
  returns: boolean,
  season: number | undefined,
) {
  useMainEpisode(page, show, resume)
  return useSeason({
    show: page.id,
    seasons: withSeason(page.seasons, season),
    access: !!page.viewer,
    place: {
      selection: show.selection[0],
      resume,
      season,
      interrupted: page.viewer?.episodePlayback?.interrupted,
      next: page.viewer?.progress?.next?.code,
      recalls: show.recalls,
      returns,
    },
  })
}

/** Looks for the sources of the episode the page's main button plays
 * (#3241), until one plays. */
function useMainEpisode(
  page: FilmPage,
  { main, selection }: ShowSeasonsProps['show'],
  resume: string,
) {
  const episode = page.seasons
    .flatMap((s) => s.episodes)
    .find((e) => e.episode === main)
  const player = episode && playerOf(page, episode, episode.title, undefined)
  useEarlySources(
    player && { ...player, position: 0 },
    Boolean(selection[0] ?? resume),
  )
}

/** The seasons of `page`, a show, with the viewer's place and, with
 * `done`, what her last marking did. */
export function ShowSeasons({
  show,
  viewerProgress,
  page,
  done,
  season,
  returns = true,
}: ShowSeasonsProps) {
  const progress = page.viewer?.progress ?? null
  const watched = new Set(viewerProgress?.watched ?? progress?.watched ?? [])
  const resume = useLinkedEpisode(page)
  const browse = usePageSeason(page, show, resume, returns, season)
  const marking = episodeMarking(page, watched, done, browse.stay)
  const nextTitle = progress?.next && browse.preview(progress.next).title
  return (
    <section
      data-seasons={show.seasons}
      tabIndex={-1}
      id={SEASONS_ANCHOR}
      aria-labelledby={`${SEASONS_ANCHOR}-titulo`}
      className="flex scroll-mt-6 flex-col gap-group"
    >
      {/* The tab over it says Episódios; the page's outline keeps the name. */}
      <h2 id={`${SEASONS_ANCHOR}-titulo`} className="sr-only">
        {SHOW_SEASONS.title}
      </h2>
      {done && page.viewer && (
        <ShowDoneStatus
          done={done}
          title={page.title}
          target={personTarget(page.viewer.person, 'titulo')}
        />
      )}
      {page.seasons.length === 0 ? (
        <p className="text-body-m text-fg-2">{SHOW_SEASONS.noEpisodes}</p>
      ) : (
        <Where progress={progress} nextTitle={nextTitle} apart={browse.long}>
          {browse.selector}
          {/* Only an anime has them, and a visitor's are never read. */}
          {page.anime && page.viewer && (
            <ShowParts
              show={page.id}
              seasons={page.seasons.length}
              person={page.viewer.person}
              viewerName={viewerProgress?.name}
              watched={watched}
              done={done?.kind === 'marked' ? done : undefined}
              go={browse.goTo}
            />
          )}
        </Where>
      )}
      {browse.seasons[0]?.episodes.length === 0 && (
        <p className="text-body-m text-fg-2">
          {emptySeason(browse.seasons[0].number)}
        </p>
      )}
      <FinderEpisodePicker
        selection={show.selection}
        key={page.id}
        resume={resume}
        seasons={browse.seasons}
        season={browse.list}
        row={(episode, playing, select, advance, household, restart) => (
          <PageEpisodeCard
            preview={browse.preview(episode)}
            settled={browse.settled}
            key={episode.episode}
            episode={episode}
            playing={playing}
            restart={restart}
            select={select}
            advance={advance}
            currentHousehold={household}
            viewerName={viewerProgress?.name}
            {...marking(episode.episode)}
            page={page}
          />
        )}
      />
    </section>
  )
}

function subscribeEpisode(change: () => void) {
  window.addEventListener('hashchange', change)
  return () => window.removeEventListener('hashchange', change)
}

function useEpisodeHash() {
  return useSyncExternalStore(
    subscribeEpisode,
    // `#temporadas`, where a mark comes back to, is no episode.
    () => /^#(tt\d+)$/.exec(window.location.hash)?.[1] ?? '',
    () => '',
  )
}

/** `page` with the season to come it hides (#4950) once the address links to
 * the season or to its Episódio, until she leaves: playing drops the link. */
export function useLinkedSeason(page: FilmPage, season?: number): FilmPage {
  const linked = useEpisodeHash()
  const [kept, keep] = useState<number>()
  const asked = page.placeholders?.find(
    ({ number, episodes }) =>
      number === season || episodes.some((e) => e.episode === linked),
  )
  if (asked && asked.number !== kept) keep(asked.number)
  const shown = page.placeholders?.filter(({ number }) => number === kept)
  return shown?.length
    ? { ...page, seasons: [...page.seasons, ...shown] }
    : page
}

/** The episode the address links to. One her Casa plays starts, and the
 * address drops it (#3912): the page keeps it until she leaves. */
function useLinkedEpisode(page: FilmPage) {
  const linked = useEpisodeHash()
  const episode = page.seasons
    .flatMap((s) => s.episodes)
    .find((e) => e.episode === linked)
  const plays =
    episode !== undefined &&
    playerOf(page, episode, episode.title) !== undefined
  const [playing, play] = useState('')
  if (plays && playing !== linked) play(linked)
  useDropPlayNow(plays)
  return linked || playing
}
