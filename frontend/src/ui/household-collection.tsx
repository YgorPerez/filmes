import { householdCollectionSubmit } from '#/content/household-mutations'
import {
  householdCollectionPath,
  type CollectionNotice,
  type CollectionRefusal,
} from '#/content/household-collection'
import type { CollectionFilm } from '#/platform/household-collection'
import { COLLECTION } from './household-collection.copy'
import { buttonClass } from './ds/button-class'
import { RemoveFold } from './remove-fold'
import { FoldSection } from './ds/fold-section'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { Alert, PlainNotice } from './ds/status'
import { TargetField } from './film-lookup'
import { BusyLabel } from './ds/busy-label'

// A Casa's Coleção (#656), on its page after the Serviços: the films it
// has on disc or as a file, which Só o que temos lets through even with no
// streaming offer. Each film says how the Casa has it and has its "Tirar";
// under them the Catálogo search and disco or arquivo put one more in
// (a film it has already only changes the format). Each form is a plain
// post to `/casas/<slug>/colecao`, so it works before the JavaScript.
// Folded by default (#938), with how many films it has; it opens when its
// form came back.

/** One film: its title, how the Casa has it, and "Tirar". */
function FilmRow({
  household,
  film,
}: {
  household: string
  film: CollectionFilm
}) {
  const title = COLLECTION.titled(film.title, film.year)
  return (
    <li className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t">
      <span className="flex min-w-0 flex-1 basis-[200px] flex-wrap items-baseline gap-x-sm">
        <span className="font-display text-row-title">{title}</span>
        <span className="text-meta text-ink-2">
          {COLLECTION.formats[film.format]}
        </span>
      </span>
      <RemoveFold label={COLLECTION.remove} what={title}>
        <ValidatedForm
          submit={householdCollectionSubmit}
          values={{ acao: 'tirar', filme: film.film }}
          action={householdCollectionPath(household)}
          label={COLLECTION.removeLabel(film.title)}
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
                  label={COLLECTION.removeLabel(film.title)}
                  pending={COLLECTION.removing}
                />
              </button>
            </>
          )}
        </ValidatedForm>
      </RemoveFold>
    </li>
  )
}

/** The Catálogo search and the format: one more film. */
function AddForm({ household }: { household: string }) {
  return (
    <ValidatedForm
      submit={householdCollectionSubmit}
      values={{ acao: 'por' }}
      action={householdCollectionPath(household)}
      label={COLLECTION.addLabel}
      className="flex flex-col gap-lg border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <TargetField name="filme" label={COLLECTION.film} scope="films" />
          {/* The format and the button on one row (#1461): they wrap
              only where the row is too narrow for both. */}
          <div className="flex flex-wrap items-end justify-between gap-md">
            <fieldset className="flex flex-col gap-sm">
              <legend className="mb-sm font-display text-field-label">
                {COLLECTION.format}
              </legend>
              <div className="flex flex-wrap gap-sm">
                {(['disco', 'arquivo'] as const).map((value) => (
                  <Option
                    key={value}
                    type="radio"
                    name="formato"
                    value={value}
                    defaultChecked={value === 'disco'}
                  >
                    {COLLECTION.formatChoices[value]}
                  </Option>
                ))}
              </div>
            </fieldset>
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'secondary' })}
            >
              <BusyLabel
                busy={busy}
                label={COLLECTION.add}
                pending={COLLECTION.adding}
              />
            </button>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** The Coleção of the Casa `household`. `films` is null when it could not
 * be read: the page says so, without the forms. */
export function HouseholdCollectionSection({
  household,
  films,
  notice,
  refusal,
}: {
  household: string
  films: readonly CollectionFilm[] | null
  /** What the last post of the section did. */
  notice?: CollectionNotice
  refusal?: CollectionRefusal
}) {
  return (
    <FoldSection
      id="colecao"
      title={COLLECTION.title}
      summary={films === null ? undefined : COLLECTION.count(films.length)}
    >
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {COLLECTION.lead}
      </p>
      {notice && <PlainNotice>{COLLECTION.notices[notice]}</PlainNotice>}
      {refusal && <Alert>{COLLECTION.refusals[refusal]}</Alert>}
      {films === null ? (
        <Alert>{COLLECTION.unavailable}</Alert>
      ) : (
        <>
          {films.length === 0 ? (
            <p className="text-meta text-ink-2">{COLLECTION.empty}</p>
          ) : (
            <ul aria-label={COLLECTION.title} className="flex flex-col">
              {films.map((film) => (
                <FilmRow key={film.film} household={household} film={film} />
              ))}
            </ul>
          )}
          {/* A changed Coleção draws a new form: the film just put in
              leaves the search, so it is not added twice (#1041). */}
          <AddForm
            key={films.map((f) => `${f.film}:${f.format}`).join(',')}
            household={household}
          />
        </>
      )}
    </FoldSection>
  )
}
