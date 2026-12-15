import {
  DiscoveryFilters,
  type Discovery,
  type Filters,
  useDiscovery,
} from '@filmes/finder/discovery'
import { Poster, PosterCard } from '#/ui/ds/poster'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { FilmIdentity, ProfilePicker, Shelf } from '@filmes/finder/screens'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass } from '#/ui/ds/button-class'
import { Avatar } from '#/ui/ds/avatar'
import { FilmCard } from '#/ui/home'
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
          <Shelf
            films={row.films}
            grid={(films, render) => (
              <ol className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                {films.map((film, index) => (
                  <li key={film.id}>{render(film, index)}</li>
                ))}
              </ol>
            )}
            card={(film, priority) => (
              <FilmCard
                film={{ ...film, predicted: null, confidence: null }}
                priority={priority}
              />
            )}
          />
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
        </AppLink>
      )}
    />
  )
}

const lookup = createServerFn({ method: 'GET' })
  .validator((data: { field: string; query: string }) => {
    if (typeof data?.field !== 'string' || typeof data.query !== 'string')
      throw new Error('Invalid filter search')
    return { field: data.field, query: data.query.slice(0, 120) }
  })
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedOptions } = await import('#/platform/households')
    return sharedOptions(getRequest(), data.field, data.query)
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
  const {
    filters,
    change,
    active,
    open,
    lookup: searching,
    found,
    notice,
    term,
    setTerm,
    submit,
  } = useDiscovery(applied, page, (field, query) =>
    lookup({ data: { field, query } }),
  )
  const item = page?.films.find((f) => f.id === film)
  const back = buttonClass({ variant: 'secondary', className: 'self-start' })
  if (item)
    return (
      <>
        <AppLink className={back} data-reload href={address(person, applied)}>
          Voltar a Explorar
        </AppLink>
        <div className="flex gap-4">
          <Poster
            src={item.poster}
            title={item.title}
            className="w-1/3 max-w-56"
          />
          <FilmIdentity
            heading="h1"
            film={{
              title: item.title,
              facts: [item.kind === 'show' ? 'Série' : 'Filme', item.year]
                .filter(Boolean)
                .join(' · '),
            }}
          />
        </div>
        {item.synopsis && <p>{item.synopsis}</p>}
      </>
    )
  return (
    <>
      <AppLink className={back} data-reload href={address(person)}>
        Voltar às Prateleiras
      </AppLink>
      <h1 className="text-display font-stretch-condensed">Explorar</h1>
      {!page ? (
        <Alert>Não foi possível buscar agora.</Alert>
      ) : (
        <>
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
            <div className="flex flex-wrap gap-2">
              <DiscoveryFilters
                groups={page.groups}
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
                      className:
                        'aria-pressed:bg-brand-tint aria-pressed:border-brand',
                    })}
                  >
                    {text}
                  </button>
                )}
              />
            </div>
            {searching && (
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
                <button type="button" className={back} onClick={() => submit()}>
                  Buscar opções
                </button>
                {notice && <p role="status">{notice}</p>}
              </div>
            )}
            <p>
              Um toque inclui, outro exclui e o terceiro remove um item da
              lista.
            </p>
            <button
              type="submit"
              className={buttonClass({ className: 'self-start' })}
            >
              Aplicar filtros
            </button>
          </form>
          <h2 className="text-title-m">
            {page.films.length
              ? page.total + ' resultados'
              : 'Nenhum filme ou série encontrado.'}
          </h2>
          <Shelf
            films={page.films}
            grid={(films, render) => (
              <ol className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                {films.map((f, i) => (
                  <li key={f.id}>{render(f, i)}</li>
                ))}
              </ol>
            )}
            card={(f, priority) => (
              <a
                data-reload
                href={address(person, applied, f.id)}
                aria-label={f.title + (f.year ? ' (' + f.year + ')' : '')}
              >
                <PosterCard
                  film={{ ...f, posterUrl: f.poster }}
                  priority={priority}
                />
              </a>
            )}
          />
          {page.next && (
            <AppLink
              data-reload
              className={back}
              href={address(person, { ...applied, cursor: page.next })}
            >
              Mais resultados
            </AppLink>
          )}
        </>
      )}
    </>
  )
}
