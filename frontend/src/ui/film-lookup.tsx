import type { EntityMatch, FilmMatch, FilmRef, ShowMatch } from '@filmes/engine'
import { titlePath } from '#/content/paths'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { searchFieldOf } from '#/content/person-action'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { PERSON } from './person.copy'
import { FIELD } from './kit/field'
import { useGetForm, useHydrated } from './kit/fetch-form'
import { Button } from './shadcn/button'
import {
  searchCatalog,
  searchFilms,
  type CatalogScope,
  type SearchAnswer,
} from './kit/film-search'
import { FieldLabel } from './kit/field-label'
import { useLiveSearch } from './kit/live-search'
import { Icon } from './kit/icon'
import { Alert } from './kit/status'
import { buttonVariants } from './kit/button-variants'
import { FilmTitle } from './kit/film-title'
import { foundTitle } from './search-items'
import {
  Item,
  Meta,
  Section,
  Submit,
  TextField,
  useFieldProblem,
} from './person-parts'

// The film lookups of the Dono screens (#128, #273, #274): the Catálogo
// search card, a form's target and "Parecido com". Apart from
// `person-parts`, so a page with only a section and a field does not load
// the search (#898).

/** A link that looks like a button: `primary` for the screen's main
 * action, `option` for the others. */
function LinkButton({
  href,
  variant = 'option',
  label,
  children,
}: {
  href: string
  variant?: 'primary' | 'option'
  label?: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      aria-label={label}
      className={buttonVariants({ variant, className: 'self-start' })}
    >
      {children}
    </a>
  )
}

// --- the Catálogo search ----------------------------------------------------
//
// The Catálogo search of the screens that take IDs (#128): a plain GET form
// to the page itself (`?buscar=`), so it works before the JavaScript, and
// the results with their IDs. A film can carry a "Usar" link that puts its
// ID in the page's form (`pick`).

const filmText = (film: FilmRef) =>
  film.year === null ? film.title : `${film.title} (${film.year})`

/** A found film as its results say it: the Brazilian title first (#479). */
const foundText = (film: FilmMatch) =>
  filmText({ ...film, title: foundTitle(film).title })

/** The ID, selected whole with one tap, to copy into a field. */
function Id({ id }: { id: string }) {
  return (
    <code className="rounded-field bg-surface-2 px-1.5 py-0.5 text-meta select-all">
      {id}
    </code>
  )
}

/** How a film's "Usar" takes it: a link to the page with it (`pick`,
 * before the JavaScript), or in place (`onPick`). */
export type Pick = {
  pick?: (id: string) => string
  onPick?: (film: { id: string; label: string }) => void
  /** The button's words, when it is not "Usar" (the rating screen's "Dar
   * nota"). */
  pickAs?: PickWords
}

export type PickWords = {
  text: string
  label: (title: string) => string
  /** The rating screen's results (#274): no ID, the directors as the card
   * says them, and her Nota of a film she rated, whose pick then changes
   * it (`change`). */
  card?: {
    directedBy: (names: readonly string[]) => string
    rated: (id: string) => number | undefined
    ratedText: (rating: number) => string
    change: { text: string; label: (title: string) => string }
  }
}

/** "Usar": the link, or the button that takes the film in place. */
export function PickFilm({
  id,
  label,
  pick,
  onPick,
  pickAs = { text: CATALOG_SEARCH.pick, label: CATALOG_SEARCH.pickLabel },
}: Pick & { id: string; label: string }) {
  if (onPick)
    return (
      <Button
        type="button"
        variant="option"
        className="self-start"
        aria-label={pickAs.label(label)}
        onClick={() => onPick({ id, label })}
      >
        {pickAs.text}
      </Button>
    )
  if (!pick) return null
  return (
    <LinkButton href={pick(id)} label={pickAs.label(label)}>
      {pickAs.text}
    </LinkButton>
  )
}

function FilmItem({ film, pick, onPick, pickAs }: Pick & { film: FilmMatch }) {
  if (pickAs?.card)
    return (
      <CardFilmItem
        film={film}
        pick={pick}
        onPick={onPick}
        pickAs={pickAs}
        card={pickAs.card}
      />
    )
  const { votes } = CATALOG_SEARCH
  const title = foundText(film)
  return (
    <Item
      actions={
        <PickFilm
          id={film.id}
          label={title}
          pick={pick}
          onPick={onPick}
          pickAs={pickAs}
        />
      }
    >
      <span className="flex flex-wrap items-center gap-sm">
        <FilmTitle
          {...foundTitle(film)}
          year={film.year}
          titleClassName="font-semibold"
        />{' '}
        <Id id={film.id} />
      </span>
      <Meta parts={[film.directors.join(', '), votes(film.votes)]} />
    </Item>
  )
}

/** A film of the rating screen's search (#274): its title, the directors
 * and the votes, and her Nota when she gave one; then "Dar nota", or
 * "Mudar". */
function CardFilmItem({
  film,
  pick,
  onPick,
  pickAs,
  card,
}: Pick & { film: FilmMatch; card: NonNullable<PickWords['card']> }) {
  const { votes } = CATALOG_SEARCH
  const title = foundText(film)
  const rating = card.rated(film.id)
  return (
    <Item
      actions={
        <PickFilm
          id={film.id}
          label={title}
          pick={pick}
          onPick={onPick}
          pickAs={rating === undefined ? pickAs : card.change}
        />
      }
    >
      <FilmTitle
        {...foundTitle(film)}
        year={film.year}
        titleClassName="font-semibold"
      />
      <Meta
        parts={[
          film.directors.length > 0 ? card.directedBy(film.directors) : null,
          votes(film.votes),
          rating === undefined ? null : card.ratedText(rating),
        ]}
      />
    </Item>
  )
}

/** A Série de TV found: a link to its page (#529), no "Usar". */
function ShowItem({ show }: { show: ShowMatch }) {
  const { votes, seasons } = CATALOG_SEARCH
  const years =
    show.year === null ? '' : ` (${show.year}–${show.endYear ?? ''})`
  return (
    <Item>
      <span className="flex flex-wrap items-center gap-sm">
        <a
          href={titlePath(show.id, 'show')}
          className="font-semibold underline"
        >
          {`${show.title}${years}`}
        </a>{' '}
        <Id id={show.id} />
      </span>
      <Meta parts={[seasons(show.seasons), votes(show.votes)]} />
    </Item>
  )
}

function EntityItem({ entity }: { entity: EntityMatch }) {
  const { links, films } = CATALOG_SEARCH
  return (
    <Item>
      <span className="flex flex-wrap items-center gap-sm">
        <span className="font-semibold">{entity.label}</span>{' '}
        <Id id={entity.id} />
      </span>
      <Meta
        parts={[
          entity.links.map((link) => links[link]).join(', '),
          films(entity.filmCount),
          entity.knownFor.map(filmText).join(', '),
        ]}
      />
    </Item>
  )
}

/** "Terror · gênero": an entity as the chip of a picked target says it. */
const entityText = (entity: EntityMatch) =>
  PERSON.targetChip(
    entity.label,
    entity.links.map((link) => CATALOG_SEARCH.links[link]).join(', '),
  )

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  if (children.length === 0) return null
  return (
    <div className="flex flex-col gap-xs">
      <h3 className="font-display text-label text-ink-2 uppercase">{title}</h3>
      <ul className="flex flex-col">{children}</ul>
    </div>
  )
}

function CatalogResults({
  answer,
  pick,
  onPick,
  pickAs,
}: Pick & {
  answer: SearchAnswer
}) {
  const { groups, results, none, refusals } = CATALOG_SEARCH
  if ('refused' in answer) return <Alert>{refusals[answer.refused]}</Alert>
  const { films, people, genres, series, shows } = answer.found
  const entities = (list: readonly EntityMatch[]) =>
    list.map((e) => <EntityItem key={e.id} entity={e} />)
  const empty =
    films.length +
      people.length +
      genres.length +
      series.length +
      shows.length ===
    0
  return (
    <div className="flex flex-col gap-xl" aria-label={results(answer.query)}>
      <p className="text-meta text-ink-2" role="status">
        {empty ? none : results(answer.query)}
      </p>
      <Group title={groups.films}>
        {films.map((f) => (
          <FilmItem
            key={f.id}
            film={f}
            pick={pick}
            onPick={onPick}
            pickAs={pickAs}
          />
        ))}
      </Group>
      <Group title={groups.shows}>
        {shows.map((show) => (
          <ShowItem key={show.id} show={show} />
        ))}
      </Group>
      <Group title={groups.people}>{entities(people)}</Group>
      <Group title={groups.genres}>{entities(genres)}</Group>
      <Group title={groups.series}>{entities(series)}</Group>
    </div>
  )
}

// --- the target of a Pessoa's form ------------------------------------------
//
// What a Veto, a Declarado, a Relato or a Já visto is about (#273): with the
// JavaScript, a search by name whose result, picked, fills the hidden field
// the form posts and shows as a chip ("Terror · gênero"); a Veto also offers
// the tag groups as pills. Before the JavaScript, the field takes the ID
// (tt… or Q…), as the server reads it.

/** A tag group a Veto can name. */
type TagGroup = { key: string; label: string }

/** The tag groups as pills: radios, so the form posts the marked one
 * without the JavaScript. With it, a second tap on the marked one lets it
 * go; before it, "nenhum" does. */
function GroupPills({
  groups,
  initial = '',
  marked,
  onMark,
}: {
  groups: readonly TagGroup[]
  /** The group marked from the start: an edited Veto's (#330). */
  initial?: string
  /** With the JavaScript, the marked group, '' for none, and what a tap
   * on a pill marks: the target search lets its pick go then. */
  marked: string
  onMark: (key: string) => void
}) {
  const live = useHydrated()
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="mb-xs font-display text-field-label">
        {PERSON.groupsLabel}
      </legend>
      <div className="flex flex-wrap gap-xs">
        {live ? (
          <LivePills groups={groups} marked={marked} onMark={onMark} />
        ) : (
          <PlainPills groups={groups} initial={initial} />
        )}
      </div>
    </fieldset>
  )
}

const PILL =
  'flex min-h-touch cursor-pointer items-center rounded-pill border-(length:--border-width-stroke) border-rule bg-surface px-lg font-display text-control text-ink select-none peer-checked:border-2 peer-checked:border-ink peer-checked:bg-surface-2 peer-checked:font-bold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus'

/** The pills before the JavaScript: "nenhum" first and marked, so the
 * form posts no group unless one is marked. */
function PlainPills({
  groups,
  initial,
}: {
  groups: readonly TagGroup[]
  initial: string
}) {
  return [{ key: '', label: PERSON.noGroup }, ...groups].map(
    ({ key, label }) => (
      <label key={key || 'nenhum'} className="flex">
        <input
          type="radio"
          name="grupo"
          value={key}
          defaultChecked={key === initial}
          className="peer sr-only"
        />
        <span className={PILL}>{label}</span>
      </label>
    ),
  )
}

/** The pills with the JavaScript: a second tap on the marked one lets it
 * go. */
function LivePills({
  groups,
  marked,
  onMark: setMarked,
}: {
  groups: readonly TagGroup[]
  marked: string
  onMark: (key: string) => void
}) {
  return groups.map(({ key, label }) => (
    <label key={key} className="flex">
      <input
        type="radio"
        name="grupo"
        value={key}
        checked={marked === key}
        onChange={() => setMarked(key)}
        onClick={() => {
          if (marked === key) setMarked('')
        }}
        className="peer sr-only"
      />
      <span className={PILL}>{label}</span>
    </label>
  ))
}

/** The target of a form: `name` is the field it posts (`alvo`, or
 * `filme` for a Já visto, films only). */
export function TargetField({
  name,
  label,
  hint,
  scope,
  groups = [],
  initial = null,
  initialGroup,
}: {
  name: 'alvo' | 'filme'
  label: string
  hint?: string
  scope: CatalogScope
  /** The tag groups a Veto can name instead. */
  groups?: readonly TagGroup[]
  /** The target picked from the start: an edited item's (#330). */
  initial?: Target | null
  /** The tag group marked from the start: an edited Veto's. */
  initialGroup?: string
}) {
  const live = useHydrated()
  const film = name === 'filme'
  // One or the other (#330): picking a result lets the group go, and
  // marking a group lets the result go, so the form never shows both.
  const [picked, setPicked] = useState<Target | null>(initial)
  const [group, setGroup] = useState(initialGroup ?? '')
  // The result a group took the place of: letting the group go brings it
  // back, so a tap on a pill never loses the target for good.
  const before = useRef<Target | null>(null)
  return (
    <div className={`flex flex-col ${live ? 'gap-lg' : 'gap-xl'}`}>
      {live ? (
        <TargetSearch
          name={name}
          label={label}
          hint={hint}
          scope={scope}
          picked={picked}
          onPick={(target) => {
            setPicked(target)
            if (target !== null) setGroup('')
          }}
        />
      ) : (
        <TextField
          name={name}
          label={label}
          hint={film ? PERSON.filmHint : PERSON.idHint}
          pattern={film ? 'tt[0-9]+' : '(tt|Q)[0-9]+'}
          required={film}
          defaultValue={initial?.id}
        />
      )}
      {groups.length > 0 && (
        <GroupPills
          groups={groups}
          initial={initialGroup}
          marked={group}
          onMark={(key) => {
            setGroup(key)
            if (key !== '') {
              if (picked !== null) before.current = picked
              setPicked(null)
            } else if (before.current !== null) {
              setPicked(before.current)
              before.current = null
            }
          }}
        />
      )}
    </div>
  )
}

export type Target = { id: string; label: string }

/** The target with the JavaScript: a search by name; the picked result
 * fills the hidden field and shows as a chip. */
function TargetSearch({
  name,
  label,
  hint,
  scope,
  picked,
  onPick: setPicked,
}: {
  name: 'alvo' | 'filme'
  label: string
  hint?: string
  scope: CatalogScope
  picked: Target | null
  onPick: (target: Target | null) => void
}) {
  const { error, aria } = useFieldProblem(name)
  const search = useLiveSearch(picked === null, '', null, searchIn(scope))
  return (
    <>
      <input type="hidden" name={name} value={picked?.id ?? ''} />
      {picked ? (
        <TargetChip
          label={label}
          picked={picked}
          onClear={() => setPicked(null)}
        />
      ) : (
        <FieldLabel label={label} hint={hint} error={error}>
          <input
            {...aria}
            // What was typed posts apart from the target: with no result
            // picked, the form says to pick one (#447).
            name={searchFieldOf(name)}
            data-field={name}
            type="search"
            value={search.query}
            placeholder={PERSON.targetSearch}
            onChange={(event) => search.setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault()
            }}
            autoComplete="off"
            enterKeyHint="search"
            aria-busy={search.searching}
            className={`${FIELD} w-full`}
          />
        </FieldLabel>
      )}
      {!picked && search.answer && (
        <TargetResults
          answer={search.answer}
          scope={scope}
          onPick={setPicked}
        />
      )}
    </>
  )
}

/** How many results the target's search offers: the list stays above the
 * groups and the Gravar on a phone. */
const TARGET_RESULTS = 5

/** A result as an option: `name` is what its button says to a screen
 * reader ("Usar Terror · gênero"); `rank` puts the exact ones first. */
type TargetOption = Target & {
  name: string
  title: string
  /** A film's original title, when it differs from `title`. */
  original?: string | null
  meta: string
  rank: number
}

/** The search's answer as the options of the target's field (#273): each
 * result is one row, the whole row the button that picks it (44px or
 * more), with what it is in meta and no ID. A name that is the whole
 * query comes first, an entity's before a film's: "Terror" the genre
 * would be lost under five films called Terror otherwise (#447). Then the
 * films, then the people, genres and series. A Já visto offers only
 * films. */
function TargetResults({
  answer,
  scope,
  onPick,
}: {
  answer: SearchAnswer
  scope: CatalogScope
  onPick: (target: Target) => void
}) {
  const { results, none, refusals, links, votes } = CATALOG_SEARCH
  if ('refused' in answer) return <Alert>{refusals[answer.refused]}</Alert>
  const { films, people, genres, series } = answer.found
  const options: TargetOption[] = [
    ...films.map((film) => ({
      id: film.id,
      label: PERSON.targetChip(foundText(film), PERSON.filmKind),
      name: foundText(film),
      title: foundText(film),
      original: foundTitle(film).original,
      meta: [PERSON.filmKind, film.directors.join(', '), votes(film.votes)]
        .filter((part) => part !== '')
        .join(' · '),
      rank: film.exact ? 1 : 2,
    })),
    ...(scope === 'films' ? [] : [...people, ...genres, ...series]).map(
      (entity) => ({
        id: entity.id,
        label: entityText(entity),
        name: entityText(entity),
        title: entity.label,
        meta: entity.links.map((link) => links[link]).join(', '),
        rank: entity.exact ? 0 : 2,
      }),
    ),
  ]
    .toSorted((a, b) => a.rank - b.rank)
    .slice(0, TARGET_RESULTS)
  return (
    <div className="flex flex-col gap-xs">
      <p className="text-meta text-ink-2" role="status">
        {options.length === 0 ? none : results(answer.query)}
      </p>
      {options.length > 0 && (
        <ul
          aria-label={results(answer.query)}
          className="flex flex-col overflow-hidden rounded-field border border-rule bg-surface"
        >
          {options.map((option) => (
            <li key={option.id} className="border-rule not-first:border-t">
              <button
                type="button"
                aria-label={CATALOG_SEARCH.pickLabel(option.name)}
                onClick={() => onPick({ id: option.id, label: option.label })}
                className="flex min-h-touch w-full cursor-pointer flex-col items-start justify-center gap-0.5 px-lg py-sm text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <FilmTitle
                  title={option.title}
                  original={option.original}
                  titleClassName="font-semibold"
                />
                <span className="text-meta text-ink-2">{option.meta}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The picked target as a chip, with its × to let it go. */
function TargetChip({
  label,
  picked,
  onClear,
}: {
  label: string
  picked: Target
  onClear: () => void
}) {
  return (
    <div className="flex flex-col gap-xs">
      <span className="font-display text-field-label">{label}</span>
      <span className="flex items-center gap-xs self-start rounded-pill border border-rule bg-surface-2 py-1 pr-1 pl-3">
        <span>{picked.label}</span>
        <button
          type="button"
          aria-label={PERSON.clearTarget(picked.label)}
          onClick={onClear}
          className="flex size-touch cursor-pointer items-center justify-center rounded-pill text-ink-2"
        >
          {/* The drawn +, turned into a ×, as the chosen films'. */}
          <Icon name="plus" className="size-[16px] rotate-45" />
        </button>
      </span>
    </div>
  )
}

/** The page's other query values, as hidden fields. */
function Kept({
  values,
}: {
  values: Readonly<Record<string, string | undefined>>
}) {
  return Object.entries(values).map(
    ([name, value]) =>
      value !== undefined && (
        <input key={name} type="hidden" name={name} value={value} />
      ),
  )
}

type CatalogSearchProps = Pick & {
  action: string
  scope: CatalogScope
  answer: SearchAnswer | null
  keep?: Readonly<Record<string, string | undefined>>
  /** What the search is for here, over the default. */
  lead?: string
}

/** The search card: the form, then the answer of the page's `?buscar=`.
 * `keep` are the page's other query values the search must not lose (the
 * films Nova Sessão already took for "Parecido com"). */
export function CatalogSearch({
  action,
  scope,
  answer,
  keep = {},
  pick,
  onPick,
  pickAs,
  lead,
}: CatalogSearchProps) {
  const { title, leadFilms, leadAll, label, hint, submit } = CATALOG_SEARCH
  const onSubmit = useGetForm()
  return (
    <Section
      id="buscar-catalogo"
      title={title}
      lead={lead ?? (scope === 'films' ? leadFilms : leadAll)}
    >
      <form
        method="get"
        action={action}
        role="search"
        aria-label={title}
        onSubmit={onSubmit}
        className="flex flex-wrap items-end gap-sm"
      >
        <Kept values={keep} />
        <label className="flex min-w-0 flex-1 basis-[220px] flex-col gap-xs">
          <span className="font-display text-field-label">
            {label}{' '}
            <span className="font-body font-normal text-ink-2">{hint}</span>
          </span>
          <input
            type="search"
            name="buscar"
            defaultValue={answer?.query}
            required
            autoComplete="off"
            className={`${FIELD} w-full`}
          />
        </label>
        <Submit className="">{submit}</Submit>
      </form>
      {answer && (
        <CatalogResults
          answer={answer}
          pick={pick}
          onPick={onPick}
          pickAs={pickAs}
        />
      )}
    </Section>
  )
}

// The Catálogo search inside a form that posts (Nova Sessão, Contar como
// foi), and the films "Parecido com" took.
//
// Before the JavaScript, the search is a button that sends the form with
// `buscar-catalogo=sim`, so the server keeps what the form holds and comes
// back with the search; Enter in the field searches too (the form's
// default button says `tecla=enter`, and `buscado`, what the field came
// back with, tells a new search from one already run: `searchAsked`).
// With the JavaScript (#235), it searches while the Dono types, the
// button goes, and Enter in the field sends nothing.

/** The Catálogo search of `scope` for what the Dono types. */
const searchIn = (scope: CatalogScope) => (text: string) =>
  scope === 'films' ? searchFilms(text) : searchCatalog(text, scope)

/** The Catálogo search of a form that posts. With `fill`, the field is the
 * film the form sends (Contar como foi): "Usar" puts the film's id in it,
 * and `onType` hears the Dono typing over it. */
export function SessionFilmLookup({
  name,
  label,
  answer: initial,
  value,
  pick,
  onPick,
  pickAs,
  fill: fills = false,
  onType,
}: Pick & {
  name: 'buscar' | 'busca'
  label: string
  answer: SearchAnswer | null
  value?: string
  fill?: boolean
  onType?: () => void
}) {
  const live = useHydrated()
  const typed = value ?? initial?.query ?? ''
  const { query, setQuery, fill, answer, searching } = useLiveSearch(
    live,
    typed,
    initial,
    searchFilms,
  )
  const take =
    onPick &&
    ((film: { id: string; label: string }) => {
      if (fills) fill(film.id)
      onPick(film)
    })
  return (
    <section aria-label={CATALOG_SEARCH.title} className="flex flex-col gap-lg">
      <div className="grid items-end gap-sm sm:grid-cols-[1fr_auto]">
        <LookupField
          name={name}
          label={label}
          query={query}
          live={live}
          searching={searching}
          onType={(text) => {
            setQuery(text)
            onType?.()
          }}
        />
        {!live && (
          <Submit name="buscar-catalogo" value="sim" formNoValidate>
            {CATALOG_SEARCH.submit}
          </Submit>
        )}
      </div>
      <input type="hidden" name="buscado" value={query.trim()} />
      {answer && (
        <CatalogResults
          answer={answer}
          pick={pick}
          onPick={take}
          pickAs={pickAs}
        />
      )}
    </section>
  )
}

/** The lookup's field, with "buscando" in it while a search runs. With
 * the JavaScript, Enter sends nothing. */
function LookupField({
  name,
  label,
  query,
  live,
  searching,
  onType,
}: {
  name: string
  label: string
  query: string
  live: boolean
  searching: boolean
  onType: (text: string) => void
}) {
  return (
    <FieldLabel label={label}>
      <span className="relative flex">
        <input
          type="search"
          name={name}
          value={query}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            if (live && event.key === 'Enter') event.preventDefault()
          }}
          autoComplete="off"
          enterKeyHint="search"
          aria-busy={searching}
          className={`${FIELD} w-full ${searching ? 'pr-28' : ''}`}
        />
        {searching && (
          <span
            role="status"
            className="pointer-events-none absolute top-1/2 right-10 -translate-y-1/2 text-meta text-ink-2"
          >
            {CATALOG_SEARCH.searching}
          </span>
        )}
      </span>
    </FieldLabel>
  )
}

/** A film "Parecido com" took: its id, and its title once known. */
export type ChosenFilm = { readonly id: string; readonly label?: string }

/** Looks up by id the titles of the films that came without one. */
function useFilmLabels(
  films: readonly ChosenFilm[],
  onLabel: (id: string, label: string) => void,
) {
  const unknown = films
    .filter((film) => film.label === undefined)
    .map((film) => film.id)
    .join(',')
  useEffect(() => {
    if (unknown === '') return
    let live = true
    for (const id of unknown.split(','))
      searchFilms(id).then(
        (answer) => {
          const film =
            answer && 'found' in answer
              ? answer.found.films.find((f) => f.id === id)
              : undefined
          if (live && film) onLabel(id, foundText(film))
        },
        () => undefined,
      )
    return () => {
      live = false
    }
  }, [unknown, onLabel])
}

/** A film "Parecido com" took, with its × to let it go. */
function ChosenChip({
  film,
  onRemove,
}: {
  film: ChosenFilm
  onRemove: (id: string) => void
}) {
  const label = film.label ?? film.id
  return (
    <li className="flex items-center gap-xs rounded-pill border border-rule bg-surface-2 py-1 pr-1 pl-3">
      <span>{label}</span>
      <button
        type="button"
        aria-label={CATALOG_SEARCH.remove(label)}
        onClick={() => onRemove(film.id)}
        className="flex size-touch cursor-pointer items-center justify-center rounded-pill text-ink-2"
      >
        {/* The drawn +, turned into a ×, as the folds' close. */}
        <Icon name="plus" className="size-[16px] rotate-45" />
      </button>
    </li>
  )
}

/** The films "Parecido com" took, each with a × to let it go, over the
 * field the form posts (`name`, the ids by comma). The titles it does not
 * know yet (films that came in the URL) it looks up by id. */
export function ChosenFilms({
  name,
  label,
  empty,
  films,
  onRemove,
  onLabel,
}: {
  name: string
  label: string
  empty: string
  films: readonly ChosenFilm[]
  onRemove: (id: string) => void
  onLabel: (id: string, label: string) => void
}) {
  useFilmLabels(films, onLabel)
  return (
    <div className="flex flex-col gap-xs">
      <span className="font-display text-field-label">{label}</span>
      <input
        type="hidden"
        name={name}
        value={films.map((film) => film.id).join(',')}
      />
      {films.length === 0 ? (
        <p className="text-meta text-ink-2">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-sm">
          {films.map((film) => (
            <ChosenChip key={film.id} film={film} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </div>
  )
}
