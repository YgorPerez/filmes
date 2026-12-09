import {
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
} from '#/content/session-edit'
import type { SessionEditPage } from '#/platform/session-edit'
import { searchTagsFor } from '#/content/tag-search'
import { usePanel } from './dj-panel'
import { SessionFrame } from './session-frame'
import { useHydrated } from './kit/fetch-form'
import {
  Constraints,
  Duration,
  SeriesOrder,
  useChosenFilms,
} from './new-session'
import { Adjust, ADJUST_IDS, AdjustSection } from './adjust'
import { adjustRefused } from './request-limits'
import { ChosenFilms, SessionFilmLookup } from './film-lookup'
import { RequestChoices } from './request-choices'
import { PresentChild } from './present-child'
import { youngestPresent } from './youngest-present'
import { sessionListState } from './session-list-state'
import { startingTags } from './tag-chips'
import { SaveProgram } from './programs'
import { AttendeeOptions, RedoingStatus, useRedoing } from './session-attendees'
import { Alert, TextField } from './person-parts'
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
  return (
    <form
      method="post"
      action={`${path}/enviar`}
      aria-label={SESSION_EDIT.label}
      className="flex flex-col gap-3xl"
      onSubmit={onSubmit}
    >
      {/* Enter in any field saves the edit: the first submit button is the
          one Enter presses, and "Salvar como Programa" sits above Salvar,
          as in Nova Sessão (#971). */}
      <button type="submit" hidden>
        {SESSION_EDIT.submit}
      </button>
      <p className="text-fg-2">{SESSION_EDIT.lead}</p>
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
      />
      {/* The screen's one velvet button, as every primary (#1090). */}
      <button
        type="submit"
        disabled={redoing}
        className={buttonVariants({ variant: 'big' })}
      >
        {SESSION_EDIT.submit}
      </button>
      <RedoingStatus redoing={redoing} />
    </form>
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
        <TextField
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
}

/** The request, Nova Sessão's screen (#1157): the card with the kind, read
 * only, the Climas and "Salvar como Programa"; the time; "Ajustar", the
 * one sheet with the Painel, the filters, "Parecido com", who made the
 * film and the Restrições; and the words last. The sheet comes open when
 * a refusal is about a field in it. */
function EditFields({ page, refusal, programSaved }: EditFieldsProps) {
  const asked = page.fields
  const live = useHydrated()
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  const films = useChosenFilms(asked.similar?.join(','))
  return (
    <>
      <RequestChoices
        kind={page.kind}
        kindFixed
        moods={page.moods}
        chosen={asked.moods}
        sliders={page.sliders}
        save={<SaveProgram refusal={refusal} saved={programSaved} />}
      />
      <Duration maxDuration={asked.maxDuration} />
      <TextField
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
        show={adjustRefused(refusal)}
        similarLabels={films.chosen.map((film) => film.label ?? film.id)}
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
    </>
  )
}
