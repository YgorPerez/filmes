import type { ShowDone, ShowFormWhere } from '#/content/show-progress'
import { titlePath } from '#/content/paths'
import { SHOW_MARK_PATH } from '#/content/show-progress'
import type {
  ShowEntry,
  ShowsView,
  WatchingShow,
} from '#/platform/show-progress'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { Icon } from './kit/icon'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { SHOW_PROGRESS } from './show-progress.copy'

// Continuar assistindo (#520): a Pessoa's shows in progress, each with its
// cover, the next episode ("T2E5 a seguir") and its title, a "Vi" that marks
// it, and a sheet that marks every episode up to the one picked. Her page
// also lists the shows she finished. Every form is a plain POST to
// `/series/marcar` that comes back to this list (`where`) saying what it
// did, with the undo of a marking.

const ANCHOR = 'continuar-assistindo'

type Episode = WatchingShow['episodes'][number]

/** The fields every form of the list sends. */
export function ShowFormFields({
  person,
  show,
  where,
}: {
  person: string
  show: string
  where: ShowFormWhere
}) {
  return (
    <>
      <input type="hidden" name="pessoa" value={person} />
      <input type="hidden" name="serie" value={show} />
      <input type="hidden" name="voltar" value={where} />
    </>
  )
}

/** The episodes by season, in watching order. */
const bySeason = (episodes: readonly Episode[]) => {
  const seasons = new Map<number | null, Episode[]>()
  for (const e of episodes) {
    const list = seasons.get(e.season) ?? []
    list.push(e)
    seasons.set(e.season, list)
  }
  return [...seasons]
}

/** The sheet: pick the last episode she watched, then mark every one up
 * to it. It opens on the next episode. */
function MarkSheet({
  entry,
  person,
  where,
}: {
  entry: WatchingShow
  person: string
  where: ShowFormWhere
}) {
  const id = `marcar-${entry.show}`
  return (
    <details className="rounded-field border border-rule">
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm px-3 py-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        {SHOW_PROGRESS.sheet}
        <Icon
          name="plus"
          className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-45"
        />
      </summary>
      <PostForm
        action={SHOW_MARK_PATH}
        label={SHOW_PROGRESS.sheetLabel(entry.title)}
        className="flex flex-col gap-md border-t border-rule p-lg"
      >
        {(busy) => (
          <>
            <ShowFormFields person={person} show={entry.show} where={where} />
            <label htmlFor={id} className="font-semibold">
              {SHOW_PROGRESS.pick}
            </label>
            <select
              id={id}
              name="ate"
              defaultValue={entry.next.episode}
              className="min-h-touch w-full rounded-field border border-rule bg-surface px-md text-ink"
            >
              {bySeason(entry.episodes).map(([season, list]) => (
                <optgroup
                  key={season ?? 'none'}
                  label={SHOW_PROGRESS.season(season)}
                >
                  {list.map((e) => (
                    <option key={e.episode} value={e.episode}>
                      {SHOW_PROGRESS.option(e.number, e.title)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({
                variant: 'commit',
                className: 'self-start',
              })}
            >
              {busy ? SHOW_PROGRESS.marking : SHOW_PROGRESS.markUpTo}
            </button>
          </>
        )}
      </PostForm>
    </details>
  )
}

/** A show in progress: cover, title, next episode, "Vi", the sheet. */
function WatchingRow({
  entry,
  person,
  where,
}: {
  entry: WatchingShow
  person: string
  where: ShowFormWhere
}) {
  return (
    <li className="flex flex-col gap-md rounded-card border border-rule bg-surface p-md">
      <div className="flex items-start gap-md">
        <FilmCover
          poster={entry.cover}
          title={entry.title}
          small
          className="w-14"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2xs">
          <h3 className="font-display text-row-title">
            <a href={titlePath(entry.show, 'show')} className="underline">
              {entry.title}
            </a>
          </h3>
          <p className="text-meta-strong">
            {SHOW_PROGRESS.next(entry.next.code)}
          </p>
          <p className="truncate text-meta text-ink-2">{entry.next.title}</p>
        </div>
        <PostForm action={SHOW_MARK_PATH} className="shrink-0">
          {(busy) => (
            <>
              <ShowFormFields person={person} show={entry.show} where={where} />
              <input type="hidden" name="ate" value={entry.next.episode} />
              <input type="hidden" name="agora" value="sim" />
              <button
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.seenLabel(
                  entry.next.code,
                  entry.title,
                )}
                className={buttonVariants({ variant: 'commit' })}
              >
                {SHOW_PROGRESS.seen}
              </button>
            </>
          )}
        </PostForm>
      </div>
      <MarkSheet entry={entry} person={person} where={where} />
    </li>
  )
}

/** A finished show: cover, title, the last episode. */
function FinishedRow({ entry }: { entry: ShowEntry }) {
  return (
    <li className="flex items-center gap-md">
      <FilmCover
        poster={entry.cover}
        title={entry.title}
        small
        className="w-10"
      />
      <div className="flex min-w-0 flex-col">
        <a
          href={titlePath(entry.show, 'show')}
          className="truncate font-display text-row-title underline"
        >
          {entry.title}
        </a>
        <span className="text-meta text-ink-2">
          {SHOW_PROGRESS.last(entry.last.code)}
        </span>
      </div>
    </li>
  )
}

/** What the last form did, with the undo of a marking. The title page
 * (#529) says it too. */
export function ShowDoneStatus({
  done,
  title,
  person,
  where,
}: {
  done: ShowDone
  title: string
  person: string
  where: ShowFormWhere
}) {
  if (done.kind === 'refused')
    return <Alert>{SHOW_PROGRESS.refused(title)}</Alert>
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-sm rounded-field border border-rule bg-surface-2 px-3 py-2xs"
    >
      <span>
        {done.kind === 'undone'
          ? SHOW_PROGRESS.undone(title)
          : SHOW_PROGRESS.marked(title, done.episodes.length)}
      </span>
      {done.kind === 'marked' && done.episodes.length > 0 && (
        <PostForm action={SHOW_MARK_PATH}>
          {(busy) => (
            <>
              <ShowFormFields person={person} show={done.show} where={where} />
              <input type="hidden" name="acao" value="desfazer" />
              {done.episodes.map((e) => (
                <input key={e} type="hidden" name="episodio" value={e} />
              ))}
              <button
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.undoLabel(title)}
                className={buttonVariants({ variant: 'link' })}
              >
                {SHOW_PROGRESS.undo}
              </button>
            </>
          )}
        </PostForm>
      )}
    </div>
  )
}

/** Her shows in progress and, with `finished`, the ones she finished.
 * Nothing at all when there is nothing to show. */
export function ShowProgress({
  shows,
  where,
  done,
  finished = false,
}: {
  shows: ShowsView
  /** The page the forms come back to. */
  where: ShowFormWhere
  done?: ShowDone
  finished?: boolean
}) {
  const ended = finished ? shows.finished : []
  if (shows.watching.length === 0 && ended.length === 0 && !done) return null
  return (
    <section
      id={ANCHOR}
      aria-labelledby={`${ANCHOR}-titulo`}
      className="flex scroll-mt-2xl flex-col gap-lg"
    >
      <h2 id={`${ANCHOR}-titulo`} className="font-display text-step-title">
        {SHOW_PROGRESS.title}
      </h2>
      {done && (
        <ShowDoneStatus
          done={done}
          title={
            [...shows.watching, ...shows.finished].find(
              (s) => s.show === done.show,
            )?.title ?? SHOW_PROGRESS.someShow
          }
          person={shows.person}
          where={where}
        />
      )}
      {shows.watching.length > 0 && (
        <ul className="flex flex-col gap-md">
          {shows.watching.map((entry) => (
            <WatchingRow
              key={entry.show}
              entry={entry}
              person={shows.person}
              where={where}
            />
          ))}
        </ul>
      )}
      {ended.length > 0 && (
        <>
          <h3 className="font-display text-slip-title text-ink-2 uppercase">
            {SHOW_PROGRESS.finished}
          </h3>
          <ul
            aria-label={SHOW_PROGRESS.finished}
            className="flex flex-col gap-sm"
          >
            {ended.map((entry) => (
              <FinishedRow key={entry.show} entry={entry} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
