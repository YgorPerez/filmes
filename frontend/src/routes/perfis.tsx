import { createWebDiscovery } from '@filmes/finder/web-discovery'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { ProfilePicker } from '@filmes/finder/screens'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass, CHOSEN_PRESSED } from '#/ui/ds/button-class'
import { Avatar } from '#/ui/ds/avatar'
import { Button } from '#/ui/ds/button'
import { FilmPlayer } from '#/ui/film-watch'
import { ProfileFilm, ProfileShelf } from '#/ui/shelf-page'
import { Alert } from '#/ui/ds/notice'

const readProfiles = createServerFn({ method: 'GET' })
  .validator(
    (value: { person: string; session: string; explore?: string }) => ({
      person: typeof value?.person === 'string' ? value.person : '',
      explore:
        typeof value?.explore === 'string'
          ? value.explore.slice(0, 8000)
          : undefined,
      session: typeof value?.session === 'string' ? value.session : '',
    }),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { householdView } = await import('#/platform/households')
    return householdView(getRequest(), data.person, data.session, data.explore)
  })

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    sessao: typeof search.sessao === 'string' ? search.sessao : '',
    pessoa: typeof search.pessoa === 'string' ? search.pessoa : '',
    explorar: typeof search.explorar === 'string' ? search.explorar : undefined,
    filme: typeof search.filme === 'string' ? search.filme : undefined,
    erro:
      search.erro === 'perfis'
        ? 'perfis'
        : search.erro === 'limite'
          ? 'limite'
          : search.erro === 'pin'
            ? 'pin'
            : search.erro === 'entrada'
              ? 'entrada'
              : undefined,
  }),
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    session: search.sessao,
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
  const router = useRouter()
  const data = Route.useLoaderData()
  const selected = data?.selected
  const first = selected?.viewers[0]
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
            {selected && first ? (
              <Browser
                selected={selected}
                query={explorar}
                person={pessoa}
                film={filme}
                refresh={() => router.invalidate()}
                play={(film) => (
                  <FilmPlayer
                    key={selected.session + first.person + film}
                    household={data.household}
                    shared={selected}
                    person={first.person}
                    film={film}
                    position={0}
                    profile={first.playbackProfile}
                  />
                )}
              />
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

function profileChoice(
  { person, name, avatar, locked }: View['profiles'][number],
  selected: boolean | undefined,
  toggle: () => void,
) {
  const content = (
    <>
      <span aria-hidden="true">
        <Avatar person={{ ...avatar, color: avatar.color ?? 0, name }} />
      </span>
      {name}
      {locked ? ' · PIN' : ''}
      {selected && <span aria-hidden="true">✓</span>}
    </>
  )
  const style = buttonClass({
    variant: 'secondary',
    className: 'mb-3 mr-3 min-h-16 ' + CHOSEN_PRESSED,
  })
  return selected === undefined ? (
    <AppLink
      data-reload
      key={person}
      href={'/perfis?pessoa=' + encodeURIComponent(person)}
      className={style}
    >
      {content}
    </AppLink>
  ) : (
    <button
      type="button"
      key={person}
      aria-pressed={selected}
      onClick={toggle}
      className={style}
    >
      {content}
    </button>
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
        choice={profileChoice}
        mode={(title, toggle) => (
          <button
            type="button"
            onClick={toggle}
            className={buttonClass({ variant: 'secondary' })}
          >
            {title}
          </button>
        )}
        submit={(title, group) => (
          <>
            {group.map(({ person }) => (
              <input key={person} type="hidden" name="pessoa" value={person} />
            ))}
            <Button type="submit">{title}</Button>
          </>
        )}
      />
    </form>
  )
}

function Unlock({ person, name }: { person: string; name: string }) {
  const { erro, pessoa, explorar, sessao } = Route.useSearch()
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
      <input type="hidden" name="sessao" value={sessao} />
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

const Browser = createWebDiscovery({
  Shelf: ProfileShelf,
  Detail: ProfileFilm,
  Alert,
  lookup: (person, field, query) => lookup({ data: { person, field, query } }),
  primary: buttonClass({ className: 'self-start' }),
  chip: buttonClass({
    variant: 'secondary',
    className: 'aria-pressed:bg-brand-tint aria-pressed:border-brand',
  }),
  backClass: buttonClass({ variant: 'secondary', className: 'self-start' }),
})
