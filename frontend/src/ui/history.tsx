import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  seriesLabel,
  seasonLabel,
  episodeLabel,
  type HistorySeries,
} from '@filmes/finder/social-views'
import { removeEpisode } from '#/content/film-page'
import { myHistoryQuery } from './social-queries'
import { brDay } from '#/content/form-fields'
import {
  WATCH_TEXT_MAX,
  HISTORY_SEND_PATH,
  originOf,
  type HistoryNotice,
  type HistoryOrigin,
  type HistoryRefusal,
  type HistoryWarning,
  watchPagePath,
} from '#/content/person-action'
import { titlePath } from '#/content/paths'
import type { HistoryCard } from '#/platform/lists'
import { shortDate, YOU_BACK } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState, Notice, Alert } from './ds/notice'
import { TextArea, TextField } from './ds/field'
import { Poster } from './ds/poster'
import { Screen } from './ds/page-head'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './shadcn/collapsible'
import { WATCH_HISTORY } from './social-labels'
import { BusyLabel } from './ds/button'
import { type MorePages, LoadMoreFoot, PagedList, SpoilerFold } from './feed'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { historySubmit } from '#/content/lists'
import { RatingScale } from './rating-scale'

// The Histórico (#1743, map #1740), in place of the Diário: every time she watched a film, newest first by the day, from
// every source (`history`). Each watch is the poster, the title (to the film's page), the day (or that she does not
// remember), where it came from, her Nota, the Reprise mark and what she wrote, folded when it has a Spoiler. `/historico`
// is hers: a watch of the app (a Diário entry became one, #1744) has Editar, the form of its day, Nota, "já tinha visto", "o
// que achou", spoiler and "só eu", and Apagar, which asks first, each in a fold, side by side; a watch her
// connected Trakt gave (#1745) has the same two, with only its day and Nota, and says the change goes to Trakt too; a
// Sessão's has Editar with only "só eu" (map #1740), never Apagar; another import's says where to change it. The Perfil
// shows the same list, read-only, to whoever may see it. It grows as it scrolls, a page of the engine's cursor at a time.

/** A row before it is measured: the poster's height and its margins. */
const HISTORY_ROW = 132

/** The pages read so far, as one. */
export type HistoryView = {
  series?: readonly HistorySeries[]
  items: readonly HistoryCard[]
  total: number
  /** Whether a page comes after the last one read. */
  more: boolean
}

/** `/historico`: what the last post did, how to register, then her list;
 * `history` is null when the engine cannot run here. */
export function HistoryScreen({
  history,
  notice,
  refusal,
  warning,
  more,
}: {
  history: HistoryView | null
  notice?: HistoryNotice
  refusal?: HistoryRefusal
  warning?: HistoryWarning
  more?: MorePages
}) {
  return (
    <Screen
      title={WATCH_HISTORY.title}
      lead={WATCH_HISTORY.lead}
      back={YOU_BACK}
    >
      {notice && <Notice tone="ok">{WATCH_HISTORY.notices[notice]}</Notice>}
      {warning && <Alert>{WATCH_HISTORY.warnings[warning]}</Alert>}
      {refusal && <Alert>{WATCH_HISTORY.refusals[refusal]}</Alert>}
      <p className="text-meta text-ink-2">
        {WATCH_HISTORY.register}{' '}
        <a
          href="/explorar"
          className="inline-flex min-h-11 items-center underline underline-offset-3"
        >
          {WATCH_HISTORY.search}
        </a>
      </p>
      {!!history?.series?.length && <SeriesHistory series={history.series} />}
      {history === null ? (
        <Alert>{WATCH_HISTORY.refusals.indisponivel}</Alert>
      ) : history.items.length === 0 ? (
        history.series?.length ? null : (
          <EmptyState icon="film" title={WATCH_HISTORY.empty.title}>
            {WATCH_HISTORY.empty.body}
          </EmptyState>
        )
      ) : (
        <>
          <p className="text-meta text-ink-2 tabular-nums">
            {WATCH_HISTORY.count(history.total)}
          </p>
          <HistoryList history={history} more={more} own />
        </>
      )}
    </Screen>
  )
}

/** The Perfil's Histórico: the list as whoever looks sees it, or `note` when there is nothing to show but something to say
 * (her own switch off); nothing at all when there is neither. */
export function ProfileHistory({
  handle,
  history,
  more,
  note,
}: {
  handle: string
  history: HistoryView
  more?: MorePages
  note?: ReactNode
}) {
  if (history.items.length === 0 && note === undefined) return null
  return (
    <section
      id="historico"
      aria-labelledby="historico-titulo"
      className="flex scroll-mt-4 flex-col"
    >
      <h2
        id="historico-titulo"
        className="mb-2 flex items-baseline justify-between gap-2 px-1 text-overline text-fg-2 uppercase"
      >
        {WATCH_HISTORY.section.title}
        {history.total > 0 && (
          <span className="text-caption normal-case tabular-nums">
            {WATCH_HISTORY.count(history.total)}
          </span>
        )}
      </h2>
      {note !== undefined && (
        <p className="mb-2 text-body-m text-fg-2">{note}</p>
      )}
      {history.items.length > 0 && (
        <HistoryList history={history} more={more} handle={handle} />
      )}
    </section>
  )
}

function HistoryList({
  history,
  more,
  own = false,
  handle,
}: {
  history: HistoryView
  more?: MorePages
  /** Her own `/historico`: Editar and Apagar on what is hers. */
  own?: boolean
  /** Whose Perfil: a Diário entry's title opens its page there. */
  handle?: string
}) {
  return (
    <PagedList
      items={history.items}
      keyOf={(item) => item.id}
      itemId={(item) => `vez-${item.id.replace(/[^\w-]/g, '-')}`}
      label={WATCH_HISTORY.title}
      className="flex flex-col border-b border-line"
      itemClassName="flex scroll-mt-4 gap-3 border-t border-line py-3.5"
      estimateRow={HISTORY_ROW}
      more={more}
      hasMore={history.more}
      words={WATCH_HISTORY.pages}
      Foot={LoadMoreFoot}
      renderItem={(item) => (
        <HistoryRow item={item} own={own} handle={handle} />
      )}
    />
  )
}

/** The title with its year: "O Farol (2012)". */
const titled = (item: HistoryCard) =>
  item.year === null ? item.title : `${item.title} (${item.year})`

/** Where the title leads: on a Perfil, the watch's own page, where its Curtidas and comments are (one that was a Diário
 * entry's, else her film's mark, #1682); on her `/historico`, the film's page. */
const hrefOf = (item: HistoryCard, handle: string | undefined) => {
  if (handle === undefined) return titlePath(item.film, item.kind)
  return watchPagePath(handle, item)
}

function HistoryRow({
  item,
  own,
  handle,
}: {
  item: HistoryCard
  own: boolean
  handle?: string
}) {
  const href = hrefOf(item, handle)
  return (
    <>
      {/* The title is the link a screen reader hears. */}
      <a
        href={href}
        tabIndex={-1}
        aria-hidden="true"
        className="block w-16 shrink-0 self-start"
      >
        <Poster
          src={item.poster}
          title={item.title}
          sizes="64px"
          className="rounded-sm"
        />
      </a>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 className="text-title-s text-balance font-stretch-semi-condensed">
          <a
            href={href}
            className="tap-target text-fg underline-offset-3 hover:underline"
          >
            {titled(item)}
          </a>
        </h3>
        {item.originalTitle !== null && (
          <p className="text-caption text-fg-2 italic">{item.originalTitle}</p>
        )}
        <Meta item={item} />
        <Said item={item} />
        {own && <OwnActions item={item} />}
      </div>
    </>
  )
}

/** Her own watch's Editar and Apagar, or why she cannot change it. */
function OwnActions({ item }: { item: HistoryCard }) {
  const origin = originOf(item.source.kind)
  if (!item.editable || origin === null)
    return (
      <p className="text-caption text-fg-2">
        {WATCH_HISTORY.readOnly(item.source.kind)}
      </p>
    )
  return (
    <div className="flex flex-wrap items-start gap-2">
      {origin === 'sessao' ? (
        <SessionFold item={item} />
      ) : (
        <>
          <EditFold item={item} origin={origin} />
          <RemoveFold item={item} origin={origin} />
        </>
      )}
    </div>
  )
}

/** The day, where it came from, her Nota, "revisto" and "só você". */
function Meta({ item }: { item: HistoryCard }) {
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>
        {item.day === null ? WATCH_HISTORY.forgotten : shortDate(item.day)}
      </span>
      <span>{WATCH_HISTORY.source(item.source.kind)}</span>
      {item.rating !== null && (
        <span
          aria-label={WATCH_HISTORY.ratingLabel(item.rating)}
          className="font-semibold text-fg"
        >
          {WATCH_HISTORY.rating(item.rating)}
        </span>
      )}
      {item.rewatch && <span>{WATCH_HISTORY.rewatch}</span>}
      {item.visibility === 'private' && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {WATCH_HISTORY.onlyYou}
        </span>
      )}
      {item.hidden && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {WATCH_HISTORY.hidden}
        </span>
      )}
    </p>
  )
}

/** Her text's paragraphs, a blank line apart, each keyed by where it starts in the text. */
const paragraphsOf = (text: string) => {
  const out: { part: string; at: number }[] = []
  const gap = /\n\s*\n/g
  let at = 0
  for (const match of text.matchAll(gap)) {
    out.push({ part: text.slice(at, match.index), at })
    at = match.index + match[0].length
  }
  out.push({ part: text.slice(at), at })
  return out
}

/** What she wrote, a paragraph per blank line; folded with a Spoiler. */
function Said({ item }: { item: HistoryCard }) {
  if (item.text === null) return null
  const text = (
    <div className="flex flex-col gap-2 font-ui text-body-m text-pretty break-words whitespace-pre-line text-fg">
      {paragraphsOf(item.text).map(({ part, at }) => (
        <p key={at}>{part}</p>
      ))}
    </div>
  )
  if (!item.spoiler) return text
  return (
    <SpoilerFold
      className="font-ui text-body-m"
      summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
    >
      {text}
    </SpoilerFold>
  )
}

/** The hidden fields every form of a watch sends. */
function Names({
  item,
  origin,
  action,
}: {
  item: HistoryCard
  origin: HistoryOrigin
  action: 'editar' | 'apagar'
}) {
  return (
    <>
      <input type="hidden" name="acao" value={action} />
      <input type="hidden" name="origem" value={origin} />
      <input type="hidden" name="id" value={item.id} />
    </>
  )
}

const EDIT_TRIGGER = buttonClass({ variant: 'quiet', className: '-ml-2' })
const REMOVE_TRIGGER = buttonClass({
  variant: 'quiet',
  className: 'text-error',
})

/** Editar or Apagar: the triggers stay side by side, and the open form
 * takes the whole width under them. */
function Fold({
  label,
  danger = false,
  children,
}: {
  label: string
  danger?: boolean
  children: ReactNode
}) {
  return (
    <Collapsible className="contents">
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className={danger ? REMOVE_TRIGGER : EDIT_TRIGGER}
          />
        }
      >
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="order-last basis-full">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Editar: the watch's form, prefilled. */
function EditFold({
  item,
  origin,
}: {
  item: HistoryCard
  origin: HistoryOrigin
}) {
  const { edit } = WATCH_HISTORY
  const trakt = origin === 'trakt'
  return (
    <Fold label={edit.open}>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={edit.title(item.title)}
        className="flex flex-col gap-3"
      >
        {(busy) => (
          <>
            <Names item={item} origin={origin} action="editar" />
            <DayFields day={item.day} forgot={!trakt} />
            <RatingScale
              name="nota"
              label={edit.rating}
              defaultValue={
                item.rating === null ? null : Math.round(item.rating)
              }
              none={edit.noRating}
            />
            {trakt ? (
              <p className="text-caption text-fg-2">{edit.traktHint}</p>
            ) : (
              <AppFields item={item} />
            )}
            <div>
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'secondary' })}
              >
                <BusyLabel
                  busy={busy}
                  label={edit.save}
                  pending={edit.saving}
                />
              </button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}

/** The watch's day and, but on a Trakt watch, "não lembro". */
function DayFields({ day, forgot }: { day: string | null; forgot: boolean }) {
  const { edit } = WATCH_HISTORY
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-[200px]">
        <TextField
          name="dia"
          label={edit.day}
          hint={edit.dayHint}
          inputMode="numeric"
          autoComplete="off"
          placeholder={edit.dayFormat}
          pattern="\d{1,2}/\d{1,2}/\d{4}"
          defaultValue={day === null ? '' : brDay(day)}
        />
      </div>
      {forgot && (
        <Option name="nao-lembro" defaultChecked={day === null}>
          {edit.forgot}
        </Option>
      )}
    </div>
  )
}

/** What only a watch of the app holds: "já tinha visto", "o que achou", its spoiler and "só eu". */
function AppFields({ item }: { item: HistoryCard }) {
  const { edit } = WATCH_HISTORY
  return (
    <>
      <div className="self-start">
        <Option name="revisto" defaultChecked={item.rewatch}>
          {edit.rewatch}
        </Option>
      </div>
      <TextArea
        name="achou"
        rows={3}
        maxLength={WATCH_TEXT_MAX}
        label={edit.text}
        hint={edit.textHint}
        defaultValue={item.text ?? ''}
      />
      <div className="flex flex-wrap gap-2">
        <Option name="spoiler" defaultChecked={item.spoiler}>
          {edit.spoiler}
        </Option>
        <Option name="so-eu" defaultChecked={item.visibility === 'private'}>
          {edit.onlyMe}
        </Option>
      </div>
      <p className="text-caption text-fg-2">{edit.onlyMeHint}</p>
    </>
  )
}

/** A Sessão's watch: only "só eu" (map #1740), kept in her file, never in the Sessão's. */
function SessionFold({ item }: { item: HistoryCard }) {
  const { edit } = WATCH_HISTORY
  return (
    <Fold label={edit.open}>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={edit.title(item.title)}
        className="flex flex-col gap-3"
      >
        {(busy) => (
          <>
            <Names item={item} origin="sessao" action="editar" />
            <div className="self-start">
              <Option
                name="so-eu"
                defaultChecked={item.visibility === 'private'}
              >
                {edit.onlyMe}
              </Option>
            </div>
            <p className="text-caption text-fg-2">{edit.sessionHint}</p>
            <div>
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'secondary' })}
              >
                <BusyLabel
                  busy={busy}
                  label={edit.save}
                  pending={edit.saving}
                />
              </button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}

/** Apagar: opening the fold is the question, its button the yes. */
function RemoveFold({
  item,
  origin,
}: {
  item: HistoryCard
  origin: HistoryOrigin
}) {
  const { remove } = WATCH_HISTORY
  return (
    <Fold label={remove.open} danger>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={remove.open}
        className="flex flex-col gap-2"
      >
        {(busy) => (
          <>
            <Names item={item} origin={origin} action="apagar" />
            <p className="text-body-m text-fg">
              {origin === 'trakt' ? remove.confirmTrakt : remove.confirm}
            </p>
            <div>
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'danger' })}
              >
                <BusyLabel
                  busy={busy}
                  label={remove.button}
                  pending={remove.pending}
                />
              </button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}

function useEpisodeRemoval() {
  const client = useQueryClient()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function remove(episode: string) {
    setStatus('busy')
    try {
      if (!(await removeEpisode({ data: episode }))) {
        setStatus('failed')
        return
      }
      await client.invalidateQueries({ queryKey: myHistoryQuery().queryKey })
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }
  return { status, remove }
}

function SeriesHistory({ series }: { series: readonly HistorySeries[] }) {
  const { status, remove } = useEpisodeRemoval()
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-body-m font-semibold">
        Séries · Só você vê os episódios
      </h2>
      {status === 'failed' && (
        <Alert>
          Não foi possível desmarcar. Confira a fonte ou tente de novo.
        </Alert>
      )}
      {series.map((item) => (
        <details key={item.show} className="rounded-lg bg-sunken px-3">
          <summary className="cursor-pointer py-3 font-semibold">
            {seriesLabel(item)}
          </summary>
          {item.seasons.map((group) => (
            <details key={group.season} className="pl-3">
              <summary className="cursor-pointer py-3">
                {seasonLabel(group)}
              </summary>
              {group.episodes.map((mark) => (
                <div
                  key={mark.episode}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <p className="text-meta text-ink-2">{episodeLabel(mark)}</p>
                  {mark.editable && (
                    <button
                      type="button"
                      className={buttonClass({ variant: 'secondary' })}
                      disabled={status === 'busy'}
                      onClick={() => void remove(mark.episode)}
                    >
                      Desmarcar {mark.code ?? mark.title}
                    </button>
                  )}
                </div>
              ))}
            </details>
          ))}
        </details>
      ))}
    </section>
  )
}
