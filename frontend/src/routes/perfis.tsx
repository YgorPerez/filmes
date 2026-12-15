import { createFileRoute, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { FilmIdentity, ProfilePicker, Shelf } from '@filmes/finder/screens'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass } from '#/ui/ds/button-class'
import { Avatar } from '#/ui/ds/avatar'
import { FilmCard } from '#/ui/home'
import { Option } from '#/ui/ds/option'
import { Button } from '#/ui/ds/button'
import { FilmPlayer } from '#/ui/film-watch'
import { Alert } from '#/ui/ds/notice'

const readProfiles = createServerFn({ method: 'GET' })
  .validator((value: { person: string; session: string }) => ({
    person: typeof value?.person === 'string' ? value.person : '',
    session: typeof value?.session === 'string' ? value.session : '',
  }))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { householdView } = await import('#/platform/households')
    return householdView(getRequest(), data.person, data.session)
  })

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    sessao: typeof search.sessao === 'string' ? search.sessao : '',
    filme: typeof search.filme === 'string' ? search.filme : '',
    pessoa: typeof search.pessoa === 'string' ? search.pessoa : '',
    erro:
      search.erro === 'perfis'
        ? 'perfis'
        : search.erro === 'limite'
          ? 'limite'
          : search.erro === 'entrada'
            ? 'entrada'
            : undefined,
  }),
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    session: search.sessao,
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
              <ProfileShelves selected={selected} household={data.household} />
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
        Use o acesso que um Dono criou em Casas para escolher perfis e ver as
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

const viewerNames = new Intl.ListFormat('pt-BR')

function ProfileShelves({
  household,
  selected,
}: {
  household: string
  selected: NonNullable<View['selected']>
}) {
  const { filme } = Route.useSearch()
  const { viewers, session, shelves } = selected
  const first = viewers[0]!
  const names = viewerNames.format(viewers.map((v) => v.name))
  const path =
    '/perfis?' +
    (session
      ? 'sessao=' + encodeURIComponent(session)
      : 'pessoa=' + encodeURIComponent(first.person))
  const film = shelves.flatMap((row) => row.films).find((f) => f.id === filme)
  if (film)
    return (
      <>
        <AppLink
          href={path}
          className={buttonClass({
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          Voltar às sugestões
        </AppLink>
        <FilmIdentity
          heading="h1"
          film={{
            ...film,
            facts: [film.year, names].filter(Boolean).join(' · '),
          }}
        />
        {film.synopsis && <p>{film.synopsis}</p>}
        <FilmPlayer
          key={path + film.id}
          household={household}
          shared={{ session, viewers }}
          person={first.person}
          film={film.id}
          position={0}
          profile={first.playbackProfile}
        />
      </>
    )
  return <Suggestions selected={selected} names={names} path={path} />
}

function Suggestions({
  selected,
  names,
  path,
}: {
  selected: NonNullable<View['selected']>
  names: string
  path: string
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
        Trocar perfis
      </AppLink>
      <h1 className="text-display font-stretch-condensed">
        {selected.session
          ? 'Sugestões para ' + names
          : 'Prateleiras de ' + names}
      </h1>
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
                href={path + '&filme=' + film.id}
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
  const { erro } = Route.useSearch()
  return (
    <form
      method="post"
      action="/api/casa/escolher"
      className="flex flex-col items-start gap-4"
    >
      {erro === 'perfis' && <Alert>Confira os perfis e tente de novo.</Alert>}
      <ProfilePicker
        profiles={profiles}
        choice={(profile) => (
          <div key={profile.person} className="mr-3 mb-3 inline-flex">
            <Option name="pessoa" value={profile.person}>
              <span className="flex items-center gap-2">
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
              </span>
            </Option>
          </div>
        )}
        submit={(label) => <Button type="submit">{label}</Button>}
      />
    </form>
  )
}
