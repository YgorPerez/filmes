import { titleLine } from '@filmes/finder/title-card'
import { titleWord } from '@filmes/engine/title-word'
import type { FoundTitle } from '#/platform/people'
import { SessionButton } from './session-button'
import { Button as SagaPickerButton, BusyLabel } from './ds/button'
import { controlValues } from './control-values'
import type { EntityMatch } from '@filmes/engine'
import { useEffect, useRef, useState } from 'react'
import { searchFieldOf } from '#/content/person-form'
import {
  CATALOG_SEARCH,
  filmItem,
  foundTitle,
  filmOptions,
  entityLinks,
  nameItem,
  searchCatalog,
  searchFilms,
  searchTitles,
  type CatalogScope,
  type SearchAnswer,
} from './film-search'
import { reportFailure } from '@filmes/finder/failure-report'
import { pickLabel, type SeedPick } from '@filmes/finder/seed-tiles'
import { starsLabel } from '@filmes/finder/stars'
import { PERSON } from './account-labels'
import { CHOSEN_PRESSED } from './ds/button-class'
import { ValidatedForm, PostAnswers } from './post-form'
import { FormButton as Button } from './shadcn/button'
import { Icon as SagaPickerIcon, InlineIcon as Icon } from './ds/icons'
import { Alert, Notice } from './ds/notice'
import { CatalogCombobox, type ComboOption } from './catalog-combobox'
import { useFieldProblem } from './person-parts'
import { linkSagaSubmit, ownerSagaSubmit } from '#/content/people-mutations'
import type {
  SagaChoice,
  SagaFilmRow,
  SagaCard,
  SagaReaders,
} from '#/content/gallery-search'
import { cx } from './ds/cx'
import { Sheet } from './ds/sheet'
import { StarScale } from './ds/star-scale'
import { SessionCover } from './session-frame'
import { TextField } from './ds/field'

// The film lookups of the Dono screens (#128, #273, #274): the Catálogo search card, a form's target and "Parecido
// com". Apart from `person-parts`, so a page with only a section and a field does not load the search (#898).

/** A picked title keeps the names its search result showed. */
const foundText = (film: FoundTitle) => {
  const { title } = foundTitle(film)
  return titleLine({
    title: film.year === null ? title : `${title} (${film.year})`,
    secondTitle: film.secondTitle,
  })
}

/** "Usar": the button that takes the film in place. */
export function PickFilm({
  label,
  onPick,
}: {
  label: string
  onPick: () => void
}) {
  return (
    <Button
      type="button"
      variant="option"
      className="self-start"
      aria-label={CATALOG_SEARCH.pickLabel(label)}
      onClick={onPick}
    >
      {CATALOG_SEARCH.pick}
    </Button>
  )
}

/** "Terror · gênero": an entity as the chip of a picked target says it. */
const entityText = (entity: EntityMatch) =>
  PERSON.targetChip(
    entity.label,
    entityLinks(entity) || (entity.knownFor[0]?.title ?? ''),
  )

// --- the target of a Pessoa's form ------------------------------------------
//
// What a Veto, a Declarado, a Relato or a Já visto is about (#273): a search by name whose result, picked, fills the
// hidden field the form posts and shows as a chip ("Terror · gênero"); a Veto also offers the tag groups as pills.

/** A tag group a Veto can name. */
type TagGroup = { key: string; label: string }

const PILL =
  'flex min-h-control cursor-pointer items-center rounded-full border-(length:--border-width-stroke) border-line bg-raised px-3 text-control-s text-fg select-none peer-checked:border-2 peer-checked:border-fg peer-checked:bg-sunken peer-checked:font-bold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink'

/** The tag groups as pills, radios: a second tap on the marked one lets
 * it go. */
function GroupPills({
  groups,
  marked,
  onMark,
}: {
  groups: readonly TagGroup[]
  /** The marked group, '' for none, and what a tap on a pill marks: the
   * target search lets its pick go then. */
  marked: string
  onMark: (key: string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-control-s">{PERSON.groupsLabel}</legend>
      <div className="flex flex-wrap gap-1.5">
        {groups.map(({ key, label }) => (
          <label key={key} className="flex">
            <input
              type="radio"
              name="grupo"
              value={key}
              checked={marked === key}
              onChange={() => onMark(key)}
              onClick={() => {
                if (marked === key) onMark('')
              }}
              className="peer sr-only"
            />
            <span className={PILL}>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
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
  // One or the other (#330): picking a result lets the group go, and
  // marking a group lets the result go, so the form never shows both.
  const [picked, setPicked] = useState<Target | null>(initial)
  const [group, setGroup] = useState(initialGroup ?? '')
  // The result a group took the place of: letting the group go brings it
  // back, so a tap on a pill never loses the target for good.
  const before = useRef<Target | null>(null)
  return (
    <div
      ref={controlValues({ [name]: picked?.id ?? '' })}
      className="flex flex-col gap-3"
    >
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
      {groups.length > 0 && (
        <GroupPills
          groups={groups}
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

/** The target's Catálogo combobox (#924): the picked result fills the hidden field and shows as a chip. */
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
 * films, then the people, genres and series. A film whose title in another
 * country is the whole query keeps the last place when the others fill the
 * list (#3816). A Já visto offers only films. */
function targetOptions(
  answer: SearchAnswer,
  scope: CatalogScope,
): ComboOption<Target>[] {
  if (!('found' in answer)) return []
  const { films, people, genres, series } = answer.found
  const ranked = [
    ...films.map((film) => ({
      rank: film.exact && !film.otherCountry ? 1 : 2,
      elsewhere: film.exact && film.otherCountry === true,
      option: {
        key: film.id,
        item: filmItem(film),
        value: {
          id: film.id,
          label: PERSON.targetChip(
            foundText(film),
            titleWord(film).toLowerCase(),
          ),
        },
      },
    })),
    ...(scope !== 'all' ? [] : [...people, ...genres, ...series]).map(
      (entity) => ({
        rank: entity.exact ? 0 : 2,
        elsewhere: false,
        option: {
          key: entity.id,
          item: { ...nameItem(entity), href: '' },
          value: { id: entity.id, label: entityText(entity) },
        },
      }),
    ),
  ].toSorted((a, b) => a.rank - b.rank)
  const shown = ranked.slice(0, TARGET_RESULTS)
  const elsewhere = ranked.slice(TARGET_RESULTS).find((o) => o.elsewhere)
  if (elsewhere && shown.at(-1)?.rank === 2) shown.splice(-1, 1, elsewhere)
  return shown.map(({ option }) => option)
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
    <div className="flex flex-col gap-1.5">
      <span className="text-control-s">{label}</span>
      <span className="flex items-center gap-1.5 self-start rounded-full border border-line bg-sunken py-1 pr-1 pl-3">
        <span>{picked.label}</span>
        <button
          type="button"
          aria-label={PERSON.clearTarget(picked.label)}
          onClick={onClear}
          className="flex size-control cursor-pointer items-center justify-center rounded-full text-fg-2"
        >
          {/* The drawn +, turned into a ×, as the chosen films'. */}
          <Icon name="plus" className="size-4 rotate-45" />
        </button>
      </span>
    </div>
  )
}

// The Catálogo search inside a form that posts (Nova Sessão, Contar como foi), and the films "Parecido com" took.
// It searches while the Dono types (#235), and Enter in the field sends nothing.

/** The Catálogo search of `scope` for what the Dono types. */
const searchIn = (scope: CatalogScope) => (text: string) =>
  searchCatalog(text, scope)

type SessionLookupProps = {
  name: 'buscar' | 'busca'
  label: string
  answer: SearchAnswer | null
  value?: string
  onPick: (film: { id: string; label: string }) => void
  fill?: boolean
  /** The field keeps what she typed after a pick (Parecido com takes
   * several). */
  keep?: boolean
  onType?: () => void
  /** What the field finds: films, unless it takes any title (#3189). */
  search?: typeof searchFilms
}

/** The Catálogo search of a form that posts, the Catálogo combobox
 * (#924): picking a film gives it to `onPick`. The field posts what she
 * typed; with `fill`, the field is the film the form sends (Contar como
 * foi): the id of the film picked, until she types again, which `onType`
 * hears. */
export function SessionFilmLookup({
  name,
  label,
  answer: initial,
  value,
  onPick,
  fill = false,
  keep = false,
  onType,
  search = searchFilms,
}: SessionLookupProps) {
  const [typed, setTyped] = useState(value ?? initial?.query ?? '')
  const [chosen, setChosen] = useState<string | null>(null)
  return (
    <section
      ref={controlValues({
        [name]: fill ? (chosen ?? typed) : undefined,
      })}
      aria-label={CATALOG_SEARCH.title}
      className="flex flex-col gap-3"
    >
      <CatalogCombobox
        label={label}
        name={fill ? undefined : name}
        initial={initial}
        initialQuery={value}
        search={search}
        optionsOf={filmOptions}
        keep={keep}
        onPick={(film) => {
          setChosen(film.id)
          if (!fill && !keep) setTyped('')
          onPick({ id: film.id, label: foundText(film) })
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

/** A title "Parecido com" took: its id, and its name once known. */
export type ChosenFilm = Omit<SeedPick, 'poster'>

/** How long a name that failed waits to be asked for once more. */
const RETRY_MS = 500

/** The name of the title `id`, asked twice at most; none when the Catálogo
 * does not have it, or when both failed. */
async function nameOf(id: string, stale: AbortSignal) {
  // The second try says why it failed.
  let answer = await searchTitles(id).catch(() => null)
  if (!answer || 'refused' in answer) {
    await new Promise((again) => setTimeout(again, RETRY_MS))
    if (stale.aborted) return undefined
    answer = await searchTitles(id).catch((error: unknown) => {
      reportFailure({ operation: 'page', error })
      return null
    })
  }
  // An id finds one title at most, and another release's finds the title
  // shown, whose id is not the one asked.
  const title = answer && 'found' in answer ? answer.found.films[0] : undefined
  return title && foundText(title)
}

/** Looks up by id the names of the titles that came without one. */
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
      void nameOf(id, stale.signal).then((name) => {
        if (!stale.signal.aborted && name) onLabel(id, name)
      })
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
  const label = pickLabel(film)
  return (
    <li className="flex items-center gap-1.5 rounded-full border border-line bg-sunken py-1 pr-1 pl-3">
      <span>{label}</span>
      <button
        type="button"
        aria-label={CATALOG_SEARCH.remove(label)}
        onClick={() => onRemove(film.id)}
        className="flex size-control cursor-pointer items-center justify-center rounded-full text-fg-2"
      >
        {/* The drawn +, turned into a ×, as the folds' close. */}
        <Icon name="plus" className="size-4 rotate-45" />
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
    <div ref={collect} className="flex flex-col gap-1.5">
      <span className="text-control-s">{label}</span>
      {films.length === 0 ? (
        <p className="text-caption text-fg-2">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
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
    rating === undefined ? 'sem nota' : starsLabel(rating),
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
// left out of the post.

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

/** One marked film of the saga, with the scale of its Nota. */
function SagaFilmRating({
  film,
  rating,
  onRate,
}: {
  film: SagaFilmRow
  rating: number | undefined
  onRate: (rating: number) => void
}) {
  return (
    <>
      <SessionCover
        poster={film.poster ?? null}
        title={film.title}
        sizes="160px"
        load="eager"
        className="w-40"
      />
      <p className="text-center text-title-s text-balance">{yearOf(film)}</p>
      {/* The digits' room on the left too: the stars stand centred. */}
      <div className="w-full max-w-94 pl-12">
        <StarScale
          label={SAGA_SHEET.rating(yearOf(film))}
          showLabel={false}
          value={rating ?? null}
          onRate={onRate}
        />
      </div>
    </>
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
        <SagaFilmRating
          film={film}
          rating={marks.ratings[film.id]}
          onRate={(n) => {
            marks.rate(film.id, n)
            onNext()
          }}
        />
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
// recorded in a notice above the covers. The screen hands it its readers.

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
        className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-md border-2 border-transparent p-1 text-left transition-[border-color] duration-(--duration-state) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-progress"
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
 * never the form around it. */
function SagaSearch({ list }: { list: ReturnType<typeof useSagaList> }) {
  return (
    <div className="flex flex-col gap-2">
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
    <div className="flex flex-col gap-2.5">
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
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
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
        <SessionButton
          type="button"
          onClick={list.reset}
          variant="link"
          className="self-start"
        >
          {SAGA_PICKER.famous}
        </SessionButton>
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
    <section aria-labelledby="sagas" className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1.5">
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
