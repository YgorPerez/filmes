import { showActionSubmit } from '#/content/catalog-mutations'
import type { FilmPage, PageEpisode, ShowPageProgress } from '@filmes/engine'
import type { ShowDone } from '#/content/show-progress'
import { SEASONS_ANCHOR, SHOW_MARK_PATH } from '#/content/show-progress'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { ValidatedForm } from './post-form'
import { ShowDoneStatus } from './show-progress'
import { personTarget } from './show-form-target'
import { SHOW_SEASONS } from './show-seasons.copy'
import { BusyLabel } from './ds/busy-label'
import { MENU_ROW } from './ds/menu-row'
import { RowMenu } from './ds/row-menu'

// A Série de TV's seasons on its title page (#529): each season's episodes
// (code, title, year and runtime), the ones the viewer watched marked, where
// she stopped and the next episode, and on each episode after the last she
// watched a "Marcar até aqui" that marks every episode up to it, "sem data"
// (#520's route, coming back here): in sight on the next episode's row, in
// the row's ⋯ on the ones after it (#1368), never a button on every row. Specials are not listed: the Progresso
// leaves them out, and nothing marks up to one. A show the Catálogo has no
// episodes of says so, never that she finished it (#1042).
//
// The redesign (#990): the design system's tones, each episode a row of
// 44px at least.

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

/** The form that marks every episode up to `episode` for `person`. */
function MarkUpTo({
  episode,
  person,
  page,
  inMenu = false,
}: {
  episode: PageEpisode
  person: string
  page: FilmPage
  /** A row of the ⋯ menu, not the button in sight. */
  inMenu?: boolean
}) {
  return (
    <ValidatedForm
      submit={showActionSubmit}
      values={{
        ...personTarget(person, 'titulo').fields,
        serie: page.id,
        ate: episode.episode,
      }}
      action={SHOW_MARK_PATH}
      className={inMenu ? undefined : 'shrink-0'}
    >
      {(busy) => (
        <>
          <button
            type="submit"
            disabled={busy}
            aria-label={SHOW_SEASONS.markLabel(episode.code, page.title)}
            className={inMenu ? MENU_ROW : buttonClass({ variant: 'quiet' })}
          >
            <BusyLabel
              busy={busy}
              label={SHOW_SEASONS.mark}
              pending={SHOW_SEASONS.marking}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

function EpisodeRow({
  episode,
  seen,
  mark,
  page,
}: {
  episode: PageEpisode
  seen: boolean
  /** The next episode's "Marcar até aqui" in sight, a later one's in the
   * ⋯, or none (one she watched, or no viewer). */
  mark: 'next' | 'later' | null
  page: FilmPage
}) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
      <div className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-control-s tabular-nums">
            {episode.code}
          </span>
          <span className="truncate text-body-m">{episode.title}</span>
          {seen && (
            <span className="inline-flex shrink-0 items-center gap-1 text-caption text-fg-2">
              <Icon name="check" size={14} />
              {SHOW_SEASONS.watched}
            </span>
          )}
        </span>
        <span className="text-caption text-fg-2 tabular-nums">
          {SHOW_SEASONS.meta(episode.year, minutes(episode.runtime))}
        </span>
      </div>
      {mark === 'next' && page.viewer && (
        <MarkUpTo episode={episode} person={page.viewer.person} page={page} />
      )}
      {mark === 'later' && page.viewer && (
        <RowMenu label={SHOW_SEASONS.menuLabel(episode.code, page.title)}>
          <MarkUpTo
            episode={episode}
            person={page.viewer.person}
            page={page}
            inMenu
          />
        </RowMenu>
      )}
    </li>
  )
}

/** An episode's "Marcar até aqui" by its place in the order against the
 * next episode's (`after`, -1 when none). */
const markOf = (place: number, after: number) =>
  after < 0 || place < after ? null : place === after ? 'next' : 'later'

/** The seasons of `page`, a show, with the viewer's place and, with
 * `done`, what her last marking did. */
export function ShowSeasons({
  page,
  done,
}: {
  page: FilmPage
  done?: ShowDone
}) {
  const progress = page.viewer?.progress ?? null
  const watched = new Set(progress?.watched ?? [])
  const order = page.seasons.flatMap((s) => s.episodes.map((e) => e.episode))
  const after = progress?.next ? order.indexOf(progress.next.episode) : -1
  return (
    <section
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
      {page.seasons.map((season) => (
        <div key={season.number} className="flex flex-col gap-1">
          <h3 className="text-title-s">{SHOW_SEASONS.season(season.number)}</h3>
          <ul aria-label={SHOW_SEASONS.season(season.number)}>
            {season.episodes.map((episode) => (
              <EpisodeRow
                key={episode.episode}
                episode={episode}
                seen={watched.has(episode.episode)}
                mark={markOf(order.indexOf(episode.episode), after)}
                page={page}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
