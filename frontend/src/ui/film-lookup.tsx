import { AppLink } from '#/ui/app-link'
import type { EntityMatch, FilmMatch, FilmRef, ShowMatch } from '@filmes/engine'
import { titlePath } from '#/content/paths'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { searchFieldOf } from '#/content/person-action'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { PERSON } from './person.copy'
import { FIELD } from './kit/field'
import { useGetForm, useHydrated } from './kit/mutation-submit'
import { ShadcnButton as Button } from './shadcn/button'
import {
  searchCatalog,
  searchFilms,
  type CatalogScope,
  type SearchAnswer,
} from './kit/film-search'
import { FieldLabel } from './kit/field-label'
import { leave } from './kit/leave'
import { useSearchCovers } from './kit/search-covers'
import { KitIcon as Icon } from './kit/icon'
import { Alert } from './kit/status'
import { buttonVariants } from './kit/button-variants'
import { CatalogCombobox, type ComboOption } from './catalog-combobox'
import { SearchResultRow } from './search-result-row'
import { filmItem, filmOptions, foundTitle, nameItem } from './search-items'
import {
  Item,
  Meta,
  Section,
  Submit,
  ActionTextField,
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
    <AppLink
      href={href}
      aria-label={label}
      className={buttonVariants({ variant, className: 'self-start' })}
    >
      {children}
    </AppLink>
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

function FilmItem({
  film,
  pick,
  onPick,
  pickAs,
  poster,
}: Pick & { film: FilmMatch; poster: string | null }) {
  const card = pickAs?.card
  const rating = card?.rated(film.id)
  const title = foundText(film)
  return (
    <Item
      actions={
        <PickFilm
          id={film.id}
          label={title}
          pick={pick}
          onPick={onPick}
          pickAs={card && rating !== undefined ? card.change : pickAs}
        />
      }
    >
      <SearchResultRow
        item={filmItem(film)}
        poster={poster}
        aside={
          card && rating !== undefined ? card.ratedText(rating) : undefined
        }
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
      <AppLink
        href={titlePath(show.id, 'show')}
        className="font-semibold underline"
      >
        {`${show.title}${years}`}
      </AppLink>
      <Meta parts={[seasons(show.seasons), votes(show.votes)]} />
    </Item>
  )
}

function EntityItem({ entity }: { entity: EntityMatch }) {
  const { links, films } = CATALOG_SEARCH
  return (
    <Item>
      <span className="font-semibold">{entity.label}</span>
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
  const covers = useSearchCovers(
    'found' in answer ? answer.found.films.map((f) => f.id) : [],
  )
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
            poster={covers[f.id] ?? null}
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

type TargetFieldProps = {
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
  /** What each film found says after its meta, asked as it comes up:
   * "vocês viram em 8 dez" on the Casa's Queremos ver (#1104). */
  describe?: Describe
  /** Each pick of the search, or null when she lets it go: the form's
   * submit turns velvet once there is a film (#1282). */
  onPick?: (target: Target | null) => void
}

/** Film id → the line its result row says. */
export type Describe = (
  ids: readonly string[],
) => Promise<Readonly<Record<string, string>>>

/** The lines of the films found, asked once per film as each answer
 * lands: `hear` takes the answer's film ids. */
function useDescribed(describe: Describe | undefined) {
  const [lines, setLines] = useState<Record<string, string>>({})
  const asked = useRef(new Set<string>())
  const hear = (ids: readonly string[]) => {
    if (!describe) return
    const fresh = ids.filter((id) => !asked.current.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) asked.current.add(id)
    describe(fresh).then(
      (found) => setLines((all) => ({ ...all, ...found })),
      () => undefined,
    )
  }
  return { lines, hear }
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
  describe,
  onPick,
}: TargetFieldProps) {
  const live = useHydrated()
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
          describe={describe}
          onPick={(target) => {
            setPicked(target)
            onPick?.(target)
            if (target !== null) setGroup('')
          }}
        />
      ) : (
        <PlainTargetField name={name} label={label} initial={initial} />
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

/** The target before the JavaScript: a plain field for the tt or Q id. */
function PlainTargetField({
  name,
  label,
  initial,
}: {
  name: TargetFieldProps['name']
  label: TargetFieldProps['label']
  initial: TargetFieldProps['initial']
}) {
  const film = name === 'filme'
  return (
    <ActionTextField
      name={name}
      label={label}
      hint={film ? PERSON.filmHint : PERSON.idHint}
      pattern={film ? 'tt[0-9]+' : '(tt|Q)[0-9]+'}
      required={film}
      defaultValue={initial?.id}
    />
  )
}

/** The target with the JavaScript: the Catálogo combobox (#924); the
 * picked result fills the hidden field and shows as a chip. */
function TargetSearch({
  name,
  label,
  hint,
  scope,
  picked,
  describe,
  onPick: setPicked,
}: {
  name: 'alvo' | 'filme'
  label: string
  hint?: string
  scope: CatalogScope
  picked: Target | null
  describe?: Describe
  onPick: (target: Target | null) => void
}) {
  const { error, aria } = useFieldProblem(name)
  const { lines, hear } = useDescribed(describe)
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
        <CatalogCombobox
          label={label}
          hint={hint}
          error={error}
          // What was typed posts apart from the target: with no result
          // picked, the form says to pick one (#447).
          name={searchFieldOf(name)}
          inputProps={{ ...aria, 'data-field': name }}
          placeholder={PERSON.targetSearch}
          search={searchIn(scope)}
          optionsOf={(answer) =>
            targetOptions(answer, scope).map((option) => ({
              ...option,
              aside: lines[option.key],
            }))
          }
          onAnswer={(answer) => {
            if (answer && 'found' in answer)
              hear(answer.found.films.map((f) => f.id))
          }}
          onPick={setPicked}
        />
      )}
    </>
  )
}

/** How many results the target's search offers. */
const TARGET_RESULTS = 5

/** The search's answer as the target's options (#273): a name that is the
 * whole query comes first, an entity's before a film's: "Terror" the genre
 * would be lost under five films called Terror otherwise (#447). Then the
 * films, then the people, genres and series. A Já visto offers only
 * films. */
function targetOptions(
  answer: SearchAnswer,
  scope: CatalogScope,
): ComboOption<Target>[] {
  if (!('found' in answer)) return []
  const { films, people, genres, series } = answer.found
  return [
    ...films.map((film) => ({
      rank: film.exact ? 1 : 2,
      option: {
        key: film.id,
        item: filmItem(film),
        value: {
          id: film.id,
          label: PERSON.targetChip(foundText(film), PERSON.filmKind),
        },
      },
    })),
    ...(scope === 'films' ? [] : [...people, ...genres, ...series]).map(
      (entity) => ({
        rank: entity.exact ? 0 : 2,
        option: {
          key: entity.id,
          item: { ...nameItem(entity), href: '' },
          value: { id: entity.id, label: entityText(entity) },
        },
      }),
    ),
  ]
    .toSorted((a, b) => a.rank - b.rank)
    .slice(0, TARGET_RESULTS)
    .map(({ option }) => option)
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
  const live = useHydrated()
  const take = (target: Target) => {
    if (onPick) onPick(target)
    else if (pick) leave(pick(target.id))
  }
  return (
    <Section
      id="buscar-catalogo"
      title={title}
      lead={lead ?? (scope === 'films' ? leadFilms : leadAll)}
    >
      {live ? (
        <CatalogCombobox
          label={label}
          hint={hint}
          name="buscar"
          initial={answer}
          search={searchIn(scope)}
          optionsOf={(found) =>
            scope === 'films'
              ? filmOptions(found).map((option) => ({
                  ...option,
                  value: { id: option.key, label: foundText(option.value) },
                }))
              : targetOptions(found, scope)
          }
          onPick={take}
        />
      ) : (
        <PlainCatalogSearch
          action={action}
          answer={answer}
          keep={keep}
          pick={pick}
          pickAs={pickAs}
          onSubmit={onSubmit}
          words={{ title, label, hint, submit }}
        />
      )}
    </Section>
  )
}

/** The search card before the JavaScript: a GET form to the page, and
 * the results of its `?buscar=`. */
function PlainCatalogSearch({
  action,
  answer,
  keep,
  pick,
  pickAs,
  onSubmit,
  words: { title, label, hint, submit },
}: Pick & {
  action: string
  answer: SearchAnswer | null
  keep: Readonly<Record<string, string | undefined>>
  onSubmit: ReturnType<typeof useGetForm>
  words: { title: string; label: string; hint: string; submit: string }
}) {
  return (
    <>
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
      {answer && <CatalogResults answer={answer} pick={pick} pickAs={pickAs} />}
    </>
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
 * film the form sends (Contar como foi): picking a film sends its id, and
 * `onType` hears the Dono typing over it. With the JavaScript, the
 * Catálogo combobox (#924); before it, the field, the button and the
 * results of the page's search. */
export function SessionFilmLookup(props: SessionLookupProps) {
  const live = useHydrated()
  return live ? <LiveLookup {...props} /> : <PlainLookup {...props} />
}

type SessionLookupProps = Pick & {
  name: 'buscar' | 'busca'
  label: string
  answer: SearchAnswer | null
  value?: string
  fill?: boolean
  /** The field keeps what she typed after a pick (Parecido com takes
   * several). */
  keep?: boolean
  onType?: () => void
}

/** The lookup with the JavaScript: picking a film gives it to `onPick` (or
 * opens `pick`'s address). The field posts what she typed; with `fill`,
 * the film picked instead, until she types again. */
function LiveLookup({
  name,
  label,
  answer: initial,
  value,
  pick,
  onPick,
  fill = false,
  keep = false,
  onType,
}: SessionLookupProps) {
  const [typed, setTyped] = useState(value ?? initial?.query ?? '')
  const [chosen, setChosen] = useState<string | null>(null)
  return (
    <section aria-label={CATALOG_SEARCH.title} className="flex flex-col gap-lg">
      {fill && <input type="hidden" name={name} value={chosen ?? typed} />}
      {/* What the field holds is searched already: Enter elsewhere sends
          the form, not a search (`searchAsked`). */}
      <input type="hidden" name="buscado" value={typed.trim()} />
      <CatalogCombobox
        label={label}
        name={fill ? undefined : name}
        initial={initial}
        initialQuery={value}
        search={searchFilms}
        optionsOf={filmOptions}
        keep={keep}
        onPick={(film) => {
          setChosen(film.id)
          if (!fill && !keep) setTyped('')
          if (onPick) onPick({ id: film.id, label: foundText(film) })
          else if (pick) leave(pick(film.id))
        }}
        onType={(text) => {
          setTyped(text)
          setChosen(null)
          onType?.()
        }}
      />
    </section>
  )
}

/** The lookup before the JavaScript: the button sends the form with
 * `buscar-catalogo=sim`, and the page comes back with the results. */
function PlainLookup({
  name,
  label,
  answer,
  value,
  pick,
  pickAs,
}: SessionLookupProps) {
  const typed = value ?? answer?.query ?? ''
  return (
    <section aria-label={CATALOG_SEARCH.title} className="flex flex-col gap-lg">
      <div className="grid items-end gap-sm sm:grid-cols-[1fr_auto]">
        <FieldLabel label={label}>
          <input
            type="search"
            name={name}
            defaultValue={typed}
            autoComplete="off"
            enterKeyHint="search"
            className={`${FIELD} w-full`}
          />
        </FieldLabel>
        <Submit name="buscar-catalogo" value="sim" formNoValidate>
          {CATALOG_SEARCH.submit}
        </Submit>
      </div>
      <input type="hidden" name="buscado" value={typed.trim()} />
      {answer && <CatalogResults answer={answer} pick={pick} pickAs={pickAs} />}
    </section>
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
    const stale = new AbortController()
    for (const id of unknown.split(','))
      searchFilms(id).then(
        (answer) => {
          const film =
            answer && 'found' in answer
              ? answer.found.films.find((f) => f.id === id)
              : undefined
          if (!stale.signal.aborted && film) onLabel(id, foundText(film))
        },
        () => undefined,
      )
    return () => stale.abort()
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
 * know yet (films that came in the URL) it looks up by id. With `shown`
 * false, only the field: another piece shows the films (the Grade de
 * sementes's "Sua escolha", #1646). */
export function ChosenFilms({
  name,
  label,
  empty,
  films,
  onRemove,
  onLabel,
  shown = true,
}: {
  name: string
  label: string
  empty: string
  films: readonly ChosenFilm[]
  onRemove: (id: string) => void
  onLabel: (id: string, label: string) => void
  shown?: boolean
}) {
  useFilmLabels(films, onLabel)
  if (!shown)
    return (
      <input
        type="hidden"
        name={name}
        value={films.map((film) => film.id).join(',')}
      />
    )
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
