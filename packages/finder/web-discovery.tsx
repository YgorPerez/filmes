import { EXPLORE_WORDS } from './explore-words'
import { canExpand, catalogSearch, clearGallery } from './title-search'
import { viewerFilters } from './filter-fields'
import { groupKind } from './kind-choices'
import {
  Fragment,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { Film } from './screens'
import { actorTitle, useGroupAhead, useViewerChoice } from './viewer-choice'
import { START_TASTE, withProgress, homeRows, type HomeRow } from './home'
import {
  readLastViewers,
  rememberedViewers,
  type LastViewers,
} from './last-viewers'
import { childRating, groupAhead, ratingWords, type Profile } from './client'
import { CHILD_BADGE } from './words'
import {
  discoveryStatus,
  usePredictionRetry,
  type Discovery,
  type Filters,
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

/** Who watches with `person` under `filters`, and who chose. A group's
 * Recomendação is a Session of its own, which the Casa opens on a POST; the
 * rest, null here, is an address. */
function groupChoice(person: string, filters: Filters, chooser: string) {
  if (!filters.grupo || groupKind(filters) === 'serie') return null
  const attendees = [person, ...filters.grupo.split(',')]
  return {
    attendees,
    chooser: attendees.includes(chooser) ? chooser : person,
  }
}

/** Opens Explorar with `filters`. */
function openExplore(person: string, filters: Filters, chooser: string) {
  const group = groupChoice(person, filters, chooser)
  if (!group) {
    window.location.assign(address(person, filters))
    return
  }
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/api/casa/escolher'
  const fields = [
    ['escolha', group.chooser],
    ...group.attendees.map((id) => ['pessoa', id]),
    ['explorar', new URLSearchParams(filters).toString()],
  ]
  for (const [name, value] of fields) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name!
    input.value = value!
    form.append(input)
  }
  document.body.append(form)
  form.submit()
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

/** Whether the page answers presses yet: not in the server's HTML. */
const useHydrated = () =>
  useSyncExternalStore(
    once,
    () => true,
    () => false,
  )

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

/** The host's own button, in the looks this page asks for. */
type HostButton = ComponentType<
  ComponentProps<'button'> & {
    variant?: 'primary' | 'secondary' | 'quiet' | 'choice'
  }
>

/** Has the server make Início of `viewers` while they are on the picker
 * (#4902), as the app does. */
function prepareGroup(viewers: readonly PickerProfile[]) {
  const asked = groupAhead(viewers)
  if (!asked) return
  // Nobody waits for it: when it fails, Continuar has its own made and says
  // why, and the server's log has this one's reason.
  void fetch('/api/casa/preparar', {
    method: 'POST',
    body: JSON.stringify(asked),
  }).catch(() => undefined)
}

type PickerProfile = {
  person: string
  name: string
  locked?: boolean
  child?: Profile['child']
}

type PickerProps<T> = {
  household: string
  profiles: readonly T[]
  /** Ready to choose several, from the face's menu (#3674). */
  group?: boolean
  avatar: (profile: T) => ReactNode
  Button: HostButton
  /** What a profile's button adds to its look, and the whole look of the
   * link it is for one viewer alone. */
  tile: string
  tileLink: string
  children: ReactNode
}

export function WebProfilePicker<T extends PickerProfile>({
  household,
  children,
  ...look
}: PickerProps<T>) {
  const last = useLastViewers(household)
  const form = useRef<HTMLFormElement>(null)
  const [sent, setSent] = useState(false)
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
      onSubmit={() => setSent(true)}
    >
      {children}
      <Choices
        key={last ? 'restored' : 'plain'}
        last={last}
        sent={sent}
        {...look}
      />
    </form>
  )
}

/** The faces, the action that changes them and, in a group, who chooses. */
function Choices<T extends PickerProfile>({
  profiles,
  last,
  group: together,
  avatar,
  Button,
  tile,
  tileLink,
  sent,
}: Omit<PickerProps<T>, 'household' | 'children'> & {
  last?: LastViewers
  /** She went on: her Sessão is being opened. */
  sent: boolean
}) {
  const picker = useViewerChoice(profiles, last, together)
  const { title, group, restored, focus, toggle, hint, ready, mode } = picker
  useGroupAhead(picker, sent ? undefined : prepareGroup)
  const hydrated = useHydrated()
  const before = last?.people.length === 1 ? last.people[0] : undefined
  return (
    <>
      <h1 className="text-display font-stretch-condensed sm:self-center">
        {title}
      </h1>
      <div
        className="flex flex-wrap justify-center gap-x-3 gap-y-5 self-center data-pairs:max-w-[17.75rem] sm:data-pairs:max-w-none"
        data-pairs={profiles.length <= 4 ? '' : undefined}
      >
        {profiles.map((profile) => {
          const { person } = profile
          const selected = group?.some((p) => p.person === person)
          const face = (
            <FaceWords
              profile={profile}
              avatar={avatar(profile)}
              last={person === before}
              place={
                group &&
                (group[0]?.person === person
                  ? 'chooser'
                  : selected
                    ? 'in'
                    : 'out')
              }
            />
          )
          return group ? (
            <Button
              key={person}
              variant="quiet"
              className={tile}
              aria-pressed={selected}
              onClick={() => toggle(profile)}
            >
              {face}
            </Button>
          ) : (
            <a
              key={person}
              className={tileLink}
              data-reload
              data-last={focus === person && last ? '' : undefined}
              href={address(person)}
            >
              {face}
            </a>
          )
        })}
      </div>
      {mode && (
        // Only the page answers this one: a press before it hydrates would
        // be lost, with nothing said (#3100).
        <Button
          variant="secondary"
          className="self-center"
          disabled={!hydrated}
          onClick={mode.toggle}
        >
          {mode.title}
        </Button>
      )}
      {group && (
        <div className="sticky bottom-0 flex flex-col gap-3 self-stretch border-t border-line bg-canvas py-3 sm:items-center">
          {ready && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="pr-1 text-body-m text-fg-2">Quem escolhe</span>
              {ready.actors.map((profile) => (
                // An outline that takes the chosen look when pressed, so the
                // group's submit stays the one velvet (#2731).
                <Button
                  key={profile.person}
                  variant="choice"
                  aria-label={actorTitle(profile)}
                  aria-pressed={profile === ready.chooser}
                  onClick={() => ready.choose(profile)}
                >
                  {profile === ready.chooser ? '✓ ' : ''}
                  {profile.name}
                </Button>
              ))}
            </div>
          )}
          <p role="status" className="text-body-m text-fg-2">
            {hint}
          </p>
          {ready && (
            <>
              <GroupFields
                attendees={group.map((p) => p.person)}
                chooser={ready.chooser.person}
              />
              <Button type="submit" data-last={restored ? '' : undefined}>
                {ready.submit}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  )
}

/** A profile's face with her name under it, as in the app
 * (`profile-face.tsx`): a ring for last time's and for the group, and one
 * quiet line for the rest. */
function FaceWords({
  profile,
  avatar,
  last,
  place,
}: {
  profile: PickerProfile
  avatar: ReactNode
  last: boolean
  place?: 'out' | 'in' | 'chooser'
}) {
  const marked = place ? place !== 'out' : last
  // The page says who chooses, and last time's link takes the focus: a
  // screen reader hears those there.
  const facts = [
    place === 'chooser' && (
      <span key="chooser" aria-hidden="true" className="text-brand-ink">
        Escolhe
      </span>
    ),
    profile.child && (
      <span key="child">
        {CHILD_BADGE}
        <span className="sr-only">
          , classificação {ratingWords(profile.child.maxRating)}
        </span>
      </span>
    ),
    profile.locked && <span key="pin">PIN</span>,
    last && !place && (
      <span key="last" aria-hidden="true">
        Última vez
      </span>
    ),
  ].filter((fact) => !!fact)
  return (
    <>
      <span
        aria-hidden="true"
        className={
          'relative rounded-full border-3 p-0.75 ' +
          (marked ? 'border-brand' : 'border-transparent')
        }
      >
        <span className={place === 'out' ? 'block opacity-60' : 'block'}>
          {avatar}
        </span>
        {place && (
          <span
            className={
              'absolute right-0 bottom-0 flex size-7 items-center justify-center rounded-full border-2 text-title-s ' +
              (marked
                ? 'border-brand bg-brand-tint text-fg'
                : 'border-line-strong bg-canvas')
            }
          >
            {marked && '✓'}
          </span>
        )}
      </span>
      <span className="text-title-s text-fg wrap-anywhere">{profile.name}</span>
      {facts.length > 0 && (
        <span className="text-caption text-fg-2">
          {facts.map((fact, index) => (
            <Fragment key={fact.key}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              {fact}
            </Fragment>
          ))}
        </span>
      )}
    </>
  )
}

type HomeFilm = Film & { position?: number; trailer?: string | null }

/** "Infantil" over a child's page (#1957), neutral as in the app: amber is
 * what the app thinks of a film. */
function ChildBadge() {
  return (
    <span className="rounded-sm bg-sunken px-2 text-overline text-fg">
      {CHILD_BADGE}
    </span>
  )
}

/** Who watches, with the face the page shows her by. */
export type Viewer = Pick<Profile, 'person' | 'name' | 'child'> & {
  avatar?: { initial: string; color?: number; id?: string }
}

type Selection = {
  chooser: string
  session: string
  viewers: readonly Viewer[]
  shelves: readonly { slug: string; title: string; films: readonly Film[] }[]
  /** The home's progress and, in a group, its recommendation (#1953). */
  home?: {
    invite?: boolean
    unfinished?: readonly HomeFilm[]
    group?: readonly HomeFilm[]
  }
  /** On Explorar, whether the group came from the home; one that Explorar
   * itself opened has only its own page. */
  groupShelf?: boolean
  page?: Discovery | null
}

/** Where the home's bar leads: Explorar, with the viewers already in its
 * filters, and back to the home. The Session of a group that Explorar
 * opened answers only its own filters (`query`): Explorar stays there, and
 * the home is the first viewer's. */
export function homeLinks(selected: Selection, query?: string) {
  const { viewers, session, groupShelf } = selected
  const first = viewers[0]!.person
  const own = !!session && groupShelf === false
  const filters = own
    ? Object.fromEntries(new URLSearchParams(query))
    : viewerFilters(viewers)
  return {
    today: address(first, undefined, undefined, own ? '' : session),
    explore: address(first, filters, undefined, session),
  }
}

export type HomeProps = {
  attendees?: readonly string[]
  rows: readonly HomeRow<HomeFilm>[]
  href: (id: string) => string
  heading: string
  empty: ReactNode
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
  play: (film: Film) => ReactNode
  refresh: () => Promise<void>
}

/** What Explorar's header reads and where its chips lead. */
export type ExploreHeadProps = {
  person: string
  /** The address's filters, with the group and without the page. */
  filters: Filters
  page: Discovery
  hrefOf: (next: Filters) => string
  open: (next: Filters) => void
}

// Bind the host's design system once, keeping navigation and the POST protocol
// together for both shelf and filtered playback.
export function createWebDiscovery({
  Home,
  Shelf,
  Detail,
  Viewers,
  Back,
  ExploreHead,
  Empty,
  Alert,
  Button,
  secondary,
}: {
  Home: ComponentType<HomeProps>
  Shelf: ComponentType<{ films: readonly Film[]; href: (id: string) => string }>
  Detail: ComponentType<{ item: Film }>
  Viewers: ComponentType<{ viewers: readonly Viewer[] }>
  Back: ComponentType<{ back: { href: string; label: string } }>
  ExploreHead: ComponentType<ExploreHeadProps>
  Empty: ComponentType<{ title: string; action: ReactNode }>
  Alert: ComponentType<{ children: string }>
  Button: HostButton
  /** A link in the look of a secondary button. */
  secondary: string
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
          <Back back={{ href: path, label: page ? 'Explorar' : 'Início' }} />
          <Detail item={item} />
          <Viewers viewers={viewers} />
          <ChildLimit viewers={viewers} />
          {play(item)}
        </>
      )
    if (query !== undefined)
      return page ? (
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
            <Button
              variant="secondary"
              className="self-start"
              onClick={() => skip(selected.chooser)}
            >
              {START_TASTE.dismiss}
            </Button>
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
                ? 'Não encontramos títulos para este grupo.'
                : 'Ainda não há Prateleiras para este perfil.'}
              <a data-reload href={path} className={secondary}>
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
    const retry = useCallback(async () => {
      if (!applied.cursor) return refresh()
      const { cursor: _, ...first } = applied
      window.location.replace(address(person, first))
    }, [refresh, applied, person])
    usePredictionRetry(!!page.computing, retry)
    const { title, notice } = discoveryStatus(page)
    const { cursor: _cursor, ...filters } = applied
    const open = (next: Filters) => openExplore(person, next, chooser)
    return (
      <>
        <ExploreHead
          person={person}
          filters={filters}
          page={page}
          hrefOf={(next) => address(person, next)}
          open={open}
        />
        {notice && <Alert>{notice}</Alert>}
        {page.films.length ? (
          <>
            {/* The one count, read out on the phone, as on Explorar. */}
            <h2 className="text-control-m tabular-nums max-[559px]:sr-only">
              {title}
            </h2>
            <Shelf
              films={page.films}
              href={(id) => address(person, applied, id, session)}
            />
          </>
        ) : (
          <Empty
            title={title}
            action={
              <Widen
                person={person}
                chooser={chooser}
                filters={filters}
                all={canExpand(applied, page)}
              />
            }
          />
        )}
        {page.next && (
          <a
            className={secondary}
            data-reload
            href={address(person, { ...applied, cursor: page.next })}
          >
            Mais resultados
          </a>
        )}
      </>
    )
  }

  /** The way out of an empty Explorar: the same words over the whole
   * Catálogo (`all`), or no filter. None with no filter to drop. A link, or
   * a form for a group, so a click before the page hydrates also counts. */
  function Widen({
    person,
    chooser,
    filters,
    all,
  }: {
    person: string
    chooser: string
    filters: Filters
    all: boolean
  }) {
    const next = all ? catalogSearch(filters) : clearGallery(filters)
    if (Object.keys(next).length === Object.keys(filters).length) return null
    const label = all ? EXPLORE_WORDS.everywhere : 'Limpar filtros'
    const group = groupChoice(person, next, chooser)
    if (!group)
      return (
        <a data-reload href={address(person, next)} className={secondary}>
          {label}
        </a>
      )
    return (
      <form method="post" action="/api/casa/escolher">
        <GroupFields {...group} />
        <input
          type="hidden"
          name="explorar"
          value={new URLSearchParams(next).toString()}
        />
        <Button type="submit" variant="secondary" className="self-start">
          {label}
        </Button>
      </form>
    )
  }

  return Browser
}
