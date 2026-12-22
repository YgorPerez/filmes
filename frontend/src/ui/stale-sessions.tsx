import { confirmEpisodes, episodeCounts } from '@filmes/finder/episode-marks'
import { useRef, useState, useSyncExternalStore } from 'react'
import { EpisodePicker as FinderEpisodePicker } from '@filmes/finder/screens'
import { EpisodePreview, useSeason, type Preview } from './season-previews'
import { EpisodeAction } from './film-watch'
import { AppLink, BusyLabel } from './ds/button'
import { sessionDeletionSubmit } from '#/content/session-mutations'
import type {
  StaleSession,
  FilmPage,
  PageEpisode,
  ShowPageProgress,
} from '@filmes/engine'
import { feedbackPath, sessionPath, titlePath } from '#/content/paths'
import { buttonVariants, STALE_SESSIONS } from './session-actions'
import { buttonClass, MENU_ROW } from './ds/button-class'
import { Icon, InlineIcon } from './ds/icons'
import { ValidatedForm } from './post-form'
import {
  SHOW_MARK_PATH,
  type ShowFormWhere,
  type ShowDone,
  SEASONS_ANCHOR,
} from '#/content/person-action'
import { householdShowsSubmit } from '#/content/lists'
import { showActionSubmit } from '#/content/gallery'
import type { ShowEntry, ShowsView, WatchingShow } from '#/platform/film-page'
import { SessionCover } from './session-frame'
import { Slip } from './ds/page-head'
import { Alert, Notice } from './ds/notice'
import { RowMenu } from './ds/fold-row'
import { SHOW_PROGRESS } from './import-status'

// Como foi? (#546): the open Sessões of the Dono from before today, each a box asking how it went. "Contar como foi"
// opens the Feedback; "Não vimos nada" deletes the Sessão keeping taste (#370) and comes back to `back`. The home
// shows it first; Pedir filme has a thin line of it (`live-count.tsx`, #1655).

/** One stale Sessão's card. */
function StaleCard({
  session: s,
  today,
  back,
}: {
  session: StaleSession
  today: string | null
  back: string
}) {
  const copy = STALE_SESSIONS
  return (
    <article className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-4 text-fg">
      <h2 className="text-title-m text-balance">
        {copy.title(s.tonight?.title ?? null, s.date, today)}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">{copy.text}</p>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <AppLink
          href={feedbackPath(s.id)}
          className={buttonVariants({ variant: 'option' })}
        >
          {copy.feedback}
        </AppLink>
        <ValidatedForm
          submit={sessionDeletionSubmit}
          values={{ modo: 'keep_taste', voltar: back }}
          action={`${sessionPath(s.id)}/excluir`}
        >
          {(busy) => (
            <>
              {/* It deletes the Sessão: the danger outline and the bin, and
                  the words say so (#1366). */}
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'danger' })}
              >
                <Icon name="trash" size={20} className="shrink-0" />
                <BusyLabel
                  busy={busy}
                  label={copy.nothing}
                  pending={copy.deleting}
                />
              </button>
            </>
          )}
        </ValidatedForm>
      </div>
    </article>
  )
}

/** Every stale Sessão, the latest first; nothing without one. */
export function StaleSessions({
  sessions,
  today,
  back,
}: {
  sessions: readonly StaleSession[]
  today: string | null
  back: string
}) {
  if (sessions.length === 0) return null
  return (
    <section aria-label={STALE_SESSIONS.label} className="flex flex-col gap-md">
      {sessions.map((s) => (
        <StaleCard key={s.id} session={s} today={today} back={back} />
      ))}
    </section>
  )
}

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

// Where the forms of a Continuar assistindo post: a Pessoa's list goes to `/series/marcar` (#520), a Casa's to its
// own address (#526).

/** Where a list's forms post, and the hidden fields that say whose list
 * it is: hers (`personTarget`) or a Casa's. */
export type ShowFormTarget = {
  household?: string
  action: string
  fields: Readonly<Record<string, string>>
  /** The button that marks the next episode: "Vi", or "Vimos". */
  seen: string
}

/** Her list's forms: `/series/marcar`, back to the page `where` names. */
const personTarget = (
  person: string,
  where: ShowFormWhere,
): ShowFormTarget => ({
  action: SHOW_MARK_PATH,
  fields: { pessoa: person, voltar: where },
  seen: SHOW_PROGRESS.seen,
})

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
    <select
      id={id}
      name="ate"
      defaultValue={entry.next.episode}
      className="min-h-touch w-full rounded-md border border-line bg-raised px-md text-fg"
    >
      {bySeason(entry.episodes).map(([season, list]) => (
        <optgroup key={season ?? 'none'} label={SHOW_PROGRESS.season(season)}>
          {list.map((e) => (
            <option key={e.episode} value={e.episode}>
              {SHOW_PROGRESS.option(season, e.number, e.title)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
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
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm px-3 py-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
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
        className="flex flex-col gap-md border-t border-line p-lg"
      >
        {(busy) => (
          <>
            <label htmlFor={id} className="font-semibold">
              {SHOW_PROGRESS.pick}
            </label>
            <EpisodePicker id={id} entry={entry} />
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({
                variant: 'commit',
                className: 'self-start',
              })}
            >
              <BusyLabel
                busy={busy}
                label={SHOW_PROGRESS.markUpTo}
                pending={SHOW_PROGRESS.marking}
              />
            </button>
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
  return (
    <li className="flex flex-col gap-md rounded-md border border-line bg-raised p-md">
      {/* The title's link covers the card's top (#922): the cover and the
          lines are one target, and "Vi" sits above it. */}
      <div className="relative flex items-start gap-md">
        <SessionCover
          poster={entry.cover}
          title={entry.title}
          sizes="56px"
          className="w-14"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2xs">
          <h3 className="text-title-s">
            <AppLink
              href={titlePath(entry.show, 'show')}
              className="underline after:absolute after:inset-0 after:content-['']"
            >
              {entry.title}
            </AppLink>
          </h3>
          <p className="text-control-s">
            {SHOW_PROGRESS.next(entry.next.code)}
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
              <button
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.seenLabel(
                  target.seen,
                  entry.next.code,
                  entry.title,
                )}
                className={buttonVariants({ variant: 'commit' })}
              >
                {target.seen}
              </button>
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
    <li className="relative flex items-center gap-md">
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
          {entry.title}
        </AppLink>
        <span className="text-caption text-fg-2">
          {SHOW_PROGRESS.last(entry.last.code)}
        </span>
      </div>
    </li>
  )
}

/** What the last form did, with the undo of a marking. The title page
 * (#529) says it too. */
function ShowDoneStatus({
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
      <div className="flex flex-wrap items-center gap-x-sm">
        <span>
          {done.kind === 'undone'
            ? SHOW_PROGRESS.undone(title)
            : SHOW_PROGRESS.marked(title, done.episodes.length)}
        </span>
        {done.kind === 'marked' && done.episodes.length > 0 && (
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
            {(busy) => (
              <>
                <button
                  type="submit"
                  disabled={busy}
                  aria-label={SHOW_PROGRESS.undoLabel(title)}
                  className={buttonVariants({
                    variant: 'link',
                    className: '-ml-2',
                  })}
                >
                  {SHOW_PROGRESS.undo}
                </button>
              </>
            )}
          </ValidatedForm>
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
        <ul className="flex flex-col gap-md">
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
            className="flex flex-col gap-sm"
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
      <Slip id={ANCHOR} title={title}>
        {body}
      </Slip>
    )
  return (
    <section
      id={ANCHOR}
      aria-labelledby={`${ANCHOR}-titulo`}
      className="flex scroll-mt-2xl flex-col gap-lg"
    >
      <h2 id={`${ANCHOR}-titulo`} className="text-title-m">
        {title}
      </h2>
      {body}
    </section>
  )
}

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
      <button
        type="submit"
        disabled={busy}
        aria-label={message ? 'Confirmar' : label}
        className={inMenu ? MENU_ROW : buttonClass({ variant: 'quiet' })}
      >
        <BusyLabel
          busy={busy}
          label={message ? 'Confirmar' : SHOW_SEASONS.mark}
          pending={SHOW_SEASONS.marking}
        />
      </button>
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
