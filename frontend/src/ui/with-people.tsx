import type { EntityMatch } from '@filmes/engine'
import { useCallback, useEffect, useState } from 'react'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { searchCatalog } from './kit/film-search'
import { useHydrated } from './kit/fetch-form'
import { Icon } from './kit/icon'
import { Alert } from './kit/status'
import { useLiveSearch } from './kit/live-search'
import { TextField } from './person-parts'
import { WITH_PEOPLE } from './with-people.copy'

// "Com" (#650): the people of the Com fulano (`withPeople`). With the
// JavaScript, a search of the Catálogo's people whose result, picked, is a
// chip over the field the form posts (`com`, the QIDs by comma). Before
// it, a field of QIDs, as the server reads it.

/** The Catálogo's people for what the Dono types. */
const searchPeople = (text: string) => searchCatalog(text, 'people')

/** A person "Com" took: her QID, and her name once known. */
type Chosen = { readonly id: string; readonly label?: string }

/** The people chosen, from the QIDs the form came with. */
function useChosen(initial: readonly string[]) {
  const [chosen, setChosen] = useState<readonly Chosen[]>(() =>
    initial.map((id) => ({ id })),
  )
  const take = (person: Chosen) =>
    setChosen((people) =>
      people.some((p) => p.id === person.id) ? people : [...people, person],
    )
  const drop = (id: string) =>
    setChosen((people) => people.filter((p) => p.id !== id))
  const name = useCallback(
    (id: string, label: string) =>
      setChosen((people) =>
        people.map((p) => (p.id === id ? { id, label } : p)),
      ),
    [],
  )
  return { chosen, take, drop, name }
}

/** Looks up by QID the names of the people that came without one. */
function useNames(
  people: readonly Chosen[],
  onName: (id: string, label: string) => void,
) {
  const unknown = people
    .filter((p) => p.label === undefined)
    .map((p) => p.id)
    .join(',')
  useEffect(() => {
    if (unknown === '') return
    const stale = new AbortController()
    for (const id of unknown.split(','))
      searchCatalog(id, 'people').then(
        (answer) => {
          const found =
            answer && 'found' in answer
              ? answer.found.people.find((p) => p.id === id)
              : undefined
          if (!stale.signal.aborted && found) onName(id, found.label)
        },
        () => undefined,
      )
    return () => stale.abort()
  }, [unknown, onName])
}

/** The field "Com" in a form that posts: `initial` are the QIDs it starts
 * with (the name page's "Nova Sessão com", a draft, the Session edited). */
export function WithPeople({ initial = [] }: { initial?: readonly string[] }) {
  const live = useHydrated()
  if (!live)
    return (
      <TextField
        name="com"
        label={WITH_PEOPLE.label}
        hint={WITH_PEOPLE.hint}
        pattern="Q[0-9]+(, *Q[0-9]+)*"
        defaultValue={initial.join(', ') || undefined}
      />
    )
  return <LiveWithPeople initial={initial} />
}

function LiveWithPeople({ initial }: { initial: readonly string[] }) {
  const people = useChosen(initial)
  useNames(people.chosen, people.name)
  const search = useLiveSearch(true, '', null, searchPeople)
  const take = (person: Chosen) => {
    people.take(person)
    search.fill('')
  }
  return (
    <div className="flex flex-col gap-sm">
      <input
        type="hidden"
        name="com"
        value={people.chosen.map((p) => p.id).join(',')}
      />
      <FieldLabel label={WITH_PEOPLE.label}>
        <input
          type="search"
          value={search.query}
          placeholder={WITH_PEOPLE.search}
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
      {search.answer &&
        ('refused' in search.answer ? (
          <Alert>{CATALOG_SEARCH.refusals[search.answer.refused]}</Alert>
        ) : (
          <PeopleFound people={search.answer.found.people} onPick={take} />
        ))}
      <ChosenPeople people={people.chosen} onRemove={people.drop} />
    </div>
  )
}

/** The people the search found, each a row that picks her. */
function PeopleFound({
  people,
  onPick,
}: {
  people: readonly EntityMatch[]
  onPick: (person: Chosen) => void
}) {
  if (people.length === 0)
    return (
      <p role="status" className="text-meta text-ink-2">
        {CATALOG_SEARCH.none}
      </p>
    )
  return (
    <ul className="flex flex-col overflow-hidden rounded-field border border-rule bg-surface">
      {people.map((person) => (
        <li key={person.id} className="border-rule not-first:border-t">
          <button
            type="button"
            aria-label={CATALOG_SEARCH.pickLabel(person.label)}
            onClick={() => onPick({ id: person.id, label: person.label })}
            className="flex min-h-touch w-full cursor-pointer flex-col items-start justify-center gap-0.5 px-lg py-sm text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <span className="font-semibold">{person.label}</span>
            <span className="text-meta text-ink-2">
              {[
                person.links.map((l) => CATALOG_SEARCH.links[l]).join(', '),
                CATALOG_SEARCH.films(person.filmCount),
              ].join(' · ')}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The people chosen, each a chip with its × to let her go. */
function ChosenPeople({
  people,
  onRemove,
}: {
  people: readonly Chosen[]
  onRemove: (id: string) => void
}) {
  if (people.length === 0)
    return <p className="text-meta text-ink-2">{WITH_PEOPLE.none}</p>
  return (
    <ul className="flex flex-wrap gap-sm">
      {people.map((person) => {
        const label = person.label ?? person.id
        return (
          <li
            key={person.id}
            className="flex items-center gap-xs rounded-pill border border-rule bg-surface-2 py-1 pr-1 pl-3"
          >
            <span>{label}</span>
            <button
              type="button"
              aria-label={WITH_PEOPLE.remove(label)}
              onClick={() => onRemove(person.id)}
              className="flex size-touch cursor-pointer items-center justify-center rounded-pill text-ink-2"
            >
              <Icon name="plus" className="size-[16px] rotate-45" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
