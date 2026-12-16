import { viewerFilters } from './filter-fields'
import { type ComponentType, useCallback } from 'react'
import { ProfilePicker, type Film } from './screens'
import {
  DiscoveryFilters,
  discoveryStatus,
  useDiscovery,
  usePredictionRetry,
  type Discovery,
  type DiscoveryState,
  type Filters,
  type Option,
} from './discovery'

function address(
  person: string,
  filters?: Filters,
  film?: string,
  session?: string,
) {
  const params = new URLSearchParams({ pessoa: person })
  if (filters)
    params.set('explorar', new URLSearchParams(filters).toString() || 'todos')
  if (session) params.set('sessao', session)
  if (film) params.set('filme', film)
  return '/perfis?' + params.toString()
}

function GroupFields({
  attendees,
  chooser,
}: {
  attendees: string[]
  chooser: string
}) {
  return (
    <>
      <input type="hidden" name="escolha" value={chooser} />
      {attendees.map((id) => (
        <input key={id} type="hidden" name="pessoa" value={id} />
      ))}
    </>
  )
}

export function WebProfilePicker<T extends { person: string; name: string }>({
  profiles,
  choice,
  primary,
  secondary,
  children,
}: Pick<
  React.ComponentProps<typeof ProfilePicker<T>>,
  'profiles' | 'choice'
> & {
  primary: string
  secondary: string
  children: React.ReactNode
}) {
  return (
    <form
      method="post"
      action="/api/casa/escolher"
      className="flex flex-col items-start gap-4"
    >
      {children}
      <ProfilePicker
        profiles={profiles}
        choice={choice}
        mode={(title, toggle, active) => (
          <button
            type="button"
            onClick={toggle}
            aria-pressed={active}
            className={secondary}
          >
            {title}
          </button>
        )}
        submit={(title, group, chooser) => (
          <>
            <GroupFields
              attendees={group.map((p) => p.person)}
              chooser={chooser.person}
            />
            <button type="submit" className={primary}>
              {title}
            </button>
          </>
        )}
      />
    </form>
  )
}

type Selection = {
  chooser: string
  session: string
  viewers: readonly { person: string; name: string }[]
  shelves: readonly { slug: string; title: string; films: readonly Film[] }[]
  groupShelf?: boolean
  page?: Discovery | null
}

type BrowserProps = {
  selected: Selection
  person: string
  query?: string
  film?: string
  play: (film: string) => React.ReactNode
  refresh: () => Promise<void>
}

// Bind the host's design system once, keeping navigation and the POST protocol
// together for both shelf and filtered playback.
export function createWebDiscovery({
  Shelf,
  Detail,
  Alert,
  primary,
  chip,
  backClass,
  lookup,
}: {
  Shelf: ComponentType<{ films: readonly Film[]; href: (id: string) => string }>
  Detail: ComponentType<{ item: Film }>
  Alert: ComponentType<{ children: string }>
  primary: string
  chip: string
  backClass: string
  lookup: (person: string, field: string, query: string) => Promise<Option[]>
}) {
  const viewerNames = new Intl.ListFormat('pt-BR')
  function Browser({
    selected,
    person,
    query,
    film,
    play,
    refresh,
  }: BrowserProps) {
    const { session, viewers, shelves, page = null } = selected
    const names = viewerNames.format(viewers.map((v) => v.name))
    const first = viewers[0]!.person
    const applied =
      query && query !== 'todos'
        ? Object.fromEntries(new URLSearchParams(query))
        : {}
    const path =
      query !== undefined
        ? address(person, applied, undefined, session)
        : session
          ? '/perfis?sessao=' + encodeURIComponent(session)
          : address(first)
    const item = (page?.films ?? shelves.flatMap((row) => row.films)).find(
      (f) => f.id === film,
    )
    if (item)
      return (
        <>
          <a className={backClass} data-reload href={path}>
            {page ? 'Voltar a Explorar' : 'Voltar às sugestões'}
          </a>
          <Detail item={item} />
          {item.kind !== 'show' && <p>Quem está assistindo? {names}</p>}
          {item.kind !== 'show' && play(item.id)}
        </>
      )
    if (query !== undefined)
      return (
        <>
          <a
            className={backClass}
            data-reload
            href={
              selected.groupShelf
                ? '/perfis?sessao=' + encodeURIComponent(session)
                : address(person)
            }
          >
            Voltar às Prateleiras
          </a>
          <h1 className="text-display font-stretch-condensed">Explorar</h1>
          {page ? (
            <Explore
              key={query}
              chooser={selected.chooser}
              page={page}
              person={person}
              applied={applied}
              session={session}
              refresh={refresh}
            />
          ) : (
            <Alert>Não foi possível buscar agora.</Alert>
          )}
        </>
      )
    return (
      <>
        <a href="/perfis" data-reload className={backClass}>
          Trocar perfis
        </a>
        <h1 className="text-display font-stretch-condensed">
          {session ? 'Sugestões para ' + names : 'Prateleiras de ' + names}
        </h1>
        <a
          data-reload
          href={address(first, viewerFilters(viewers), undefined, session)}
          className={primary}
        >
          Explorar
        </a>
        {!shelves.length && <p>Ainda não há Prateleiras para este perfil.</p>}
        {shelves.map((row) => (
          <section key={row.slug} className="flex flex-col gap-3">
            <h2 className="text-title-m">{row.title}</h2>
            {session && !row.films.length && (
              <p>Não encontramos filmes para este grupo.</p>
            )}
            <Shelf films={row.films} href={(id) => path + '&filme=' + id} />
          </section>
        ))}
      </>
    )
  }

  function Explore({
    chooser,
    page,
    person,
    applied,
    session,
    refresh,
  }: {
    chooser: string
    page: Discovery
    person: string
    applied: Filters
    session: string
    refresh: () => Promise<void>
  }) {
    const state = useDiscovery(applied, page, (field, query) =>
      lookup(person, field, query),
    )
    const retry = useCallback(async () => {
      if (!applied.cursor) return refresh()
      const { cursor: _, ...first } = applied
      window.location.replace(address(person, first))
    }, [refresh, applied, person])
    usePredictionRetry(!!page.computing, retry)
    const { title, notice } = discoveryStatus(page)
    return (
      <>
        <ExploreForm
          chooser={chooser}
          person={person}
          groups={page.groups}
          state={state}
        />
        {notice && <Alert>{notice}</Alert>}
        <h2 className="text-title-m">{title}</h2>
        <Shelf
          films={page.films}
          href={(id) => address(person, applied, id, session)}
        />
        {page.next && (
          <a
            data-reload
            className={backClass}
            href={address(person, { ...applied, cursor: page.next })}
          >
            Mais resultados
          </a>
        )}
      </>
    )
  }
  function ExploreForm({
    chooser,
    person,
    groups,
    state,
  }: {
    person: string
    chooser: string
    groups: Discovery['groups']
    state: DiscoveryState
  }) {
    const { filters, change } = state
    const group =
      filters.grupo && filters.tipo !== 'serie'
        ? [person, ...filters.grupo.split(',')]
        : null
    return (
      <form
        className="flex flex-col gap-4"
        method="post"
        action="/api/casa/escolher"
        onSubmit={(event) => {
          if (group) return
          event.preventDefault()
          window.location.assign(address(person, filters))
        }}
      >
        {group && (
          <>
            <GroupFields
              attendees={group}
              chooser={group.includes(chooser) ? chooser : person}
            />
            <input
              type="hidden"
              name="explorar"
              value={new URLSearchParams(filters).toString()}
            />
          </>
        )}
        {!filters.grupo && (
          <input
            className="rounded-md border border-line bg-raised p-3"
            aria-label="Buscar um título"
            placeholder="Buscar um título"
            maxLength={100}
            value={filters.q ?? ''}
            onChange={(event) =>
              change({ ...filters, q: event.target.value, cursor: '' })
            }
          />
        )}
        <FilterButtons groups={groups} state={state} />
        <OptionSearch state={state} />
        <p>
          Um toque inclui, outro exclui e o terceiro remove um item da lista.
        </p>
        <button type="submit" className={primary}>
          Aplicar filtros
        </button>
      </form>
    )
  }

  function FilterButtons({
    groups,
    state,
  }: {
    groups: Discovery['groups']
    state: DiscoveryState
  }) {
    const { filters, active, open, change, found } = state
    return (
      <div className="flex flex-wrap gap-2">
        <DiscoveryFilters
          groups={groups}
          filters={filters}
          active={active}
          open={open}
          change={change}
          found={found}
          button={(key, text, action, on) => (
            <button
              type="button"
              key={key}
              aria-pressed={on}
              onClick={action}
              className={chip}
            >
              {text}
            </button>
          )}
        />
      </div>
    )
  }

  function OptionSearch({ state }: { state: DiscoveryState }) {
    const { lookup: searching, term, setTerm, submit, notice } = state
    if (!searching) return null
    return (
      <div className="flex flex-wrap gap-2">
        <input
          className="rounded-md border border-line bg-raised p-3"
          aria-label={searching.title}
          value={term}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
          }}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button type="button" className={backClass} onClick={() => submit()}>
          Buscar opções
        </button>
        {notice && <p role="status">{notice}</p>}
      </div>
    )
  }

  return Browser
}
