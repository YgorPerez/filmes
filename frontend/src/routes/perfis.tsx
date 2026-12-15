import { createFileRoute, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { ProfilePicker, Shelf } from '@filmes/finder/screens'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass } from '#/ui/ds/button-class'
import { Avatar } from '#/ui/ds/avatar'
import { FilmCard } from '#/ui/home'
import { Alert } from '#/ui/ds/notice'

const readProfiles = createServerFn({ method: 'GET' })
  .validator((value: unknown) => (typeof value === 'string' ? value : ''))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { householdView } = await import('#/platform/households')
    return householdView(getRequest(), data)
  })

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    pessoa: typeof search.pessoa === 'string' ? search.pessoa : '',
    erro:
      search.erro === 'limite'
        ? 'limite'
        : search.erro === 'pin'
          ? 'pin'
          : search.erro === 'entrada'
            ? 'entrada'
            : undefined,
  }),
  loaderDeps: ({ search }) => ({ person: search.pessoa }),
  beforeLoad: ({ context }) => {
    if (context.owner) throw redirect({ to: '/' })
  },
  loader: ({ deps }) => readProfiles({ data: deps.person }),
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
              <ProfileShelves selected={selected} />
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
          {profile.locked ? ' · PIN' : ''}
        </AppLink>
      )}
    />
  )
}

function Unlock({ person, name }: { person: string; name: string }) {
  const { erro } = Route.useSearch()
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
