import {
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
} from '#/content/session-edit'
import type { SessionEditPage } from '#/platform/session-edit'
import { searchTagsFor } from '#/content/tag-search'
import { useCallback, useState, type FormEvent } from 'react'
import { usePanel } from './dj-panel'
import { SessionFrame } from './session-frame'
import { useHydrated } from './kit/fetch-form'
import {
  ACTION_BAR,
  ACTION_BAR_LINE,
  Constraints,
  Duration,
  SeriesOrder,
  useChosenFilms,
} from './new-session'
import { Adjust, AdjustSection } from './adjust'
import { ADJUST_IDS, presentOf, requestOf } from './request-summary'
import { adjustRefused } from './request-limits'
import { ChosenFilms, SessionFilmLookup } from './film-lookup'
import { RequestChoices } from './request-choices'
import { PresentChild } from './present-child'
import { SessionSeenAndRating } from './session-seen-and-rating'
import { youngestPresent } from './youngest-present'
import { sessionListState, withListsOf } from './session-list-state'
import { startingTags, tagsSummary } from './tag-chips'
import { movedSteps } from './preset-summary'
import { SESSIONS } from './sessions.copy'
import { SaveProgram } from './programs'
import { AttendeeOptions, useRedoing } from './session-attendees'
import { Alert, ActionTextField } from './person-parts'
import { buttonVariants } from './session-actions'
import { SESSION_EDIT } from './session-edit.copy'

/** `/sessoes/<id>/pedido`: the Presentes, the request and Restrições of
 * an open Session, filled with its current version (#372), or with a new
 * Session's choices that "Continuar nela" brought (#548). Saving is a plain POST to
 * `/sessoes/<id>/pedido/enviar`, which redoes the Session with the films
 * that still pass, or comes back here with the refusal in `?erro=`. `page` is null when the engine cannot run here. */
export function SessionEditScreen({
  id,
  page,
  refusal,
  note,
  programSaved = false,
}: {
  id: string
  page: SessionEditPage | null
  refusal?: SessionEditRefusal
  /** The note the form came back with from "Salvar como Programa" (#635):
   * a new one fills the form again. */
  note?: string
  programSaved?: boolean
}) {
  return (
    <SessionFrame back={SESSION_EDIT.back} backTo={sessionEditBack(id)}>
      <h1 className="text-display font-stretch-condensed">
        {SESSION_EDIT.title}
      </h1>
      {page === null ? (
        <Alert>{SESSION_EDIT.unavailable}</Alert>
      ) : page === 'unknown' ? (
        <Alert>{SESSION_EDIT.unknown}</Alert>
      ) : page === 'closed' ? (
        <Alert>{SESSION_EDIT.closed}</Alert>
      ) : page === 'absent' ? (
        <Alert>{SESSION_EDIT.absent}</Alert>
      ) : (
        <SessionEditForm
          key={note}
          page={page}
          refusal={refusal}
          programSaved={programSaved}
        />
      )}
    </SessionFrame>
  )
}

/** The page with the child's age out of the Restrições of "Ajustar" when it is the one
 * "por causa de" says (#1116): the box holds it, checked. */
const childShown = (
  page: Exclude<SessionEditPage, string>,
): Exclude<SessionEditPage, string> =>
  page.fields.child !== undefined &&
  page.fields.child === youngestPresent(page.people, page.attendees)?.age
    ? { ...page, fields: { ...page.fields, child: undefined } }
    : page

/** The form's data, read when it comes into the page and at each change
 * of a field: what the save bar compares (#1166). */
function useFormData() {
  const [data, setData] = useState<FormData | null>(null)
  const start = useCallback((form: HTMLFormElement | null) => {
    if (form) setData(new FormData(form))
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    setData(new FormData(event.currentTarget))
  return { data, start, listen, read: setData }
}

function SessionEditForm({
  page,
  refusal,
  programSaved,
}: {
  page: Exclude<SessionEditPage, string>
  refusal?: SessionEditRefusal
  programSaved: boolean
}) {
  const path = sessionEditPath(page.id)
  const { redoing, onSubmit } = useRedoing()
  const { data, start, listen, read } = useFormData()
  return (
    <form
      ref={start}
      method="post"
      action={`${path}/enviar`}
      aria-label={SESSION_EDIT.label}
      className="flex flex-col gap-3xl"
      onSubmit={onSubmit}
      onChange={listen}
    >
      {/* Enter in any field saves the edit: the first submit button is the
          one Enter presses, and "Salvar como Programa" sits above Salvar,
          as in Nova Sessão (#971). */}
      <button type="submit" hidden>
        {SESSION_EDIT.submit}
      </button>
      <p className="text-fg-2">{SESSION_EDIT.lead}</p>
      {page.filled && (
        <p className="text-pretty text-fg">
          {SESSION_EDIT.filled(page.filled.words)}
        </p>
      )}
      {refusal && <Alert>{SESSION_EDIT.refusals[refusal]}</Alert>}
      {/* The Presentes too (#548): a field with nobody checked is refused. */}
      <input type="hidden" name="presentes-campo" value="sim" />
      <AttendeeOptions people={page.people} selected={page.attendees} />
      <PresentChild
        people={page.people}
        selected={page.attendees}
        off={page.fields.child === false}
      />
      <EditFields
        page={childShown(page)}
        refusal={refusal}
        programSaved={programSaved}
        data={data}
        onData={read}
        redoing={redoing}
      />
    </form>
  )
}

/** What the form asks now, an item each: who is coming, by name, then the
 * request as the night line says it. */
const askedOf = (
  data: FormData,
  people: Exclude<SessionEditPage, string>['people'],
  extras: Parameters<typeof requestOf>[1],
) => [
  ...presentOf(data).map(
    (slug) => people.find((p) => p.person === slug)?.name ?? slug,
  ),
  ...requestOf(data, extras),
]

/** The save bar, pinned to the window's foot as Nova Sessão's Recomendar
 * (#1166): the screen's one velvet button, a thumb away however long the
 * form, and a line of what this edit changes so far, against the form as
 * it came (`asked` now, `base` then; both null before the JavaScript).
 * While it posts, the line says the list is being redone (#1084). */
/** What the edit adds to and takes from the request as it came. */
function changedLine(asked: readonly string[], base: readonly string[]) {
  const before = new Set(base)
  const now = new Set(asked)
  return SESSION_EDIT.changed(
    asked.filter((item) => !before.has(item)),
    base.filter((item) => !now.has(item)),
  )
}

function SaveBar({
  asked,
  base,
  redoing,
}: {
  asked: readonly string[] | null
  base: readonly string[] | null
  redoing: boolean
}) {
  const line = redoing
    ? SESSIONS.editAttendees.redoing
    : asked && base
      ? changedLine(asked, base)
      : ''
  return (
    <div data-action-bar="" className={ACTION_BAR}>
      <div className="flex flex-wrap items-center gap-md">
        <p role="status" className={ACTION_BAR_LINE}>
          {line}
        </p>
        <button
          type="submit"
          disabled={redoing}
          className={buttonVariants({
            variant: 'primary',
            className: 'ml-auto shrink-0',
          })}
        >
          {SESSION_EDIT.submit}
        </button>
      </div>
    </div>
  )
}

/** "Parecido com um filme?", as in Nova Sessão (#971), a section of
 * "Ajustar" (#1157): with the JavaScript, the Catálogo search and the films
 * taken; before it, the field of ids (the search would post the edit). */
function EditSimilar({
  similar,
  films,
}: {
  similar: readonly string[] | undefined
  /** Null before the JavaScript. */
  films: ReturnType<typeof useChosenFilms> | null
}) {
  const { form } = SESSION_EDIT
  return (
    <AdjustSection id={ADJUST_IDS.similar} title={form.searchFold}>
      {films ? (
        <>
          <SessionFilmLookup
            name="buscar"
            label={form.searchLabel}
            answer={null}
            pick={() => '#'}
            onPick={films.take}
            keep
          />
          <ChosenFilms
            name="parecido"
            label={form.similar}
            empty={form.similarNone}
            films={films.chosen}
            onRemove={films.drop}
            onLabel={films.name}
          />
        </>
      ) : (
        <ActionTextField
          name="parecido"
          label={form.similar}
          hint={form.similarHint}
          defaultValue={similar?.join(', ')}
        />
      )}
    </AdjustSection>
  )
}

type EditFieldsProps = {
  page: Exclude<SessionEditPage, string>
  refusal: SessionEditRefusal | undefined
  programSaved: boolean
  /** The form's data, as it stands; null before the JavaScript. */
  data: FormData | null
  /** The list filters changed: the form's data with them. */
  onData: (data: FormData) => void
  redoing: boolean
}

/** The request's state: the Painel, the films of the Parecido, what the
 * form asks now and what it asked as it came, for the save bar. */
function useAsked(page: EditFieldsProps['page'], data: FormData | null) {
  const asked = page.fields
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  const films = useChosenFilms(asked.similar?.join(','))
  const similarLabels = films.chosen.map((film) => film.label ?? film.id)
  const extras = {
    steps: movedSteps(page.sliders, panel.steps),
    tags: tagsSummary(panel.chips.chips),
    similar: similarLabels,
  }
  const now = data && askedOf(data, page.people, extras)
  // The form as it came: the first reading of it, before the list
  // filters the Cartaz filled in, which this edit puts in (#1221).
  const [base, setBase] = useState<readonly string[] | null>(null)
  if (base === null && data !== null && now !== null)
    setBase(
      page.filled
        ? askedOf(
            withListsOf(data, {
              ...asked,
              // Each one, also when it was none (the wire drops an
              // undefined field).
              filters: page.filled.before.filters,
              onlyTags: page.filled.before.onlyTags,
            }),
            page.people,
            extras,
          )
        : now,
    )
  return { panel, films, similarLabels, now, base }
}

/** The request, Nova Sessão's screen (#1157): the card with the kind, read
 * only, the Climas with "Salvar como Programa", and the time (#1166); the
 * words; "Ajustar", the one sheet with the Painel, the filters, "Parecido
 * com", who made the film and the Restrições; and the save bar. The sheet
 * comes open when a refusal is about a field in it. */
function EditFields({
  page,
  refusal,
  programSaved,
  data,
  onData,
  redoing,
}: EditFieldsProps) {
  const asked = page.fields
  const live = useHydrated()
  const { panel, films, similarLabels, now, base } = useAsked(page, data)
  return (
    <>
      <RequestChoices
        kind={page.kind}
        kindFixed
        moods={page.moods}
        chosen={asked.moods}
        sliders={page.sliders}
        save={<SaveProgram refusal={refusal} saved={programSaved} />}
        time={<Duration maxDuration={asked.maxDuration} />}
      />
      <ActionTextField
        name="pedido"
        label={SESSION_EDIT.words}
        hint={SESSION_EDIT.wordsHint}
        defaultValue={asked.request}
      />
      <Adjust
        sliders={page.sliders}
        tags={{ popular: page.popularTags, search: searchTagsFor }}
        panel={panel}
        lists={page.lists}
        initial={sessionListState(asked)}
        kind={page.kind}
        onChange={onData}
        show={adjustRefused(refusal)}
        fromStart
        similarLabels={similarLabels}
        seenAndRating={
          <SessionSeenAndRating
            asked={asked}
            child={{ people: page.people, attendees: page.attendees }}
          />
        }
        similar={
          <EditSimilar similar={asked.similar} films={live ? films : null} />
        }
        constraints={
          <>
            <Constraints asked={asked} ours={page.ours} sendHousehold />
            <SeriesOrder asked={asked} />
          </>
        }
      />
      <SaveBar asked={now} base={base} redoing={redoing} />
    </>
  )
}
