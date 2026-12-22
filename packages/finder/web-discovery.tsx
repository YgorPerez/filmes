import { canExpand, catalogSearch } from './title-search'
import { viewerFilters } from './filter-fields'
import {
  type ComponentType,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { ProfilePicker, type Film } from './screens'
import { START_TASTE, withProgress, homeRows, type HomeRow } from './home'
import { readLastViewers, rememberedViewers } from './last-viewers'
import { CHILD_BADGE, childRating, ratingWords, type Profile } from './client'
import {
  DiscoveryFilters,
  discoveryStatus,
  resultCount,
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

/** This browser's last choice lives in it, as the app's lives in the device. */
const LAST_VIEWERS = 'finder:last-viewers'

/** Leaving the Casa forgets it, as signing a device out does. */
export function forgetLastViewers() {
  try {
    localStorage.removeItem(LAST_VIEWERS)
  } catch {
    // Nothing stored where storage is refused.
  }
}

function storedViewers() {
  try {
    return localStorage.getItem(LAST_VIEWERS)
  } catch {
    return null
  }
}

/** Read once per page: a choice made in another tab never changes the
 * picker under someone's finger. */
const once = () => () => {}

function useLastViewers(household: string) {
  // The server has no browser to read: the picker hydrates without a last
  // choice and then reads this browser's.
  const stored = useSyncExternalStore(once, storedViewers, () => null)
  const last = useMemo(
    () => (stored ? readLastViewers(stored, household) : undefined),
    [stored, household],
  )
  return last
}

/** Remember only a choice that the Casa accepted, after every required PIN.
 * A cancelled challenge leaves this browser's previous suggestion intact. */
export function useRememberViewers(
  household: string,
  selected: Pick<Selection, 'viewers' | 'chooser'> | null,
) {
  useEffect(() => {
    if (!selected) return
    try {
      const choice = rememberedViewers(household, selected.viewers, {
        person: selected.chooser,
      })
      localStorage.setItem(LAST_VIEWERS, JSON.stringify(choice))
    } catch {
      // A browser that refuses storage starts on the first profile.
    }
  }, [household, selected])
}

export function WebProfilePicker<
  T extends {
    person: string
    name: string
    locked?: boolean
    child?: Profile['child']
  },
>({
  household,
  profiles,
  avatar,
  choiceClass,
  actorClass,
  primary,
  secondary,
  children,
}: {
  household: string
  profiles: readonly T[]
  avatar: (profile: T) => React.ReactNode
  choiceClass: string
  /** Quem escolhe: an outline that takes the chosen look when pressed,
   * so the group's submit stays the one velvet (#2731). */
  actorClass: string
  primary: string
  secondary: string
  children: React.ReactNode
}) {
  const last = useLastViewers(household)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!last) return
    form.current
      ?.querySelector<HTMLElement>('[data-last]')
      ?.focus({ preventScroll: true })
  }, [last])
  return (
    <form
      ref={form}
      method="post"
      action="/api/casa/escolher"
      className="flex flex-col items-start gap-4"
    >
      {children}
      <ProfilePicker
        key={last ? 'restored' : 'plain'}
        profiles={profiles}
        last={last}
        actor={(profile, title, active, select) => (
          <button
            key={profile.person}
            type="button"
            aria-label={title}
            aria-pressed={active}
            onClick={select}
            className={actorClass}
          >
            {active ? '✓ ' : ''}
            {profile.name}
          </button>
        )}
        choice={(profile, { selected, chooser, preferred, toggle }) => {
          const { person, name, locked } = profile
          const content = (
            <>
              <span aria-hidden="true">{avatar(profile)}</span>
              <span>
                {name}
                {locked ? ' · PIN' : ''}
              </span>
              {profile.child && <ChildBadge rating={profile.child.maxRating} />}
              {selected !== undefined && (
                <span
                  aria-hidden="true"
                  className={
                    chooser
                      ? 'rounded-round bg-brand px-2 text-caption text-on-brand'
                      : selected
                        ? 'text-caption text-brand-ink'
                        : 'text-caption text-fg-2'
                  }
                >
                  {chooser ? 'Escolhe' : selected ? '✓ Junto' : 'Incluir'}
                </span>
              )}
            </>
          )
          return selected === undefined ? (
            <a
              key={person}
              className={choiceClass}
              data-reload
              data-last={preferred && last ? '' : undefined}
              href={address(person)}
            >
              {content}
            </a>
          ) : (
            <button
              key={person}
              className={choiceClass}
              type="button"
              aria-pressed={selected}
              onClick={toggle}
            >
              {content}
            </button>
          )
        }}
        hint={(text) => (
          <p role="status" className="text-body-m text-fg-2">
            {text}
          </p>
        )}
        mode={(title, toggle) => (
          <button type="button" onClick={toggle} className={secondary}>
            {title}
          </button>
        )}
        submit={(title, group, chooser, preferred) => (
          <>
            <GroupFields
              attendees={group.map((p) => p.person)}
              chooser={chooser.person}
            />
            <button
              type="submit"
              className={primary}
              data-last={preferred ? '' : undefined}
            >
              {title}
            </button>
          </>
        )}
      />
    </form>
  )
}

type HomeFilm = Film & { position?: number; trailer?: string | null }

/** "Infantil" by a child's name (#1957); on the picker the reader also
 * hears her limit. */
function ChildBadge({ rating }: { rating?: string }) {
  return (
    <span className="rounded-sm bg-mark px-2 text-overline text-on-mark">
      {CHILD_BADGE}
      {rating && (
        <span className="sr-only">, classificação {ratingWords(rating)}</span>
      )}
    </span>
  )
}

type Selection = {
  chooser: string
  session: string
  viewers: readonly Pick<Profile, 'person' | 'name' | 'child'>[]
  shelves: readonly { slug: string; title: string; films: readonly Film[] }[]
  /** The home's progress and, in a group, its recommendation (#1953). */
  home?: {
    invite?: boolean
    unfinished?: readonly HomeFilm[]
    group?: readonly HomeFilm[]
  }
  groupShelf?: boolean
  page?: Discovery | null
}

/** Where the home's bar leads: Explorar, with the viewers already in its
 * filters, and back to "Quem vai assistir?". */
export function homeLinks(selected: Selection) {
  const { viewers, session } = selected
  const first = viewers[0]!.person
  return {
    today: address(first, undefined, undefined, session),
    explore: address(first, viewerFilters(viewers), undefined, session),
  }
}

export type HomeProps = {
  attendees?: readonly string[]
  rows: readonly HomeRow<HomeFilm>[]
  href: (id: string) => string
  heading: string
  empty: React.ReactNode
}

/** The line that says what a child among who watches keeps the Finder to
 * (#1957); nothing without one. */
function ChildLimit({ viewers }: { viewers: Selection['viewers'] }) {
  const rating = childRating(viewers)
  if (!rating) return null
  return (
    <p className="flex flex-wrap items-center gap-2">
      <ChildBadge />
      {viewers.length > 1 ? 'Com uma criança no grupo, só' : 'Só'} títulos com
      classificação {ratingWords(rating)}.
    </p>
  )
}

type BrowserProps = {
  selected: Selection
  person: string
  query?: string
  film?: string
  play: (film: Film) => React.ReactNode
  refresh: () => Promise<void>
}

// Bind the host's design system once, keeping navigation and the POST protocol
// together for both shelf and filtered playback.
export function createWebDiscovery({
  Home,
  Shelf,
  Detail,
  Alert,
  primary,
  TriChip,
  useTotal,
  chip,
  backClass,
  lookup,
}: {
  Home: ComponentType<HomeProps>
  Shelf: ComponentType<{ films: readonly Film[]; href: (id: string) => string }>
  Detail: ComponentType<{ item: Film }>
  Alert: ComponentType<{ children: string }>
  primary: string
  TriChip: ComponentType<{
    label: string
    state: 'none' | 'include' | 'exclude'
    onCycle: () => void
  }>
  useTotal: (person: string, filters: Filters) => number | null
  chip: string
  backClass: string
  lookup: (person: string, field: string, query: string) => Promise<Option[]>
}) {
  function back(href: string, label: string) {
    return (
      <a className={backClass} data-reload href={href}>
        {label}
      </a>
    )
  }
  const viewerNames = new Intl.ListFormat('pt-BR')
  function Browser({
    selected,
    person,
    query,
    film,
    play,
    refresh,
  }: BrowserProps) {
    const [skipped, skip] = useState<string>()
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
    const { unfinished = [], group } = selected.home ?? {}
    const found = (
      page?.films ?? [
        ...(group ?? []),
        ...shelves.flatMap((row) => row.films),
        ...unfinished,
      ]
    ).find((f) => f.id === film)
    const item = found && withProgress(found, unfinished)
    if (item)
      return (
        <>
          {back(path, page ? 'Voltar a Explorar' : 'Voltar às sugestões')}
          <Detail item={item} />
          <p>Quem está assistindo? {names}</p>
          <ChildLimit viewers={viewers} />
          {play(item)}
        </>
      )
    if (query !== undefined)
      return (
        <>
          {back(
            selected.groupShelf
              ? '/perfis?sessao=' + encodeURIComponent(session)
              : address(person),
            'Voltar às Prateleiras',
          )}
          <h1 className="text-display font-stretch-condensed">Explorar</h1>
          {page ? (
            <Explore
              key={query}
              chooser={selected.chooser}
              page={{
                ...page,
                films: page.films.map((f) => withProgress(f, unfinished)),
              }}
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
        {childRating(viewers) && (
          <div className="px-4 pb-4 sm:px-8 lg:px-12">
            <ChildLimit viewers={viewers} />
          </div>
        )}
        {selected.home?.invite && skipped !== selected.chooser && (
          <section className="mx-4 flex flex-col items-start gap-2 rounded-md bg-raised p-4">
            <h2 className="text-title-m">{START_TASTE.title}</h2>
            <p className="text-body-m text-fg-2">{START_TASTE.text}</p>
            <button
              type="button"
              className={backClass}
              onClick={() => skip(selected.chooser)}
            >
              {START_TASTE.dismiss}
            </button>
          </section>
        )}
        <Home
          attendees={session ? viewers.map((v) => v.name) : undefined}
          rows={homeRows({
            shelves,
            unfinished,
            group,
            chooser: viewers.find((v) => v.person === selected.chooser)?.name,
          })}
          href={(id) => path + '&filme=' + id}
          heading={
            session ? 'Sugestões para ' + names : 'Prateleiras de ' + names
          }
          empty={
            <p>
              {session
                ? 'Não encontramos filmes para este grupo.'
                : 'Ainda não há Prateleiras para este perfil.'}
              <a data-reload href={path} className={backClass}>
                Tentar novamente
              </a>
            </p>
          }
        />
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
        {canExpand(applied, page) && (
          <CatalogSearch person={person} chooser={chooser} applied={applied} />
        )}
        <Shelf
          films={page.films}
          href={(id) => address(person, applied, id, session)}
        />
        {page.next &&
          back(
            address(person, { ...applied, cursor: page.next }),
            'Mais resultados',
          )}
      </>
    )
  }
  function CatalogSearch({
    person,
    chooser,
    applied,
  }: {
    person: string
    chooser: string
    applied: Filters
  }) {
    const filters = catalogSearch(applied)
    const label = 'Buscar em todo o catálogo'
    if (!filters.grupo || filters.tipo === 'serie')
      return back(address(person, filters), label)
    const attendees = [person, ...filters.grupo.split(',')]
    return (
      <form method="post" action="/api/casa/escolher">
        <GroupFields
          attendees={attendees}
          chooser={attendees.includes(chooser) ? chooser : person}
        />
        <input
          type="hidden"
          name="explorar"
          value={new URLSearchParams(filters).toString()}
        />
        {/* An outline, as the same search without a group: Aplicar filtros
            above is the screen's one velvet (#2731). */}
        <button type="submit" className={backClass}>
          {label}
        </button>
      </form>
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
    const total = useTotal(person, filters)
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
        <div className="flex flex-wrap gap-2">
          <DiscoveryFilters
            groups={groups}
            {...state}
            button={(key, text, action, on, state) =>
              state ? (
                <TriChip
                  key={key}
                  label={text}
                  onCycle={action}
                  state={state}
                />
              ) : (
                <button
                  type="button"
                  key={key}
                  aria-pressed={on}
                  onClick={action}
                  className={chip}
                >
                  {text}
                </button>
              )
            }
          />
        </div>

        {optionSearch(state)}
        <p>
          Toque de novo para desmarcar. Ative Excluir para deixar opções de
          fora.
        </p>
        {total !== null && <p role="status">{resultCount(total)}</p>}
        <button type="submit" className={primary}>
          Aplicar filtros
        </button>
      </form>
    )
  }

  function optionSearch(state: DiscoveryState) {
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
