import { useId, useRef, useState, type ComponentProps } from 'react'
import {
  RATING_CHOICES,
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
import { ImportsFrame } from './imports'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { refusalOn, useRefusalInPlace } from './kit/refusal-in-place'
import { buttonVariants } from './kit/button-variants'
import { Option } from './kit/option'
import { PriceSticker } from './kit/sticker'
import {
  Alert,
  PostFailed,
  Item,
  Items,
  Section,
  SelectField,
  Submit,
  TextField,
} from './person-parts'
import { SessionFilmLookup } from './film-lookup'
import { QUICK_REACTION } from './quick-reaction.copy'
import { names } from './session-names'
import { sessionLabel } from './billboard-request'
import {
  Avatars,
  SessionDate,
  PersonAvatar,
  NightRequest,
} from './session-parts'
import { FilmTitle } from './kit/film-title'

type FeedbackScreenProps = {
  session: string
  page: FeedbackPage | 'unknown' | null
  /** No open Session by that id, but a told one: what they saw (#272),
   * and whether the Dono looking was there to correct it (#344). */
  told?: { title: string | null; mine: boolean }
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
    <ImportsFrame back={FEEDBACK.back} backTo={sessionPath(session)}>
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
          {/* In a correction too, for whoever has no reaction yet (#936). */}
          {page.quickLinks && page.quickLinks.length > 0 && (
            <QuickLinks links={page.quickLinks} />
          )}
        </>
      )}
    </ImportsFrame>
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
  told?: { title: string | null; mine: boolean }
}) {
  const { form } = FEEDBACK
  return (
    <section className="flex flex-col gap-lg">
      <h1 className="font-display text-counter-title">
        {told ? form.told(told.title) : form.unknown}
      </h1>
      {!told && <p className="text-ink-2">{form.unknownLead}</p>}
      <div className="flex flex-wrap items-center gap-lg">
        <a
          href={told ? sessionPath(session) : '/sessoes'}
          className={buttonVariants({ variant: 'option' })}
        >
          {told ? form.toSession : form.toList}
        </a>
        {told?.mine && (
          <a
            href={`${feedbackPath(session)}?corrigir=sim`}
            className={buttonVariants({ variant: 'link' })}
          >
            {form.correct}
          </a>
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
      <h1 className="font-display text-counter-title">
        {correcting ? form.correctTitle : form.title}
      </h1>
      {correcting && <p className="text-ink-2">{form.correctLead}</p>}
      <div className="flex items-center gap-lg">
        <Avatars people={page.attendees} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-meta text-ink-2">
            <SessionDate date={page.date} />
          </span>
          <span className="font-display text-step-title">
            {names(page.attendees)}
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

function FeedbackForm(props: FeedbackFormProps) {
  const { session, page, film, search, draft, pick, refusal, correcting } =
    props
  const { other, choice, choose, fixed } = useChoice(props)
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isFeedbackRefusal, feedbackPath(session)),
  )
  const { onSubmit, busy, failed } = useFetchForm(onAnswer)
  return (
    <form
      method="post"
      action={`/feedback/${encodeURIComponent(session)}/enviar`}
      aria-label={FEEDBACK.form.label}
      className="group/feedback flex flex-col gap-3xl"
      onSubmit={onSubmit}
    >
      <HiddenFields
        page={page}
        correcting={correcting}
        editAttendees={props.editAttendees}
      />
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
      <SendBar busy={busy !== null} correcting={correcting} />
    </form>
  )
}

/** Enter in any field sends the form: the first submit button is the one
 * Enter presses. With a search not run yet in its field, the server
 * searches instead (`searchAsked`). The correction and the Presentes
 * edited go hidden. */
function HiddenFields({
  page,
  correcting,
  editAttendees,
}: {
  page: FeedbackPage
  correcting: boolean
  editAttendees: boolean
}) {
  return (
    <>
      <button type="submit" name="tecla" value="enter" hidden>
        {FEEDBACK.form.submit}
      </button>
      {correcting && <input type="hidden" name="corrigir" value="sim" />}
      {editAttendees &&
        page.attendees.map(({ person }) => (
          <input key={person} type="hidden" name="presentes" value={person} />
        ))}
    </>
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
          {page.attendees.map((attendee, index) => (
            <Reaction
              key={attendee.person}
              attendee={attendee}
              index={index}
              kept={draft?.[attendee.person]}
            />
          ))}
        </div>
      </Section>
    </fieldset>
  )
}

/** The way out, a thumb away as the Cartaz's Enviar: it records, or
 * records the correction (#344). With the JavaScript, the bar's button
 * only asks first (#936): it sits where the thumb rests, and recording
 * closes the Session. Before it, the button posts. */
function SendBar({ busy, correcting }: { busy: boolean; correcting: boolean }) {
  const { form } = FEEDBACK
  const live = useHydrated()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const label = correcting ? form.correctSubmit : form.submit
  return (
    <div
      data-action-bar=""
      className="sticky bottom-0 z-10 rounded-t-panel border-x border-t border-rule bg-surface px-lg pt-sm pb-bar-safe"
    >
      {live ? (
        <button
          type="button"
          disabled={busy}
          className={buttonVariants({
            variant: 'primary',
            className: 'w-full sm:w-auto',
          })}
          onClick={() => dialog.current?.showModal()}
        >
          {busy ? form.submitting : label}
        </button>
      ) : (
        <Submit variant="primary" disabled={busy} className="w-full sm:w-auto">
          {busy ? form.submitting : label}
        </Submit>
      )}
      {live && (
        <dialog
          ref={dialog}
          aria-labelledby={heading}
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[460px] rounded-panel border border-rule bg-surface p-xl text-ink backdrop:bg-black/50"
        >
          <div className="flex flex-col gap-lg">
            <h2 id={heading} className="font-display text-title">
              {correcting ? form.confirmCorrect : form.confirm}
            </h2>
            <p className="text-ink-2">
              {correcting ? form.confirmCorrectLead : form.confirmLead}
            </p>
            <div className="flex flex-wrap justify-end gap-sm">
              <button
                type="button"
                className={buttonVariants({ variant: 'option' })}
                onClick={() => dialog.current?.close()}
              >
                {form.confirmBack}
              </button>
              <button
                type="submit"
                className={buttonVariants({ variant: 'primary' })}
                onClick={() => dialog.current?.close()}
              >
                {correcting ? form.confirmCorrectSubmit : form.confirmSubmit}
              </button>
            </div>
          </div>
        </dialog>
      )}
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
}: {
  page: FeedbackPage
  film?: string
  other: boolean
  search: SearchAnswer | null
  pick: (id: string) => string
  choice?: string
  onChoose: (value: string) => void
}) {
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
        <ShelfOptions page={page} radio={radio} />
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
    <div className="hidden flex-col gap-sm rounded-field border border-rule bg-surface-2 p-lg group-has-[input[value=outro]:checked]/film:flex">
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

/** The films of the Cartaz, numbered, then the ones of earlier
 * versions. */
function ShelfOptions({
  page,
  radio,
}: {
  page: FeedbackPage
  radio: (value: string) => Omit<ComponentProps<typeof Option>, 'children'>
}) {
  return (
    <>
      {page.recommendation.map((item) => (
        <Option key={item.id} {...radio(item.id)}>
          <span className="flex items-center gap-md">
            <PriceSticker compact>{item.position}</PriceSticker>
            <FilmTitle
              title={item.title}
              titleClassName="font-display text-row-title"
            />
            <Stars stars={page.stars[item.id]} />
          </span>
        </Option>
      ))}
      {page.earlier.length > 0 && (
        <p className="pt-sm text-meta font-semibold text-ink-2">
          {FEEDBACK.form.earlier}
        </p>
      )}
      {page.earlier.map((item) => (
        <Option key={item.id} {...radio(item.id)}>
          <span className="flex items-center gap-md">
            <FilmTitle
              title={item.title}
              titleClassName="font-display text-row-title"
            />
            <Stars stars={page.stars[item.id]} />
          </span>
        </Option>
      ))}
    </>
  )
}

/** The stars the Cartaz gave a film, as a quiet note: "4 de 5 ★". */
function Stars({ stars }: { stars: number | undefined }) {
  if (!stars) return null
  return (
    <span className="shrink-0 text-meta font-normal text-ink-2">
      {FEEDBACK.form.stars(stars)}
    </span>
  )
}

/** The 1 to 10 as radios (#272), the Cartaz's Escala de nota for a form
 * that posts before the JavaScript: ten circles, the chosen one orange; a
 * 5 by 2 grid on a phone. */
function RatingRadios({
  name,
  label,
  value,
}: {
  name: string
  label: string
  value: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-5 gap-0.75 min-[480px]:grid-cols-10"
    >
      {RATING_CHOICES.map((n) => (
        <label
          key={n}
          className="group/rating relative grid h-touch min-w-0 cursor-pointer place-items-center rounded-rail bg-surface-2 font-display text-field-label text-ink tabular-nums has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
        >
          <input
            type="radio"
            name={name}
            value={`nota:${n}`}
            defaultChecked={value === `nota:${n}`}
            aria-label={n}
            className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-round group-has-checked/rating:bg-sticker-orange group-has-checked/rating:text-on-sticker"
          >
            {n}
          </span>
        </label>
      ))}
    </div>
  )
}

/** One Presente's reaction (#272): her avatar in the Session's colour and
 * her name ("Você" for the Dono who looks, #346), the 1 to 10, then one row of pills: "sem nota" and, for the
 * others, the Relato (gostou, neutro, não gostou), which the Dono does not
 * give about herself; then "comentar". Every row has the same parts in the
 * same place. Filled with what the Catálogo search `kept`. */
function Reaction({
  attendee,
  index,
  kept,
}: {
  attendee: FeedbackAttendee
  index: number
  kept?: FeedbackDraft[string]
}) {
  const { form } = FEEDBACK
  const name = `reacao.${attendee.person}`
  const value = kept?.reaction ?? ''
  return (
    <fieldset className="flex min-w-0 flex-col gap-sm border-dashed border-rule py-lg first:pt-0 not-first:border-t">
      <legend className="float-left w-full">
        <span className="flex items-center gap-sm font-display text-row-title">
          <PersonAvatar person={attendee} index={index} />
          {attendee.owner ? form.you : attendee.name}
        </span>
      </legend>
      <div className="clear-left pt-sm">
        <RatingRadios
          name={name}
          label={
            attendee.owner
              ? form.ownRatingLabel
              : form.ratingLabel(attendee.name)
          }
          value={value}
        />
      </div>
      <ReactionPills attendee={attendee} name={name} value={value} />
      <ReactionComment attendee={attendee} comment={kept?.comment} />
    </fieldset>
  )
}

/** "sem nota" and, for the others, the Relato pills (#272). */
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
  return (
    <div className="flex flex-wrap gap-sm">
      <Option type="radio" name={name} value="" defaultChecked={value === ''}>
        {attendee.owner ? form.noRating : form.none}
      </Option>
      {!attendee.owner &&
        Object.entries(REPORT_CHOICES).map(([report, label]) => (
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
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-meta font-semibold text-ink underline underline-offset-2 [&::-webkit-details-marker]:hidden">
        {form.openComment}
      </summary>
      <TextField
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
                  <span className="text-meta text-ink">{c.line}</span>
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
