import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { QueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import {
  isReplyRefusal,
  type ReplyRefusal,
  type SessionNotice,
} from '#/content/billboard-reply'
import {
  feedbackPath,
  sessionPath,
  SESSIONS_PATH,
  PENDING_FEEDBACK_PATH,
  sessionDeletePath,
} from '#/content/session-paths'
import { DIARY_PATH, groupStatsPath, titlePath } from '#/content/paths'
import { sessionEditPath } from '#/content/session-edit'
import { ownerPredictionBreakdown } from '#/content/prediction-breakdown'
import type { CartazPage } from '#/platform/billboard'
import type { PageReading } from '#/platform/reading'
import type { SessionItem } from '#/platform/sessions'
import { Billboard, BillboardRequest } from './billboard'
import { BillboardKind } from './billboard-kind'
import { BILLBOARD, titleKind } from './billboard.copy'
import { Dropped, Legend } from './billboard-top'
import { forgetMarks, openStorage } from './billboard-marks'
import { closeOnOutside, HEAD_POPOVERS } from './kit/dismiss'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { RowArrow } from './kit/row-arrow'
import { Slip } from './kit/slip'
import { buttonVariants } from './session-actions'
import { Alert, PostFailed } from './kit/status'
import { Notice } from './ds/notice'
import { Avatars, SessionDate, NewSessionLink } from './session-parts'
import { type HeadPerson, SessionPeople } from './session-people'
import { SessionQr } from './session-qr'
import { ChosenReactions } from './billboard-chosen'
import { CHOSEN_CURRENT } from './ds/chosen'
import { KitIcon as Icon } from './kit/icon'
import {
  childLimitOf,
  isKeptLeft,
  keptLeftLine,
  plainWarnings,
} from '#/content/plain-warning'
import { MENU_ROW } from './kit/menu-row'
import { PairwiseAnswers } from './pairwise-answers'
import { PredictionBreakdownLoader } from './prediction-breakdown-loader'
import { SeenCheck } from './seen-check'
import { SEEN_CHECK } from './seen-check.copy'
import { SessionDelete } from './session-delete'
import { NOMINATE } from './nominate.copy'
import { VOTES } from './session-votes.copy'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import {
  SessionSurprise,
  type Surprise,
  type SurpriseLook,
} from './session-surprise'
import { AddedNotes } from './session-marks'
import { SessionAllYes } from './session-all-yes'
import { SessionTonight } from './session-tonight'
import { SessionFrame } from './session-frame'
import { sessionNoteQuery } from './session-queries'
import { SESSIONS, spoken } from './sessions.copy'
import { FilmTitle } from './kit/film-title'

/** "Contar como foi": the Session's Feedback form. */
function FeedbackLink({ session }: { session: string }) {
  return (
    <a
      href={feedbackPath(session)}
      className={buttonVariants({ variant: 'option', className: 'self-start' })}
    >
      {SESSIONS.list.feedback}
    </a>
  )
}

/** What a closed Session ended with; the title in italic, so "50%"
 * reads as a film (#1427). */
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

/** An open Session's shelf by title (#272): what the night was, at a
 * glance; the first three, in italic as the Evidence sets a title (#1427),
 * and how many more. */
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

/** Who watched, as the row's caption: "Você" for the Dono looking, first
 * (#1427). */
const whoOf = (s: SessionItem, viewer: string | undefined) =>
  SESSIONS.list.who(
    s.attendees.some((a) => a.person === viewer),
    s.attendees.filter((a) => a.person !== viewer).map((a) => a.name),
  )

/** What was asked, in one quiet line (#272): the Dono's words and what
 * she added later; the Climas and Restrições only when she typed no words,
 * as they say the same thing. */
const askedOf = (s: SessionItem) => {
  const said = [s.request, ...s.additions.map((a) => `+ ${a}`)].filter(
    (text): text is string => Boolean(text),
  )
  if (said.length > 0) return said.join(' ')
  return [...s.moods, ...s.constraints].join(', ')
}

/** Who watched, then "aberta", "para contar" from the day after its
 * current version, or "contada" (#272, #936); no version number, which is
 * the engine's. */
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
        className={`rounded-full border px-sm text-control-s uppercase ${
          s.open ? 'border-fg text-fg' : 'border-line text-fg-2'
        }`}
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
          <a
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
          </a>
        }
      >
        <div className="flex flex-col gap-sm">
          <div className="min-w-0">
            <p className="font-medium text-pretty">
              {s.open ? shelfOf(s) : outcome(s)}
            </p>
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

/** No Session, or none to tell (#272): what a Session is and the way to
 * one, or what goes here once a film was seen. */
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

/** The open Sessions first, then the told ones, each the latest first
 * (#272). */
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
  /** The Dono looking: the list links to the Estatísticas of her Sessions
   * (#623). */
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
            <a
              href={groupStatsPath([viewer])}
              className={buttonVariants({ variant: 'option' })}
            >
              {list.stats}
            </a>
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
          <a
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={buttonVariants({
              variant: 'option',
              className: CHOSEN_CURRENT,
            })}
          >
            {label}
          </a>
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

/** `/sessoes/<id>`: the Session and its Cartaz (Já vi, Trocar, stars,
 * comments, acrescentar; Enviar posts to `/sessoes/<id>/responder`). `page`
 * is `'unknown'` when there is no Session by that id, null when the engine
 * cannot run on this server; `notice` and `refusal` are what the form or
 * the last reply said, and `words` the acrescentar's words the reading did
 * not take, `filters` the ones it read as a list filter (#1221) and
 * `excluded` what they take out, when they only exclude (#1411); `suggest`, that the Dono asked for Hoje é este from the Votos
 * so far (#398), `surprise`, the film Surpreenda-me drew (#652), and
 * `seenLeft`, how many films Quem já viu? took off the list (#1291). The
 * way back leads to Hoje, where the Sessões live (#991). */
export function SessionScreen({
  page,
  notice,
  refusal,
  words,
  filters,
  excluded,
  suggest = false,
  surprise = null,
  seenLeft,
}: {
  page: CartazPage | 'unknown' | null
  notice?: SessionNotice
  seenLeft?: number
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
          seenLeft={seenLeft}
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
        <a
          href={SESSIONS_PATH}
          className={buttonVariants({ variant: 'option' })}
        >
          {session.toList}
        </a>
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

/** The Votos still matter: a group whose Hoje é este is not confirmed
 * (#966). */
const voting = (page: CartazPage) =>
  page.session.attendees.length > 1 && !isConfirmed(page.billboard)

/** Quem já viu? while the Session is open (#543), hidden once the Dono
 * pressed Pronto on this page, and once Hoje é este is confirmed: the
 * list it redoes no longer matters (#966). */
function SessionSeenCheck({
  page,
  notice,
}: {
  page: CartazPage
  notice?: SessionNotice
}) {
  if (
    !page.session.open ||
    isConfirmed(page.billboard) ||
    notice === 'vistos' ||
    notice === 'vistos-nenhum'
  )
    return null
  return (
    <SeenCheck
      people={page.seenCheck ?? []}
      action={`${sessionPath(page.session.id)}/vistos`}
      kind={page.billboard ? titleKind(page.billboard) : 'film'}
      // The Dono who looks is "Você", as in the head (#1096).
      viewer={page.billboard?.attendees.find((p) => p.owner)?.slug}
    />
  )
}

/** The page's head (#272): the day with the "?" of the Forças beside it
 * (#934), the Dono's Votar (#376: the group swipe, as her), the screen's
 * one primary (#1453), and the ⋯ menu with "Contar como foi"; under them,
 * one row: who was there, each name a link to her page (#1090), and, for
 * an open Session, "Pessoas" and "Pedido" as quiet links (#548) and the
 * way in (#1037), compact, so film 1 starts in the phone's first half
 * and the request label below reads apart from it (#1453). */
function SessionHead({
  page,
  onNominated,
}: {
  page: CartazPage
  onNominated: (reply: string) => void
}) {
  const s = page.session
  const canEditAttendees = s.attendees.some((attendee) => attendee.owner)
  return (
    <header className="flex flex-col gap-2xs">
      <div className="flex items-start justify-between gap-md">
        <div className="flex min-w-0 items-center gap-sm">
          <h1 className="text-display font-stretch-condensed">
            <SessionDate date={s.date} />
          </h1>
          {page.billboard && (
            <BillboardKind value={titleKind(page.billboard)}>
              <div>
                {/* Beside the date, on the left: it opens to the right. */}
                <Legend align="start" />
              </div>
            </BillboardKind>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-sm">
          {page.voteLink && voting(page) && (
            <a href={page.voteLink} className={buttonVariants()}>
              {page.voted ? VOTES.revote : SESSIONS.session.vote}
            </a>
          )}
          <SessionMenu page={page} onNominated={onNominated} />
        </div>
      </div>
      {/* Under the date (#1090): every name whole, wrapping; the edit
          links and the way in after them, on the same row (#1453). */}
      <div className="flex flex-wrap items-center gap-x-md gap-y-2xs">
        <SessionPeople people={headPeople(page)} pages={page.personPages} />
        {s.open && canEditAttendees && <EditButtons id={s.id} />}
        <HeadInvite page={page} />
      </div>
    </header>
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

/** The way in to an open Session (#1037), until Hoje é este is confirmed
 * (#966): alone, a quiet "Chamar alguém" beside Pessoas; with someone in,
 * "Chamar · QH63Z6" (#1407); else Mostrar QR, Compartilhar and the code,
 * quiet too (#1453). The head keeps the dialog's state. */
function HeadInvite({ page }: { page: CartazPage }) {
  const [open, setOpen] = useState(false)
  const shelf = page.billboard
  if (!page.sessionLink || !page.session.open || !shelf || isConfirmed(shelf))
    return null
  return (
    <SessionQr
      url={page.sessionLink}
      code={page.joinCode ?? null}
      solo={isSolo(shelf)}
      joined={hasJoined(shelf)}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    />
  )
}

/** "Pessoas" and "Pedido" (#548): Editar Presentes and Editar pedido of
 * an open Session in the head itself, where the Dono looks to change the
 * night instead of opening another Session; beside the names (#1090),
 * quiet links, so Votar is the head's one weight (#1453). */
function EditButtons({ id }: { id: string }) {
  const option = buttonVariants({ variant: 'link', className: 'px-xs' })
  return (
    <p className="flex shrink-0 gap-2xs">
      <a href={`${sessionPath(id)}?editar=presentes`} className={option}>
        <Icon name="people" />
        {SESSIONS.session.editPeople}
      </a>
      <a href={sessionEditPath(id)} className={option}>
        <Icon name="tools" />
        {SESSIONS.session.editRequest}
      </a>
    </p>
  )
}

/** The head's ⋯ menu: the Session's actions. The Link para os Presentes
 * is on the Cartaz itself, by the QR (#1037). */
function SessionMenu({
  page,
  onNominated,
}: {
  page: CartazPage
  onNominated: (reply: string) => void
}) {
  const s = page.session
  return (
    <details
      ref={closeOnOutside}
      name={HEAD_POPOVERS}
      className="relative shrink-0"
    >
      <summary
        aria-label={SESSIONS.session.menu}
        className="grid size-touch cursor-pointer list-none place-items-center rounded-full border border-line bg-raised text-title-m leading-none text-fg [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="absolute top-full right-0 z-20 mt-xs flex w-[240px] max-w-[calc(100vw-32px)] flex-col rounded-md border border-line bg-raised p-xs">
        <HeadActions page={page} onNominated={onNominated} />
        {page.deletion && (
          // Last, past a rule and in danger's red (#934).
          <div className="mt-xs border-t border-line pt-xs">
            <SessionDelete
              action={sessionDeletePath(s.id)}
              hasFacts={page.deletion.hasFacts}
            />
          </div>
        )}
      </div>
    </details>
  )
}

const NominateSheet = lazy(async () => ({
  default: (await import('./session-nominate')).NominateSheet,
}))

/** "Indicar um filme" (#935): the sheet over the Cartaz once the
 * JavaScript is in, the link's Indicação page before it. The sheet goes
 * to the page's body: the menu that holds the row closes. Once a film went
 * in, the Cartaz loads again with its "indicado por você". */
function NominateRow({
  session,
  href,
  onNominated,
}: {
  session: string
  href: string
  onNominated: (reply: string) => void
}) {
  const hydrated = useHydrated()
  const router = useRouter({ warn: false })
  const [open, setOpen] = useState(false)
  const openSheet = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!hydrated) return
    event.preventDefault()
    event.currentTarget.closest('details')?.removeAttribute('open')
    setOpen(true)
  }
  return (
    <>
      <a href={href} onClick={openSheet} className={MENU_ROW}>
        {/* Not Contar como foi's film (#1037). */}
        <Icon name="plus" />
        {NOMINATE.invite}
      </a>
      {open &&
        createPortal(
          <Suspense fallback={null}>
            <NominateSheet
              session={session}
              onClose={() => setOpen(false)}
              onDone={(reply) => {
                onNominated(reply)
                void router?.invalidate()
              }}
            />
          </Suspense>,
          document.body,
        )}
    </>
  )
}

/** The ⋯ menu's actions: "Contar como foi" while open; for a Dono who was
 * there, "Editar Presentes" (#371) once the Session is told (open, the
 * head has "Pessoas" and "Pedido", #548, and the menu does not repeat
 * them, #934); "Indicar"; and "Estatísticas deste grupo" (#623).
 * "Excluir" (#370) comes after the link, last. */
function HeadActions({
  page,
  onNominated,
}: {
  page: CartazPage
  onNominated: (reply: string) => void
}) {
  const s = page.session
  const canEditAttendees = s.attendees.some((attendee) => attendee.owner)
  const inHead = s.open && canEditAttendees
  return (
    <ul className="flex flex-col">
      {s.open && (
        <li>
          <a href={feedbackPath(s.id)} className={MENU_ROW}>
            <Icon name="film" />
            {SESSIONS.list.feedback}
          </a>
        </li>
      )}
      {canEditAttendees && !inHead && (
        <li>
          <a
            href={`${sessionPath(s.id)}?editar=presentes`}
            className={MENU_ROW}
          >
            <Icon name="people" />
            {SESSIONS.editAttendees.title}
          </a>
        </li>
      )}
      {page.nominateLink && !isConfirmed(page.billboard) && (
        <li>
          <NominateRow
            session={s.id}
            href={page.nominateLink}
            onNominated={onNominated}
          />
        </li>
      )}
      <li>
        <a
          href={groupStatsPath(s.attendees.map((attendee) => attendee.person))}
          className={MENU_ROW}
        >
          <Icon name="chart" />
          {SESSIONS.session.groupStats}
        </a>
      </li>
    </ul>
  )
}

/** What the acrescentar became, in plain sentences (#272): who came in,
 * what else went into the request, what stayed only as a note, and what
 * to say next time. `taste`: some words went unread, so the page says
 * where a gosto is kept. */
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

/** The acrescentar's line: as the reading read it, with the way to keep a
 * gosto only when some words went unread (#272). */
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
          <a href="/pessoas" className="font-semibold text-fg">
            {session.additionLink}
          </a>
        </>
      )}
    </p>
  )
}

/** The sentence Recomendar read on a new Session (#1071): what it put in
 * the request, and the words it left out. */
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

/** The page's warnings the Cartaz's strip does not say already (#550):
 * in plain words, each once (#1036). */
function pageWarnings(page: CartazPage): string[] {
  const childMax = childLimitOf(page.billboard?.request)
  const strip =
    page.billboard?.open === true
      ? new Set(plainWarnings(page.billboard.warnings ?? [], childMax))
      : new Set<string>()
  return plainWarnings(page.warnings, childMax).filter((w) => !strip.has(w))
}

/** The warnings of the last reply the page says, in plain words: a kept
 * film that left goes in the redo's notice (#1407). */
function replyWarnings(page: CartazPage) {
  const warnings = pageWarnings(page)
  return {
    left: warnings.filter(isKeptLeft),
    rest: warnings.filter((w) => !isKeptLeft(w)),
  }
}

/** One redo, one message (#1407): the page says the redo in one notice
 * (the kept films that left, and who and what the acrescentar brought
 * in) whenever it has either, and the Cartaz then shows no Refeito of
 * its own. "Enviar assim" redid nothing: its line is its own. */
const saysRedo = (page: CartazPage, noted: boolean) =>
  replyWarnings(page).left.length > 0 || (Boolean(page.addition) && !noted)

/** What the last reply or the form left to say: the redo in one notice,
 * the other warnings, one per line in one notice (#1293), and the
 * acrescentar only noted. `noted`: "Enviar assim" redid nothing, and the
 * acrescentar's line is the one thing said (#1293). */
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

/** The Avisos as a list, each on its own line (#1293), with no heading:
 * each line says what it is about (#1332). One alone is a line, not a
 * one-item list (#1358). */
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

/** The redo in one notice (#1352, #1407): the kept films it took out,
 * under their heading, each as "Cais 3 · passa de 1h40" (the heading
 * says they left); what the acrescentar did, who came in first; and the
 * Refeito, how many left and came in, with why each left behind "por
 * quê" (`since`: the version her reply answered, #1092). Under it, the
 * earlier acrescentares fold behind "pedido anterior", not on the
 * Cartaz's label: once a redo used them, they are not said again. */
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

/** The notices the page still says in words: the rest show on the
 * Cartaz itself (a new Session, a redo). */
const SPOKEN_NOTICES: ReadonlySet<SessionNotice> = new Set<SessionNotice>([
  'anotada',
  // Right after Contar, the film told and each Nota in (#1358).
  'contada',
  'perguntas-gravadas',
  'perguntas-descartadas',
  // A correction changes what the tape says, so it is said (#344).
  'corrigida',
  // Quem já viu? redid the list from the grid above the Cartaz (#543).
  'vistos',
  'vistos-nenhum',
  // Her Contar came after another Dono's: who told it (#1287).
  'ja-contada',
])

/** A told Session opens with the tape given back (#272): the film they
 * saw and how each one took it, who the group weighs more next time, and
 * the same group again. */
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

function Tape({ page }: TapeProps) {
  const { session } = SESSIONS
  const s = page.session
  const billboard = page.billboard
  const card = billboard?.films.find((film) => film.reactions)
  const reactions = card?.reactions ?? billboard?.chosen?.reactions ?? []
  const title = s.chosen
    ? (s.chosen.title ?? session.outsideCatalog)
    : undefined
  // Its page, as the open Cartaz links each title (#1060); a film the
  // Catálogo lacks has none.
  const filmPage =
    s.chosen?.title != null
      ? titlePath(s.chosen.id, billboard?.kind === 'show' ? 'show' : 'film')
      : undefined
  // The Diário takes films; a show Session's episodes are told already.
  const diary =
    s.chosen && billboard?.kind !== 'show'
      ? `${DIARY_PATH}?${new URLSearchParams({ filme: s.chosen.id }).toString()}#registrar`
      : null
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
        <a href={again} className={buttonVariants({ variant: 'option' })}>
          {session.again}
        </a>
        {diary && (
          <a href={diary} className={buttonVariants({ variant: 'link' })}>
            {session.diary}
          </a>
        )}
        {/* A Dono who was there corrects what was told (#344); what only
            Como foi wrote she has yet to tell (#1074, #1076). */}
        {s.attendees.some((a) => a.owner) && (
          <a
            href={`${feedbackPath(s.id)}?corrigir=sim`}
            className={buttonVariants({ variant: 'link' })}
          >
            {s.partial ? SESSIONS.list.feedback : session.correct}
          </a>
        )}
      </div>
    </section>
  )
}

type Notes = NonNullable<
  NonNullable<CartazPage['billboard']>['films'][number]['notes']
>

/** What the Cartaz kept of the film they saw (#272): its stars and the
 * comments, in the clerk's hand. */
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

/** Told, the shelf folds without the film they saw: the tape above has
 * it. */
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
  const post = useFetchForm((to, form) => {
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
    // The note the reply left (`?nota=`) is read beside the new Cartaz,
    // not after it (#1041).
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

/** The address's question about the acrescentar (a post sent before the
 * script, #272): kept in place with the text it read, and taken off the
 * address, so a reload does not ask it again nor apply its exclusion
 * (#1449). */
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

/** The version her reply answered, "Refeito" counts from it (`?desde=`,
 * #1092). "Enviar assim" (`anotada`) made no version: it answered the
 * one on screen, so nothing is said redone, not the last redo again
 * (#1351). */
function repliedTo(
  done: SessionNotice,
  desde: string | null,
  billboard: { version: number } | null,
): number | undefined {
  if (done === 'anotada') return billboard?.version
  const answered = Number(desde)
  return Number.isSafeInteger(answered) && answered > 0 ? answered : undefined
}

/** The refusal the page says, the one in place over the query's, and the
 * words the reading did not take, or took as a list filter: those are
 * asked in the bar (`asking`), not alerted. */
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

/** The refusal and the post that failed, scrolled into sight when they
 * come. */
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

/** A closed Session's shelf, folded under the tape; an open Session's
 * Cartaz as it is. */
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
        <Icon
          name="chevron"
          className="size-[18px] text-fg-2 transition-transform group-open/shelf:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="pt-lg">{children}</div>
    </details>
  )
}

/** The words of the acrescentar the reading did not take, asked in the
 * bar until the Dono goes back to edit them; a list filter it read leads
 * to Editar o pedido, filled with it (#1221), when a Dono who looks may
 * edit it (`editable`: she is among the Presentes). An exclusion that is
 * all the bar asks about applies in one tap instead (#1411). The text it
 * read goes along: once the acrescentar differs, the bar is Enviar again,
 * as after Corrigir (#1449). */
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
    const field = document.getElementById('acrescentar')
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
  seenLeft,
}: {
  notice: SessionNotice | undefined
  page: CartazPage
  seenLeft?: number
}) {
  if (!notice || !SPOKEN_NOTICES.has(notice)) return null
  // The acrescentar's own line says what "Enviar assim" did (#1293).
  if (notice === 'anotada' && page.addition) return null
  // Not her post that went through: who told the Session first (#1287).
  if (notice === 'ja-contada') return <ToldFirst page={page} />
  // Quem já viu? says what left the list (#1291).
  if (notice === 'vistos' && seenLeft !== undefined)
    return <Notice tone="ok">{SEEN_CHECK.done(seenLeft, false)}</Notice>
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

/** Her Contar came after another Dono's (#1287): who told it, by the
 * head's label, and the way to change it; the plain line when the file
 * does not say who. */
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
  id: string
  open: boolean
  /** The page came back from Enviar: the Cartaz says what changed where
   * it is seen (#934). */
  justSent: boolean
  /** The version her reply answered (#1092). */
  since: number | undefined
  shelf: CartazPage['billboard']
  post: {
    onSubmit: ReturnType<typeof useFetchForm>['onSubmit']
    busy: string | null
  }
  sent: boolean
  unread: ReturnType<typeof unreadOf>
  /** The Votos' row, right under the list (#1359). */
  votes: ReactNode
  /** The page said the redo in its notice: the Cartaz says no Refeito
   * (#1407). */
  redoSaid: boolean
}

/** The Cartaz of the Session, or why it cannot show. */
function SessionBillboard({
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
        after={
          <>
            {/* Under the last film, before the bar: the bar's own room
                no longer opens a band above them (#1359). */}
            {votes}
            {open && (
              <p className="flex flex-wrap items-center gap-sm text-fg-2">
                {SESSIONS.session.seenIt(isSolo(shelf))}{' '}
                <FeedbackLink session={id} />
              </p>
            )}
          </>
        }
      />
    </PredictionBreakdownLoader>
  )
}

/** Someone besides the Dono sent Votos already: in, so the way in can be
 * one quiet row (#1407). */
const hasJoined = (shelf: NonNullable<CartazPage['billboard']>) => {
  const waiting = new Set(shelf.tonight?.waiting ?? [])
  return (
    shelf.tonight !== undefined &&
    shelf.tonight !== null &&
    shelf.attendees.some((p) => !p.owner && !waiting.has(p.slug))
  )
}

type TonightProps = {
  id: string
  billboard: NonNullable<CartazPage['billboard']>
  tonight: NonNullable<NonNullable<CartazPage['billboard']>['tonight']>
  suggest: boolean
  surprise: Surprise | null
  post: {
    onSubmit: ReturnType<typeof useFetchForm>['onSubmit']
    busy: string | null
  }
}

/** Who still owes Votos (the Dono who looks apart, #966), whether a Dono
 * is among the Presentes, and her Confirmar. */
function tonightOf({ id, billboard, tonight, suggest, post }: TonightProps) {
  const attends = billboard.attendees.some((person) => person.owner)
  const waits = new Set(tonight.waiting)
  const missing = billboard.attendees.filter((person) => waits.has(person.slug))
  const waiting = {
    you: missing.some((person) => person.owner),
    others: missing.filter((p) => !p.owner).map((person) => person.name),
  }
  const confirm = attends ? { action: `${sessionPath(id)}/hoje`, post } : null
  const shown =
    tonight.confirmed || missing.length === 0 || (attends && suggest)
  const voted = missing.length < billboard.attendees.length
  return { attends, waiting, confirm, shown, voted }
}

/** The drawn film's poster and Motivo, as its card and section have them
 * (#935); null with nothing drawn. */
function surpriseLook(
  billboard: TonightProps['billboard'],
  { draw }: Surprise,
): SurpriseLook | null {
  if (draw === null) return null
  const section = billboard.sections.find((s) => s.films.includes(draw.film))
  return {
    poster: billboard.films.find((f) => f.id === draw.film)?.poster ?? null,
    // The Aposta's section is titled just "Aposta": the draw says why it
    // is one, as the Aposta's card does (#1457).
    reason:
      section === undefined || section.kind === 'other'
        ? null
        : section.kind === 'bet'
          ? BILLBOARD.card.betHint
          : section.title,
  }
}

/** What the Votos decided, over the Cartaz (#934: only when there is a
 * film to say): Todos toparam (#647), Hoje é este once shown (#398) and
 * the film Surpreenda-me drew (#652). */
function TonightTop(props: TonightProps) {
  const { id, billboard, tonight, surprise } = props
  const { waiting, confirm, shown } = tonightOf(props)
  const allYes = billboard.films.find((f) => f.id === tonight.allYes[0])
  // Todos toparam the film Hoje é este suggests: one card, one Confirmar
  // (#1036).
  const same = shown && !tonight.confirmed && allYes?.id === tonight.film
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
          confirm={confirm}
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

/** After the list, in one quiet row (#934): who still owes Votos with
 * "Sugerir" for a Dono, and Surpreenda-me (#652), both secondary to the
 * head's Votar and the films. A Sessão of one has no Votos to wait for
 * (#966): only Surpreenda-me. */
function TonightAfter(props: TonightProps) {
  const { id, billboard, tonight, surprise } = props
  const { attends, waiting, confirm, shown, voted } = tonightOf(props)
  const drawable = confirm !== null && !tonight.confirmed && surprise === null
  const voting = !shown && !isSolo(billboard)
  if (!voting && !drawable) return null
  return (
    <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
      {voting && (
        <SessionTonight
          tonight={tonight}
          waiting={waiting}
          shown={false}
          confirm={confirm}
          ask={attends ? `${sessionPath(id)}?sugestao=sim` : null}
          feedback={feedbackPath(id)}
          voted={voted}
        />
      )}
      {drawable && (
        <SessionSurprise
          page={sessionPath(id)}
          surprise={null}
          confirm={confirm}
        />
      )}
    </div>
  )
}

/** After the list, while the Session is open, the answers from the link
 * (#182); the Votos' row is under the films, in the Cartaz (#1359).
 * Counted, nothing waits (#966). */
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

/** Whether the Cartaz shows the version her own Enviar made (#934): the
 * one in when the send came back, or the page loaded with its notice. A
 * later version an unrelated action made (Quem já viu?, a Indicação, a
 * vote) is not hers, and says no Refeito (#1217). */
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
  { session, billboard }: CartazPage,
  suggest: boolean,
  surprise: Surprise | null,
  post: TonightProps['post'],
): TonightProps | null {
  if (!session.open || !billboard?.tonight) return null
  return {
    id: session.id,
    billboard,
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
  seenLeft,
}: {
  page: CartazPage
  notice?: SessionNotice
  refusal?: ReplyRefusal
  words?: readonly string[]
  filters?: readonly string[]
  excluded?: readonly string[]
  suggest: boolean
  surprise: Surprise | null
  seenLeft?: number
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
      <SessionHead page={page} onNominated={setNominated} />
      {nominated !== null && <Notice tone="ok">{nominated}</Notice>}
      <SpokenNotice notice={notice} page={page} seenLeft={seenLeft} />
      <ReplyAlerts
        refused={asking ? undefined : refused}
        rejection={rejection}
        failed={failed}
      />
      <Said page={page} noted={notice === 'anotada'} since={redoneSince} />
      {tonight && <TonightTop {...tonight} />}
      {/* Above the Cartaz (#543, #966): what she marks there redoes it. */}
      <SessionSeenCheck page={page} notice={notice} />
      {closed && <TapeReturned page={page} />}
      <ClosedShelf closed={closed} chosen={Boolean(s.chosen)} shelf={shelf}>
        <SessionBillboard
          key={`${shelf?.version}:${sentReplies}`}
          id={s.id}
          open={s.open}
          shelf={shelf}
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
