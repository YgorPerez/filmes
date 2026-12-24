import {
  FIND_PEOPLE,
  MAX_LETTERS,
  sharedWith,
  typing,
} from '@filmes/finder/find-people'
import type { ProfileSearchView } from '@filmes/finder/social-views'
import { useEffect, useState, type ReactNode } from 'react'
import { followSubmit } from '#/content/follow'
import { AppLink, Button } from './ds/button'
import { LinkList } from './ds/link-list'
import { Alert } from './ds/notice'
import { SocialPage } from './feed'
import { FriendInvitePanel } from './friend-invite'
import { PostAnswers, ValidatedForm } from './post-form'
import { SearchField } from './search-field'
import { TAB_LANDINGS } from './tab-landings'

// Adicionar amigos (#929, #3200): one page of Amigos (`/amigos?pessoa=`), a search that answers as she types and,
// before it, who is in her Sessões and Casas, each with Seguir on the row. The same suggestions show over the Feed
// while she follows few. What comes in already passed the Visibilidade: a closed Perfil, a Bloqueio and a Pessoa
// without a Conta never show.

/** She followed the Perfil at `handle` (`on`), or stopped. */
type OnFollow = (handle: string, on: boolean) => void

export type FindPeopleProps = {
  /** The text searched; '' for the suggestions. */
  query: string
  /** The last answer; none when nothing could be read. */
  view: ProfileSearchView | null
  /** The answer to `query` is still on its way. */
  pending: boolean
  failed: boolean
  retry: () => void
  onLook: (query: string) => void
  onFollow: OnFollow
  /** Her invite (#3201), while she is not searching. */
  invite?: ReactNode
}

export function FindPeopleScreen({
  query,
  onLook,
  view,
  pending,
  failed,
  retry,
  onFollow,
  invite,
}: FindPeopleProps) {
  const [typed] = useState(() => typing(onLook))
  useEffect(() => typed.stop, [typed])
  return (
    <SocialPage
      title={FIND_PEOPLE.title}
      back={{ href: '/amigos', label: TAB_LANDINGS.friends.title }}
    >
      <form
        action="/amigos"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          const text = new FormData(event.currentTarget).get('pessoa')
          typed.now(typeof text === 'string' ? text : '')
        }}
      >
        <SearchField
          name="pessoa"
          label={FIND_PEOPLE.label}
          defaultValue={query}
          maxLength={MAX_LETTERS}
          enterKeyHint="search"
          onChange={(event) => typed.type(event.currentTarget.value)}
        />
      </form>
      {query === '' && (invite ?? <FriendInvitePanel />)}
      {failed && (
        <div className="flex flex-col items-start gap-3">
          <Alert>{FIND_PEOPLE.failed}</Alert>
          <Button variant="secondary" onClick={retry}>
            {FIND_PEOPLE.retry}
          </Button>
        </div>
      )}
      {view && (
        <div aria-busy={pending}>
          <Found view={view} onFollow={onFollow} />
        </div>
      )}
    </SocialPage>
  )
}

/** What the text found, or the suggestions. */
function Found({
  view,
  onFollow,
}: {
  view: ProfileSearchView
  onFollow: OnFollow
}) {
  const { query, results } = view
  if (query === '') return <Suggestions view={view} onFollow={onFollow} />
  if (results.length === 0)
    return (
      <p role="status" className="text-body-m text-fg-2">
        {FIND_PEOPLE.none(query)}
      </p>
    )
  return (
    <LinkList title={FIND_PEOPLE.results} items={[]}>
      {results.map((person) => (
        <PersonRow
          key={person.handle}
          person={person}
          hint={`/u/${person.handle}`}
          onFollow={onFollow}
        />
      ))}
    </LinkList>
  )
}

function Suggestions({
  view: { suggestions },
  onFollow,
}: {
  view: ProfileSearchView
  onFollow: OnFollow
}) {
  if (suggestions.length === 0) return null
  return (
    <LinkList title={FIND_PEOPLE.suggestions} items={[]}>
      {suggestions.map((person) => (
        <PersonRow
          key={person.handle}
          person={person}
          hint={sharedWith(person)}
          onFollow={onFollow}
        />
      ))}
    </LinkList>
  )
}

/** The suggestions over the Feed, while she follows few (`suggests`). */
export function FeedSuggestions({
  view,
  onFollow,
}: {
  view: ProfileSearchView
  onFollow: OnFollow
}) {
  return (
    <div className="pt-2 pb-4">
      <Suggestions view={view} onFollow={onFollow} />
    </div>
  )
}

/** Someone to follow: her name to her Perfil, and Seguir beside it. */
function PersonRow({
  person: { handle, name, following = false },
  hint,
  onFollow,
}: {
  person: { handle: string; name: string; following?: boolean }
  hint: string
  onFollow: OnFollow
}) {
  const [refused, setRefused] = useState(false)
  const path = `/u/${encodeURIComponent(handle)}`
  return (
    <li className="flex flex-wrap items-center pr-3 not-first:border-t not-first:border-line">
      <AppLink
        href={path}
        className="flex min-h-14 min-w-0 flex-1 flex-col justify-center px-4 py-2.5 text-fg no-underline hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="text-title-s wrap-anywhere">{name}</span>
        <span className="mt-0.5 text-caption text-fg-2">{hint}</span>
      </AppLink>
      <PostAnswers
        onAnswer={(to) => {
          const answer = new URL(to, location.origin).searchParams.get('seguir')
          // Anywhere else: her login ended.
          if (answer === null) return false
          setRefused(answer === 'falha')
          if (answer !== 'falha') onFollow(handle, !following)
          return true
        }}
      >
        <ValidatedForm
          submit={followSubmit}
          values={{ acao: following ? 'deixar' : 'seguir' }}
          action={`${path}/seguir`}
        >
          {(busy) => (
            <Button
              type="submit"
              size="compact"
              variant={following ? 'neutral' : 'secondary'}
              icon={following ? 'check' : undefined}
              aria-label={FIND_PEOPLE.action(name, following)}
              aria-disabled={busy}
            >
              {following ? FIND_PEOPLE.following : FIND_PEOPLE.follow}
            </Button>
          )}
        </ValidatedForm>
      </PostAnswers>
      {refused && (
        <div className="basis-full px-4 pb-3">
          <Alert>{FIND_PEOPLE.refused}</Alert>
        </div>
      )}
    </li>
  )
}
