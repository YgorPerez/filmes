import { useCallback } from 'react'
import {
  DiscoveryFilters,
  discoveryStatus,
  usePredictionRetry,
  type Discovery,
  type DiscoveryState,
  type Filters,
  useDiscovery,
} from '@filmes/finder/discovery'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { ProfilePicker } from '@filmes/finder/screens'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass } from '#/ui/ds/button-class'
import { Avatar } from '#/ui/ds/avatar'
import { ProfileFilm, ProfileShelf } from '#/ui/shelf-page'
import { Alert } from '#/ui/ds/notice'

const readProfiles = createServerFn({ method: 'GET' })
  .validator((value: { person: string; explore?: string }) => ({
    person: typeof value?.person === 'string' ? value.person : '',
    explore:
      typeof value?.explore === 'string'
        ? value.explore.slice(0, 8000)
        : undefined,
  }))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { householdView } = await import('#/platform/households')
    return householdView(getRequest(), data.person, data.explore)
  })

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    pessoa: typeof search.pessoa === 'string' ? search.pessoa : '',
    explorar: typeof search.explorar === 'string' ? search.explorar : undefined,
    filme: typeof search.filme === 'string' ? search.filme : undefined,
    erro:
      search.erro === 'limite'
        ? 'limite'
        : search.erro === 'pin'
          ? 'pin'
          : search.erro === 'entrada'
            ? 'entrada'
            : undefined,
  }),
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    explore: search.explorar,
  }),
  beforeLoad: ({ context }) => {
    if (context.owner) throw redirect({ to: '/' })
  },
  loader: ({ deps }) => readProfiles({ data: deps }),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: Profiles,
})

function Profiles() {
  const data = Route.useLoaderData()
  const selected = data?.selected
  const { pessoa, explorar, filme } = Route.useSearch()
  return (
    <OutsideShell>
      <div className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
        {!data ? (
          <SharedLogin />
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-title-m">{data.name}</p>
              <form method="post" action="/api/casa/sair">
                <button
                  type="submit"
                  className={buttonClass({ variant: 'quiet' })}
                >
                  Sair da Casa
                </button>
              </form>
            </div>
            {selected ? (
              explorar !== undefined ? (
                <Explore
                  key={explorar}
                  person={pessoa}
                  query={explorar}
                  film={filme}
                  page={selected.page ?? null}
                />
              ) : (
                <ProfileShelves selected={selected} />
              )
            ) : data.locked ? (
              <Unlock person={data.locked.person} name={data.locked.name} />
            ) : (
              <Picker profiles={data.profiles} />
            )}
          </>
        )}
      </div>
    </OutsideShell>
  )
}

type View = NonNullable<Awaited<ReturnType<typeof readProfiles>>>

function SharedLogin() {
  const { erro } = Route.useSearch()
  return (
    <div className="mx-auto flex w-full max-w-[464px] flex-col gap-4 rounded-lg border border-line bg-raised p-6">
      <h1 className="text-display font-stretch-condensed">
        Entrar com uma Casa
      </h1>
      <p>
        Use o acesso que um Dono criou em Casas para escolher um perfil e ver as
        Prateleiras.
      </p>
      {erro && (
        <Alert>
          {erro === 'limite'
            ? 'Muitas tentativas. Tente de novo em um minuto.'
            : 'Confira o identificador e a senha da Casa.'}
        </Alert>
      )}
      <HouseholdLoginForm />
      <AppLink
        href="/entrar"
        data-reload
        className={buttonClass({ variant: 'quiet' })}
      >
        Voltar para a entrada
      </AppLink>
    </div>
  )
}

function ProfileShelves({
  selected,
}: {
  selected: NonNullable<View['selected']>
}) {
  return (
    <>
      <AppLink
        href="/perfis"
        data-reload
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        Trocar perfil
      </AppLink>
      <h1 className="text-display font-stretch-condensed">
        Prateleiras de {selected.name}
      </h1>
      <AppLink
        data-reload
        href={address(Route.useSearch().pessoa, {})}
        className={buttonClass({ className: 'self-start' })}
      >
        Explorar
      </AppLink>
      {selected.shelves.length === 0 && (
        <p>Ainda não há Prateleiras para este perfil.</p>
      )}
      {selected.shelves.map((row) => (
        <section key={row.slug} className="flex flex-col gap-3">
          <h2 className="text-title-m">{row.title}</h2>
          <ProfileShelf films={row.films} />
        </section>
      ))}
    </>
  )
}

function Picker({ profiles }: { profiles: View['profiles'] }) {
  return (
    <ProfilePicker
      profiles={profiles}
      choice={(profile) => (
        <AppLink
          data-reload
          key={profile.person}
          href={'/perfis?pessoa=' + encodeURIComponent(profile.person)}
          className={buttonClass({
            variant: 'secondary',
            className: 'mb-3 mr-3 min-h-16',
          })}
        >
          <span aria-hidden="true">
            <Avatar
              person={{
                ...profile.avatar,
                color: profile.avatar.color ?? 0,
                name: profile.name,
              }}
            />
          </span>
          {profile.name}
          {profile.locked ? ' · PIN' : ''}
        </AppLink>
      )}
    />
  )
}

function Unlock({ person, name }: { person: string; name: string }) {
  const { erro, pessoa, explorar } = Route.useSearch()
  return (
    <form
      method="post"
      action="/api/casa/desbloquear"
      className="mx-auto flex w-full max-w-[464px] flex-col gap-4 rounded-lg border border-line bg-raised p-6"
    >
      <h1 className="text-display font-stretch-condensed">
        Desbloquear perfil
      </h1>
      {erro && (
        <Alert>
          {erro === 'limite'
            ? 'Muitas tentativas. Tente de novo em um minuto.'
            : 'Confira o PIN e tente de novo.'}
        </Alert>
      )}
      <input type="hidden" name="pessoa" value={person} />
      <input type="hidden" name="principal" value={pessoa} />
      {explorar !== undefined && (
        <input type="hidden" name="explorar" value={explorar} />
      )}
      <label className="flex flex-col gap-2">
        PIN de {name}
        <input
          className="min-h-touch rounded-md border border-line bg-surface px-3"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          name="pin"
          required
          pattern="[0-9]{4}"
          maxLength={4}
        />
      </label>
      <button type="submit" className={buttonClass({ variant: 'primary' })}>
        Desbloquear
      </button>
      <AppLink
        data-reload
        href="/perfis"
        className={buttonClass({ variant: 'quiet' })}
      >
        Trocar perfil
      </AppLink>
    </form>
  )
}
const lookup = createServerFn({ method: 'GET' })
  .validator((data: { person: string; field: string; query: string }) => {
    if (
      typeof data?.person !== 'string' ||
      typeof data.field !== 'string' ||
      typeof data.query !== 'string'
    )
      throw new Error('Invalid filter search')
    return {
      person: data.person,
      field: data.field,
      query: data.query.slice(0, 120),
    }
  })
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedOptions } = await import('#/platform/households')
    return sharedOptions(getRequest(), data.person, data.field, data.query)
  })

function address(person: string, filters?: Filters, film?: string) {
  const params = new URLSearchParams({ pessoa: person })
  if (filters)
    params.set('explorar', new URLSearchParams(filters).toString() || 'todos')
  if (film) params.set('filme', film)
  return '/perfis?' + params.toString()
}

function Explore({
  person,
  query,
  film,
  page,
}: {
  person: string
  query: string
  film?: string
  page: Discovery | null
}) {
  const applied =
    query === 'todos' ? {} : Object.fromEntries(new URLSearchParams(query))
  const state = useDiscovery(applied, page, (field, query) =>
    lookup({ data: { person, field, query } }),
  )
  const item = page?.films.find((f) => f.id === film)
  if (item) return <ExploreFilm item={item} href={address(person, applied)} />
  return (
    <>
      <AppLink className={backClass} data-reload href={address(person)}>
        Voltar às Prateleiras
      </AppLink>
      <h1 className="text-display font-stretch-condensed">Explorar</h1>
      {!page ? (
        <Alert>Não foi possível buscar agora.</Alert>
      ) : (
        <>
          <ExploreForm person={person} groups={page.groups} state={state} />
          <ExploreResults page={page} person={person} applied={applied} />
        </>
      )}
    </>
  )
}

const backClass = buttonClass({ variant: 'secondary', className: 'self-start' })

function ExploreFilm({
  item,
  href,
}: {
  item: Discovery['films'][number]
  href: string
}) {
  return (
    <>
      <AppLink className={backClass} data-reload href={href}>
        Voltar a Explorar
      </AppLink>
      <ProfileFilm item={item} />
    </>
  )
}

function ExploreForm({
  person,
  groups,
  state,
}: {
  person: string
  groups: Discovery['groups']
  state: DiscoveryState
}) {
  const { filters, change } = state
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        window.location.assign(address(person, filters))
      }}
    >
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
      <p>Um toque inclui, outro exclui e o terceiro remove um item da lista.</p>
      <button
        type="submit"
        className={buttonClass({ className: 'self-start' })}
      >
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
            className={buttonClass({
              variant: 'secondary',
              className: 'aria-pressed:bg-brand-tint aria-pressed:border-brand',
            })}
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

function ExploreResults({
  page,
  person,
  applied,
}: {
  page: Discovery
  person: string
  applied: Filters
}) {
  const router = useRouter()
  const refresh = useCallback(async () => {
    if (applied.cursor) {
      const { cursor: _, ...first } = applied
      await router.navigate({
        to: '/perfis',
        search: {
          pessoa: person,
          explorar: new URLSearchParams(first).toString(),
          filme: undefined,
          erro: undefined,
        },
        replace: true,
      })
    } else await router.invalidate()
  }, [router, applied, person])
  usePredictionRetry(!!page.computing, refresh)
  const { title, notice } = discoveryStatus(page)
  return (
    <>
      {notice && <Alert>{notice}</Alert>}
      <h2 className="text-title-m">{title}</h2>
      <ProfileShelf
        films={page.films}
        href={(id) => address(person, applied, id)}
      />
      {page.next && (
        <AppLink
          data-reload
          className={backClass}
          href={address(person, { ...applied, cursor: page.next })}
        >
          Mais resultados
        </AppLink>
      )}
    </>
  )
}
