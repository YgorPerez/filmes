import type { FollowSuggestion, ProfileMatch } from '@filmes/engine'
import { buttonClass } from './ds/button-class'
import { TextField } from './ds/field'
import { LinkList } from './ds/link-list'
import { PROFILE_SEARCH } from './follow.copy'

// Finding Perfis to follow (#929, map #919; on the design system in #993):
// a GET form to `/feed` or `/amigos` (`?pessoa=`, so it works before the JavaScript)
// that searches the public Perfis by name or handle, and, while her Feed
// is empty, the Perfis of the Pessoas she shared a Sessão or a Casa with.
// The box is always open: it is the first thing to do on an empty Feed,
// and one line on a full one. Each name opens the Perfil, where Seguir is.
// What comes in already passed the Visibilidade: a closed Perfil, a
// Bloqueio and a Pessoa without a Conta never show.

/** The shortest text the engine searches (`PROFILE_SEARCH_MIN`). */
const MIN_LETTERS = 2

type ProfileSearchProps = {
  /** The text searched; '' for none. */
  query: string
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
  /** Whether to show the suggestions: only on the empty Feed. */
  suggest: boolean
  /** Where the search goes: the Feed, or Amigos, which shows it (#1456). */
  action?: string
}

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

export function ProfileSearch({
  query,
  results,
  suggestions,
  suggest,
  action = '/feed',
}: ProfileSearchProps) {
  const t = PROFILE_SEARCH
  return (
    <section aria-label={t.title} className="flex flex-col gap-4">
      <form
        method="get"
        action={action}
        role="search"
        aria-label={t.search}
        className="flex items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <TextField
            type="search"
            name="pessoa"
            label={t.label}
            icon="search"
            defaultValue={query}
            required
            minLength={MIN_LETTERS}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className={buttonClass({
            variant: 'secondary',
            className: 'min-h-12',
          })}
        >
          {t.submit}
        </button>
      </form>
      {query !== '' && <Results query={query} results={results} />}
      {suggest && suggestions.length > 0 && (
        <div className="flex flex-col gap-1">
          <LinkList
            title={t.suggestions.title}
            items={suggestions.map((person) => ({
              href: perfil(person.handle),
              label: person.name,
              hint: [
                person.sessions > 0 && t.suggestions.sessions(person.sessions),
                person.household && t.suggestions.household,
              ]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
        </div>
      )}
    </section>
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
    return <p className="text-body-m text-fg-2">{t.short}</p>
  if (results.length === 0)
    return <p className="text-body-m text-fg-2">{t.none(query)}</p>
  return (
    <LinkList
      title={t.results}
      items={results.map((person) => ({
        href: perfil(person.handle),
        label: person.name,
        hint: `/u/${person.handle}`,
        ...(person.following && { aside: t.following }),
      }))}
    />
  )
}
