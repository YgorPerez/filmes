import { householdListSubmit } from '#/content/household-mutations'
import { useId, useState } from 'react'
import {
  householdListPath,
  type HouseholdListNotice,
} from '#/content/household-list-form'
import type { HouseholdListSection } from '#/platform/household-list'
import { shortDate } from './dates'
import { TargetField, type Describe } from './film-lookup'
import { WANTED_COPY } from './household-list.copy'
import { buttonClass } from './ds/button-class'
import { RemoveFold } from './remove-fold'
import { ValidatedForm } from './post-form'
import { Alert, PlainNotice } from './ds/status'
import { BusyLabel } from './ds/busy-label'

// The Lista da Casa on the Casa's page (#502): the films the Casa wants to
// see, the latest first, each with who put it there and Tirar; under them
// the Catálogo search the Coleção has (#938: one search on the page, not a
// GET search of its own), whose film goes on the list.

const t = WANTED_COPY

/** A film's Tirar. */
function RemoveForm({
  household,
  film,
  title,
}: {
  household: string
  film: string
  title: string
}) {
  return (
    <RemoveFold label={t.remove} what={title}>
      <ValidatedForm
        submit={householdListSubmit}
        values={{ acao: 'tirar', filme: film }}
        action={householdListPath(household)}
        label={t.removeLabel(title)}
      >
        {(busy) => (
          <>
            <button
              type="submit"
              disabled={busy}
              // The confirmation is the danger step (#1428).
              className={buttonClass({ variant: 'danger' })}
            >
              <BusyLabel
                busy={busy}
                label={t.removeLabel(title)}
                pending={t.removing}
              />
            </button>
          </>
        )}
      </ValidatedForm>
    </RemoveFold>
  )
}

/** The films on the list, each with who put it and Tirar. */
function ListedFilms({
  household,
  films,
}: {
  household: string
  films: HouseholdListSection['films']
}) {
  if (films.length === 0)
    return <p className="text-meta text-ink-2">{t.empty}</p>
  return (
    <ul className="flex flex-col">
      {films.map((film) => (
        <li
          key={film.film}
          className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-display text-row-title">
              {film.title}
              <span className="font-body text-ink-2">{t.year(film.year)}</span>
            </span>
            <span className="text-meta text-ink-2">
              {t.added(film.addedByName, shortDate(film.addedOn))}
            </span>
          </span>
          <RemoveForm
            household={household}
            film={film.film}
            title={film.title}
          />
        </li>
      ))}
    </ul>
  )
}

/** The Catálogo search, the same as the Coleção's: one more film. "Pôr na
 * lista" is quiet until a film is picked, then the form's velvet (#1282). */
function AddForm({
  household,
  describe,
}: {
  household: string
  describe?: Describe
}) {
  const [picked, setPicked] = useState(false)
  return (
    <ValidatedForm
      submit={householdListSubmit}
      values={{ acao: 'por' }}
      action={householdListPath(household)}
      label={t.addForm}
      className="flex flex-col gap-lg border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <TargetField
            name="filme"
            label={t.film}
            scope="films"
            describe={describe}
            onPick={(target) => setPicked(target !== null)}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({
              variant: picked ? 'primary' : 'secondary',
              className: 'self-start',
            })}
          >
            <BusyLabel busy={busy} label={t.add} pending={t.adding} />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** The section. `section` is null when the engine could not read the
 * list. */
export function HouseholdListPanel({
  household,
  section,
  notice,
  describe,
}: {
  household: string
  section: HouseholdListSection | null
  notice?: HouseholdListNotice
  /** What the search says beside a film members saw (#1104). */
  describe?: Describe
}) {
  const heading = useId()
  return (
    <section
      id="lista"
      aria-labelledby={heading}
      className="flex scroll-mt-10 flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id={heading} className="font-display text-title">
        {t.title}
      </h2>
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">{t.lead}</p>
      {notice &&
        (notice === 'falha' || notice === 'filme' ? (
          <Alert>{t.notices[notice]}</Alert>
        ) : (
          <PlainNotice>{t.notices[notice]}</PlainNotice>
        ))}
      {section === null ? (
        <Alert>{t.failedList}</Alert>
      ) : (
        <>
          <ListedFilms household={household} films={section.films} />
          <AddForm household={household} describe={describe} />
        </>
      )}
    </section>
  )
}
