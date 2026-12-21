import { viewerTheme } from '@filmes/finder/viewer-theme'
import { useShowControls } from '#/ui/show-controls'
import {
  createWebDiscovery,
  forgetLastViewers,
  homeLinks,
  WebProfilePicker,
  useRememberViewers,
} from '@filmes/finder/web-discovery'
import {
  FINDER_MENU_ITEM,
  FinderBarActions,
  FinderHome,
} from '#/ui/ds/finder-home'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { AppLink, OutsideShell } from '#/ui/outside-shell'
import { HouseholdLoginForm } from '#/ui/login'
import { buttonClass, CHOSEN_PRESSED } from '#/ui/ds/button-class'
import { cx } from '#/ui/ds/cx'
import { TabBar } from '#/ui/ds/segmented'
import { Avatar } from '#/ui/ds/avatar'
import { type ComponentProps, useState } from 'react'
import { cardInfo } from '@filmes/finder/home'
import { EpisodePicker, type Film } from '@filmes/finder/screens'
import { EpisodeAction, FilmPlayer } from '#/ui/film-watch'
import { ProfileFilm, ProfileShelf } from '#/ui/shelf-page'
import { useCount } from '#/ui/list-filters'
import { TriChip } from '#/ui/ds/chip'
import { Alert } from '#/ui/ds/notice'
import {
  DeviceSettings,
  HouseholdSettings,
  ProfileSettings,
  SettingsMenu,
  type SettingsArea,
} from '#/ui/finder-settings'

const readProfiles = createServerFn({ method: 'GET' })
  .validator(
    (value: {
      person: string
      session: string
      explore?: string
      film?: string
      refresh?: boolean
    }) => ({
      refresh: value?.refresh === true,
      film: searchText(value?.film),
      person: searchText(value?.person) ?? '',
      explore: searchText(value?.explore)?.slice(0, 8000),
      session: searchText(value?.session) ?? '',
    }),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { householdView } = await import('#/platform/households')
    return householdView(
      getRequest(),
      data.person,
      data.session,
      data.explore,
      data.film,
      data.refresh ? 'refresh' : 'saved',
    )
  })

function searchText(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

export const Route = createFileRoute('/perfis')({
  validateSearch: (search) => ({
    escolha: searchText(search.escolha),
    sessao: searchText(search.sessao) ?? '',
    pessoa: searchText(search.pessoa) ?? '',
    explorar: searchText(search.explorar),
    filme: searchText(search.filme),
    continuar: searchText(search.continuar),
    erro: ['perfis', 'limite', 'pin', 'entrada'].find(
      (error) => error === search.erro,
    ),
    ajustes: (['perfil', 'aparelho', 'casa'] as const).find(
      (area) => area === search.ajustes,
    ),
  }),
  loaderDeps: ({ search }) => ({
    person: search.pessoa,
    film: search.filme,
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

function useVerifiedHome() {
  const initial = Route.useLoaderData()
  const deps = Route.useLoaderDeps()
  const id = initial && 'refreshId' in initial ? initial.refreshId : undefined
  const update = useQuery({
    queryKey: ['refresh-home', id],
    enabled: !!id,
    queryFn: () => readProfiles({ data: { ...deps, refresh: true } }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const data = id && update.isSuccess ? update.data : initial
  return { data, stale: !!id && update.isError }
}

function activeViewer(selected?: View['selected']) {
  return selected?.viewers.find((p) => p.person === selected.chooser)
}

function useProfileFrame(selected?: View['selected']) {
  const { explorar, filme, ajustes } = Route.useSearch()
  const viewing = !!selected && !ajustes
  return {
    home: viewing && explorar === undefined && !filme,
    palette: viewerTheme(
      viewing,
      activeViewer(selected)?.playbackProfile.theme,
    ),
  }
}

function Profiles() {
  const { data, stale } = useVerifiedHome()
  const selected = data?.selected
  const { home, palette } = useProfileFrame(selected)
  const frame = home ? FRAME.home : FRAME.page
  return (
    <OutsideShell
      palette={palette}
      wide={home}
      aside={data && <Bar data={data} />}
    >
      <div
        className={cx(frame.page, selected && 'pb-tab-room min-[900px]:pb-0')}
      >
        {stale && (
          <Alert>Mostrando dados salvos. Não foi possível atualizar.</Alert>
        )}
        {data ? (
          <Casa data={data} settings={frame.settings} />
        ) : (
          <SharedLogin />
        )}
      </div>
    </OutsideShell>
  )
}

/** The signed-in Casa: its settings, then the picker or what was picked. */
function Casa({ data, settings }: { data: View; settings: string }) {
  const router = useRouter()
  const { pessoa, explorar, filme } = Route.useSearch()
  const { selected } = data
  useRememberViewers(data.household, selected)
  return (
    <>
      <Settings data={data} className={settings} />
      {selected ? (
        <div
          data-theme="dark"
          className="flex flex-col gap-4 bg-canvas text-fg scheme-dark"
        >
          <Browser
            selected={selected}
            query={explorar}
            person={pessoa}
            film={filme}
            refresh={() => router.invalidate()}
            play={(item) => (
              <CasaPlayer
                key={selected.session + selected.chooser + item.id}
                household={data.household}
                selected={selected}
                item={item}
              />
            )}
          />
        </div>
      ) : data.locked ? (
        <Unlock person={data.locked.person} name={data.locked.name} />
      ) : (
        <Picker household={data.household} profiles={data.profiles} />
      )}
    </>
  )
}

const FRAME = {
  page: {
    page: 'mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8',
    settings: 'contents',
  },
  home: {
    page: 'flex w-full flex-col',
    settings: 'flex flex-col gap-4 px-4 pb-4 sm:px-8 lg:px-12',
  },
}

/** A Casa session opens only the shared catalog and settings. */
function Bar({ data }: { data: View }) {
  const search = Route.useSearch()
  const { selected } = data
  return (
    <>
      {selected && (
        <TabBar
          shared
          current={
            search.ajustes
              ? 'you'
              : search.explorar !== undefined
                ? 'explore'
                : 'today'
          }
          hrefs={{
            ...homeLinks(selected),
            you: settingsPath(search, 'perfil'),
          }}
        />
      )}
      <FinderBarActions viewers={selected?.viewers ?? []}>
        <p className="px-3 pt-1 pb-2 text-caption text-fg-2">{data.name}</p>
        {selected && (
          <AppLink data-reload href="/perfis" className={FINDER_MENU_ITEM}>
            Trocar perfil
          </AppLink>
        )}
        <SettingsMenu
          current={search.ajustes}
          href={(area) => settingsPath(search, area)}
        />
      </FinderBarActions>
    </>
  )
}

type View = NonNullable<Awaited<ReturnType<typeof readProfiles>>>

/** The settings area the avatar menu opened (#1952), if any. */
function Settings({ data, className }: { data: View; className: string }) {
  const { ajustes } = Route.useSearch()
  const { selected } = data
  const chooser = activeViewer(selected)
  if (!ajustes) return null
  return (
    <div className={className}>
      {ajustes === 'perfil' ? (
        <ProfileSettings
          name={chooser?.name}
          {...(chooser && { avatar: chooser.avatar })}
          playback={chooser?.playbackProfile}
        />
      ) : ajustes === 'casa' ? (
        <HouseholdSettings name={data.name} household={data.household} />
      ) : (
        <DeviceSettings signOut={forgetLastViewers} />
      )}
    </div>
  )
}

type CasaPlayerProps = {
  household: string
  selected: NonNullable<View['selected']>
  item: Film
}

function PlayerActions({
  household,
  selected,
  item,
  chooser,
  continuing,
}: CasaPlayerProps & {
  chooser: CasaPlayerProps['selected']['viewers'][number]
  continuing: boolean
}) {
  return (
    <>
      {selected.viewers.length > 1 && (
        <p className="flex items-center gap-2 text-body-m">
          <Avatar
            person={{
              ...chooser.avatar,
              color: chooser.avatar.color ?? 0,
              name: chooser.name,
            }}
          />
          Quem escolhe · {chooser.name}
        </p>
      )}
      {continuing && (
        <RemoveFromContinue
          household={household}
          selected={selected}
          item={item}
        />
      )}
    </>
  )
}

function CasaPlayer(props: CasaPlayerProps) {
  const { household, selected, item } = props
  const { continuar } = Route.useSearch()
  const chooser = activeViewer(selected)
  if (!chooser) return null
  const continuing = cardInfo(item).continuing
  // `continuar=sim` plays at once: where she stopped, or a film from the
  // start, as the hero's Assistir asks (#2103).
  const resumeNow = continuar === 'sim' && (continuing || item.kind !== 'show')
  const personal = (
    <PlayerActions {...props} chooser={chooser} continuing={continuing} />
  )
  const playback = {
    resumeNow,
    household,
    shared: selected,
    person: chooser.person,
    film: item.id,
    details: item,
    position: 0,
    profile: chooser.playbackProfile,
  }
  return (
    <>
      {item.kind === 'show' ? (
        <CasaShow selected={selected} playback={playback} />
      ) : (
        <FilmPlayer {...playback} />
      )}
      {personal}
    </>
  )
}

function CasaShow({
  selected,
  playback,
}: {
  selected: NonNullable<View['selected']>
  playback: ComponentProps<typeof CasaEpisodes>['playback']
}) {
  const item = playback.details
  if (!selected.seasons.length)
    return (
      <>
        <p>Nenhum episódio disponível nesta Casa.</p>
        {item.synopsis && <p>{item.synopsis}</p>}
      </>
    )
  return (
    <CasaEpisodes
      viewerProgress={selected.viewerProgress}
      playback={playback}
      seasons={selected.seasons}
      resume={playback.resumeNow ? item.episode?.episode : undefined}
    />
  )
}

/** Takes the title out of Continuar assistindo and goes back to the home,
 * whose row no longer has it (#1973). */
function RemoveFromContinue({ household, selected, item }: CasaPlayerProps) {
  const [failed, fail] = useState(false)
  async function dismiss() {
    const response = await fetch('/api/casa/posicao', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household,
        film: item.id,
        session: selected.session,
        attendees: selected.viewers.map((v) => v.person),
        dismiss: true,
      }),
    }).catch(() => null)
    if (!response?.ok) {
      fail(true)
      return
    }
    const home = new URL(window.location.href)
    home.searchParams.delete('filme')
    home.searchParams.delete('continuar')
    window.location.assign(home)
  }
  return (
    <>
      <button
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
        onClick={() => void dismiss()}
      >
        Remover de Continuar assistindo
      </button>
      {failed && <p role="alert">Não foi possível remover. Tente novamente.</p>}
    </>
  )
}

/** A series' seasons, each episode with its play button. */
function CasaEpisodes({
  viewerProgress,
  playback,
  seasons,
  resume,
}: {
  viewerProgress: NonNullable<View['selected']>['viewerProgress']
  playback: Omit<
    ComponentProps<typeof EpisodeAction>,
    'playing' | 'select' | 'episode' | 'advance'
  > & {
    details: Film
  }
  seasons: NonNullable<View['selected']>['seasons']
  resume: string | undefined
}) {
  const item = playback.details
  const show = useShowControls(
    seasons.flatMap((s) => s.episodes),
    viewerProgress && {
      ...viewerProgress,
      interrupted: item.position ? item.episode?.episode : undefined,
    },
  )
  return (
    <>
      {show.controls}
      {item.synopsis && <p>{item.synopsis}</p>}
      <section
        data-seasons={show.seasons}
        tabIndex={-1}
        aria-label="Temporadas"
        className="flex flex-col gap-4"
      >
        <CasaEpisodePicker
          selection={show.selection}
          resume={resume}
          seasons={seasons}
          playback={playback}
        />
      </section>
    </>
  )
}

function CasaEpisodePicker({
  selection,
  resume,
  seasons,
  playback,
}: Omit<ComponentProps<typeof CasaEpisodes>, 'viewerProgress'> & {
  selection: ReturnType<typeof useShowControls>['selection']
}) {
  return (
    <EpisodePicker
      selection={selection}
      resume={resume}
      seasons={seasons}
      season={(number, children) => (
        <section key={number} className="flex flex-col gap-3">
          <h2 className="text-title-m">Temporada {number}</h2>
          <ul className="flex flex-col gap-3">{children}</ul>
        </section>
      )}
      row={(episode, playing, select, advance) => (
        <li
          id={episode.episode}
          key={episode.episode}
          className="flex flex-col gap-2"
        >
          <h3 className="text-title-s">
            {episode.code} · {episode.title}
          </h3>
          <div>
            <EpisodeAction
              {...playback}
              details={{ ...playback.details, episodeTitle: episode.title }}
              playing={playing}
              select={select}
              episode={{
                episodeId: episode.episode,
                season: episode.season,
                episode: episode.number,
                code: episode.code,
              }}
              advance={(id) => advance(id, playback.household)}
            />
          </div>
        </li>
      )}
    />
  )
}

/** This page with the settings area opened or closed, the rest kept. */
function settingsPath(
  search: Record<string, string | undefined>,
  area: SettingsArea | undefined,
) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...search, ajustes: area }))
    if (value) params.set(key, value)
  const query = params.toString()
  return '/perfis' + (query ? '?' + query : '')
}

const panel =
  'mx-auto flex w-full max-w-[464px] flex-col gap-4 rounded-lg border border-line bg-raised p-6'
const quiet = buttonClass({ variant: 'quiet' })
function accessError(error: string | undefined, message: string) {
  return (
    error && (
      <Alert>
        {error === 'limite'
          ? 'Muitas tentativas. Tente de novo em um minuto.'
          : message}
      </Alert>
    )
  )
}
function SharedLogin() {
  const { erro } = Route.useSearch()
  return (
    <div className={panel}>
      <h1 className="text-display font-stretch-condensed">
        Entrar com uma Casa
      </h1>
      <p>
        Use o acesso que um Dono criou em Casas para escolher perfis e ver as
        Prateleiras.
      </p>
      {accessError(erro, 'Confira o identificador e a senha da Casa.')}
      <HouseholdLoginForm />
      <AppLink href="/entrar" data-reload className={quiet}>
        Voltar para a entrada
      </AppLink>
    </div>
  )
}

/** The profile this browser chose last carries the velvet border, as a
 * chosen button does, until another is picked. */
const LAST_CHOICE =
  'data-last:border-brand data-last:bg-brand-tint data-last:font-bold'

function Picker({
  household,
  profiles,
}: {
  household: string
  profiles: View['profiles']
}) {
  const { erro } = Route.useSearch()
  return (
    <WebProfilePicker
      household={household}
      profiles={profiles}
      choiceClass={buttonClass({
        variant: 'secondary',
        className: `mb-3 mr-3 h-auto w-32 flex-col gap-2 py-4 align-top ${CHOSEN_PRESSED} ${LAST_CHOICE}`,
      })}
      avatar={({ avatar, name }) => (
        <Avatar large person={{ ...avatar, color: avatar.color ?? 0, name }} />
      )}
      secondary={buttonClass({ variant: 'quiet', className: 'self-start' })}
      primary={buttonClass({ className: 'self-start' })}
    >
      {erro === 'perfis' && <Alert>Confira os perfis e tente de novo.</Alert>}
    </WebProfilePicker>
  )
}

function Unlock({ person, name }: { person: string; name: string }) {
  const { erro, pessoa, explorar, sessao, escolha } = Route.useSearch()
  return (
    <form method="post" action="/api/casa/desbloquear" className={panel}>
      <h1 className="text-display font-stretch-condensed">
        Desbloquear perfil
      </h1>
      {accessError(erro, 'Confira o PIN e tente de novo.')}
      {Object.entries({
        pessoa: person,
        principal: pessoa,
        sessao,
        escolha,
        explorar,
      }).map(
        ([name, value]) =>
          value !== undefined && (
            <input key={name} type="hidden" name={name} value={value} />
          ),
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
      <AppLink data-reload href="/perfis" className={quiet}>
        Cancelar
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

const count = createServerFn({ method: 'GET' })
  .validator(
    (data: { person: string; filters: Record<string, string> }) => data,
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedCount } = await import('#/platform/households')
    return sharedCount(getRequest(), data.person, data.filters)
  })

const countDraft = (data: Parameters<typeof count>[0]['data']) =>
  count({ data })
const Browser = createWebDiscovery({
  Home: FinderHome,
  TriChip,
  useTotal: (person, filters) =>
    useCount(
      { person, filters },
      !filters.servico && !filters['sem-servico'],
      countDraft,
    ),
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
