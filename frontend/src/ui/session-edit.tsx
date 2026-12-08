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
import { Constraints, SeriesOrder, useChosenFilms } from './new-session'
import { ChosenFilms, SessionFilmLookup } from './film-lookup'
import { RequestChoices } from './request-choices'
import { PresentChild } from './present-child'
import { youngestPresent } from './youngest-present'
import { KeptFilters, SessionFilters } from './session-filters'
import { sessionListState } from './session-list-state'
import { startingTags } from './tag-chips'
import { SaveProgram } from './programs'
import { AttendeeOptions, RedoingStatus, useRedoing } from './session-attendees'
import { Alert, Disclosure, Section, Submit, TextField } from './person-parts'
import { SESSION_EDIT } from './session-edit.copy'

const inputValue = (value: number | undefined) =>
  value === undefined ? undefined : String(value)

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

/** The page with the child's age out of Mais opções when it is the one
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
      <Submit variant="primary" disabled={redoing}>
        {SESSION_EDIT.submit}
      </Submit>
      <RedoingStatus redoing={redoing} />
    </form>
  )
}

/** The maximum and the minimum (#540) duration, as the Session asked. */
function Durations({
  asked,
}: {
  asked: Exclude<SessionEditPage, string>['fields']
}) {
  const { form } = SESSION_EDIT
  return (
    <Section id="duracao" title={form.time}>
      <TextField
        name="duracao"
        type="number"
        min={1}
        label={form.duration}
        hint={form.durationHint}
        defaultValue={inputValue(asked.maxDuration)}
      />
      <TextField
        name="duracao-min"
        type="number"
        min={1}
        label={form.minDuration}
        hint={form.durationHint}
        defaultValue={inputValue(asked.minDuration)}
      />
    </Section>
  )
}

/** "Parecido com um filme?", as in Nova Sessão (#971): with the
 * JavaScript, the Catálogo search and the films taken; before it, the
 * field of ids (the search would post the edit). */
function EditSimilar({
  similar,
  refused,
  live,
}: {
  similar: readonly string[] | undefined
  refused: boolean
  live: boolean
}) {
  const { form } = SESSION_EDIT
  const films = useChosenFilms(similar?.join(','))
  return (
    <Disclosure
      summary={form.searchFold}
      open={refused || films.chosen.length > 0}
    >
      <div className="flex flex-col gap-xl">
        {live ? (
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
      </div>
    </Disclosure>
  )
}

type EditFieldsProps = {
  page: Exclude<SessionEditPage, string>
  refusal: SessionEditRefusal | undefined
  programSaved: boolean
}

/** The request, the same choices as Nova Sessão (#933: the kind, read
 * only, the Climas, "Ajustar o Painel", the Painel with the tags), the
 * filter sheet (#989), the duration, then the folds in Nova Sessão's order
 * (#971): "Parecido com um filme?", "Mais opções" (the Restrições and the
 * Série na ordem) and "Salvar como Programa". A fold comes open when the
 * Session asked it, or a refusal is about it. */
function EditFields({ page, refusal, programSaved }: EditFieldsProps) {
  const { form } = SESSION_EDIT
  const asked = page.fields
  const live = useHydrated()
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  return (
    <>
      <TextField
        name="pedido"
        label={SESSION_EDIT.words}
        hint={SESSION_EDIT.wordsHint}
        defaultValue={asked.request}
      />
      <RequestChoices
        kind={page.kind}
        kindFixed
        moods={page.moods}
        chosen={asked.moods}
        sliders={page.sliders}
        tags={{ popular: page.popularTags, search: searchTagsFor }}
        panel={panel}
        live={live}
      />
      {page.lists ? (
        <SessionFilters
          lists={page.lists}
          initial={sessionListState(asked)}
          kind={page.kind}
        />
      ) : (
        <KeptFilters state={sessionListState(asked)} />
      )}
      <Durations asked={asked} />
      <div className="flex flex-col gap-sm">
        <EditSimilar
          similar={asked.similar}
          refused={refusal === 'parecido'}
          live={live}
        />
        <Disclosure
          summary={form.details}
          open={
            (refusal !== undefined &&
              refusal !== 'parecido' &&
              refusal !== 'com') ||
            asked.onlyOurs !== undefined
          }
        >
          <div className="flex flex-col gap-3xl">
            <Constraints asked={asked} ours={page.ours} sendHousehold />
            <SeriesOrder asked={asked} />
          </div>
        </Disclosure>
        <SaveProgram refusal={refusal} saved={programSaved} />
      </div>
    </>
  )
}
