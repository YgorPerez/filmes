import type { ShowPageProgress, PageEpisode, FilmPage } from '@filmes/engine'
import { useRef, useState, useSyncExternalStore } from 'react'
import { showActionSubmit } from '#/content/gallery'
import { MENU_ROW } from './ds/button-class'
import { ValidatedForm } from './post-form'
import { ShowDoneStatus } from './stale-sessions'
import { personTarget } from './show-form'
import {
  SHOW_MARK_PATH,
  type ShowDone,
  SEASONS_ANCHOR,
} from '#/content/person-action'
import { confirmEpisodes, episodeCounts } from '@filmes/finder/episode-marks'
import { BusyLabel, Button } from './ds/button'
import { type Preview, EpisodePreview, useSeason } from './season-previews'
import { RowMenu } from './ds/fold-row'
import { EpisodeAction } from './film-watch'
import { EpisodePicker as FinderEpisodePicker } from '@filmes/finder/screens'

const SHOW_SEASONS = {
  title: 'Temporadas',
  /** "2015 · 29min": what the IMDb gives of an episode. */
  meta: (year: number | null, runtime: string | null) =>
    [year === null ? null : String(year), runtime].filter(Boolean).join(' · '),
  /** Where she is: the next episode, or the first before she starts. */
  next: (code: string | null, title: string) =>
    `A seguir: ${code ?? 'próximo episódio'} · ${title}`,
  stopped: (code: string) => `Você parou em ${code}.`,
  notStarted: 'Você ainda não começou esta série.',
  /** A show whose episodes the Catálogo lacks (#1042): no place to say. */
  noEpisodes:
    'Ainda não temos os episódios desta série, então não dá para marcar o que você viu.',
  finished: (code: string | null) =>
    code ? `Você terminou a série em ${code}.` : 'Você terminou a série.',
  watched: 'visto',
  mark: 'Vi até aqui',
  marking: 'Salvando…',
  /** The button's name for a screen reader: up to which episode of which
   * show. */
  markLabel: (code: string | null, show: string) =>
    `Marcar até ${code ?? 'este episódio'} de ${show}`,
  /** The ⋯ of an episode after the next (#1368). */
  menuLabel: (code: string | null, show: string) =>
    `Mais sobre ${code ?? 'este episódio'} de ${show}`,
} as const

// A Série de TV's seasons on its title page (#529): each season's episodes
// (code, title, year and runtime), the ones the viewer watched marked, where
// she stopped and the next episode, and on each episode after the last she
// watched a "Marcar até aqui" that marks every episode up to it, "sem data"
// (#520's route, coming back here): in sight on the next episode's row, in
// the row's ⋯ on the ones after it (#1368), never a button on every row. Specials are not listed: the Progresso
// leaves them out, and nothing marks up to one. A show the Catálogo has no
// episodes of says so, never that she finished it (#1042).
//
// The redesign (#990): the design system's tones, each episode a row of 44px at least.

const minutes = (n: number | null) => (n === null ? null : `${n}min`)

/** Where she is in the show, above the seasons. With no next episode she
 * finished it only if she saw one: no episode at all is a Catálogo with
 * none, never "terminou" (#1042). */
function Where({ progress }: { progress: ShowPageProgress }) {
  const { last, next } = progress
  if (next === null && last === null)
    return <p className="text-body-m text-fg-2">{SHOW_SEASONS.noEpisodes}</p>
  if (next === null)
    return <p className="text-title-s">{SHOW_SEASONS.finished(last)}</p>
  return (
    <div className="flex flex-col gap-1 rounded-md bg-sunken px-3.5 py-3">
      <p className="text-caption text-fg-2">
        {last === null ? SHOW_SEASONS.notStarted : SHOW_SEASONS.stopped(last)}
      </p>
      <p className="text-title-s">{SHOW_SEASONS.next(next.code, next.title)}</p>
    </div>
  )
}

function useEpisodeSubmit() {
  const requestId = useRef<string | null>(null)
  const [saved, setSaved] = useState<string>()

  const submit = async (address: string, form: FormData) => {
    if (!requestId.current) requestId.current = crypto.randomUUID()
    form.set('operacao', requestId.current)
    const result = await showActionSubmit(address, form)
    if (
      'to' in result &&
      typeof result.to === 'string' &&
      result.to.includes('resultado=marcado')
    )
      setSaved(result.to)
    return result
  }
  return { saved, submit }
}

/** The form that marks every episode up to `episode` for `person`. */
function MarkUpTo({
  episode,
  person,
  page,
  viewerName,
  count,
  inMenu = false,
}: {
  episode: PageEpisode
  person: string
  page: FilmPage
  viewerName?: string
  count: number
  /** A row of the ⋯ menu, not the button in sight. */
  inMenu?: boolean
}) {
  const [confirm, setConfirm] = useState(false)
  const { saved, submit } = useEpisodeSubmit()
  if (saved)
    return (
      <a className={MENU_ROW} href={saved}>
        Marcação salva. Atualizar progresso
      </a>
    )
  return (
    <ValidatedForm
      submit={submit}
      check={() => {
        if (count < 2 || confirm) return true
        setConfirm(true)
        return false
      }}
      values={{
        ...personTarget(person, 'titulo').fields,
        serie: page.id,
        ate: episode.episode,
      }}
      action={SHOW_MARK_PATH}
      className={inMenu ? undefined : 'shrink-0'}
    >
      {(busy) => (
        <MarkButtons
          busy={busy}
          cancel={() => setConfirm(false)}
          message={
            confirm ? confirmEpisodes(viewerName ?? person, count) : undefined
          }
          label={SHOW_SEASONS.markLabel(episode.code, page.title)}
          inMenu={inMenu}
        />
      )}
    </ValidatedForm>
  )
}

function MarkButtons({
  busy,
  cancel,
  message,
  label,
  inMenu,
}: {
  busy: boolean
  cancel: () => void
  message?: string
  label: string
  inMenu: boolean
}) {
  const submit = {
    type: 'submit',
    disabled: busy,
    'aria-label': message ? 'Confirmar' : label,
    children: (
      <BusyLabel
        busy={busy}
        label={message ? 'Confirmar' : SHOW_SEASONS.mark}
        pending={SHOW_SEASONS.marking}
      />
    ),
  } as const
  return (
    <>
      {message && (
        <>
          <p role="status" className="text-body-m">
            {message}
          </p>
          <button
            type="button"
            className={MENU_ROW}
            disabled={busy}
            onClick={cancel}
          >
            Cancelar
          </button>
        </>
      )}
      {inMenu ? (
        <button {...submit} className={MENU_ROW} />
      ) : (
        <Button {...submit} variant="quiet" />
      )}
    </>
  )
}

function episodeSummary({
  page,
  episode,
  preview,
  seen,
  next,
}: Pick<EpisodePlaybackProps, 'page' | 'episode'> & {
  preview: Preview
  seen: boolean
  next: boolean
}) {
  return (
    <EpisodePreview
      item={preview}
      image={page.details.backdrop ?? page.poster}
      playable={householdOf(page, episode) !== undefined}
      status={
        page.viewer?.episodePlayback?.interrupted === episode.episode
          ? 'Continuar'
          : next
            ? 'A seguir'
            : null
      }
    >
      {seen && (
        <span className="text-caption text-fg-2">{SHOW_SEASONS.watched}</span>
      )}
      <span className="text-caption text-fg-2">
        {SHOW_SEASONS.meta(episode.year, minutes(episode.runtime))}
      </span>
    </EpisodePreview>
  )
}

function EpisodeRow({
  preview,
  episode,
  seen,
  mark,
  count,
  viewerName,
  ...playback
}: EpisodePlaybackProps & {
  preview: Preview
  seen: boolean
  /** The next episode's "Marcar até aqui" in sight, a later one's in the
   * ⋯, or none (one she watched, or no viewer). */
  viewerName?: string
  count: number
  mark: 'next' | 'later' | null
}) {
  const { page } = playback
  const button = mark && page.viewer && (
    <MarkUpTo
      viewerName={viewerName}
      count={count}
      episode={episode}
      person={page.viewer.person}
      page={page}
      inMenu={mark === 'later'}
    />
  )
  return (
    <li
      id={episode.episode}
      tabIndex={-1}
      className="border-b border-line py-2 last:border-b-0"
    >
      {episodeSummary({ page, episode, preview, seen, next: mark === 'next' })}
      {/* One row; the player, once it plays, takes a whole one. */}
      <div className="flex flex-wrap items-center gap-2 pt-2 empty:hidden">
        <EpisodePlayback
          episode={{ ...episode, title: preview.title }}
          {...playback}
        />
        {mark === 'later' ? (
          <RowMenu label={SHOW_SEASONS.menuLabel(episode.code, page.title)}>
            {button}
          </RowMenu>
        ) : (
          button
        )}
      </div>
    </li>
  )
}

type EpisodePlaybackProps = {
  episode: PageEpisode
  page: FilmPage
  playing: boolean
  select: () => void
  advance: (id: string, household: string) => void
  currentHousehold?: string
}

/** Her Casa that plays the episode, when one does. */
const householdOf = (page: FilmPage, { season, number }: PageEpisode) =>
  page.viewer?.episodePlayback?.households[`${season}:${number}`]

function EpisodePlayback(props: EpisodePlaybackProps) {
  const { episode, page, playing, select, advance } = props
  if (!page.viewer?.episodePlayback) return null
  const playback = page.viewer.episodePlayback
  const { season, number, code } = episode
  const household = props.currentHousehold ?? householdOf(page, episode)
  if (!household || !season || !number || !code) return null
  return (
    <div className={playing ? 'min-w-0 basis-full' : undefined}>
      <EpisodeAction
        playing={playing}
        select={select}
        advance={(id) => advance(id, household)}
        household={household}
        film={page.id}
        details={{ ...page, episodeTitle: episode.title }}
        person={page.viewer.person}
        position={0}
        profile={playback.profile}
        episode={{ season, episode: number, code, episodeId: episode.episode }}
      />
    </div>
  )
}

/** An episode's "Marcar até aqui" by its place in the order against the
 * next episode's (`after`, -1 when none). */
const markOf = (place: number, after: number): 'next' | 'later' | null =>
  after < 0 || place < after ? null : place === after ? 'next' : 'later'

function episodeMarking(page: FilmPage, watched: ReadonlySet<string>) {
  const next = page.viewer?.progress?.next
  const counts = episodeCounts(page.seasons, watched)
  const order = page.seasons.flatMap((s) => s.episodes.map((e) => e.episode))
  const after = next ? order.indexOf(next.episode) : -1
  const positions = new Map(order.map((id, i) => [id, i]))
  return (episode: string) => ({
    count: counts.get(episode) ?? 0,
    mark: counts.has(episode)
      ? markOf(positions.get(episode) ?? -1, after)
      : null,
  })
}

type ShowSeasonsProps = {
  show: ReturnType<typeof import('./show-controls').useShowControls>
  page: FilmPage
  done?: ShowDone
  viewerProgress?: { name: string; watched: readonly string[] }
}

function usePageSeason(
  page: ShowSeasonsProps['page'],
  show: ShowSeasonsProps['show'],
  resume: ReturnType<typeof useEpisodeHash>,
) {
  return useSeason(
    page.id,
    page.seasons,
    show.selection[0],
    resume,
    page.viewer?.episodePlayback?.interrupted,
    page.viewer?.progress?.next?.code,
    !!page.viewer,
  )
}

/** The seasons of `page`, a show, with the viewer's place and, with
 * `done`, what her last marking did. */
export function ShowSeasons({
  show,
  viewerProgress,
  page,
  done,
}: ShowSeasonsProps) {
  const progress = page.viewer?.progress ?? null
  const watched = new Set(viewerProgress?.watched ?? progress?.watched ?? [])
  const resume = useEpisodeHash()
  const browse = usePageSeason(page, show, resume)
  const marking = episodeMarking(page, watched)
  return (
    <section
      data-seasons={show.seasons}
      tabIndex={-1}
      id={SEASONS_ANCHOR}
      aria-labelledby={`${SEASONS_ANCHOR}-titulo`}
      className="flex scroll-mt-6 flex-col gap-4"
    >
      <h2 id={`${SEASONS_ANCHOR}-titulo`} className="text-title-m">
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
        progress && <Where progress={progress} />
      )}
      {browse.selector}
      <FinderEpisodePicker
        selection={show.selection}
        key={page.id}
        resume={resume}
        seasons={browse.seasons}
        season={browse.list}
        row={(episode, playing, select, advance, household) => (
          <EpisodeRow
            preview={browse.preview(episode)}
            key={episode.episode}
            episode={episode}
            playing={playing}
            select={select}
            advance={advance}
            currentHousehold={household}
            seen={watched.has(episode.episode)}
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
    () => window.location.hash.slice(1),
    () => '',
  )
}
