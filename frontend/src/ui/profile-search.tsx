import { useId } from 'react'
import type { FollowSuggestion, ProfileMatch } from '@filmes/engine'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { PROFILE_SEARCH } from './follow.copy'

// Finding Perfis to follow on `/feed` (#929, map #919): a GET form
// (`?pessoa=`, so it works before the JavaScript) that searches the public
// Perfis by name or handle, and, while her Feed is empty, the Perfis of the
// Pessoas she shared a Sessão or a Casa with. Above a Feed with items it
// stays folded until she opens it or a search comes back. Each name opens
// the Perfil,
// where Seguir is. What comes in already passed the Visibilidade: a closed
// Perfil, a Bloqueio and a Pessoa without a Conta never show.

/** The shortest text the engine searches (`PROFILE_SEARCH_MIN`). */
const MIN_LETTERS = 2

type ProfileSearchProps = {
  /** The text searched; '' for none. */
  query: string
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
  /** Whether to show the suggestions: only on the empty Feed. */
  suggest: boolean
}

export function ProfileSearch({
  query,
  results,
  suggestions,
  suggest,
}: ProfileSearchProps) {
  const field = useId()
  const t = PROFILE_SEARCH
  return (
    <details
      open={suggest || query !== ''}
      className="group flex flex-col gap-lg"
    >
      <summary className="min-h-touch cursor-pointer content-center font-display text-title">
        <h2 className="inline">{t.title}</h2>
      </summary>
      <div className="flex flex-col gap-lg pt-lg">
        <form
          method="get"
          action="/feed"
          role="search"
          aria-label={t.search}
          className="flex flex-wrap items-end gap-sm"
        >
          <label
            htmlFor={field}
            className="flex min-w-0 flex-1 basis-[220px] flex-col gap-xs"
          >
            <span className="font-display text-field-label">{t.label}</span>
            <input
              id={field}
              type="search"
              name="pessoa"
              defaultValue={query}
              required
              minLength={MIN_LETTERS}
              autoComplete="off"
              className={`${FIELD} w-full`}
            />
          </label>
          <button
            type="submit"
            className={buttonVariants({ variant: 'commit' })}
          >
            {t.submit}
          </button>
        </form>
        {query !== '' && <Results query={query} results={results} />}
        {suggest && suggestions.length > 0 && (
          <div className="flex flex-col gap-sm">
            <h3 className="font-display text-row-title">
              {t.suggestions.title}
            </h3>
            <p className="text-meta text-ink-2">{t.suggestions.lead}</p>
            <ul aria-label={t.suggestions.title} className="flex flex-col">
              {suggestions.map((person) => (
                <PersonRow
                  key={person.handle}
                  person={person}
                  note={[
                    person.sessions > 0 &&
                      t.suggestions.sessions(person.sessions),
                    person.household && t.suggestions.household,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  )
}

function Results({
  query,
  results,
}: {
  query: string
  results: readonly ProfileMatch[]
}) {
  const t = PROFILE_SEARCH
  if (query.replace(/\s/g, '').length < MIN_LETTERS)
    return <p className="text-ink-2">{t.short}</p>
  if (results.length === 0) return <p className="text-ink-2">{t.none(query)}</p>
  return (
    <ul aria-label={t.results} className="flex flex-col">
      {results.map((person) => (
        <PersonRow
          key={person.handle}
          person={person}
          note={person.following ? t.following : ''}
        />
      ))}
    </ul>
  )
}

function PersonRow({
  person,
  note,
}: {
  person: { handle: string; name: string }
  note: string
}) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-md gap-y-xs border-t border-rule py-md">
      <a
        href={`/u/${encodeURIComponent(person.handle)}`}
        className="font-display text-row-title text-ink underline-offset-3 hover:underline"
      >
        {person.name}
      </a>
      <span className="text-meta text-ink-2">/u/{person.handle}</span>
      {note !== '' && <span className="text-meta text-ink-2">{note}</span>}
    </li>
  )
}
