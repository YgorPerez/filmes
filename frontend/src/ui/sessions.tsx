import {
  missingOf,
  type SessionView as SessionViewModel,
} from '@filmes/finder/session-view'
import { AppLink } from './ds/button'
import {
  lazy,
  Suspense,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode,
  Fragment,
  useEffect,
  useState,
} from 'react'
import { useHydrated, MutationForm, PostAnswers } from './post-form'
import { useMutationSubmit } from './mutation-submit'
import { Icon, InlineIcon } from './ds/icons'
import { BAR_OUTLINE, buttonVariants } from './session-actions'
import { SURPRISE, SESSION_EDIT, SESSIONS, spoken } from './billboard-lines'
import { SESSION_QR } from './billboard-lines'
import type { QueryClient } from '@tanstack/react-query'
import {
  sessionDeletionSubmit,
  reopenSubmit,
} from '#/content/session-mutations'
import { cx } from './ds/cx'
import { COMPACT_MENU_ROW as MENU_ROW } from './ds/button-class'
import { PostFailed, Alert } from './ds/notice'
import { useRouter } from '@tanstack/react-router'
import { Sheet } from './ds/sheet'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { SessionCover, AddedNotes } from './session-frame'
import {
  ConfirmForm,
  type Confirm,
  SessionTonight,
  type HeadPerson,
  SessionPeople,
  SessionAllYes,
} from './session-link'
import { createPortal } from 'react-dom'
import {
  isReplyRefusal,
  type ReplyRefusal,
  type SessionNotice,
} from '#/content/owner'
import {
  feedbackPath,
  sessionPath,
  SESSIONS_PATH,
  PENDING_FEEDBACK_PATH,
  sessionDeletePath,
  groupStatsPath,
  titlePath,
} from '#/content/paths'
import { sessionEditPath } from '#/content/session-request'
import { ownerPredictionBreakdown } from '#/content/film-page'
import type { CartazPage } from '#/platform/film-page'
import type { PageReading, SessionItem } from '#/platform/sessions'
import {
  Billboard,
  BillboardRequest,
  Dropped,
  LegendKey,
  ChosenReactions,
} from './billboard'
import { BILLBOARD, titleKind, type TitleKind } from './billboard-lines'
import { forgetMarks, openStorage, panelWords } from './billboard-marks'
import { closeOnOutside, HEAD_POPOVERS } from './ds/sheet-behaviour'
import { usePageBody } from './page-pending'
import { RowArrow } from './ds/avatar'
import { Slip } from './ds/page-head'
import { Notice } from './ds/notice'
import {
  Avatars,
  SessionDate,
  NewSessionLink,
  SessionFrame,
} from './session-frame'
import { DJ_PANEL } from './household-settings'
import { CHOSEN_CURRENT } from './ds/button-class'
import {
  childLimitOf,
  isKeptLeft,
  keptLeftLine,
  plainWarnings,
} from '#/content/form-fields'
import { PairwiseAnswers } from './session-frame'
import { PredictionBreakdownLoader } from './film-declared'
import { NOMINATE } from './gallery-query'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { openVoting, useVotingKept } from './vote-sides'
import { FilmTitle } from './ds/film-cover'
import { Poster } from './ds/poster'
import { sessionNoteQuery } from './my-taste-queries'

// The way in to an open Session from the Cartaz's head (#396, #1037): one "Chamar" (#1509), in the Session's ⋯ since #1533,
// that opens the Link da Sessão as a QR code, full screen, so the Presentes in the TV room join from their phones, with the
// six-character code (#646) and Compartilhar for whoever is not in the room. The code is drawn in the page
// (`session-qr-dialog.tsx`), from the link alone, so nothing leaves it.
//
// Before the JavaScript (#1090), the dialog cannot open: "Chamar" is a link to the Link da Sessão itself, to open or
// long-press and copy.

/** The dialog and its QR encoder, loaded on the first "Chamar". */
const QrDialog = lazy(async () => ({
  default: (await import('./session-qr-dialog')).QrDialog,
}))

/** "Chamar" (#1509), a quiet link or, in the Session's ⋯, a row (`className`, #1533). With the JavaScript it opens the
 * dialog through `onOpen`; before it, it is the Link da Sessão itself. */
function CallTrigger({
  url,
  onOpen,
  className = buttonVariants({ variant: 'link', className: 'px-xs' }),
}: {
  url: string
  onOpen: () => void
  className?: string
}) {
  const hydrated = useHydrated()
  const label = (
    <>
      <InlineIcon name="invite" />
      {SESSION_QR.call}
    </>
  )
  if (!hydrated)
    return (
      <AppLink href={url} className={className}>
        {label}
      </AppLink>
    )
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={className}
      onClick={onOpen}
    >
      {label}
    </button>
  )
}

/** The full-screen dialog, loaded on the first "Chamar". Its owner keeps
 * whether it is open, so it outlives the menu that opened it (#1533). */
function QrLayer({
  url,
  code = null,
  onClose,
}: {
  url: string
  /** The join code (#646), typed on `/participar` instead of the link. */
  code?: string | null
  onClose: () => void
}) {
  return (
    <Suspense fallback={null}>
      <QrDialog url={url} code={code} onClose={onClose} />
    </Suspense>
  )
}

type SessionDeleteProps = {
  action: string
  hasFacts: boolean
}

/** `action`, where the form posts (`sessionDeletePath`). */
function SessionDelete({ action, hasFacts }: SessionDeleteProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const description = useId()
  const { onSubmit, busy, failed } = useMutationSubmit()
  // The dialog opens only with the JavaScript: until the page hydrates the
  // button waits disabled, or a tap would be lost (#984).
  const live = useHydrated()
  return (
    <>
      <button
        type="button"
        // Destructive: danger's red, last in the menu (#934).
        className={cx(
          MENU_ROW,
          'text-error disabled:cursor-default disabled:opacity-60',
        )}
        onClick={() => dialog.current?.showModal()}
        disabled={!live}
      >
        {/* The bin of every Excluir (#1231), not a ×, which closes (#1298). */}
        <Icon name="trash" size={20} className="shrink-0" />
        Excluir
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        aria-describedby={description}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[460px] rounded-md border border-line bg-raised p-xl text-fg backdrop:bg-black/50"
      >
        <MutationForm
          submit={sessionDeletionSubmit}
          action={action}
          onSubmit={onSubmit}
          className="flex flex-col gap-lg"
        >
          <h2 id={heading} className="text-title-m">
            Excluir Sessão?
          </h2>
          <p id={description} className="text-fg-2">
            A Sessão sai da lista, da Satisfação e do Histórico de apostas. O
            link para de aceitar respostas, e as respostas par a par que
            esperavam decisão saem. O que já foi para o Trakt fica lá.
          </p>
          {hasFacts && <FactsChoice />}
          <p className="text-caption text-fg-2">O app não desfaz a exclusão.</p>
          <PostFailed failed={failed} />
          <DeleteActions
            busy={busy !== null}
            onCancel={() => dialog.current?.close()}
          />
        </MutationForm>
      </dialog>
    </>
  )
}

/** What happens to the Fatos the Sessão recorded, asked only when it has some. */
function FactsChoice() {
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="mb-xs font-semibold">
        O que fazer com os Fatos da Sessão?
      </legend>
      <label className="flex items-start gap-sm">
        <input type="radio" name="modo" value="keep_taste" required />
        <span>
          Manter o gosto. As Notas, os Já vistos e os Declarados continuam
          valendo.
        </span>
      </label>
      <label className="flex items-start gap-sm">
        <input type="radio" name="modo" value="erase" required />
        <span>Apagar tudo, com os Fatos da Sessão.</span>
      </label>
    </fieldset>
  )
}

/** Cancel, which only closes the dialog, and the delete itself; both off while the post runs. */
function DeleteActions({
  busy,
  onCancel,
}: {
  busy: boolean
  onCancel: () => void
}) {
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      <button
        type="button"
        className={buttonVariants({ variant: 'option' })}
        onClick={onCancel}
        disabled={busy}
      >
        Cancelar
      </button>
      <button
        type="submit"
        className={buttonVariants({ variant: 'commit' })}
        disabled={busy}
      >
        Excluir Sessão
      </button>
    </div>
  )
}

/** A draw as the page has it (`SurpriseState`): the films drawn before and the drawn film, null once "Outro" drew them all.
 * `drawing`: the next draw is on its way (#1041): the sheet keeps the last one, or its skeleton on the first. */
export type Surprise = {
  after: readonly string[]
  draw: { film: string; title: string; left: number } | null
  drawing?: boolean
}

/** The first draw while it comes: the poster and the lines where they will land. */
function DrawingSkeleton() {
  return (
    <div className="grid grid-cols-[96px_1fr] items-start gap-md">
      <Skeleton className="aspect-[2/3] w-full rounded-sm" />
      <div className="flex min-w-0 flex-col gap-xs">
        <SkeletonText width="70%" className="text-title-m" />
        <SkeletonText width="90%" />
        <SkeletonText width="60%" className="text-caption" />
      </div>
      <span className="sr-only">{SURPRISE.drawing}</span>
    </div>
  )
}

/** The drawn film as the Cartaz shows it: its poster and the title of
 * its section (its Motivo), null in "Outras escolhas". */
type SurpriseLook = { poster: string | null; reason: string | null }

/** A link of the draw that, with the JavaScript, changes only the
 * address: the page draws in place, without reloading (#935). */
function InPlace({
  href,
  className,
  children,
}: {
  href: string
  className: string
  children: ReactNode
}) {
  const router = useRouter({ warn: false })
  // A tap while the page still hydrates is the browser's: the router listens to the address only once its effects ran, and a
  // navigate before that changes the address and nothing else (the draw that never opened, #1041).
  const hydrated = useHydrated()
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!router || !hydrated) return
    event.preventDefault()
    void router.navigate({ href, resetScroll: false })
  }
  return (
    <AppLink href={href} onClick={go} className={className}>
      {children}
    </AppLink>
  )
}

type DrawnProps = {
  page: string
  surprise: Surprise
  look: SurpriseLook | null
  confirm: Confirm
  heading: string
  /** In the sheet, whose header row says "Surpresa" next to the X (#1423): no heading of its own. */
  inSheet: boolean
}

/** "Surpresa" over the draw on the page, before the JavaScript; in the sheet, its header says it. */
function DrawnHeading({ id, hidden }: { id: string; hidden: boolean }) {
  if (hidden) return null
  return (
    <h2 id={id} className="text-caption text-fg-2">
      {SURPRISE.heading}
    </h2>
  )
}

/** The draw itself: the poster, the title, its Motivo, how the draw weighs, "Hoje é este" (Hoje é este's Confirmar) with
 * "Outro" beside it (#1457); once "Outro" drew them all, "Sortear de novo". On the page, "Deixa pra lá" too; in the sheet,
 * its X is that way out, with Esc, so the two never stand side by side (#1457). */
function Drawn({
  page,
  surprise: { draw, after, drawing = false },
  look,
  confirm,
  heading,
  inSheet,
}: DrawnProps) {
  const drop = inSheet ? null : (
    <InPlace href={page} className="underline">
      {SURPRISE.drop}
    </InPlace>
  )
  if (drawing && draw === null)
    return (
      <>
        <DrawnHeading id={heading} hidden={inSheet} />
        <DrawingSkeleton />
        {drop && <p>{drop}</p>}
      </>
    )
  if (draw === null)
    return (
      <>
        <DrawnHeading id={heading} hidden={inSheet} />
        <p className="text-fg-2">{SURPRISE.done}</p>
        <p className="flex flex-wrap items-center gap-sm">
          <InPlace
            href={`${page}?surpresa=sim`}
            className={buttonVariants({ variant: 'option' })}
          >
            {SURPRISE.again}
          </InPlace>
          {drop}
        </p>
      </>
    )
  return (
    <>
      <DrawnHeading id={heading} hidden={inSheet} />
      <DrawnFilm draw={draw} look={look} drawing={drawing} />
      <ConfirmForm
        confirm={confirm}
        film={draw.film}
        label={SURPRISE.heading}
        button={SURPRISE.accept}
        beside={
          draw.left > 0 && (
            <InPlace
              href={`${page}?surpresa=${[...after, draw.film].join(',')}`}
              className={buttonVariants({ variant: 'option' })}
            >
              {SURPRISE.other}
            </InPlace>
          )
        }
      />
      {drop && <p>{drop}</p>}
    </>
  )
}

/** The drawn film: its poster, its title, its Motivo and how the draw weighs; faded while "Outro" brings the next. */
function DrawnFilm({
  draw,
  look,
  drawing,
}: {
  draw: NonNullable<Surprise['draw']>
  look: SurpriseLook | null
  drawing: boolean
}) {
  return (
    <div
      aria-busy={drawing || undefined}
      className={`grid grid-cols-[96px_1fr] items-start gap-md transition-opacity duration-(--duration-state) ${drawing ? 'opacity-50' : ''}`}
    >
      <SessionCover
        poster={look?.poster ?? null}
        title={draw.title}
        sizes="96px"
        load="priority"
        className="w-full"
      />
      <div className="flex min-w-0 flex-col gap-xs">
        <p className="text-title-m text-balance">{draw.title}</p>
        {look?.reason && <p className="text-fg">{look.reason}</p>}
        <p className="text-caption text-fg-2">{SURPRISE.how}</p>
      </div>
    </div>
  )
}

/** The drawn film in a sheet over the Cartaz once the JavaScript is in (#935), the design system's (#1342), "Surpresa" in
 * its header row next to the X (#1423): Esc, Fechar, a tap outside and a drag down are "Deixa pra lá", which the sheet no
 * longer repeats as a link (#1457). */
function SurpriseSheet({
  page,
  children,
}: {
  page: string
  children: ReactNode
}) {
  const router = useRouter({ warn: false })
  const dropped = useRef(false)
  const drop = () => {
    if (dropped.current || !router) return
    dropped.current = true
    void router.navigate({ href: page, resetScroll: false })
  }
  return (
    <Sheet open onClose={drop} title={SURPRISE.heading}>
      <section className="flex flex-col gap-md">{children}</section>
    </Sheet>
  )
}

/** Surpreenda-me (#652), for a Dono among the Presentes: the link that draws a film from the Session's list; drawn, the film
 * with its poster and Motivo, "Hoje é este" (Hoje é este's Confirmar, posted with `filme`), "Outro" (the address carries
 * every film drawn so far, so none repeats) and "Deixa pra lá", which records nothing. With the JavaScript the draw opens in
 * a sheet without reloading the page (#935); before it, in place on the page. `page` is the Session's page. */
function SessionSurprise({
  page,
  surprise,
  look = null,
  confirm,
}: {
  page: string
  /** Null before the Dono asks. */
  surprise: Surprise | null
  look?: SurpriseLook | null
  confirm: Confirm
}) {
  const heading = useId()
  const hydrated = useHydrated()
  if (surprise === null)
    return (
      // A link, below Votar and Sugerir in weight (#934).
      <p>
        <InPlace
          href={`${page}?surpresa=sim`}
          className={buttonVariants({ variant: 'link' })}
        >
          {SURPRISE.ask}
        </InPlace>
      </p>
    )
  const drawn = (
    <Drawn
      page={page}
      surprise={surprise}
      look={look}
      confirm={confirm}
      heading={heading}
      inSheet={hydrated}
    />
  )
  if (hydrated) return <SurpriseSheet page={page}>{drawn}</SurpriseSheet>
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-xl"
    >
      {drawn}
    </section>
  )
}

/** "Contar como foi": the Session's Feedback form. */
function FeedbackLink({ session }: { session: string }) {
  return (
    <AppLink
      href={feedbackPath(session)}
      className={buttonVariants({ variant: 'option', className: 'self-start' })}
    >
      {SESSIONS.list.feedback}
    </AppLink>
  )
}

/** What a closed Session ended with; the title in italic, so "50%" reads as a film (#1427). */
function outcome(s: SessionItem): ReactNode {
  const { list } = SESSIONS
  if (!s.chosen) return list.nothing
  if (s.chosen.title === null) return list.outside
  return (
    <>
      {list.saw} <i>{s.chosen.title}</i>
    </>
  )
}

/** An open Session's shelf by title (#272): what the night was, at a glance; the first three, in italic as the Evidence sets
 * a title (#1427), and how many more. */
function shelfOf(s: SessionItem): ReactNode {
  const titles = s.recommendation.map((film) => film.title)
  if (titles.length === 0) return SESSIONS.films(0)
  return (
    <>
      {titles.slice(0, 3).map((title, index) => (
        <Fragment key={title}>
          {index > 0 && ' · '}
          <i>{title}</i>
        </Fragment>
      ))}
      {titles.length > 3 && SESSIONS.list.more(titles.length - 3)}
    </>
  )
}

/** Who watched, as the row's caption: "Você" for the Dono looking, first (#1427). */
const whoOf = (s: SessionItem, viewer: string | undefined) =>
  SESSIONS.list.who(
    s.attendees.some((a) => a.person === viewer),
    s.attendees.filter((a) => a.person !== viewer).map((a) => a.name),
  )

/** What was asked, in one quiet line (#272): the Dono's words and what she added later; the Climas and Restrições only when
 * she typed no words, as they say the same thing. */
const askedOf = (s: SessionItem) => {
  const said = [s.request, ...s.additions.map((a) => `+ ${a}`)].filter(
    (text): text is string => Boolean(text),
  )
  if (said.length > 0) return said.join(' ')
  return [...s.moods, ...s.constraints].join(', ')
}

/** Who watched, then "aberta", "para contar" from the day after its current version, or "contada" (#272, #936); no version
 * number, which is the engine's. */
function RowState({
  session: s,
  viewer,
}: {
  session: SessionItem
  viewer: string | undefined
}) {
  const { list } = SESSIONS
  return (
    <span className="flex flex-wrap items-center gap-x-sm gap-y-2xs text-caption text-fg-2">
      <span>{whoOf(s, viewer)}</span>
      {s.household && (
        <span>
          · {s.household.name ?? HOUSEHOLD_DEFAULTS.sessionHouseholdDeleted}
        </span>
      )}
      <span
        className={`rounded-full border px-sm text-control-s uppercase ${s.open ? 'border-fg text-fg' : 'border-line text-fg-2'}`}
      >
        {s.toTell ? list.toTell : s.open ? list.open : list.told}
      </span>
    </span>
  )
}

function SessionRow({
  session: s,
  viewer,
}: {
  session: SessionItem
  viewer: string | undefined
}) {
  const asked = askedOf(s)
  return (
    <li>
      <Slip
        as="article"
        head={
          <AppLink
            href={sessionPath(s.id)}
            className="flex min-h-touch items-center gap-lg text-fg no-underline hover:underline"
          >
            <Avatars
              people={s.attendees.map((a) => ({
                slug: a.person,
                name: a.name,
              }))}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-2xs">
              <span className="text-title-m">
                <SessionDate date={s.date} />
              </span>
              <RowState session={s} viewer={viewer} />
            </span>
            <RowArrow />
          </AppLink>
        }
      >
        <div className="flex flex-col gap-sm">
          <div className="min-w-0">
            <p className="font-medium text-pretty">
              {s.open ? shelfOf(s) : outcome(s)}
            </p>
            <SessionPosters posters={s.posters} />
            {asked && (
              <p className="mt-2xs text-caption text-fg-2 wrap-anywhere">
                {asked}
              </p>
            )}
          </div>
          {s.open && (
            <div className="flex justify-end">
              <FeedbackLink session={s.id} />
            </div>
          )}
        </div>
      </Slip>
    </li>
  )
}

function SessionPosters({ posters }: { posters: SessionItem['posters'] }) {
  if (!posters?.length) return null
  return (
    <div className="mt-sm flex gap-sm">
      {posters.map(({ id, ...poster }) => (
        <Poster key={id} {...poster} sizes="64px" className="w-16" />
      ))}
    </div>
  )
}

/** No Session, or none to tell (#272): what a Session is and the way to one, or what goes here once a film was seen. */
function EmptyList({ pendingOnly }: { pendingOnly: boolean }) {
  const { list } = SESSIONS
  return (
    <section className="flex flex-col items-start gap-md">
      <h2 className="text-title-m">
        {pendingOnly ? list.pendingEmpty : list.empty}
      </h2>
      <p className="max-w-[60ch] text-fg-2">
        {pendingOnly ? list.pendingEmptyLead : list.emptyLead}
      </p>
      {!pendingOnly && <NewSessionLink>{list.emptyAction}</NewSessionLink>}
    </section>
  )
}

/** The open Sessions first, then the told ones, each the latest first (#272). */
const openFirst = (sessions: readonly SessionItem[]) => [
  ...sessions.filter((s) => s.open),
  ...sessions.filter((s) => !s.open),
]

/** The history or the Sessions still waiting for Feedback. */
export function SessionList({
  sessions,
  pendingOnly = false,
  viewer,
  deleted = false,
}: {
  sessions: SessionItem[] | null
  pendingOnly?: boolean
  /** A Session was just deleted (#936). */
  deleted?: boolean
  /** The Dono looking: the list links to the Estatísticas of her Sessions (#623). */
  viewer?: string
}) {
  const { list } = SESSIONS
  const filters = [
    { href: SESSIONS_PATH, label: list.all, current: !pendingOnly },
    { href: PENDING_FEEDBACK_PATH, label: list.pending, current: pendingOnly },
  ]
  return (
    <SessionFrame back={SESSIONS.today} backTo="/" wide>
      <header className="flex flex-wrap items-center justify-between gap-lg">
        <h1 className="text-display font-stretch-condensed">{list.title}</h1>
        <div className="flex flex-wrap items-center gap-sm">
          {viewer !== undefined && (sessions?.length ?? 0) > 0 && (
            <AppLink
              href={groupStatsPath([viewer])}
              className={buttonVariants({ variant: 'option' })}
            >
              {list.stats}
            </AppLink>
          )}
          {/* One orange button (#272): the empty list has its own. */}
          {(pendingOnly || (sessions?.length ?? 0) > 0) && (
            <NewSessionLink>{list.create}</NewSessionLink>
          )}
        </div>
      </header>
      <nav
        aria-label={list.filters}
        className="flex flex-wrap gap-sm border-b border-line pb-xl"
      >
        {filters.map(({ href, label, current }) => (
          <AppLink
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={buttonVariants({
              variant: 'option',
              className: CHOSEN_CURRENT,
            })}
          >
            {label}
          </AppLink>
        ))}
      </nav>
      {deleted && <Notice tone="ok">{list.deleted}</Notice>}
      {sessions === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : sessions.length === 0 ? (
        <EmptyList pendingOnly={pendingOnly} />
      ) : (
        <ul
          aria-label={pendingOnly ? list.pending : list.title}
          className="flex flex-col gap-md min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start"
        >
          {openFirst(sessions).map((session) => (
            <SessionRow key={session.id} session={session} viewer={viewer} />
          ))}
        </ul>
      )}
    </SessionFrame>
  )
}

/** `/sessoes/<id>`: the Session and its Cartaz (Já vi, Trocar, stars, comments, acrescentar; Enviar posts to
 * `/sessoes/<id>/responder`). `page` is `'unknown'` when there is no Session by that id, null when the engine cannot run on
 * this server; `notice` and `refusal` are what the form or the last reply said, and `words` the acrescentar's words the
 * reading did not take, `filters` the ones it read as a list filter (#1221) and `excluded` what they take out, when they
 * only exclude (#1411); `suggest`, that the Dono asked for Hoje é este from the Votos so far (#398), and `surprise`, the
 * film Surpreenda-me drew (#652). The way back leads to Hoje, where the Sessões live (#991). */
export function SessionScreen({
  page,
  notice,
  refusal,
  words,
  filters,
  excluded,
  suggest = false,
  surprise = null,
}: {
  page: CartazPage | 'unknown' | null
  notice?: SessionNotice
  refusal?: ReplyRefusal
  words?: readonly string[]
  filters?: readonly string[]
  excluded?: readonly string[]
  suggest?: boolean
  surprise?: Surprise | null
}) {
  return (
    <SessionFrame back={SESSIONS.today} backTo="/" wide>
      {page === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : page === 'unknown' ? (
        <UnknownSession />
      ) : (
        <SessionView
          key={page.session.id}
          page={page}
          notice={notice}
          refusal={refusal}
          words={words}
          filters={filters}
          excluded={excluded}
          suggest={suggest}
          surprise={surprise}
        />
      )}
    </SessionFrame>
  )
}

/** No Session by that id: what it is, and the two ways on (#272). */
function UnknownSession() {
  const { session } = SESSIONS
  return (
    <section className="flex flex-col gap-lg">
      <h1 className="text-display font-stretch-condensed">{session.unknown}</h1>
      <p className="text-fg-2">{session.unknownLead}</p>
      <div className="flex flex-wrap gap-sm">
        <AppLink
          href={SESSIONS_PATH}
          className={buttonVariants({ variant: 'option' })}
        >
          {session.toList}
        </AppLink>
        <NewSessionLink>{session.toNew}</NewSessionLink>
      </div>
    </section>
  )
}

/** Hoje é este was confirmed: the Votos closed (#398). */
const isConfirmed = (billboard: CartazPage['billboard']) =>
  billboard?.tonight?.confirmed === true

/** One Presente: no Votos, no QR, and the words in the singular (#966). */
const isSolo = (billboard: { attendees: readonly unknown[] }) =>
  billboard.attendees.length === 1

/** The Votos still matter: a group whose Hoje é este is not confirmed (#966). */
const voting = (page: CartazPage) =>
  page.session.attendees.length > 1 && !isConfirmed(page.billboard)

/** What the head's ⋯ opens over the page: the menu itself, or a layer one of its rows opened (#1533). The head keeps it, so
 * the layer outlives the menu that closed. */
type HeadLayer = 'menu' | 'call' | 'nominate' | null

type SessionHeadProps = {
  page: CartazPage
  onNominated: (reply: string) => void
  /** A Confirmar over the Cartaz holds the velvet. */
  confirms: boolean
}

/** Keep the date and menu together, then the Presentes and the optional vote. */
function SessionHead({ page, onNominated, confirms }: SessionHeadProps) {
  const s = page.session
  const [layer, setLayer] = useState<HeadLayer>(null)
  const body = usePageBody()
  const router = useRouter({ warn: false })
  const close = () => setLayer(null)
  return (
    <header className="flex flex-col gap-2xs">
      <div className="flex items-start justify-between gap-md">
        <h1 className="min-w-0 text-display font-stretch-condensed">
          <SessionDate date={s.date} />
        </h1>
        <SessionMenu
          page={page}
          open={layer === 'menu'}
          onOpen={() => setLayer('menu')}
          onClose={close}
          onCall={() => setLayer('call')}
          onNominate={() => setLayer('nominate')}
        />
      </div>
      <SessionPeople people={headPeople(page)} pages={page.personPages} />
      {page.voteLink && voting(page) && (
        <VoteButton session={s.id} href={page.voteLink} outline={confirms} />
      )}
      {layer === 'call' && page.sessionLink && (
        <QrLayer
          url={page.sessionLink}
          code={page.joinCode ?? null}
          onClose={close}
        />
      )}
      {layer === 'nominate' &&
        body !== null &&
        createPortal(
          <Suspense fallback={null}>
            <NominateSheet
              session={s.id}
              onClose={close}
              onDone={(reply) => {
                onNominated(reply)
                void router?.invalidate()
              }}
            />
          </Suspense>,
          body,
        )}
    </header>
  )
}

/** Before hydration the link opens her swipe. Kept turns resume on this device. Votar is the velvet unless a Confirmar
 * (`outline`) or the reply's bar has it (#2731). */
function VoteButton({
  session,
  href,
  outline,
}: {
  session: string
  href: string
  outline: boolean
}) {
  const kept = useVotingKept(session)
  return (
    <AppLink
      href={href}
      onClick={(event) => {
        event.preventDefault()
        openVoting(session)
      }}
      className={buttonVariants({
        variant: kept || outline ? 'option' : 'primary',
        className: cx('mt-xs self-start', BAR_OUTLINE),
      })}
    >
      {kept ? SESSIONS.session.voteBack : SESSIONS.session.vote}
    </AppLink>
  )
}

/** The Presentes as the head names them: the Cartaz's labels, with the
 * Dono who looks as "Você", when there is a Cartaz; else their names. */
const headPeople = (page: CartazPage): HeadPerson[] =>
  page.session.attendees.map((attendee) => {
    const shown = page.billboard?.attendees.find(
      (p) => p.slug === attendee.person,
    )
    return {
      slug: attendee.person,
      name: attendee.name,
      label: shown?.label ?? attendee.name,
      self: shown?.owner ?? false,
    }
  })

/** Chamar opens the way in to an open Session (#1037, #1509) until Hoje é este is confirmed (#966). */
const invitable = (page: CartazPage) =>
  Boolean(page.sessionLink) &&
  page.session.open &&
  page.billboard !== null &&
  !isConfirmed(page.billboard)

type MenuProps = {
  page: CartazPage
  open: boolean
  onOpen: () => void
  onClose: () => void
  onCall: () => void
  onNominate: () => void
}

/** The head's ⋯ (#1509, #1533): everything the head no longer shows. Too many rows for a menu, so with the JavaScript it is
 * a sheet (the drawer, `ds/sheet.tsx`); before it, a menu under the ⋯, whose rows are links. */
function SessionMenu(props: MenuProps) {
  const hydrated = useHydrated()
  const face = <span aria-hidden="true">⋯</span>
  const button =
    'grid size-touch cursor-pointer list-none place-items-center rounded-full border border-line bg-raised text-title-m leading-none text-fg [&::-webkit-details-marker]:hidden'
  if (!hydrated)
    return (
      <details
        ref={closeOnOutside}
        name={HEAD_POPOVERS}
        className="relative shrink-0"
      >
        <summary aria-label={SESSIONS.session.menu} className={button}>
          {face}
        </summary>
        <div className="absolute top-full right-0 z-20 mt-xs flex w-[240px] max-w-[calc(100vw-32px)] flex-col rounded-md border border-line bg-raised p-xs">
          <MenuRows {...props} />
        </div>
      </details>
    )
  return (
    <>
      <button
        type="button"
        aria-label={SESSIONS.session.menu}
        aria-haspopup="dialog"
        aria-expanded={props.open}
        onClick={props.onOpen}
        className={button}
      >
        {face}
      </button>
      {props.open && (
        <Sheet open onClose={props.onClose} title={SESSIONS.session.menuTitle}>
          <MenuRows {...props} />
        </Sheet>
      )}
    </>
  )
}

/** The ⋯'s rows: the actions, the key of the Forças and, last past a rule in danger's red, Excluir (#934). */
function MenuRows(props: MenuProps) {
  const { page } = props
  return (
    <div className="flex flex-col">
      <HeadActions {...props} />
      {page.billboard && <LegendRow kind={titleKind(page.billboard)} />}
      {page.deletion && (
        <div className="mt-xs border-t border-line pt-xs">
          <SessionDelete
            action={sessionDeletePath(page.session.id)}
            hasFacts={page.deletion.hasFacts}
          />
        </div>
      )}
    </div>
  )
}

const NominateSheet = lazy(async () => ({
  default: (await import('./nominate')).NominateSheet,
}))

/** A row that, with the JavaScript, opens a layer of the head's instead
 * of its page: the menu gives way to it (#935, #1533). */
function LayerRow({
  href,
  icon,
  onOpen,
  children,
}: {
  href: string
  icon: Parameters<typeof InlineIcon>[0]['name']
  onOpen: () => void
  children: ReactNode
}) {
  const hydrated = useHydrated()
  return (
    <AppLink
      href={href}
      onClick={(event) => {
        if (!hydrated) return
        event.preventDefault()
        onOpen()
      }}
      className={MENU_ROW}
    >
      <InlineIcon name={icon} />
      {children}
    </AppLink>
  )
}

/** Surpreenda-me (#652), in the ⋯ since #1533: with the JavaScript the
 * draw opens in its sheet without reloading the page (#935). */
function SurpriseRow({ page, onClose }: { page: string; onClose: () => void }) {
  const router = useRouter({ warn: false })
  const href = `${page}?surpresa=sim`
  return (
    <LayerRow
      href={href}
      icon="star"
      onOpen={() => {
        onClose()
        void router?.navigate({ href, resetScroll: false })
      }}
    >
      {SURPRISE.ask}
    </LayerRow>
  )
}

/** The Painel's steps off the default (#495), in the ⋯ since #1533: "Painel: Até 1999", which Editar o pedido changes. */
function PanelRow({
  billboard,
  edit,
}: {
  billboard: NonNullable<CartazPage['billboard']>
  edit: string | null
}) {
  const words = panelWords(billboard, billboard.panel)
  if (words.length === 0) return null
  const text = DJ_PANEL.summary(words.join(' · '))
  return (
    <li>
      {edit === null ? (
        <p className={`${MENU_ROW} cursor-default hover:bg-transparent`}>
          <InlineIcon name="sliders" />
          {text}
        </p>
      ) : (
        <AppLink href={edit} className={MENU_ROW}>
          <InlineIcon name="sliders" />
          {text}
        </AppLink>
      )}
    </li>
  )
}

/** "O que querem dizer os pontos" in the ⋯ menu (#1509): a row that opens the key in place, under it. */
function LegendRow({ kind }: { kind: TitleKind }) {
  return (
    <details className="group/key">
      <summary
        className={`${MENU_ROW} list-none [&::-webkit-details-marker]:hidden`}
      >
        <InlineIcon name="info" />
        {BILLBOARD.legend}
      </summary>
      <div className="px-sm pb-sm">
        <LegendKey kind={kind} />
      </div>
    </details>
  )
}

/** Surpreenda-me draws for a Dono among the Presentes while the Votos are open (#652). */
const drawable = (page: CartazPage) =>
  page.session.open &&
  page.billboard?.tonight !== undefined &&
  page.billboard.tonight !== null &&
  !isConfirmed(page.billboard) &&
  page.billboard.attendees.some((person) => person.owner)

/** The ⋯'s actions (#1533): Chamar (#1037), "Contar como foi" while open; for a Dono who was there, "Editar Presentes"
 * (#371) and, while open, "Editar o pedido" (#548) with the Painel's line under it; "Desfazer o filme de hoje" (#1511),
 * "Indicar", Surpreenda-me (#652) and "Estatísticas deste grupo" (#623). "Excluir" (#370) comes after the key, last. */
function HeadActions({ page, onClose, onCall, onNominate }: MenuProps) {
  const s = page.session
  return (
    <ul className="flex flex-col">
      {invitable(page) && page.sessionLink && (
        <li>
          <CallTrigger
            url={page.sessionLink}
            onOpen={onCall}
            className={MENU_ROW}
          />
        </li>
      )}
      {s.open && (
        <li>
          <AppLink href={feedbackPath(s.id)} className={MENU_ROW}>
            <InlineIcon name="film" />
            {SESSIONS.list.feedback}
          </AppLink>
        </li>
      )}
      <EditRows page={page} onClose={onClose} />
      <NightRows page={page} onClose={onClose} onNominate={onNominate} />
      <li>
        <AppLink
          href={groupStatsPath(s.attendees.map((attendee) => attendee.person))}
          className={MENU_ROW}
        >
          <InlineIcon name="chart" />
          {SESSIONS.session.groupStats}
        </AppLink>
      </li>
    </ul>
  )
}

/** The ⋯'s rows for a Dono who was there: Editar Presentes, Editar o
 * pedido with the Painel's line, and Desfazer o filme de hoje. */
function EditRows({ page, onClose }: Pick<MenuProps, 'page' | 'onClose'>) {
  const s = page.session
  const canEditAttendees = s.attendees.some((attendee) => attendee.owner)
  const edit = canEditAttendees && s.open ? sessionEditPath(s.id) : null
  return (
    <>
      {canEditAttendees && (
        <li>
          <AppLink
            href={`${sessionPath(s.id)}?editar=presentes`}
            className={MENU_ROW}
          >
            <InlineIcon name="people" />
            {SESSIONS.editAttendees.title}
          </AppLink>
        </li>
      )}
      {edit !== null && (
        <li>
          <AppLink href={edit} className={MENU_ROW}>
            <InlineIcon name="tools" />
            {SESSION_EDIT.menu}
          </AppLink>
        </li>
      )}
      {page.billboard && s.open && (
        <PanelRow billboard={page.billboard} edit={edit} />
      )}
      {canEditAttendees && s.open && isConfirmed(page.billboard) && (
        <li>
          {/* Undoes tonight's film, the match too (#1511): the Votos
              open again. */}
          <PostAnswers
            onAnswer={() => {
              onClose()
              return false
            }}
          >
            <MutationForm
              submit={reopenSubmit}
              action={`${sessionPath(s.id)}/reabrir`}
            >
              <button type="submit" className={MENU_ROW}>
                <InlineIcon name="undo" />
                {SESSIONS.session.reopen}
              </button>
            </MutationForm>
          </PostAnswers>
        </li>
      )}
    </>
  )
}

/** The ⋯'s rows for the night still open: Indicar and Surpreenda-me. */
function NightRows({
  page,
  onClose,
  onNominate,
}: Pick<MenuProps, 'page' | 'onClose' | 'onNominate'>) {
  return (
    <>
      {page.nominateLink && !isConfirmed(page.billboard) && (
        <li>
          {/* Not Contar como foi's film (#1037). */}
          <LayerRow href={page.nominateLink} icon="plus" onOpen={onNominate}>
            {NOMINATE.invite}
          </LayerRow>
        </li>
      )}
      {drawable(page) && (
        <li>
          <SurpriseRow page={sessionPath(page.session.id)} onClose={onClose} />
        </li>
      )}
    </>
  )
}

/** What the acrescentar became, in plain sentences (#272): who came in, what else went into the request, what stayed only as
 * a note, and what to say next time. `taste`: some words went unread, so the page says where a gosto is kept. */
function readingText(
  addition: string,
  reading: PageReading,
  owner?: string,
): { text: string; taste: boolean } {
  const { session } = SESSIONS
  const isPerson = (label: string) => label.startsWith('Presente: ')
  const people = reading.understood
    .filter(isPerson)
    .map((label) => spoken(label, owner))
  const rest = reading.understood
    .filter((label) => !isPerson(label))
    .map((label) => spoken(label))
  const taste = reading.notUnderstood.length > 0
  const text = [
    people.length > 0 && session.additionPeople(people),
    rest.length > 0 && session.additionAdded(rest),
    people.length === 0 && rest.length === 0 && session.additionRead(addition),
    taste && session.additionNotUnderstood(reading.notUnderstood),
    ...reading.ambiguities.map((a) =>
      session.additionAmbiguous(
        a.words,
        a.candidates.map((c) => c.label),
      ),
    ),
    taste && session.additionTaste,
  ]
    .filter(Boolean)
    .join(' ')
  return { text, taste }
}

/** The acrescentar's line: as the reading read it, with the way to keep a gosto only when some words went unread (#272). */
function AdditionSaid({
  addition,
  reading,
  owner,
}: {
  addition: string
  reading: PageReading | undefined
  owner: string | undefined
}) {
  const { session } = SESSIONS
  const read = reading ? readingText(addition, reading, owner) : null
  return (
    <p className="text-pretty">
      {read ? read.text : session.addition(addition)}
      {(read === null || read.taste) && (
        <>
          {' '}
          <AppLink href="/pessoas" className="font-semibold text-fg">
            {session.additionLink}
          </AppLink>
        </>
      )}
    </p>
  )
}

/** The sentence Recomendar read on a new Session (#1071): what it put in the request, and the words it left out. */
function SentenceSaid({
  reading,
  owner,
}: {
  reading: PageReading
  owner: string | undefined
}) {
  const { session } = SESSIONS
  const text = [
    reading.understood.length > 0
      ? session.sentenceRead(
          reading.understood.map((label) => spoken(label, owner)),
        )
      : session.sentenceNothing,
    reading.notUnderstood.length > 0 &&
      session.sentenceLeftOut(reading.notUnderstood),
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <p role="status" className="text-caption text-pretty text-fg-2">
      {text}
    </p>
  )
}

/** The page's warnings the Cartaz's strip does not say already (#550): in plain words, each once (#1036). */
function pageWarnings(page: CartazPage): string[] {
  const childMax = childLimitOf(page.billboard?.request)
  const strip =
    page.billboard?.open === true
      ? new Set(plainWarnings(page.billboard.warnings ?? [], childMax))
      : new Set<string>()
  return plainWarnings(page.warnings, childMax).filter((w) => !strip.has(w))
}

/** The warnings of the last reply the page says, in plain words: a kept film that left goes in the redo's notice (#1407). */
function replyWarnings(page: CartazPage) {
  const warnings = pageWarnings(page)
  return {
    left: warnings.filter(isKeptLeft),
    rest: warnings.filter((w) => !isKeptLeft(w)),
  }
}

/** One redo, one message (#1407): the page says the redo in one notice (the kept films that left, and who and what the
 * acrescentar brought in) whenever it has either, and the Cartaz then shows no Refeito of its own. "Enviar assim" redid
 * nothing: its line is its own. */
const saysRedo = (page: CartazPage, noted: boolean) =>
  replyWarnings(page).left.length > 0 || (Boolean(page.addition) && !noted)

/** What the last reply or the form left to say: the redo in one notice, the other warnings, one per line in one notice
 * (#1293), and the acrescentar only noted. `noted`: "Enviar assim" redid nothing, and the acrescentar's line is the one
 * thing said (#1293). */
function Said({
  page,
  noted,
  since,
}: {
  page: CartazPage
  noted: boolean
  since: number | undefined
}) {
  const { left, rest } = replyWarnings(page)
  return (
    <>
      {saysRedo(page, noted) && (
        <RedoSaid page={page} left={left} since={since} />
      )}
      {rest.length > 0 && <PageWarnings warnings={rest} />}
      {page.addition && noted && (
        <Notice tone="ok">
          {SESSIONS.session.additionNoted(page.addition)}
        </Notice>
      )}
      {!page.addition && page.reading && (
        <SentenceSaid
          reading={page.reading}
          owner={page.billboard?.attendees.find((p) => p.owner)?.name}
        />
      )}
    </>
  )
}

/** The Avisos as a list, each on its own line (#1293), with no heading: each line says what it is about (#1332). One alone
 * is a line, not a one-item list (#1358). */
function PageWarnings({ warnings }: { warnings: readonly string[] }) {
  if (warnings.length === 1)
    return (
      <Notice as="div">
        <p className="text-fg-2">{warnings[0]}</p>
      </Notice>
    )
  return (
    <Notice as="div">
      <ul className="ml-5 list-disc text-fg-2">
        {warnings.map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
    </Notice>
  )
}

/** The redo in one notice (#1352, #1407): the kept films it took out, under their heading, each as "Cais 3 · passa de 1h40"
 * (the heading says they left); what the acrescentar did, who came in first; and the Refeito, how many left and came in,
 * with why each left behind "por quê" (`since`: the version her reply answered, #1092). Under it, the earlier acrescentares
 * fold behind "pedido anterior", not on the Cartaz's label: once a redo used them, they are not said again. */
function RedoSaid({
  page,
  left,
  since,
}: {
  page: CartazPage
  left: readonly string[]
  since: number | undefined
}) {
  const owner = page.billboard?.attendees.find((p) => p.owner)?.name
  const earlier = (page.billboard?.request.additions ?? []).filter(
    (words) => words !== page.addition,
  )
  return (
    <div className="flex flex-col items-start gap-xs">
      <Notice as="div" className="self-stretch">
        {left.length > 0 && (
          <>
            <p className="font-semibold">{SESSIONS.session.keptLeft}</p>
            <ul className="mt-1 ml-5 list-disc text-fg-2">
              {left.map((line) => (
                <li key={line}>{keptLeftLine(line)}</li>
              ))}
            </ul>
          </>
        )}
        {page.addition && (
          <div className={left.length > 0 ? 'mt-xs' : undefined}>
            <AdditionSaid
              addition={page.addition}
              reading={page.reading}
              owner={owner}
            />
          </div>
        )}
        {page.billboard?.open && (
          <Dropped billboard={page.billboard} since={since} />
        )}
      </Notice>
      <AddedNotes added={earlier} folded />
    </div>
  )
}

/** The notices the page still says in words: the rest show on the Cartaz itself (a new Session, a redo). */
const SPOKEN_NOTICES: ReadonlySet<SessionNotice> = new Set<SessionNotice>([
  'anotada',
  // Right after Contar, the film told and each Nota in (#1358).
  'contada',
  'perguntas-gravadas',
  'perguntas-descartadas',
  // A correction changes what the tape says, so it is said (#344).
  'corrigida',
  // Her Contar came after another Dono's: who told it (#1287).
  'ja-contada',
])

/** A told Session opens with the tape given back (#272): the film they saw and how each one took it, who the group weighs
 * more next time, and the same group again. */
function TapeReturned({ page }: { page: CartazPage }) {
  // The night's label and the Dono's note open it, as on Contar (#346).
  return (
    <>
      {page.billboard && <BillboardRequest billboard={page.billboard} />}
      <Tape page={page} />
    </>
  )
}

type TapeProps = { page: CartazPage }

function returnedFilm(page: CartazPage) {
  const { chosen } = page.session
  if (!chosen) return { title: undefined, filmPage: undefined, diary: null }
  const show = page.billboard?.kind === 'show'
  const title = chosen.title ?? SESSIONS.session.outsideCatalog
  const filmPage =
    chosen.title == null
      ? undefined
      : titlePath(chosen.id, show ? 'show' : 'film')
  // Her Nota with its day, on the film's page (the Diário went into the
  // Histórico, #1744); a show Session's episodes are told already.
  const diary = show ? null : `${titlePath(chosen.id, 'film')}#sua-nota`
  return { title, filmPage, diary }
}

function returnedReactions(billboard: CartazPage['billboard']) {
  const card = billboard?.films.find((film) => film.reactions)
  return {
    card,
    reactions: card?.reactions ?? billboard?.chosen?.reactions ?? [],
  }
}

function Tape({ page }: TapeProps) {
  const { session } = SESSIONS
  const s = page.session
  const { billboard } = page
  const { card, reactions } = returnedReactions(billboard)
  const { title, filmPage, diary } = returnedFilm(page)
  const again = `/sessoes/nova?${new URLSearchParams({
    presentes: s.attendees.map((a) => a.person).join(','),
  }).toString()}`
  return (
    <section
      aria-labelledby="fita-devolvida"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl"
    >
      <h2 id="fita-devolvida" className="text-control-s text-fg-2 uppercase">
        {session.returned}
      </h2>
      {title ? (
        <FilmTitle
          as="p"
          title={title}
          href={filmPage}
          titleClassName="text-title-m"
        />
      ) : (
        <p className="text-title-m">{session.returnedNothing}</p>
      )}
      {billboard && reactions.length > 0 && (
        <ChosenReactions
          reactions={reactions}
          people={billboard.attendees}
          bare
        />
      )}
      <CartazNotes notes={card?.notes} />
      <div className="flex flex-wrap items-center gap-lg">
        <AppLink href={again} className={buttonVariants({ variant: 'option' })}>
          {session.again}
        </AppLink>
        {diary && (
          <AppLink href={diary} className={buttonVariants({ variant: 'link' })}>
            {session.diary}
          </AppLink>
        )}
        {/* A Dono who was there corrects what was told (#344); what only
            Como foi wrote she has yet to tell (#1074, #1076). */}
        {s.attendees.some((a) => a.owner) && (
          <AppLink
            href={`${feedbackPath(s.id)}?corrigir=sim`}
            className={buttonVariants({ variant: 'link' })}
          >
            {s.partial ? SESSIONS.list.feedback : session.correct}
          </AppLink>
        )}
      </div>
    </section>
  )
}

type Notes = NonNullable<
  NonNullable<CartazPage['billboard']>['films'][number]['notes']
>

/** What the Cartaz kept of the film they saw (#272): its stars and the comments, in the clerk's hand. */
function CartazNotes({ notes }: { notes: Notes | undefined }) {
  const { session } = SESSIONS
  if (!notes || (notes.stars === null && notes.comments.length === 0))
    return null
  return (
    <p className="flex flex-wrap items-baseline gap-x-sm gap-y-2xs text-caption text-fg-2">
      <span>{session.onCartaz}</span>
      {notes.stars !== null && <span>{session.stars(notes.stars)}</span>}
      {notes.comments.map((comment) => (
        <span key={comment} className="text-body-m text-fg">
          “{comment}”
        </span>
      ))}
    </p>
  )
}

type BillboardOf = NonNullable<CartazPage['billboard']>

/** Told, the shelf folds without the film they saw: the tape above has it. */
function foldedShelf(billboard: BillboardOf): BillboardOf {
  const chosenId = billboard.films.find((film) => film.reactions)?.id
  return {
    ...billboard,
    films: billboard.films.filter((film) => film.id !== chosenId),
    sections: billboard.sections
      .map((section) => ({
        ...section,
        films: section.films.filter((id) => id !== chosenId),
      }))
      .filter((section) => section.films.length > 0),
    chosen: undefined,
  }
}

type Rejection = {
  reason: ReplyRefusal
  words: readonly string[]
  /** The ones read as a list filter (#1221). */
  filters: readonly string[]
  /** What those take out, when they only exclude (#1411). */
  excluded: readonly string[]
  /** The acrescentar as it was sent (#1449). */
  read?: string
}

/** The reply's post: a refusal comes back in place (`rejection`), and a
 * reply that went counts in `sentReplies` once the new Cartaz is in. */
function useReplyPost(
  id: string,
  billboard: CartazPage['billboard'],
  queried: Rejection | null,
) {
  const [sentReplies, setSentReplies] = useState(0)
  // The version her last reply answered (`?desde=`, #1092).
  const [since, setSince] = useState<number | undefined>(undefined)
  const [editing, setEditing] = useState(false)
  const { rejection, setRejection } = useQueriedReading(queried)
  // The app's client, through the router (none in a piece's test).
  const queryClient = (
    useRouter({ warn: false })?.options.context as
      | { queryClient?: QueryClient }
      | undefined
  )?.queryClient
  const post = useMutationSubmit((to, form) => {
    const url = new URL(to, window.location.origin)
    if (
      url.origin !== window.location.origin ||
      url.pathname !== sessionPath(id)
    )
      return false
    const reason = url.searchParams.get('erro')
    if (isReplyRefusal(reason)) {
      setEditing(false)
      setRejection({
        reason,
        words: url.searchParams.getAll('palavra'),
        filters: url.searchParams.getAll('filtro'),
        excluded: url.searchParams.getAll('tirar'),
        read: sentAddition(form),
      })
      return true
    }
    setRejection(null)
    // The note the reply left (`?nota=`) is read beside the new Cartaz, not after it (#1041).
    const note = url.searchParams.get('nota')
    if (note) void queryClient?.prefetchQuery(sessionNoteQuery(note))
    const done = url.searchParams.get('feito')
    if (!billboard || (done !== 'regerada' && done !== 'anotada')) return false
    // The marks go once the new Cartaz is in: kept if it fails to load.
    const answered = repliedTo(done, url.searchParams.get('desde'), billboard)
    return () => {
      forgetMarks(openStorage(), billboard)
      setSince(answered)
      setSentReplies((n) => n + 1)
    }
  })
  return { ...post, sentReplies, since, editing, setEditing, rejection }
}

/** The address's question about the acrescentar (a post sent before the script, #272): kept in place with the text it read,
 * and taken off the address, so a reload does not ask it again nor apply its exclusion (#1449). */
function useQueriedReading(queried: Rejection | null) {
  const [rejection, setRejection] = useState(() => queried)
  useEffect(() => {
    if (!queried) return
    const url = new URL(window.location.href)
    for (const name of ['erro', 'palavra', 'filtro', 'tirar'])
      url.searchParams.delete(name)
    window.history.replaceState(window.history.state, '', url)
  }, [queried])
  return { rejection, setRejection }
}

/** The acrescentar the form sent (none in a form without it). */
function sentAddition(form: HTMLFormElement): string | undefined {
  const sent = new FormData(form).get('acrescentar')
  return typeof sent === 'string' ? sent : undefined
}

/** The version her reply answered, "Refeito" counts from it (`?desde=`, #1092). "Enviar assim" (`anotada`) made no version:
 * it answered the one on screen, so nothing is said redone, not the last redo again (#1351). */
function repliedTo(
  done: SessionNotice,
  desde: string | null,
  billboard: { version: number } | null,
): number | undefined {
  if (done === 'anotada') return billboard?.version
  const answered = Number(desde)
  return Number.isSafeInteger(answered) && answered > 0 ? answered : undefined
}

/** The refusal the page says, the one in place over the query's, and the words the reading did not take, or took as a list
 * filter: those are asked in the bar (`asking`), not alerted. */
function refusalOf(
  rejection: Rejection | null,
  refusal: ReplyRefusal | undefined,
  queried: Partial<Omit<Rejection, 'reason'>>,
) {
  const refused = rejection?.reason ?? refusal
  const unread = {
    words: rejection ? rejection.words : (queried.words ?? []),
    filters: rejection ? rejection.filters : (queried.filters ?? []),
    excluded: rejection ? rejection.excluded : (queried.excluded ?? []),
    read: rejection?.read,
  }
  const asking =
    refused === 'leitura' &&
    (unread.words.length > 0 || unread.filters.length > 0)
  return { refused, unread, asking }
}

/** The refusal and the post that failed, scrolled into sight when they come. */
function ReplyAlerts({
  refused,
  rejection,
  failed,
}: {
  /** The refusal to alert, if any. */
  refused: ReplyRefusal | undefined
  /** The refusal that came back in place. */
  rejection: Rejection | null
  failed: boolean
}) {
  const alert = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if ((rejection && refused) || failed)
      alert.current?.scrollIntoView({ block: 'nearest' })
  }, [rejection, refused, failed])
  if (!refused && !failed) return null
  return (
    <div ref={alert}>
      {refused && <Alert>{SESSIONS.session.refusals[refused]}</Alert>}
      <PostFailed failed={failed} />
    </div>
  )
}

/** A closed Session's shelf, folded under the tape; an open Session's Cartaz as it is. */
function ClosedShelf({
  closed,
  chosen,
  shelf,
  children,
}: {
  closed: boolean
  chosen: boolean
  shelf: BillboardOf | null
  children: ReactNode
}) {
  if (!closed || shelf === null) return children
  const others = shelf.films.length
  const { session } = SESSIONS
  return (
    <details className="group/shelf flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-title-s [&::-webkit-details-marker]:hidden">
        {chosen ? session.others(others) : session.shelf}
        <InlineIcon
          name="chevron"
          className="size-[18px] text-fg-2 transition-transform group-open/shelf:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="pt-lg">{children}</div>
    </details>
  )
}

/** The words of the acrescentar the reading did not take, asked in the bar until the Dono goes back to edit them; a list
 * filter it read leads to Editar o pedido, filled with it (#1221), when a Dono who looks may edit it (`editable`: she is
 * among the Presentes). An exclusion that is all the bar asks about applies in one tap instead (#1411). The text it read
 * goes along: once the acrescentar differs, the bar is Enviar again, as after Corrigir (#1449). */
function unreadOf(
  { id, editable }: { id: string; editable: boolean },
  asking: boolean,
  editing: boolean,
  unread: Omit<Rejection, 'reason'>,
  setEditing: (editing: boolean) => void,
) {
  if (!asking || editing) return undefined
  const onEdit = () => {
    setEditing(true)
    // The acrescentar is the "Nada agradou?" box's, the one left (#1533).
    const field = document.getElementById('pedido-novo')
    field?.scrollIntoView({ block: 'center' })
    field?.focus()
  }
  const { words, filters, excluded, read } = unread
  // The query carries the question but no copy of the submitted field.
  // An actual edit dismisses that question, even when the draft was kept.
  const change = read === undefined ? () => setEditing(true) : undefined
  if (filters.length === 0) return { words, onEdit, read, change }
  if (!editable) return { words: [...filters, ...words], onEdit, read, change }
  if (words.length === 0 && excluded.length > 0)
    return { words, filters, excluded, onEdit, read, change }
  const query = new URLSearchParams(filters.map((f) => ['filtro', f]))
  const editRequest = `${sessionEditPath(id)}?${query.toString()}`
  return { words, filters, editRequest, onEdit, read, change }
}

/** The notice of what the last post did, when it is one to say. */
function SpokenNotice({
  notice,
  page,
}: {
  notice: SessionNotice | undefined
  page: CartazPage
}) {
  if (!notice || !SPOKEN_NOTICES.has(notice)) return null
  // The acrescentar's own line says what "Enviar assim" did (#1293).
  if (notice === 'anotada' && page.addition) return null
  // Not her post that went through: who told the Session first (#1287).
  if (notice === 'ja-contada') return <ToldFirst page={page} />
  if (notice === 'contada')
    return (
      <Notice tone="ok">
        {SESSIONS.session.toldNotice(
          page.session.chosen,
          page.session.attendees.length === 1,
        )}
      </Notice>
    )
  // The one look of a post that went through on the Cartaz (#1238).
  return <Notice tone="ok">{SESSIONS.session.notices[notice]}</Notice>
}

/** Her Contar came after another Dono's (#1287): who told it, by the head's label, and the way to change it; the plain line
 * when the file does not say who. */
function ToldFirst({ page }: { page: CartazPage }) {
  const { session } = SESSIONS
  const teller = headPeople(page).find((p) => p.slug === page.session.opener)
  return (
    <Notice>
      {teller ? session.toldBy(teller.label) : session.notices['ja-contada']}
    </Notice>
  )
}

type SessionBillboardProps = {
  fractions?: Record<string, number>
  id: string
  open: boolean
  /** The page came back from Enviar: the Cartaz says what changed where it is seen (#934). */
  justSent: boolean
  /** The version her reply answered (#1092). */
  since: number | undefined
  shelf: CartazPage['billboard']
  post: {
    onSubmit: ReturnType<typeof useMutationSubmit>['onSubmit']
    busy: string | null
  }
  sent: boolean
  unread: ReturnType<typeof unreadOf>
  /** The Votos' row, right under the list (#1359). */
  votes: ReactNode
  /** The page said the redo in its notice: the Cartaz says no Refeito (#1407). */
  redoSaid: boolean
}

/** The Cartaz of the Session, or why it cannot show. */
function SessionBillboard({
  fractions,
  id,
  open,
  shelf,
  post,
  sent,
  unread,
  justSent,
  since,
  votes,
  redoSaid,
}: SessionBillboardProps) {
  if (shelf === null) return <Alert>{SESSIONS.unavailable}</Alert>
  return (
    <PredictionBreakdownLoader value={ownerPredictionBreakdown}>
      <Billboard
        billboard={shelf}
        fractions={fractions}
        action={`${sessionPath(id)}/responder`}
        post={{
          onSubmit: post.onSubmit,
          busy: post.busy !== null,
          sending: post.busy === '',
        }}
        sent={sent}
        unread={unread}
        // Closed, the label is above the tape given back (#346).
        request={open}
        // The way in is in the page's head, beside Pessoas (#1453).
        redoSaid={redoSaid}
        legend={false}
        justSent={justSent}
        since={since}
        // Under the last film, only who still owes Votos (#1533).
        after={votes}
      />
    </PredictionBreakdownLoader>
  )
}

type TonightProps = {
  id: string
  billboard: NonNullable<CartazPage['billboard']>
  tonight: NonNullable<NonNullable<CartazPage['billboard']>['tonight']>
  suggest: boolean
  surprise: Surprise | null
  /** The Sessão's view model (#2156), when the page has it. */
  view?: SessionViewModel
  post: {
    onSubmit: ReturnType<typeof useMutationSubmit>['onSubmit']
    busy: string | null
  }
}

/** Who still owes Votos (the Dono who looks apart, #966), whether a Dono is among the Presentes, and her Confirmar. */
function tonightOf(props: TonightProps) {
  const { id, billboard, tonight, suggest, post } = props
  const attends = billboard.attendees.some((person) => person.owner)
  const waits = new Set(tonight.waiting)
  // The Sessão's view model says who voted (#2156), as the phone and the TV read it.
  const members =
    props.view?.members ??
    billboard.attendees.map((p) => ({
      person: p.slug,
      name: p.name,
      voted: !waits.has(p.slug),
    }))
  const viewer =
    billboard.attendees.find((person) => person.owner)?.slug ?? null
  const missing = members.filter((member) => !member.voted)
  const waiting = missingOf(members, viewer)
  const confirm = attends ? { action: `${sessionPath(id)}/hoje`, post } : null
  const shown =
    tonight.confirmed || missing.length === 0 || (attends && suggest)
  const voted = missing.length < billboard.attendees.length
  return { attends, waiting, confirm, shown, voted }
}

/** A Confirmar shows over the Cartaz (`TonightTop`): it is the velvet, and the head's Votar an outline (#2731). */
function confirming(props: TonightProps) {
  const { confirm, shown } = tonightOf(props)
  const { billboard, tonight } = props
  return (
    confirm !== null &&
    !tonight.confirmed &&
    (shown || billboard.films.some((f) => f.id === tonight.allYes[0]))
  )
}

/** The drawn film's poster and Motivo, as its card and section have them (#935); null with nothing drawn. */
function surpriseLook(
  billboard: TonightProps['billboard'],
  { draw }: Surprise,
): SurpriseLook | null {
  if (draw === null) return null
  const section = billboard.sections.find((s) => s.films.includes(draw.film))
  return {
    poster: billboard.films.find((f) => f.id === draw.film)?.poster ?? null,
    // The Aposta's section is titled just "Aposta": the draw says why it is one, as the Aposta's card does (#1457).
    reason:
      section === undefined || section.kind === 'other'
        ? null
        : section.kind === 'bet'
          ? BILLBOARD.card.betHint
          : section.title,
  }
}

/** What the Votos decided, over the Cartaz (#934: only when there is a film to say): Todos toparam (#647), Hoje é este once
 * shown (#398) and the film Surpreenda-me drew (#652). */
function TonightTop(props: TonightProps) {
  const { id, billboard, tonight, surprise } = props
  const { waiting, confirm, shown } = tonightOf(props)
  const allYes = billboard.films.find((f) => f.id === tonight.allYes[0])
  // Todos toparam the film Hoje é este suggests: one card, one Confirmar (#1036).
  const same = shown && !tonight.confirmed && allYes?.id === tonight.film
  // Two films, two Confirmar: the match's above is the velvet (#2731).
  const second =
    confirm && allYes && !same ? { ...confirm, quiet: true } : confirm
  return (
    <>
      {allYes && !same && (
        <SessionAllYes
          film={allYes.id}
          title={allYes.title}
          confirm={confirm}
        />
      )}
      {shown && (
        <SessionTonight
          tonight={tonight}
          waiting={waiting}
          shown
          confirm={second}
          ask={null}
          feedback={feedbackPath(id)}
          allYes={same}
          first={billboard.films[0]?.id === tonight.film}
          details={
            billboard.films.find((f) => f.id === tonight.film)?.details ?? null
          }
        />
      )}
      {confirm && !tonight.confirmed && surprise !== null && (
        <SessionSurprise
          page={sessionPath(id)}
          surprise={surprise}
          look={surpriseLook(billboard, surprise)}
          confirm={confirm}
        />
      )}
    </>
  )
}

/** After the list, only "Faltam os Votos de …" (#1533): Sugerir and Surpreenda-me left the page, the draw for the ⋯. A
 * Sessão of one has no Votos to wait for (#966). */
function TonightAfter(props: TonightProps) {
  const { id, billboard, tonight } = props
  const { waiting, confirm, shown, voted } = tonightOf(props)
  if (shown || isSolo(billboard)) return null
  return (
    <SessionTonight
      tonight={tonight}
      waiting={waiting}
      shown={false}
      confirm={confirm}
      ask={null}
      feedback={feedbackPath(id)}
      voted={voted}
    />
  )
}

/** After the list, while the Session is open, the answers from the link (#182); the Votos' row is under the films, in the
 * Cartaz (#1359). Counted, nothing waits (#966). */
function LinkAnswers({
  page,
  post,
}: {
  page: CartazPage
  post: TonightProps['post']
}) {
  if (!page.session.open) return null
  return (
    <PairwiseAnswers
      action={`${sessionPath(page.session.id)}/perguntas`}
      waiting={page.pairwise ?? []}
      post={post}
    />
  )
}

/** Whether the Cartaz shows the version her own Enviar made (#934): the one in when the send came back, or the page loaded
 * with its notice. A later version an unrelated action made (Quem já viu?, a Indicação, a vote) is not hers, and says no
 * Refeito (#1217). */
function useJustSent(
  sentReplies: number,
  notice: SessionNotice | undefined,
  version: number | undefined,
) {
  const send =
    sentReplies > 0
      ? `reply-${sentReplies}`
      : notice === 'regerada' || notice === 'anotada'
        ? `notice-${notice}`
        : null
  const [made, setMade] = useState<{ send: string; version: number } | null>(
    null,
  )
  if (send !== null && version !== undefined && made?.send !== send)
    setMade({ send, version })
  return send !== null && made?.send === send && made.version === version
}

function queryRejection(
  refusal: ReplyRefusal | undefined,
  {
    words = [],
    filters = [],
    excluded = [],
  }: {
    words?: readonly string[]
    filters?: readonly string[]
    excluded?: readonly string[]
  },
): Rejection | null {
  return refusal === 'leitura' && (words.length > 0 || filters.length > 0)
    ? { reason: refusal, words, filters, excluded }
    : null
}

function replyVersion(
  sent: number,
  since: number | undefined,
  page: CartazPage,
  notice: SessionNotice | undefined,
) {
  if (sent > 0) return since
  return (
    page.since ?? (notice === 'anotada' ? page.billboard?.version : undefined)
  )
}

function availableTonight(
  { session, billboard, view }: CartazPage,
  suggest: boolean,
  surprise: Surprise | null,
  post: TonightProps['post'],
): TonightProps | null {
  if (!session.open || !billboard?.tonight) return null
  return {
    id: session.id,
    billboard,
    ...(view && { view }),
    tonight: billboard.tonight,
    suggest,
    surprise,
    post,
  }
}

function SessionView({
  page,
  notice,
  refusal,
  words,
  filters,
  excluded,
  suggest,
  surprise,
}: {
  page: CartazPage
  notice?: SessionNotice
  refusal?: ReplyRefusal
  words?: readonly string[]
  filters?: readonly string[]
  excluded?: readonly string[]
  suggest: boolean
  surprise: Surprise | null
}) {
  const s = page.session
  const billboard = page.billboard
  const {
    onSubmit,
    busy,
    failed,
    sentReplies,
    since,
    editing,
    setEditing,
    rejection,
  } = useReplyPost(
    s.id,
    billboard,
    queryRejection(refusal, { words, filters, excluded }),
  )
  const { refused, unread, asking } = refusalOf(rejection, refusal, {
    words,
    filters,
    excluded,
  })
  const justSent = useJustSent(sentReplies, notice, billboard?.version)
  const redoneSince = replyVersion(sentReplies, since, page, notice)
  // What the Indicar sheet's last film said (#935).
  const [nominated, setNominated] = useState<string | null>(null)
  const closed = !s.open
  const shelf =
    closed && billboard !== null ? foldedShelf(billboard) : billboard
  const tonight = availableTonight(page, suggest, surprise, { onSubmit, busy })
  return (
    <>
      <SessionHead
        page={page}
        onNominated={setNominated}
        confirms={tonight !== null && confirming(tonight)}
      />
      {nominated !== null && <Notice tone="ok">{nominated}</Notice>}
      <SpokenNotice notice={notice} page={page} />
      <ReplyAlerts
        refused={asking ? undefined : refused}
        rejection={rejection}
        failed={failed}
      />
      <Said page={page} noted={notice === 'anotada'} since={redoneSince} />
      {tonight && <TonightTop {...tonight} />}
      {closed && <TapeReturned page={page} />}
      <ClosedShelf closed={closed} chosen={Boolean(s.chosen)} shelf={shelf}>
        <SessionBillboard
          key={`${shelf?.version}:${sentReplies}`}
          id={s.id}
          open={s.open}
          shelf={shelf}
          fractions={page.fractions}
          post={{ onSubmit, busy }}
          sent={
            sentReplies === 0 && (notice === 'regerada' || notice === 'anotada')
          }
          unread={unreadOf(
            { id: s.id, editable: s.attendees.some((a) => a.owner) },
            asking,
            editing,
            unread,
            setEditing,
          )}
          justSent={justSent}
          redoSaid={saysRedo(page, notice === 'anotada')}
          votes={tonight && <TonightAfter {...tonight} />}
          since={redoneSince}
        />
      </ClosedShelf>
      <LinkAnswers page={page} post={{ onSubmit, busy }} />
    </>
  )
}
