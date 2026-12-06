import { useId } from 'react'
import { householdPath } from '#/content/household-form'
import {
  householdListPath,
  type HouseholdListNotice,
} from '#/content/household-list-form'
import type { SearchAnswer } from '#/platform/catalog-search'
import type { HouseholdListSection } from '#/platform/household-list'
import { shortDate } from './dates'
import { WANTED_COPY } from './household-list.copy'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'

// The Lista da Casa on the Casa's page (#502): the films the Casa wants to
// see, the latest first, each with who put it there and Tirar; under them a
// Catálogo search (a plain GET, `?buscar=`) whose films go on the list.

const t = WANTED_COPY

/** A form that puts `film` on the list or takes it off. */
function ListForm({
  household,
  film,
  add,
  title,
}: {
  household: string
  film: string
  add: boolean
  title: string
}) {
  return (
    <PostForm
      action={householdListPath(household)}
      label={add ? t.addLabel(title) : t.removeLabel(title)}
    >
      {(busy) => (
        <>
          <input type="hidden" name="acao" value={add ? 'por' : 'tirar'} />
          <input type="hidden" name="filme" value={film} />
          <button
            type="submit"
            disabled={busy}
            aria-label={
              busy ? undefined : add ? t.addLabel(title) : t.removeLabel(title)
            }
            className={buttonVariants({ variant: add ? 'commit' : 'option' })}
          >
            {busy ? (add ? t.adding : t.removing) : add ? t.add : t.remove}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** The search's films, each with Pôr na lista, or "Na lista". */
function Results({
  household,
  answer,
  listed,
}: {
  household: string
  answer: SearchAnswer
  listed: ReadonlySet<string>
}) {
  if ('refused' in answer)
    return <Alert>{answer.refused === 'curta' ? t.short : t.unavailable}</Alert>
  const { films } = answer.found
  if (films.length === 0) return <p className="text-ink-2">{t.none}</p>
  return (
    <ul className="flex flex-col">
      {films.map((film) => (
        <li
          key={film.id}
          className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t"
        >
          <span className="min-w-0 flex-1">
            {film.title}
            <span className="text-ink-2">{t.year(film.year)}</span>
          </span>
          {listed.has(film.id) ? (
            <span className="text-meta text-ink-2">{t.listed}</span>
          ) : (
            <ListForm
              household={household}
              film={film.id}
              add
              title={film.title}
            />
          )}
        </li>
      ))}
    </ul>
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
          <ListForm
            household={household}
            film={film.film}
            add={false}
            title={film.title}
          />
        </li>
      ))}
    </ul>
  )
}

/** The Catálogo search that finds films to put on the list. */
function ListSearch({
  household,
  query,
}: {
  household: string
  query: string
}) {
  const field = useId()
  return (
    <form
      method="get"
      action={`${householdPath(household)}#lista`}
      role="search"
      aria-label={t.search}
      className="flex flex-wrap items-end gap-sm border-t border-dashed border-rule pt-lg"
    >
      <label
        htmlFor={field}
        className="flex min-w-0 flex-1 basis-[220px] flex-col gap-xs"
      >
        <span className="font-display text-field-label">{t.search}</span>
        <input
          id={field}
          type="search"
          name="buscar"
          defaultValue={query}
          required
          autoComplete="off"
          className={`${FIELD} w-full`}
        />
      </label>
      <button type="submit" className={buttonVariants({ variant: 'commit' })}>
        {t.searchSubmit}
      </button>
    </form>
  )
}

/** The section. `section` is null when the engine could not read the
 * list. */
export function HouseholdListPanel({
  household,
  section,
  query,
  notice,
}: {
  household: string
  section: HouseholdListSection | null
  query: string
  notice?: HouseholdListNotice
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
        (notice === 'falha' ? (
          <Alert>{t.notices.falha}</Alert>
        ) : (
          <Notice>{t.notices[notice]}</Notice>
        ))}
      {section === null ? (
        <Alert>{t.failedList}</Alert>
      ) : (
        <>
          <ListedFilms household={household} films={section.films} />
          <ListSearch household={household} query={query} />
          {section.search && (
            <Results
              household={household}
              answer={section.search}
              listed={new Set(section.films.map((f) => f.film))}
            />
          )}
        </>
      )}
    </section>
  )
}
