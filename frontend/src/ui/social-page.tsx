import type { FollowSuggestion, ProfileMatch } from '@filmes/engine'
import { buttonClass } from './ds/button-class'
import { TextField } from './ds/field'
import { LinkList } from './ds/link-list'
import { PROFILE_SEARCH } from './social-labels'
import { AppLink } from './ds/button'
import type { ReactNode } from 'react'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'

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

// The frame of every screen under Amigos (#993, map #985): the design
// system's canvas, the 720px column with the 16px gutter, the way back on
// a screen one step down (a Perfil's followers go back to the Perfil), the
// title set condensed, a line under it, then the screen. While its data
// comes, `busy` tells the screen reader once, and the screen draws its own
// skeleton in place of what it waits for.

export function SocialPage({
  title,
  lead,
  back,
  busy = false,
  aside,
  head,
  children,
}: {
  title: ReactNode
  /** One line under the title. */
  lead?: ReactNode
  /** The screen one step up: a Perfil, Amigos. */
  back?: { href: string; label: string }
  busy?: boolean
  /** Beside the title, at its right (a Perfil's count of films). */
  aside?: ReactNode
  /** A head of its own in place of the title, the way back and `aside`:
   * Explorar's tabs over Chegou (#1478), whose current tab names it. */
  head?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-3 pb-10 min-[900px]:pt-8"
      >
        {head}
        <header
          className={cx(
            'flex flex-col gap-1',
            back === undefined && head === undefined && 'pt-3',
            head !== undefined && '-mt-3',
          )}
        >
          {head === undefined && back && (
            <AppLink
              href={back.href}
              data-back=""
              className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <Icon name="back" size={20} />
              {back.label}
            </AppLink>
          )}
          {head === undefined && (
            <div className="flex items-start justify-between gap-3">
              <h1 className="min-w-0 text-display text-balance break-words font-stretch-condensed min-[900px]:text-display-wide">
                {title}
              </h1>
              {aside}
            </div>
          )}
          {lead && (
            <div className="text-body-m text-pretty text-fg-2">{lead}</div>
          )}
          {busy && <p className="sr-only">Carregando…</p>}
        </header>
        {children}
      </main>
    </div>
  )
}
