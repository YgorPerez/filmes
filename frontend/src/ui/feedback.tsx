import { AppLink } from './ds/button'
import { feedbackActionSubmit } from '#/content/billboard-mutations'
import { MutationForm } from '#/ui/post-form'
import { useId, useState, type ComponentProps } from 'react'
import {
  REPORT_CHOICES,
  isFeedbackRefusal,
  type FeedbackDraft,
  type FeedbackRefusal,
} from '#/content/feedback-form'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import type { SearchAnswer } from '#/platform/catalog-search'
import type {
  FeedbackAttendee,
  FeedbackPage,
  QuickLink,
} from '#/platform/feedback'
import { FEEDBACK } from './feedback.copy'
import { CopyAddress } from './home-parts'
import { SessionFrame } from './session-frame'
import { useMutationSubmit, useHydrated } from './mutation-submit'
import { refusalOn, useRefusalInPlace } from './refusal-in-place'
import { buttonVariants } from './session-actions'
import { Option } from './ds/option'
import { PriceSticker } from './session-marks'
import {
  Alert,
  PostFailed,
  Item,
  Items,
  Section,
  SelectField,
  Submit,
  ActionTextField,
} from './person-parts'
import { SessionFilmLookup } from './film-lookup'
import { QUICK_REACTION } from './quick-reaction.copy'
import { RatingScale } from './rating-scale'
import { names } from './session-names'
import { sessionLabel } from './billboard-request'
import {
  Avatars,
  SessionDate,
  PersonAvatar,
  NightRequest,
} from './session-parts'
import { FilmTitle } from './ds/film-title'
import { InlineIcon as Icon } from './ds/icons'
import { BusyLabel } from './ds/busy-label'
import { Sheet } from './ds/sheet'
import { Notice } from './ds/notice'

type FeedbackScreenProps = {
  session: string
  page: FeedbackPage | 'unknown' | null
  /** No open Session by that id, but a told one: what they saw (#272),
   * and whether the Dono looking was there to correct it (#344). */
  told?: { title: string | null; outside?: true; mine: boolean }
  /** The form corrects a told Session, filled with what was told (#344). */
  correcting?: boolean
  editAttendees?: boolean
  /** "Não vimos nada" comes marked: what the corrected Session told. */
  nothing?: boolean
  refusal?: FeedbackRefusal
  search?: SearchAnswer | null
  film?: string
  /** The episode told, in a correction of a Sessão of séries (#523). */
  upTo?: string
  draft?: FeedbackDraft | null
  note?: string
}

/** `feedbackPath(<sessao>)`: the form that records the Session's Feedback and
 * closes it, and the satisfaction of its Presentes now. A plain POST to
 * `/feedback/<sessao>/enviar`: it works before the JavaScript. `page` is
 * `'unknown'` when no open Session has that id, null when the engine cannot
 * run on this server. The Catálogo search (`search`) comes first: its
 * "Usar" comes back with `film` chosen, from the list or as "Outro filme".
 * `draft` holds the reactions and comments the search kept, in the note
 * `note`: the form comes back with them, and "Usar" keeps them. */
export function FeedbackScreen({
  session,
  page,
  refusal,
  search = null,
  film,
  upTo,
  draft = null,
  note,
  told,
  correcting = false,
  editAttendees = false,
  nothing = false,
}: FeedbackScreenProps) {
  const pick = pickHref({
    session,
    search,
    note,
    correcting,
    attendees:
      editAttendees && page && page !== 'unknown' ? page.attendees : [],
  })
  return (
    <SessionFrame back={FEEDBACK.back} backTo={sessionPath(session)}>
      {page === null ? (
        <Alert>{FEEDBACK.unavailable}</Alert>
      ) : page === 'unknown' ? (
        <NotOpen session={session} told={told} />
      ) : (
        <>
          <Heading page={page} correcting={correcting} />
          <FeedbackForm
            key={`${session} ${film ?? ''} ${search?.query ?? ''} ${note ?? ''}`}
            session={session}
            page={page}
            film={film}
            upTo={upTo}
            search={search}
            draft={draft}
            pick={pick}
            refusal={refusal}
            correcting={correcting}
            editAttendees={editAttendees}
            nothing={nothing}
          />
        </>
      )}
    </SessionFrame>
  )
}

/** Where "Usar" goes with a film: the form again, with the search, the
 * note, the correction and the Presentes edited kept. */
function pickHref({
  session,
  search,
  note,
  correcting,
  attendees,
}: {
  session: string
  search: SearchAnswer | null
  note: string | undefined
  correcting: boolean
  attendees: readonly FeedbackAttendee[]
}) {
  return (id: string) => {
    const params = new URLSearchParams({ filme: id })
    if (search) params.set('buscar', search.query)
    if (note) params.set('nota', note)
    if (correcting) params.set('corrigir', 'sim')
    for (const attendee of attendees)
      params.append('presentes', attendee.person)
    return `${feedbackPath(session)}?${params.toString()}`
  }
}

/** No open Session to tell (#272): told already, with what they saw and
 * the way to it, or none by that id. */
function NotOpen({
  session,
  told,
}: {
  session: string
  told?: { title: string | null; outside?: true; mine: boolean }
}) {
  const { form } = FEEDBACK
  return (
    <section className="flex flex-col gap-lg">
      <h1 className="text-display font-stretch-condensed">
        {told
          ? told.outside
            ? form.toldOutside
            : form.told(told.title)
          : form.unknown}
      </h1>
      {!told && <p className="text-fg-2">{form.unknownLead}</p>}
      <div className="flex flex-wrap items-center gap-lg">
        <AppLink
          href={told ? sessionPath(session) : '/sessoes'}
          className={buttonVariants({ variant: 'option' })}
        >
          {told ? form.toSession : form.toList}
        </AppLink>
        {told?.mine && (
          <AppLink
            href={`${feedbackPath(session)}?corrigir=sim`}
            className={buttonVariants({ variant: 'link' })}
          >
            {form.correct}
          </AppLink>
        )}
      </div>
    </section>
  )
}

/** The page's head: the title, then who was there and when, and what the
 * Dono asked in her words, on the yellow paper. */
function Heading({
  page,
  correcting,
}: {
  page: FeedbackPage
  correcting: boolean
}) {
  const { form } = FEEDBACK
  return (
    <div className="flex flex-col gap-lg">
      <h1 className="text-display font-stretch-condensed">
        {correcting ? form.correctTitle : form.title}
      </h1>
      {correcting && <p className="text-fg-2">{form.correctLead}</p>}
      <div className="flex items-center gap-lg">
        <Avatars
          people={page.attendees.map((a) => ({ slug: a.person, name: a.name }))}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-caption text-fg-2">
            <SessionDate date={page.date} />
          </span>
          {/* The Dono who looks is "Você", as the Cartaz says her (#1358). */}
          <span className="text-title-m">
            {names(
              page.attendees.map((a) => ({
                name: a.owner ? form.you : a.name,
              })),
            )}
          </span>
        </span>
      </div>
      <NightRequest
        items={sessionLabel(page)}
        note={page.request}
        added={page.additions}
      />
    </div>
  )
}

type FeedbackFormProps = {
  session: string
  page: FeedbackPage
  film?: string
  upTo?: string
  search: SearchAnswer | null
  draft: FeedbackDraft | null
  pick: (id: string) => string
  refusal?: FeedbackRefusal
  correcting: boolean
  editAttendees: boolean
  nothing: boolean
}

/** The film chosen, from the page or the search, and whether it is one
 * off the shelf. */
function useChoice({
  page,
  film,
  search,
  nothing,
}: Pick<FeedbackFormProps, 'page' | 'film' | 'search' | 'nothing'>) {
  const listed = shelfOf(page).some((item) => item.id === film)
  const other = !listed && (film !== undefined || search !== null)
  const [choice, setChoice] = useState(() =>
    firstChoice(page, film, other, nothing),
  )
  // A refusal about the film goes once a film is chosen (#272).
  const [fixed, setFixed] = useState(false)
  const choose = (value: typeof choice) => {
    setChoice(value)
    setFixed(true)
  }
  return { other, choice, choose, fixed }
}

// A rating already given in Como foi is shown as text. Keep it with
// the form's state while the reactions fieldset is enabled.
function ownRatings(page: FeedbackPage, draft: FeedbackDraft | null) {
  const theirOwn = new Set(page.theirOwn ?? [])
  const values: Record<string, string> = {}
  for (const { person } of page.attendees) {
    const value = draft?.[person]?.reaction ?? ''
    if (theirOwn.has(person) && keptRating(value) !== null)
      values[`reacao.${person}`] = value
  }
  return values
}

function FeedbackForm(props: FeedbackFormProps) {
  const { session, page, film, search, draft, pick, refusal, correcting } =
    props
  const { other, choice, choose, fixed } = useChoice(props)
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isFeedbackRefusal, feedbackPath(session)),
  )
  const { onSubmit, busy, failed } = useMutationSubmit(onAnswer)
  return (
    <MutationForm
      submit={feedbackActionSubmit}
      values={{
        ...(choice !== 'nada' && ownRatings(page, draft)),
        corrigir: correcting ? 'sim' : undefined,
        presentes: props.editAttendees
          ? page.attendees.map((a) => a.person)
          : undefined,
      }}

      action={`/feedback/${encodeURIComponent(session)}/enviar`}
      aria-label={FEEDBACK.form.label}
      className="group/feedback flex flex-col gap-3xl"
      // Nothing marked, nothing to record (#1358): Enter waits too. The
      // Catálogo search lives under "Outro filme", a choice already.
      onSubmit={(event) => {
        if (choice === undefined) event.preventDefault()
        else onSubmit(event)
      }}
    >
      <button type="submit" name="tecla" value="enter" hidden>
        {FEEDBACK.form.submit}
      </button>
      {refused && !(fixed && FILM_REFUSALS.has(refused)) && (
        <div ref={alert}>
          <Alert>{refusalText(page, refused)}</Alert>
        </div>
      )}
      <PostFailed failed={failed} />
      <FilmChoice
        page={page}
        film={film}
        other={other}
        search={search}
        pick={pick}
        choice={choice}
        onChoose={choose}
      />
      <EpisodeChoice page={page} show={choice} upTo={props.upTo} />

      <Reactions page={page} draft={draft} none={choice === 'nada'} />

      {page.attendees.length > 1 && <Satisfaction page={page} />}
      {/* In a correction too, for whoever has no reaction yet (#936).
          Before the bar, which ends the page: a heading after it sat
          under the stuck bar (#1298). */}
      {page.quickLinks && page.quickLinks.length > 0 && (
        <QuickLinks links={page.quickLinks} />
      )}
      <SendBar
        busy={busy !== null}
        correcting={correcting}
        ready={choice !== undefined}
        alone={page.attendees.length === 1}
        drops={droppedNotes(page, draft, choice)}
      />
    </MutationForm>
  )
}

/** The reactions once a film is chosen, before the JavaScript too; none
 * for "não vimos nada". */
function Reactions({
  page,
  draft,
  none,
}: {
  page: FeedbackPage
  draft: FeedbackDraft | null
  none: boolean
}) {
  const { form } = FEEDBACK
  const alone = page.attendees.length === 1
  const theirOwn = new Set(page.theirOwn)
  return (
    <fieldset
      disabled={none}
      className="hidden min-w-0 group-has-[input[name=filme]:checked]/feedback:block group-has-[input[value=nada]:checked]/feedback:hidden"
    >
      <Section
        id="reacoes"
        title={form.reactions(alone)}
        lead={
          page.kind === 'show'
            ? FEEDBACK.show.reactionsLead(alone)
            : form.reactionsLead(alone)
        }
      >
        <div className="flex flex-col">
          {page.attendees.map((attendee) => (
            <Reaction
              key={attendee.person}
              attendee={attendee}
              group={page.attendees.map((a) => a.person)}
              kept={draft?.[attendee.person]}
              own={theirOwn.has(attendee.person)}
            />
          ))}
        </div>
      </Section>
    </fieldset>
  )
}

type SendBarProps = {
  busy: boolean
  correcting: boolean
  /** A film, another one or "não vimos nada" is marked (#1358). */
  ready: boolean
  alone: boolean
  /** The Como foi Notas recording this choice drops (#1452). */
  drops: readonly string[]
}

/** Over a Feedback only Como foi wrote (#1074), with another film or
 * "não vimos nada" chosen, only the form counts: each Presente's own Nota
 * there goes, said before it does (#1452). */
function droppedNotes(
  page: FeedbackPage,
  draft: FeedbackDraft | null,
  choice: string | undefined,
): string[] {
  const { form } = FEEDBACK
  const film = page.partialFilm
  if (film === undefined || choice === undefined || choice === film) return []
  const shelf = shelfOf(page)
  const title = (id: string) => shelf.find((item) => item.id === id)?.title
  const chosen =
    choice === 'nada'
      ? `“${form.nothing(page.attendees.length === 1)}”`
      : ((choice === 'outro' ? undefined : title(choice)) ?? form.anotherFilm)
  const theirOwn = new Set(page.theirOwn)
  return page.attendees.flatMap((attendee) => {
    const rating = theirOwn.has(attendee.person)
      ? keptRating(draft?.[attendee.person]?.reaction ?? '')
      : null
    if (rating === null) return []
    const name = attendee.owner ? form.you : attendee.name
    return [form.dropsTheirOwn(name, rating, title(film) ?? null, chosen)]
  })
}

/** The Notas a choice drops, as a notice: above the bar's button and
 * again in the question before recording (#1452). */
function DropsNotice({ drops }: { drops: readonly string[] }) {
  if (drops.length === 0) return null
  return (
    <Notice as="div">
      {drops.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </Notice>
  )
}

/** The way out, a thumb away as the Cartaz's Enviar: it records, or
 * records the correction (#344). With the JavaScript, the bar's button
 * only asks first (#936): it sits where the thumb rests, and recording
 * closes the Session. The question is the design system's sheet
 * (`ds/sheet`, #1423), rising from the bottom as every other one, not a
 * card of its own in the middle. Before it, the button posts. While the
 * sheet is open the bar hides, so its velvet does not sit under the dialog's (The
 * One Velvet Rule, #1214). With nothing marked, the button stays off
 * and a line says why (#1358); before the JavaScript, the server's
 * refusal does. */
function SendBar({ busy, correcting, ready, alone, drops }: SendBarProps) {
  const { form } = FEEDBACK
  const live = useHydrated()
  const why = useId()
  const label = correcting ? form.correctSubmit : form.submit
  const [asking, setAsking] = useState(false)
  return (
    <>
      <div
        data-action-bar=""
        className={`sticky bottom-0 z-10 rounded-t-md border-x border-t border-line bg-raised px-lg pt-sm pb-bar-safe ${asking ? 'invisible' : ''}`}
      >
        {live && !ready && (
          <p id={why} className="pb-sm text-caption text-fg-2">
            {form.pickFirst(alone)}
          </p>
        )}
        {drops.length > 0 && (
          <div className="pb-sm">
            <DropsNotice drops={drops} />
          </div>
        )}
        {live ? (
          <button
            type="button"
            disabled={busy || !ready}
            aria-describedby={ready ? undefined : why}
            className={buttonVariants({
              variant: 'primary',
              className: 'w-full sm:w-auto',
            })}
            onClick={() => setAsking(true)}
          >
            <BusyLabel busy={busy} label={label} pending={form.submitting} />
          </button>
        ) : (
          <Submit
            variant="primary"
            disabled={busy}
            className="w-full sm:w-auto"
          >
            <BusyLabel busy={busy} label={label} pending={form.submitting} />
          </Submit>
        )}
      </div>
      {live && (
        <Sheet
          open={asking}
          onClose={() => setAsking(false)}
          title={correcting ? form.confirmCorrect : form.confirm}
          description={correcting ? form.confirmCorrectLead : form.confirmLead}
          footer={
            <ConfirmButtons
              correcting={correcting}
              close={() => setAsking(false)}
            />
          }
        >
          <DropsNotice drops={drops} />
        </Sheet>
      )}
    </>
  )
}

/** Back, or send: both close the sheet. */
function ConfirmButtons({
  correcting,
  close,
}: {
  correcting: boolean
  close: () => void
}) {
  const { form } = FEEDBACK
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      <button
        type="button"
        className={buttonVariants({ variant: 'option' })}
        onClick={close}
      >
        {form.confirmBack}
      </button>
      <button
        type="submit"
        className={buttonVariants({ variant: 'primary' })}
        onClick={close}
      >
        {correcting ? form.confirmCorrectSubmit : form.confirmSubmit}
      </button>
    </div>
  )
}

/** The film radio marked first: "não vimos nada" when the corrected
 * Session told it (#344), a film of the list, `outro`, or with none asked,
 * the Hoje é este (#398), else none (#936). */
function firstChoice(
  page: FeedbackPage,
  film: string | undefined,
  other: boolean,
  nothing: boolean,
): string | undefined {
  if (nothing) return 'nada'
  if (shelfOf(page).some((item) => item.id === film)) return film
  return other ? 'outro' : tonightFilm(page)
}

/** Every film the Session showed: the current shelf, then the ones that
 * left it in a redo (#272). */
const shelfOf = (page: FeedbackPage) => [
  ...page.recommendation,
  ...page.earlier,
]

/** The film a Dono confirmed for tonight (Hoje é este, #398), if the
 * shelf showed it. Nothing else is guessed (#936): the stars of a film
 * the Dono Trocou made it the guess, and a wrong film was easy to record. */
function tonightFilm(page: FeedbackPage): string | undefined {
  return shelfOf(page).some((item) => item.id === page.tonight)
    ? page.tonight
    : undefined
}

/** A refusal as the page says it: of a show in a Sessão of séries
 * (#523). */
function refusalText(page: FeedbackPage, refused: FeedbackRefusal) {
  const show: Partial<Record<FeedbackRefusal, string>> = FEEDBACK.show.refusals
  return (page.kind === 'show' && show[refused]) || FEEDBACK.refusals[refused]
}

/** In a Sessão of séries, the episode they stopped at, for the show
 * chosen (#523): its episodes from the one the night starts at, that one
 * first marked, or the one told. Its field is the show's, so a show
 * chosen before the JavaScript posts only its own. */
function EpisodeChoice({
  page,
  show,
  upTo,
}: {
  page: FeedbackPage
  show: string | undefined
  upTo: string | undefined
}) {
  const episodes = show === undefined ? undefined : page.shows?.[show]
  if (show === undefined || episodes === undefined) return null
  const alone = page.attendees.length === 1
  const from = Math.max(
    0,
    episodes.episodes.findIndex((e) => e.episode === episodes.start),
  )
  const options = episodes.episodes.slice(from).map((e) => ({
    value: e.episode,
    label: FEEDBACK.show.episodeOption(e.code, e.title),
  }))
  if (options.length === 0) return null
  const told = options.some((o) => o.value === upTo) ? upTo : undefined
  return (
    <Section
      id="episodio"
      title={FEEDBACK.show.episode(alone)}
      lead={FEEDBACK.show.episodeLead(alone)}
    >
      <SelectField
        key={show}
        name={`episodio.${show}`}
        label={FEEDBACK.show.episodeLabel}
        options={options}
        defaultValue={told ?? episodes.start ?? undefined}
      />
    </Section>
  )
}

/** The refusals a film's choice answers. */
const FILM_REFUSALS: ReadonlySet<FeedbackRefusal> = new Set<FeedbackRefusal>([
  'filme',
  'nada',
])

type FilmChoiceProps = {
  page: FeedbackPage
  film?: string
  other: boolean
  search: SearchAnswer | null
  pick: (id: string) => string
  choice?: string
  onChoose: (value: string) => void
}

/** The chosen film or a title to look up. `choice` is the radio marked.
 * With the JavaScript, "Usar" takes the film in place: its radio when the
 * list has it, else "Outro filme" with its id in the field; before it,
 * "Usar" is a link (`pick`). */
function FilmChoice({
  page,
  film,
  other,
  search,
  pick,
  choice,
  onChoose,
}: FilmChoiceProps) {
  const { form } = FEEDBACK
  const alone = page.attendees.length === 1
  const { title, setTitle, take } = useOtherFilm({
    page,
    film,
    other,
    search,
    onChoose,
  })
  const radio = (value: string) => ({
    type: 'radio' as const,
    shape: 'row' as const,
    name: 'filme',
    value,
    checked: choice === value,
    onChange: (checked: boolean) => {
      if (checked) onChoose(value)
    },
  })
  return (
    <Section id="filme" title={form.film(alone)}>
      {/* Named by the section's heading: one "O que vocês viram?" (#936). */}
      <fieldset
        aria-labelledby="filme"
        className="group/film flex min-w-0 flex-col gap-sm"
      >
        <ShelfOptions
          page={page}
          radio={radio}
          initialOpen={opensEarlier(page, choice)}
        />
        <Option {...radio('outro')}>
          {page.kind === 'show' ? FEEDBACK.show.other : form.other}
        </Option>
        <OtherFilm
          title={title}
          value={other ? (film ?? search?.query) : undefined}
          search={search}
          pick={pick}
          take={take}
          onType={() => setTitle(undefined)}
        />
        <Option {...radio('nada')}>{form.nothing(alone)}</Option>
      </fieldset>
    </Section>
  )
}

/** The title of the film the search field holds, until the Dono types
 * over it; a film picked off the shelf is chosen there. */
function useOtherFilm({
  page,
  film,
  other,
  search,
  onChoose,
}: {
  page: FeedbackPage
  film: string | undefined
  other: boolean
  search: SearchAnswer | null
  onChoose: (value: string) => void
}) {
  const selected =
    search && 'found' in search
      ? search.found.films.find((item) => item.id === film)
      : undefined
  const [title, setTitle] = useState(other ? selected?.title : undefined)
  const take = (picked: { id: string; label: string }) => {
    const inList = shelfOf(page).some((item) => item.id === picked.id)
    onChoose(inList ? picked.id : 'outro')
    setTitle(inList ? undefined : picked.label)
  }
  return { title, setTitle, take }
}

/** "Outro filme": the Catálogo search, under the title picked. */
function OtherFilm({
  title,
  value,
  search,
  pick,
  take,
  onType,
}: {
  title: string | undefined
  value: string | undefined
  search: SearchAnswer | null
  pick: (id: string) => string
  take: (picked: { id: string; label: string }) => void
  onType: () => void
}) {
  const live = useHydrated()
  return (
    <div className="hidden flex-col gap-sm rounded-md border border-line bg-sunken p-lg group-has-[input[value=outro]:checked]/film:flex">
      {title && <p className="font-semibold">{title}</p>}
      <SessionFilmLookup
        name="busca"
        label={FEEDBACK.form.search}
        value={value}
        answer={search}
        pick={pick}
        onPick={live ? take : undefined}
        fill
        onType={onType}
      />
    </div>
  )
}

/** The earlier versions' films start folded, unless the film marked is
 * one of them (#1036, #1452): open, a dozen of them sat under the stuck
 * bar, and the reactions came far below the list. */
const opensEarlier = (page: FeedbackPage, choice: string | undefined) =>
  page.earlier.some((item) => item.id === choice)

/** The films of the Cartaz, numbered, then the ones of earlier
 * versions, folded under their line unless `open` when the form
 * opened: marking one inside keeps the fold as it is, and the focus. */
function ShelfOptions({
  page,
  radio,
  initialOpen,
}: {
  page: FeedbackPage
  radio: (value: string) => Omit<ComponentProps<typeof Option>, 'children'>
  initialOpen: boolean
}) {
  const [startsOpen] = useState(() => initialOpen)
  const earlier = page.earlier.map((item) => (
    <Option key={item.id} {...radio(item.id)}>
      <span className="flex items-center gap-md">
        <FilmTitle title={item.title} titleClassName="text-title-s" />
        <Stars stars={page.stars[item.id]} />
      </span>
    </Option>
  ))
  return (
    <>
      {page.recommendation.map((item) => (
        <Option key={item.id} {...radio(item.id)}>
          <span className="flex items-center gap-md">
            <PriceSticker compact>{item.position}</PriceSticker>
            <FilmTitle title={item.title} titleClassName="text-title-s" />
            <Stars stars={page.stars[item.id]} />
          </span>
        </Option>
      ))}
      {page.earlier.length > 0 && (
        <details open={startsOpen} className="group/earlier flex flex-col">
          <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-caption font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
            {FEEDBACK.form.earlierFolded(page.earlier.length)}
            <Icon
              name="chevron"
              className="size-[18px] transition-[rotate] group-open/earlier:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="flex flex-col gap-sm pt-sm">{earlier}</div>
        </details>
      )}
    </>
  )
}

/** The stars the Cartaz gave a film, as a quiet note: "4 de 5 ★". */
function Stars({ stars }: { stars: number | undefined }) {
  if (!stars) return null
  return (
    <span className="shrink-0 text-caption font-normal text-fg-2">
      {FEEDBACK.form.stars(stars)}
    </span>
  )
}

/** The Nota a kept reaction holds, `nota:N`; none for the others. */
const keptRating = (value: string) => {
  const match = /^nota:(\d+)$/.exec(value)
  return match ? Number(match[1]) : null
}

/** One Presente's reaction (#272): her avatar in the Session's colour and
 * her name ("Você" for the Dono who looks, #346), the 1 to 10, then "sem nota" and, for the others, the Relato
 * (gostou, neutro, não gostou) inside "não sei a nota", which the Dono
 * does not give about herself; then "comentar". Every row has the same parts in the
 * same place. Filled with what the Catálogo search `kept`. */
function Reaction({
  attendee,
  group,
  kept,
  own,
}: {
  attendee: FeedbackAttendee
  /** The Presentes' slugs, for her colour among them. */
  group: readonly string[]
  kept?: FeedbackDraft[string]
  /** She gave it herself on Como foi (#1074): said as hers, with no
   * scale to change it; it posts as it is, and the engine keeps hers. */
  own: boolean
}) {
  const { form } = FEEDBACK
  const name = `reacao.${attendee.person}`
  const value = kept?.reaction ?? ''
  const hers = own ? keptRating(value) : null
  return (
    <fieldset className="flex min-w-0 flex-col border-line py-lg first:pt-0 not-first:border-t">
      <legend className="float-left w-full">
        <span className="flex items-center gap-sm text-title-s">
          <PersonAvatar
            person={{ slug: attendee.person, name: attendee.name }}
            people={group}
          />
          {attendee.owner ? form.you : attendee.name}
        </span>
      </legend>
      {hers === null ? (
        <ReactionChoice attendee={attendee} name={name} value={value} />
      ) : (
        <p className="clear-left pt-sm text-body text-fg">
          {form.theirOwn(attendee.owner ? form.you : attendee.name, hers)}
        </p>
      )}
      <ReactionComment attendee={attendee} comment={kept?.comment} />
    </fieldset>
  )
}

/** The 1 to 10 and the pills of a reaction the Dono gives. */
function ReactionChoice({
  attendee,
  name,
  value,
}: {
  attendee: FeedbackAttendee
  name: string
  value: string
}) {
  const { form } = FEEDBACK
  return (
    <>
      <div className="clear-left pt-sm">
        {/* The one scale of a Nota (#923), with its anchors (#1215);
            "sem nota" is a pill below, on the same field. */}
        <RatingScale
          name={name}
          formValue={(n) => `nota:${n}`}
          defaultValue={keptRating(value)}
          label={
            attendee.owner
              ? form.ownRatingLabel
              : form.ratingLabel(attendee.name)
          }
          showLabel={false}
        />
      </div>
      <ReactionPills attendee={attendee} name={name} value={value} />
    </>
  )
}

/** "sem nota" and, for the others, the Relato (gostou, neutro, não
 * gostou, #272) folded in "não sei a nota", so each row shows one scale
 * (#1074); open when the kept reaction is a Relato. */
function ReactionPills({
  attendee,
  name,
  value,
}: {
  attendee: FeedbackAttendee
  name: string
  value: string
}) {
  const { form } = FEEDBACK
  const none = (
    <Option type="radio" name={name} value="" defaultChecked={value === ''}>
      {attendee.owner ? form.noRating : form.none}
    </Option>
  )
  // The links under the pills stack 44px apart, with no gap of their
  // own between "não sei a nota" and "comentar" (#1358).
  if (attendee.owner)
    return <div className="flex flex-wrap gap-sm pt-sm pb-xs">{none}</div>
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap gap-sm pt-sm pb-xs">{none}</div>
      <details open={value.startsWith('relato:')} className="flex flex-col">
        <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
          {form.noRatingKnown}
        </summary>
        <div className="flex flex-wrap gap-sm pb-sm">
          {Object.entries(REPORT_CHOICES).map(([report, label]) => (
            <Option
              key={report}
              type="radio"
              name={name}
              value={`relato:${report}`}
              defaultChecked={value === `relato:${report}`}
            >
              {label}
            </Option>
          ))}
        </div>
      </details>
    </div>
  )
}

/** "comentar", open when a comment was kept; "Seu comentário" for the Dono
 * who looks (#346). */
function ReactionComment({
  attendee,
  comment,
}: {
  attendee: FeedbackAttendee
  comment?: string | undefined
}) {
  const { form } = FEEDBACK
  return (
    <details open={Boolean(comment)} className="flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
        {form.openComment}
      </summary>
      <ActionTextField
        name={`comentario.${attendee.person}`}
        label={
          attendee.owner ? form.ownComment : `${form.comment}: ${attendee.name}`
        }
        defaultValue={comment}
      />
    </details>
  )
}

function Satisfaction({ page }: { page: FeedbackPage }) {
  const { satisfaction } = FEEDBACK
  return (
    <Section
      id="satisfacao"
      title={satisfaction.title}
      lead={satisfaction.lead}
    >
      <Items empty={satisfaction.empty}>
        {page.satisfaction.flatMap((c) =>
          c.line === null || c.satisfaction === null
            ? []
            : [
                <Item key={c.person}>
                  {/* Small, under the block's own lead (#272). */}
                  <span className="text-caption text-fg">{c.line}</span>
                </Item>,
              ],
        )}
      </Items>
    </Section>
  )
}

/** The Como foi link of each other Presente (#581): copied and sent, it
 * gives her Nota in one tap, without push and without an account. */
function QuickLinks({ links }: { links: ReadonlyArray<QuickLink> }) {
  const { share } = QUICK_REACTION
  return (
    <Section id="como-foi" title={share.title} lead={share.lead}>
      <ul className="flex flex-col gap-md">
        {links.map(({ person, name, url }) => (
          <li key={person} className="flex flex-wrap items-center gap-sm">
            <CopyAddress
              url={url}
              label={share.copy(name)}
              pasted={share.pasted(name)}
            />
          </li>
        ))}
      </ul>
    </Section>
  )
}
