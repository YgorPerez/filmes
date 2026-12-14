import { AppLink, Button as SagaPickerButton, BusyLabel } from './ds/button'
import { controlValues, buttonVariants } from './session-actions'
import type { EntityMatch, FilmMatch, FilmRef, ShowMatch } from '@filmes/engine'
import { titlePath } from '#/content/paths'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { searchFieldOf } from '#/content/person-action'
import {
  CATALOG_SEARCH,
  useSearchCovers,
  filmItem,
  filmOptions,
  foundTitle,
  nameItem,
  searchCatalog,
  searchFilms,
  type CatalogScope,
  type SearchAnswer,
} from './film-search'
import { PERSON } from './account-labels'
import { FIELD, formButtonClass, CHOSEN_PRESSED } from './ds/button-class'
import { useGetForm, leave } from './mutation-submit'
import { useHydrated, ValidatedForm, PostAnswers } from './post-form'
import { ShadcnButton as Button } from './shadcn/button'
import { FieldLabel } from './ds/chip'
import { InlineIcon as Icon, Icon as SagaPickerIcon } from './ds/icons'
import { Alert, Notice } from './ds/notice'
import {
  CatalogCombobox,
  type ComboOption,
  SearchResultRow,
} from './catalog-combobox'
import {
  Item,
  Meta,
  Section,
  Submit,
  ActionTextField,
  useFieldProblem,
} from './person-parts'
import { linkSagaSubmit, ownerSagaSubmit } from '#/content/people-mutations'
import type {
  SagaChoice,
  SagaFilmRow,
  SagaCard,
  SagaReaders,
} from '#/content/gallery-search'
import { cx } from './ds/cx'
import { Sheet } from './ds/sheet'
import { RatingScale } from './rating-scale'
import { SessionCover } from './session-frame'
import { TextField } from './ds/field'

// The film lookups of the Dono screens (#128, #273, #274): the Catálogo search card, a form's target and "Parecido
// com". Apart from `person-parts`, so a page with only a section and a field does not load the search (#898).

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
      className={formButtonClass({ variant, className: 'self-start' })}
    >
      {children}
    </AppLink>
  )
}

// --- the Catálogo search ----------------------------------------------------
//
// The Catálogo search of the screens that take IDs (#128): a plain GET form to the page itself (`?buscar=`), so it
// works before the JavaScript, and the results with their IDs. A film can carry a "Usar" link that puts its ID in the
// page's form (`pick`).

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
// What a Veto, a Declarado, a Relato or a Já visto is about (#273): with the JavaScript, a search by name whose
// result, picked, fills the hidden field the form posts and shows as a chip ("Terror · gênero"); a Veto also offers
// the tag groups as pills. Before the JavaScript, the field takes the ID (tt… or Q…), as the server reads it.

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
    <div
      ref={live ? controlValues({ [name]: picked?.id ?? '' }) : undefined}
      className={`flex flex-col ${live ? 'gap-lg' : 'gap-xl'}`}
    >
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
        ref={controlValues(keep)}
        onSubmit={onSubmit}
        className="flex flex-wrap items-end gap-sm"
      >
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

// The Catálogo search inside a form that posts (Nova Sessão, Contar como foi), and the films "Parecido com" took.
//
// Before the JavaScript, the search is a button that sends the form with `buscar-catalogo=sim`, so the server keeps
// what the form holds and comes back with the search; Enter in the field searches too (the form's default button says
// `tecla=enter`, and `buscado`, what the field came back with, tells a new search from one already run:
// `searchAsked`). With the JavaScript (#235), it searches while the Dono types, the button goes, and Enter in the
// field sends nothing.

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
    <section
      ref={controlValues({
        [name]: fill ? (chosen ?? typed) : undefined,
        buscado: typed.trim(),
      })}
      aria-label={CATALOG_SEARCH.title}
      className="flex flex-col gap-lg"
    >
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
  const collect = controlValues({
    [name]: films.map((film) => film.id).join(','),
  })
  if (!shown) return <span ref={collect} className="contents" />
  return (
    <div ref={collect} className="flex flex-col gap-xs">
      <span className="font-display text-field-label">{label}</span>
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

// The Sagas picker (#1490): the covers of the best-known Sagas, a name search; a tap opens the saga's sheet (#1513).
// She may not know the app.

const SAGA_PICKER = {
  // The title says what a tap does, as the lead and the sheet: the films
  // come marked and she unmarks what she did not see (#1559).
  title: 'Viu uma saga? Marque de uma vez',
  lead: (name = 'você') =>
    `Toque numa saga: os filmes dela vêm marcados como vistos. Desmarque os que ${name} não viu.`,
  films: (count: number) => (count === 1 ? '1 filme' : `${count} filmes`),
  /** A cover's name for the screen reader. */
  open: (label: string, count: number) =>
    `${label}, ${count === 1 ? '1 filme' : `${count} filmes`}`,
  search: 'Buscar uma saga pelo nome',
  /** In the field, as Explorar's: the label is for the screen reader. */
  searchPlaceholder: 'Buscar uma saga, como Harry Potter',
  /** Only without the script: with it, the field searches as she types
   * (#1653). */
  searchButton: 'Buscar',
  short: 'Escreva pelo menos 2 letras.',
  none: (query: string) => `Nenhuma saga com “${query}”.`,
  famous: 'Ver as mais conhecidas',
  loading: 'Trazendo as sagas…',
  failed: 'Não deu para trazer as sagas agora.',
} as const

// The saga's sheet (#1513): which films of the saga she saw, then a Nota for each, one at a time. She may not know
// the app.

const films = (count: number) => (count === 1 ? '1 filme' : `${count} filmes`)

const SAGA_SHEET = {
  seenStep: (name = 'você') =>
    name === 'você' ? 'Quais você viu?' : `Quais ${name} viu?`,
  seenLead: (name = 'você') =>
    `Todos vêm marcados como vistos. Toque num filme que ${name} não viu para desmarcar.`,
  marked: (marked: number, total: number) =>
    `${marked} de ${total} ${total === 1 ? 'marcado' : 'marcados'}`,
  all: 'Marcar todos',
  none: 'Nenhum',
  already: 'já visto',
  next: 'Próximo',
  nothing: 'Marque pelo menos um filme que ainda não está no gosto.',
  rateStep: 'Quer dar nota?',
  rateLead: 'É opcional: dê uma nota ou pule.',
  position: (at: number, total: number) => `${at} de ${total}`,
  rating: (film: string) => `Nota de ${film}`,
  skip: 'Pular',
  /** Back one film in step 2 (#1559). */
  previous: 'Voltar um filme',
  endStep: 'Pronto para gravar',
  /** What Gravar will record, on the step that ends the Notas. */
  ended: (marked: number, given: number) =>
    `${films(marked)} ${marked === 1 ? 'entra' : 'entram'} como ${marked === 1 ? 'visto' : 'vistos'}, ${
      given === 0
        ? 'sem nota'
        : given === marked
          ? marked === 1
            ? 'com nota'
            : 'todos com nota'
          : `${given} com nota`
    }.`,
  /** A film of the summary: its Nota, or none. */
  summaryRating: (rating: number | undefined) =>
    rating === undefined ? 'sem nota' : `nota ${rating}`,
  back: 'Voltar aos filmes',
  saveBare: 'Gravar sem notas',
  save: 'Gravar',
  sending: 'Gravando…',
  /** The page's toast once the saga is recorded. */
  saved: (count: number, saga: string) =>
    `${films(count)} de ${saga} ${count === 1 ? 'marcado' : 'marcados'} como ${count === 1 ? 'visto' : 'vistos'}.`,
  saveFailed: 'Não deu para gravar a saga. Tente de novo.',
} as const

// The saga she opened in the Sagas picker (#1513), in the house
// sheet: never a list unfolded in the page. Step 1 is the saga's covers in
// release order, all marked; a tap unmarks or marks one. Step 2 gives a
// Nota to the marked films one at a time, each one optional, and "Gravar"
// posts the saga, each marked `filme` and its `nota-<id>` to `action` in
// one write (`recordSeenBatch`). "Voltar um filme" goes back one film, and
// after the last the sheet says what Gravar records (#1559). A film she has already is marked and
// left out of the post. Needs the JavaScript, as the picker (Dono,
// 2026-12-11).

/** What she can still change: the films not in her taste yet. */
const open = (saga: SagaChoice) => saga.films.filter((film) => !film.seen)

const yearOf = (film: SagaFilmRow) =>
  film.year === null ? film.title : `${film.title} (${film.year})`

/** The marks and the Notas of the sheet. `onCount` hears how many films
 * are marked after each change, for the page's Pronto bar. */
function useSagaMarks(saga: SagaChoice, onCount?: (count: number) => void) {
  const [unmarked, setUnmarked] = useState<ReadonlySet<string>>(new Set())
  const [ratings, setRatings] = useState<Readonly<Record<string, number>>>({})
  const marked = open(saga).filter((film) => !unmarked.has(film.id))
  const change = (next: ReadonlySet<string>) => {
    setUnmarked(next)
    onCount?.(open(saga).filter((film) => !next.has(film.id)).length)
  }
  const toggle = (id: string) => {
    const next = new Set(unmarked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    change(next)
  }
  const setAll = (on: boolean) =>
    change(new Set(on ? [] : open(saga).map((film) => film.id)))
  const rate = (id: string, rating: number) =>
    setRatings({ ...ratings, [id]: rating })
  return { unmarked, marked, ratings, toggle, setAll, rate }
}

type Marks = ReturnType<typeof useSagaMarks>

/** One cover of step 1: a toggle, marked by the velvet and a ✓. */
function SeenCover({
  film,
  on,
  onToggle,
}: {
  film: SagaFilmRow
  on: boolean
  onToggle: () => void
}) {
  const title = yearOf(film)
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-pressed={on}
        aria-label={film.seen ? `${title}, ${SAGA_SHEET.already}` : title}
        disabled={film.seen}
        onClick={onToggle}
        className={cx(
          'relative flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-md border-2 border-transparent p-1 text-left transition-[border-color] duration-(--duration-state) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-default',
          CHOSEN_PRESSED,
        )}
      >
        {/* The ✓ sits at the cover's foot: at its top it hid the title
            the spine writes there (#1559). */}
        <span className="relative block w-full">
          <SessionCover
            poster={film.poster ?? null}
            title={film.title}
            sizes="(min-width: 640px) 140px, 30vw"
            className={cx('w-full', !on && 'opacity-40')}
          />
          <span
            aria-hidden="true"
            className={cx(
              'absolute right-1.5 bottom-1.5 grid size-7 place-items-center rounded-full border-2',
              on
                ? 'border-brand bg-brand text-on-brand'
                : 'border-line-strong bg-raised text-transparent',
            )}
          >
            <SagaPickerIcon name="check" size={16} />
          </span>
        </span>
        <span className="line-clamp-2 min-w-0 text-caption text-fg">
          {title}
        </span>
        {film.seen && (
          <span className="text-caption font-normal text-fg-2">
            {SAGA_SHEET.already}
          </span>
        )}
      </button>
    </li>
  )
}

/** Step 1: which films she saw. */
function SeenStep({
  saga,
  marks,
  name,
}: {
  saga: SagaChoice
  marks: Marks
  name?: string
}) {
  const total = saga.films.length
  const count = total - marks.unmarked.size
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.seenStep(name)}</h3>
        <p className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.seenLead(name)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p aria-live="polite" className="flex-1 text-body-m tabular-nums">
          {SAGA_SHEET.marked(count, total)}
        </p>
        <SagaPickerButton variant="quiet" onClick={() => marks.setAll(true)}>
          {SAGA_SHEET.all}
        </SagaPickerButton>
        <SagaPickerButton variant="quiet" onClick={() => marks.setAll(false)}>
          {SAGA_SHEET.none}
        </SagaPickerButton>
      </div>
      <ul className="grid grid-cols-3 gap-2 min-[640px]:grid-cols-4">
        {saga.films.map((film) => (
          <SeenCover
            key={film.id}
            film={film}
            on={film.seen || !marks.unmarked.has(film.id)}
            onToggle={() => marks.toggle(film.id)}
          />
        ))}
      </ul>
    </div>
  )
}

/** What Gravar records, once the Notas end: each marked film with its
 * Nota, so the step that ends is never an empty sheet (#1559). */
function Summary({ marks }: { marks: Marks }) {
  const films = marks.marked
  const given = films.filter((f) => marks.ratings[f.id] !== undefined).length
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.endStep}</h3>
        <p role="status" className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.ended(films.length, given)}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {films.map((film) => (
          <li
            key={film.id}
            className="flex items-baseline justify-between gap-3 py-2"
          >
            <span className="min-w-0 text-body-m">{yearOf(film)}</span>
            <span className="shrink-0 text-caption text-fg-2 tabular-nums">
              {SAGA_SHEET.summaryRating(marks.ratings[film.id])}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Step 2: the marked films one at a time, each with the Escala de nota;
 * a Nota or "Pular" goes to the next, "Voltar um filme" to the one before
 * (#1559). After the last, the summary of what Gravar records. */
function RateStep({
  marks,
  at,
  onNext,
  onPrevious,
}: {
  marks: Marks
  at: number
  onNext: () => void
  onPrevious: () => void
}) {
  const films = marks.marked
  const film = films[at]
  const previous = at > 0 && (
    <SagaPickerButton variant="quiet" onClick={onPrevious}>
      {SAGA_SHEET.previous}
    </SagaPickerButton>
  )
  if (!film)
    return (
      <div className="flex flex-col items-start gap-3">
        <Summary marks={marks} />
        {previous}
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-title-m">{SAGA_SHEET.rateStep}</h3>
        <p className="text-body-m text-pretty text-fg-2">
          {SAGA_SHEET.rateLead}
        </p>
      </div>
      <div key={film.id} className="flex flex-col items-center gap-3">
        <p className="text-caption text-fg-2 tabular-nums">
          {SAGA_SHEET.position(at + 1, films.length)}
        </p>
        <SessionCover
          poster={film.poster ?? null}
          title={film.title}
          sizes="160px"
          load="eager"
          className="w-40"
        />
        <p className="text-center text-row-title text-balance">
          {yearOf(film)}
        </p>
        <div className="w-full">
          <RatingScale
            label={SAGA_SHEET.rating(yearOf(film))}
            showLabel={false}
            value={marks.ratings[film.id] ?? null}
            onRate={(n) => {
              marks.rate(film.id, n)
              onNext()
            }}
          />
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {previous}
          <SagaPickerButton variant="quiet" onClick={onNext}>
            {SAGA_SHEET.skip}
          </SagaPickerButton>
        </div>
      </div>
    </div>
  )
}

/** The sheet's foot: "Próximo" on step 1; "Gravar" (or "Gravar sem
 * notas") and the way back on step 2. */
function Foot({
  step,
  busy,
  marks,
  ended,
  onNext,
  onBack,
}: {
  step: 1 | 2
  busy: boolean
  marks: Marks
  ended: boolean
  onNext: () => void
  onBack: () => void
}) {
  if (step === 1)
    return (
      <SagaPickerButton
        size="lg"
        disabled={marks.marked.length === 0}
        onClick={onNext}
      >
        {SAGA_SHEET.next}
      </SagaPickerButton>
    )
  const given = marks.marked.some((f) => marks.ratings[f.id] !== undefined)
  const label = given ? SAGA_SHEET.save : SAGA_SHEET.saveBare
  return (
    <div className="flex flex-col gap-1">
      <SagaPickerButton
        type="submit"
        size="lg"
        variant={ended || given ? 'primary' : 'secondary'}
        disabled={busy}
      >
        <BusyLabel busy={busy} label={label} pending={SAGA_SHEET.sending} />
      </SagaPickerButton>
      <SagaPickerButton variant="quiet" onClick={onBack} disabled={busy}>
        {SAGA_SHEET.back}
      </SagaPickerButton>
    </div>
  )
}

type SagaSheetProps = {
  saga: SagaChoice
  onClose: () => void
  /** Where Gravar posts. */
  guest?: boolean
  action: string
  /** Whose taste, when it is not hers. */
  name?: string
  saveFailed: boolean
  marks: Marks
}

/** The opened saga's sheet, its two steps in one form. */
function SagaSheet({
  saga,
  onClose,
  guest,
  action,
  name,
  saveFailed,
  marks,
}: SagaSheetProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [at, setAt] = useState(0)
  const ended = step === 2 && at >= marks.marked.length
  return (
    <ValidatedForm
      submit={guest ? linkSagaSubmit : ownerSagaSubmit}
      values={{
        saga: saga.id,
        filme: marks.marked.map((f) => f.id),
        ...Object.fromEntries(
          marks.marked.map((f) => [`nota-${f.id}`, marks.ratings[f.id]]),
        ),
      }}
      action={action}
      label={saga.label}
    >
      {(busy) => (
        <Sheet
          open
          onClose={onClose}
          title={saga.label}
          size="center"
          bridge
          footer={
            <Foot
              step={step}
              busy={busy}
              marks={marks}
              ended={ended}
              onNext={() => {
                setAt(0)
                setStep(2)
              }}
              onBack={() => setStep(1)}
            />
          }
        >
          {step === 1 ? (
            <SeenStep saga={saga} marks={marks} name={name} />
          ) : (
            <RateStep
              marks={marks}
              at={at}
              onNext={() => setAt(at + 1)}
              onPrevious={() => setAt(Math.max(0, at - 1))}
            />
          )}
          {marks.marked.length === 0 && step === 1 && (
            <div className="mt-4">
              <Alert>{SAGA_SHEET.nothing}</Alert>
            </div>
          )}
          {saveFailed && (
            <div className="mt-4">
              <Alert>{SAGA_SHEET.saveFailed}</Alert>
            </div>
          )}
        </Sheet>
      )}
    </ValidatedForm>
  )
}

// The Sagas (#1490), shared by the screens where someone with few Notas says at once what she saw (the guest's "Traga
// o seu gosto" on the Link da Sessão; Avaliar, #1492). The covers of the best known Sagas and a name search above
// them; a tap opens the saga in its sheet (`saga-sheet.tsx`, #1513), which posts to `action`; the page says what it
// recorded in a notice above the covers. The screen hands it its readers. Needs the JavaScript (Dono, 2026-12-10).

type Search = { query: string; found: ReadonlyArray<SagaCard> | null }

/** How long the search waits after the last key, as Explorar's. */
const TYPE_DELAY = 300

/** The covers she can open: the best known, or a search's. It searches
 * as she types, a beat after the last key (#1653); Enter at once. Only
 * the last search typed shows, whatever order the answers come in. */
function useSagaList(readers: SagaReaders) {
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState<Search | null>(null)
  const [busy, setBusy] = useState(false)
  const [short, setShort] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef('')
  useEffect(() => () => clearTimeout(timer.current), [])
  const find = async (text: string, now: boolean) => {
    clearTimeout(timer.current)
    const query = text.trim()
    latest.current = query
    // A letter is too few: said on Enter; while she types, the best known.
    setShort(now && query.length === 1)
    if (query.length < 2) {
      setBusy(false)
      setSearch(null)
      return
    }
    setBusy(true)
    const found = await readers.search(query).catch(() => null)
    if (latest.current !== query) return
    setSearch({ query, found })
    setBusy(false)
  }
  const type = (text: string) => {
    setTyped(text)
    setShort(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void find(text, false), TYPE_DELAY)
  }
  const reset = () => {
    setTyped('')
    void find('', false)
  }
  return { typed, search, busy, short, find, type, reset }
}

/** The saga she tapped, read for her. */
function useChosenSaga(
  readers: SagaReaders,
  onPending?: (count: number) => void,
) {
  const [chosen, setChosen] = useState<SagaChoice | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const open = async (saga: string) => {
    setOpening(saga)
    const read = await readers.films(saga)
    setFailed(read === null)
    setChosen(read)
    setOpening(null)
    // Every film she has not seen starts marked.
    onPending?.(read?.films.filter((film) => !film.seen).length ?? 0)
  }
  const close = () => {
    setChosen(null)
    onPending?.(0)
  }
  return { chosen, opening, failed, open, close }
}

/** One saga's cover: a button that opens its films. */
function SagaCover({
  saga,
  opening,
  onOpen,
}: {
  saga: SagaCard
  opening: boolean
  onOpen: () => void
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        disabled={opening}
        aria-label={SAGA_PICKER.open(saga.label, saga.films)}
        aria-busy={opening || undefined}
        className="flex w-full min-w-0 cursor-pointer flex-col gap-2xs rounded-md border-2 border-transparent p-2xs text-left transition-[border-color] duration-(--duration-state) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-progress"
      >
        <SessionCover
          poster={saga.poster}
          title={saga.label}
          sizes="(min-width: 560px) 140px, 30vw"
          className="w-full"
        />
        <span className="line-clamp-2 min-w-0 text-caption font-bold text-fg">
          {saga.label}
        </span>
        <span className="text-caption text-fg-2">
          {SAGA_PICKER.films(saga.films)}
        </span>
      </button>
    </li>
  )
}

/** The name search above the covers (#1653): the design system's
 * rounded field with its icon, that searches as she types; Enter at once,
 * never the form around it. "Buscar" is only for a browser without the
 * script. */
function SagaSearch({ list }: { list: ReturnType<typeof useSagaList> }) {
  return (
    <div className="flex flex-col gap-sm">
      <TextField
        type="search"
        icon="search"
        label={SAGA_PICKER.search}
        hideLabel
        placeholder={SAGA_PICKER.searchPlaceholder}
        error={list.short ? SAGA_PICKER.short : undefined}
        value={list.typed}
        onChange={(e) => list.type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          void list.find(e.currentTarget.value, true)
        }}
        enterKeyHint="search"
        autoComplete="off"
        aria-busy={list.busy || undefined}
      />
      <button
        type="button"
        onClick={() => void list.find(list.typed, true)}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start scripting:hidden',
        })}
      >
        {SAGA_PICKER.searchButton}
      </button>
    </div>
  )
}

/** The covers shown: a search's, or the best known; what is missing,
 * said. */
function SagaCovers({
  sagas,
  loading,
  list,
  chosen,
}: {
  sagas: ReadonlyArray<SagaCard> | null
  loading: boolean
  list: ReturnType<typeof useSagaList>
  chosen: ReturnType<typeof useChosenSaga>
}) {
  const { search } = list
  const shown = search ? search.found : sagas
  return (
    <div className="flex flex-col gap-md">
      {loading && !search ? (
        <p className="text-fg-2" role="status">
          {SAGA_PICKER.loading}
        </p>
      ) : shown === null ? (
        <Alert>{SAGA_PICKER.failed}</Alert>
      ) : shown.length === 0 && search ? (
        <p className="text-fg-2" role="status">
          {SAGA_PICKER.none(search.query)}
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-sm sm:grid-cols-4">
          {shown.map((saga) => (
            <SagaCover
              key={saga.id}
              saga={saga}
              opening={chosen.opening === saga.id}
              onOpen={() => void chosen.open(saga.id)}
            />
          ))}
        </ul>
      )}
      {chosen.failed && <Alert>{SAGA_PICKER.failed}</Alert>}
      {search && (
        <button
          type="button"
          onClick={list.reset}
          className={buttonVariants({
            variant: 'link',
            className: 'self-start',
          })}
        >
          {SAGA_PICKER.famous}
        </button>
      )}
    </div>
  )
}

/** The page's answer to Gravar: a failure stays in the sheet; the saga
 * recorded closes it and says so above the covers. */
function sagaAnswer(
  stayOnPage: boolean,
  failed: (failed: boolean) => void,
  saved: () => void,
) {
  return (to: string) => {
    if (!stayOnPage) return false
    const status = new URLSearchParams(to.split('?')[1]?.split('#')[0]).get(
      'saga',
    )
    if (status === 'falha') {
      failed(true)
      return true
    }
    if (status !== 'gravada') return false
    return saved
  }
}

/** The opened saga in its sheet, with the marks it keeps. */
function OpenedSaga({
  saga,
  guest,
  action,
  name,
  stayOnPage,
  onClose,
  onSaved,
  onPending,
}: {
  saga: SagaChoice
  guest?: boolean
  action: string
  name?: string
  stayOnPage: boolean
  onClose: () => void
  onSaved: (message: string) => void
  onPending?: (count: number) => void
}) {
  const marks = useSagaMarks(saga, onPending)
  const [saveFailed, setSaveFailed] = useState(false)
  const count = marks.marked.length
  const answer = sagaAnswer(stayOnPage, setSaveFailed, () => {
    onSaved(SAGA_SHEET.saved(count, saga.label))
    onClose()
  })
  return (
    <PostAnswers onAnswer={answer}>
      <SagaSheet
        saga={saga}
        guest={guest}
        action={action}
        name={name}
        onClose={onClose}
        saveFailed={saveFailed}
        marks={marks}
      />
    </PostAnswers>
  )
}

type SagaPickerProps = {
  sagas: ReadonlyArray<SagaCard> | null
  loading?: boolean
  readers: SagaReaders
  /** Where "Pronto" posts. */
  guest?: boolean
  action: string
  name?: string
  stayOnPage?: boolean
  /** How many of the opened saga's films wait for its Gravar, for the
   * page's Pronto bar (#1513). */
  onPending?: (count: number) => void
}

/** The Sagas picker: the search and the covers; a tap opens the
 * saga in its sheet. `sagas` are the best known (null when they could not
 * be read), `loading` while they come. */
export function SagaPicker({
  sagas,
  loading = false,
  readers,
  guest,
  action,
  name,
  stayOnPage = false,
  onPending,
}: SagaPickerProps) {
  const list = useSagaList(readers)
  const chosen = useChosenSaga(readers, onPending)
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <section aria-labelledby="sagas" className="flex flex-col gap-md">
      <div className="flex flex-col gap-xs">
        <h2 id="sagas" className="text-title-m">
          {SAGA_PICKER.title}
        </h2>
        <p className="max-w-[60ch] text-pretty text-fg-2">
          {SAGA_PICKER.lead(name)}
        </p>
      </div>
      {/* What the last Gravar recorded, beside the sagas: a floating toast
          covered a saga's count and the Pronto bar (#1559). */}
      {saved && !chosen.chosen && <Notice tone="ok">{saved}</Notice>}
      {/* The search above the covers (#1595): at the bottom, past a grid
          of sagas, nobody found it. */}
      <SagaSearch list={list} />
      <SagaCovers sagas={sagas} loading={loading} list={list} chosen={chosen} />
      {chosen.chosen && (
        <OpenedSaga
          key={chosen.chosen.id}
          saga={chosen.chosen}
          guest={guest}
          action={action}
          name={name}
          stayOnPage={stayOnPage}
          onClose={chosen.close}
          onSaved={setSaved}
          onPending={onPending}
        />
      )}
    </section>
  )
}
