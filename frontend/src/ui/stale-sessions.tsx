import { nextAirDate, titleLine } from '@filmes/finder/title-card'
import type { ReactNode } from 'react'
import { type ShowFormTarget, personTarget } from './show-form'
import { type ShowFormWhere, type ShowDone } from '#/content/person-action'
import { SHOW_PROGRESS } from './import-status'
import type { WatchingShow, ShowEntry, ShowsView } from '#/platform/film-page'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import { InlineIcon } from './ds/icons'
import { ValidatedForm } from './post-form'
import { householdShowsSubmit } from '#/content/lists'
import { showActionSubmit } from '#/content/show-action'
import { SessionButton } from './session-button'
import { BusyLabel, AppLink } from './ds/button'
import { SessionCover } from './session-frame'
import { titlePath } from '#/content/paths'
import { Panel } from './ds/panel'
import { Alert, Notice } from './ds/notice'

// Continuar assistindo (#520): a Pessoa's shows in progress, each with its cover, the next episode ("T2E5 a seguir")
// and its title, a "Vi" that marks it, and a sheet that marks every episode up to the one picked. Her page also lists
// the shows she finished. Every form is a plain POST to `/series/marcar` that comes back to this list (`where`)
// saying what it did, with the undo of a marking. A Casa's page (#526) shows its own list with the same forms, sent
// to the Casa's address (`target`): "Vimos".

const ANCHOR = 'continuar-assistindo'

type Episode = WatchingShow['episodes'][number]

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

/** The episodes by season, on the next one. */
function EpisodePicker({ id, entry }: { id: string; entry: WatchingShow }) {
  return (
    <NativeSelect id={id} name="ate" defaultValue={entry.next.episode}>
      {bySeason(entry.episodes).map(([season, list]) => (
        <optgroup key={season ?? 'none'} label={SHOW_PROGRESS.season(season)}>
          {list.map((e) => (
            <NativeSelectOption key={e.episode} value={e.episode}>
              {SHOW_PROGRESS.option(season, e.number, e.title)}
            </NativeSelectOption>
          ))}
        </optgroup>
      ))}
    </NativeSelect>
  )
}

/** The sheet: pick the last episode she watched, then mark every one up
 * to it. It opens on the next episode. */
function MarkSheet({
  entry,
  target,
}: {
  entry: WatchingShow
  target: ShowFormTarget
}) {
  const id = `marcar-${entry.show}`
  return (
    <details className="rounded-md border border-line">
      <summary className="flex min-h-control cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold select-none [&::-webkit-details-marker]:hidden">
        {SHOW_PROGRESS.sheet}
        <InlineIcon
          name="chevron"
          className="size-[18px] shrink-0 text-fg-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
      </summary>
      <ValidatedForm
        submit={target.household ? householdShowsSubmit : showActionSubmit}
        values={{ ...target.fields, serie: entry.show }}
        action={target.action}
        label={SHOW_PROGRESS.sheetLabel(entry.title)}
        className="flex flex-col gap-2.5 border-t border-line p-3"
      >
        {(busy) => (
          <>
            <label htmlFor={id} className="font-semibold">
              {SHOW_PROGRESS.pick}
            </label>
            <EpisodePicker id={id} entry={entry} />
            <SessionButton
              type="submit"
              disabled={busy}
              variant="commit"
              className="self-start"
            >
              <BusyLabel
                busy={busy}
                label={SHOW_PROGRESS.markUpTo}
                pending={SHOW_PROGRESS.marking}
              />
            </SessionButton>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}

/** A show in progress: cover, title, next episode, "Vi", the sheet. */
function WatchingRow({
  entry,
  target,
}: {
  entry: WatchingShow
  target: ShowFormTarget
}) {
  const next = entry.episodes.find((e) => e.episode === entry.next.episode)
  return (
    <li className="flex flex-col gap-2.5 rounded-md border border-line bg-raised p-2.5">
      {/* The title's link covers the card's top (#922): the cover and the
          lines are one target, and "Vi" sits above it. */}
      <div className="relative flex items-start gap-2.5">
        <SessionCover
          poster={entry.cover}
          title={entry.title}
          sizes="56px"
          className="w-14"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-title-s">
            <AppLink
              href={titlePath(entry.show, 'show')}
              className="underline after:absolute after:inset-0 after:content-['']"
            >
              {titleLine(entry)}
            </AppLink>
          </h3>
          <p className="text-control-s">
            {nextAirDate(next) ?? SHOW_PROGRESS.next(entry.next.code)}
          </p>
          <p className="truncate text-caption text-fg-2">{entry.next.title}</p>
        </div>
        <ValidatedForm
          submit={target.household ? householdShowsSubmit : showActionSubmit}
          values={{
            ...target.fields,
            serie: entry.show,
            ate: entry.next.episode,
            agora: 'sim',
          }}
          action={target.action}
          className="relative shrink-0"
        >
          {(busy) => (
            <>
              <SessionButton
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.seenLabel(
                  target.seen,
                  entry.next.code,
                  entry.title,
                )}
                variant="commit"
              >
                {target.seen}
              </SessionButton>
            </>
          )}
        </ValidatedForm>
      </div>
      <MarkSheet entry={entry} target={target} />
    </li>
  )
}

/** A finished show: cover, title, the last episode. */
function FinishedRow({ entry }: { entry: ShowEntry }) {
  return (
    <li className="relative flex items-center gap-2.5">
      <SessionCover
        poster={entry.cover}
        title={entry.title}
        sizes="40px"
        className="w-10"
      />
      <div className="flex min-w-0 flex-col">
        <AppLink
          href={titlePath(entry.show, 'show')}
          className="truncate text-title-s underline after:absolute after:inset-0 after:content-['']"
        >
          {titleLine(entry)}
        </AppLink>
        <span className="text-caption text-fg-2">
          {SHOW_PROGRESS.last(entry.last.code)}
        </span>
      </div>
    </li>
  )
}

/** The form that takes back what the last marking did: in the notice, and
 * in the sheet of the episode she marked up to (#2977). */
export function UndoMarked({
  done,
  target,
  children,
}: {
  done: Extract<ShowDone, { kind: 'marked' }>
  target: ShowFormTarget
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={target.household ? householdShowsSubmit : showActionSubmit}
      values={{
        ...target.fields,
        serie: done.show,
        acao: 'desfazer',
        episodio: done.episodes,
        ...(done.receipt && { operacao: done.receipt }),
      }}
      action={target.action}
    >
      {children}
    </ValidatedForm>
  )
}

/** What the last form did, with the undo of a marking. The title page
 * (#529) says it too. */
export function ShowDoneStatus({
  done,
  title,
  target,
}: {
  done: ShowDone
  title: string
  target: ShowFormTarget
}) {
  if (done.kind === 'refused')
    return <Alert>{SHOW_PROGRESS.refused(title)}</Alert>
  return (
    // A success, so the ds Notice `ok` with its check, not a grey box (#1366).
    <Notice tone="ok" as="div">
      <div className="flex flex-wrap items-center gap-x-2">
        <span>
          {done.kind === 'marked'
            ? SHOW_PROGRESS.marked(title, done.episodes.length)
            : SHOW_PROGRESS[done.kind](title)}
        </span>
        {done.kind === 'marked' && done.episodes.length > 0 && (
          <UndoMarked done={done} target={target}>
            {(busy) => (
              <SessionButton
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.undoLabel(title)}
                variant="link"
                className="-ml-2"
              >
                {SHOW_PROGRESS.undo}
              </SessionButton>
            )}
          </UndoMarked>
        )}
      </div>
    </Notice>
  )
}

/** The shows of a list, whoever's it is. */
type ShowList = Pick<ShowsView, 'watching' | 'finished'>

/** Her shows in progress and, with `finished`, the ones she finished.
 * Nothing at all when there is nothing to show. */
export function ShowProgress({
  shows,
  where,
  ...rest
}: {
  shows: ShowsView
  /** The page the forms come back to. */
  where: ShowFormWhere
  done?: ShowDone
  finished?: boolean
  /** In a slip, as every ficha of Meu gosto (#926). */
  slip?: boolean
  /** The heading, when Continuar assistindo is already a row above. */
  title?: string
}) {
  return (
    <ShowListSection
      shows={shows}
      target={personTarget(shows.person, where)}
      {...rest}
    />
  )
}

type ShowListSectionProps = {
  shows: ShowList
  target: ShowFormTarget
  done?: ShowDone
  finished?: boolean
  slip?: boolean
  title?: string
}

/** A list's shows in progress and, with `finished`, the finished ones,
 * with forms sent to `target`: hers, or a Casa's (#526). */
export function ShowListSection({
  shows,
  target,
  done,
  finished = false,
  slip = false,
  title = SHOW_PROGRESS.title,
}: ShowListSectionProps) {
  const ended = finished ? shows.finished : []
  if (shows.watching.length === 0 && ended.length === 0 && !done) return null
  const body = (
    <>
      {done && (
        <ShowDoneStatus
          done={done}
          title={
            [...shows.watching, ...shows.finished].find(
              (s) => s.show === done.show,
            )?.title ?? SHOW_PROGRESS.someShow
          }
          target={target}
        />
      )}
      {shows.watching.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {shows.watching.map((entry) => (
            <WatchingRow key={entry.show} entry={entry} target={target} />
          ))}
        </ul>
      )}
      {ended.length > 0 && (
        <>
          <h3 className="text-overline text-fg-2 uppercase">
            {SHOW_PROGRESS.finished}
          </h3>
          <ul
            aria-label={SHOW_PROGRESS.finished}
            className="flex flex-col gap-2"
          >
            {ended.map((entry) => (
              <FinishedRow key={entry.show} entry={entry} />
            ))}
          </ul>
        </>
      )}
    </>
  )
  if (slip)
    return (
      <Panel id={ANCHOR} title={title}>
        {body}
      </Panel>
    )
  return (
    <section
      id={ANCHOR}
      aria-labelledby={`${ANCHOR}-titulo`}
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <h2 id={`${ANCHOR}-titulo`} className="text-title-m">
        {title}
      </h2>
      {body}
    </section>
  )
}
