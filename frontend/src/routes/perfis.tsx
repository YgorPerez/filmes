import { forgetLinks } from '@filmes/finder/kept-links'
import { browserStorage } from '@filmes/finder/settings'
import {
  episodeCounts,
  confirmEpisodes,
  saveEpisodes,
  type Change,
  type Receipt,
} from '@filmes/finder/episode-marks'
import { EpisodePreview, useSeason } from '#/ui/season-previews'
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
import { type ComponentProps, useState, useEffect } from 'react'
import {
  actionLabel,
  offerGroups,
  TITLE_PAGE,
  titleShortcuts,
  type TitlePage,
} from '@filmes/finder/title-page'
import { cardInfo } from '@filmes/finder/home'
import { EpisodePicker, type Film } from '@filmes/finder/screens'
import { EpisodeAction, FilmPlayer } from '#/ui/film-watch'
import { RatingStrip } from '#/ui/rating-strip'
import { ProfileFilm, ProfileShelf } from '#/ui/shelf-page'
import { useCount } from '#/ui/list-filters'
import { TriChip } from '#/ui/ds/chip'
import { plainClick } from '#/ui/came-from'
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
    const { householdView, householdTitle } =
      await import('#/platform/households')
    const view = await householdView(
      getRequest(),
      data.person,
      data.session,
      data.explore,
      data.film,
      data.refresh ? 'refresh' : 'saved',
    )
    return (
      view && { ...view, title: await householdTitle(view.selected, data.film) }
    )
  })

const changeTitle = createServerFn({ method: 'POST' })
  .validator(
    (value: {
      person: string
      session: string
      explore?: string
      film: string
      chooser: string
      action: string
    }) => ({
      person: searchText(value?.person) ?? '',
      session: searchText(value?.session) ?? '',
      explore: searchText(value?.explore)?.slice(0, 8000),
      film: searchText(value?.film),
      chooser: searchText(value?.chooser),
      action: searchText(value?.action),
    }),
  )
  .handler(async ({ data }) => {
    const { householdView, householdTitle } =
      await import('#/platform/households')
    const view = await householdView(
      getRequest(),
      data.person,
      data.session,
      data.explore,
      data.film,
      'refresh',
    )
    if (
      !view?.selected ||
      view.selected.chooser !== data.chooser ||
      !data.action
    )
      return null
    return householdTitle(view.selected, data.film, data.action)
  })

const historyText = (value: unknown) => searchText(value) ?? ''
const changeHistory = createServerFn({ method: 'POST' })
  .validator(
    (
      value: Change & {
        person?: string
        session?: string
        explore?: string
        film: string
        chooser: string
      },
    ) => ({
      person: historyText(value.person),
      session: historyText(value.session),
      explore: searchText(value.explore)?.slice(0, 8000),
      film: historyText(value.film),
      chooser: historyText(value.chooser),
      episode: historyText(value.episode),
      requestId: historyText(value.requestId),
      undo: searchText(value?.undo),
    }),
  )
  .handler(async ({ data }) => {
    const { householdEpisodeChange } = await import('#/platform/households')
    return householdEpisodeChange(getRequest(), data)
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

const ORIGIN_KEY = 'finder:title-origin'
const rowOf = (card: HTMLAnchorElement) =>
  card.closest('section[aria-labelledby]')?.getAttribute('aria-labelledby') ??
  card.dataset.homeRow
const filmOf = (card: HTMLAnchorElement) =>
  new URL(card.href).searchParams.get('filme')
function cardsOf(row?: string) {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>(
      'a[data-reload][href*="filme="]',
    ),
  ).filter((card) => rowOf(card) === row)
}
function rememberTitle(event: MouseEvent, scope: string) {
  if (!plainClick(event) || !(event.target instanceof Element)) return
  const link = event.target.closest('a')
  if (!link) return
  const row = rowOf(link)
  const index = cardsOf(row).indexOf(link)
  if (index < 0) return
  try {
    sessionStorage.setItem(
      ORIGIN_KEY,
      JSON.stringify({
        scope,
        row,
        index,
        id: filmOf(link),
        x: link.closest('ol')?.scrollLeft,
        y: window.scrollY,
      }),
    )
  } catch {
    /* Storage may be disabled. */
  }
}

function readOrigin(scope: string) {
  try {
    const saved = sessionStorage.getItem(ORIGIN_KEY)
    if (!saved) return
    sessionStorage.removeItem(ORIGIN_KEY)
    const value = JSON.parse(saved)
    if (
      !value ||
      typeof value !== 'object' ||
      !('scope' in value) ||
      value.scope !== scope
    )
      return
    return titlePosition(value)
  } catch {
    /* A direct visit has no return target. */
  }
}

function titlePosition(value: object) {
  if (
    !('index' in value) ||
    typeof value.index !== 'number' ||
    !('y' in value) ||
    typeof value.y !== 'number' ||
    !('id' in value)
  )
    return
  return {
    index: value.index,
    y: value.y,
    id: value.id,
    row: 'row' in value ? searchText(value.row) : undefined,
    x: 'x' in value && typeof value.x === 'number' ? value.x : undefined,
  }
}

/** A Casa uses full document links. Restore only among links rendered
 * for the newly verified selection, even if a shelf changed meanwhile. */
function restoreTitle(scope: string) {
  const origin = readOrigin(scope)
  if (!origin) return
  const row = cardsOf(origin.row)
  const target =
    row.find((card) => filmOf(card) === origin.id) ??
    row[Math.min(origin.index, row.length - 1)]
  if (!target) return
  const track = target.closest('ol')
  if (track && origin.x !== undefined) track.scrollLeft = origin.x
  window.scrollTo(0, origin.y)
  target.focus({ preventScroll: true })
}

function useTitleOrigin(data: View | null) {
  const { explorar, filme } = Route.useSearch()
  const selected = data?.selected
  const scope =
    selected && !filme
      ? JSON.stringify([
          data?.household,
          selected.chooser,
          selected.session,
          selected.viewers.map((viewer) => viewer.person),
          explorar,
        ])
      : undefined
  useEffect(() => {
    if (!scope) return
    const restore = () => restoreTitle(scope)
    const remember = (event: MouseEvent) => rememberTitle(event, scope)
    restore()
    window.addEventListener('pageshow', restore)
    document.addEventListener('click', remember, true)
    return () => {
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('click', remember, true)
    }
  }, [scope])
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
  useTitleOrigin(data)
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
                title={data.title}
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
        <DeviceSettings
          signOut={() => {
            forgetLastViewers()
            forgetLinks(browserStorage())
          }}
        />
      )}
    </div>
  )
}

function CasaTitle({
  initial,
  chooser,
  name,
}: {
  initial: TitlePage
  chooser: string
  name: string
}) {
  const [page, update] = useState(initial)
  const [status, setStatus] = useState('')
  const deps = Route.useLoaderDeps()
  async function save(action: string) {
    setStatus('Salvando…')
    const result = await changeTitle({
      data: { ...deps, film: page.id, chooser, action },
    }).catch(() => null)
    if (result) update(result)
    setStatus(result ? 'Salvo.' : TITLE_PAGE.failed)
  }
  const { you } = page
  return (
    <section aria-label="Sobre o título" className="flex flex-col gap-3">
      <h2 className="text-title-s">Para {name}</h2>
      {you?.rating != null && (
        <p>
          Nota de {name} · {you.rating}/10
        </p>
      )}
      {you?.predicted && <p>{you.predicted.caption}</p>}
      <div className="flex flex-wrap gap-2">
        {you?.actions.map((item) => {
          const key =
            item.kind === 'unveto' ? item.kind + ':' + item.id : item.kind
          return (
            <button
              key={key}
              className={buttonClass({ variant: 'secondary' })}
              disabled={status === 'Salvando…'}
              onClick={() => void save(key)}
            >
              {actionLabel(item)}
            </button>
          )
        })}
      </div>
      {status && <p role="status">{status}</p>}
      <CasaShortcuts page={page} />
    </section>
  )
}

function CasaOffers({ watch }: { watch: TitlePage['watch'] }) {
  if (!watch) return TITLE_PAGE.unavailable
  const groups = offerGroups(watch)
  return (
    <>
      {groups.length
        ? groups.map((group) => (
            <p key={group.label}>
              {group.label} ·{' '}
              {group.offers.map((offer) => offer.name).join(', ')}
            </p>
          ))
        : TITLE_PAGE.noOffer}
      <p className="text-caption text-fg-2">
        {TITLE_PAGE.checked(watch.checkedOn)}
      </p>
    </>
  )
}

function CasaShortcuts({ page }: { page: TitlePage }) {
  const { about, you } = page
  const content = {
    why: you?.why.length
      ? you.why.map((line) => <p key={line.text}>{line.text}</p>)
      : TITLE_PAGE.noReasons,
    watch: <CasaOffers watch={page.watch} />,
    cast: about.cast?.map((person) => person.name).join(', '),
    ficha: about.ficha?.map((row) => (
      <p key={row.label}>
        {row.label} · {row.value}
      </p>
    )),
  }
  return titleShortcuts(page).map((key) => (
    <details key={key}>
      <summary className="cursor-pointer py-2 text-control-m text-brand-ink">
        {TITLE_PAGE[key]}
      </summary>
      {content[key]}
    </details>
  ))
}

function playsImmediately(continuar: string | undefined, item: Film) {
  return (
    continuar === 'sim' && (cardInfo(item).continuing || item.kind !== 'show')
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

function CasaPlayer(props: CasaPlayerProps & { title: TitlePage | null }) {
  const { title, household, selected, item } = props
  const { continuar } = Route.useSearch()
  const chooser = activeViewer(selected)
  if (!chooser) return null
  const details = title && (
    <CasaTitle initial={title} chooser={chooser.person} name={chooser.name} />
  )
  const continuing = cardInfo(item).continuing
  // `continuar=sim` plays at once: where she stopped, or a film from the
  // start, as the hero's Assistir asks (#2103).
  const resumeNow = playsImmediately(continuar, item)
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
        <CasaShow
          key={chooser.person + item.id}
          viewer={title?.you ? chooser : undefined}
          details={details}
          selected={selected}
          playback={playback}
        />
      ) : (
        <FilmPlayer {...playback} />
      )}
      {item.kind !== 'show' && details}
      {personal}
    </>
  )
}

function CasaShow({
  viewer,
  details,
  selected,
  playback,
}: {
  selected: NonNullable<View['selected']>
  details: React.ReactNode
  playback: ComponentProps<typeof CasaEpisodes>['playback']
  viewer?: { person: string; name: string }
}) {
  const item = playback.details
  if (!selected.seasons.length)
    return (
      <>
        {details}
        <p>Nenhum episódio disponível nesta Casa.</p>
        {item.synopsis && <p className="line-clamp-5">{item.synopsis}</p>}
      </>
    )
  return (
    <CasaEpisodes
      viewer={viewer}
      details={details}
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
  viewer,
  details,
  viewerProgress,
  playback,
  seasons,
  resume,
}: {
  details: React.ReactNode
  viewer?: { person: string; name: string }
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
      {details}
      {item.synopsis && <p className="line-clamp-5">{item.synopsis}</p>}
      <section
        data-seasons={show.seasons}
        tabIndex={-1}
        aria-label="Temporadas"
        className="flex flex-col gap-4"
      >
        <CasaEpisodePicker
          viewer={viewer}
          viewerProgress={viewerProgress}
          selection={show.selection}
          resume={resume}
          seasons={seasons}
          playback={playback}
        />
      </section>
    </>
  )
}

type CasaEpisodeRowProps = {
  history: React.ReactNode
  viewerProgress: ComponentProps<typeof CasaEpisodes>['viewerProgress']
  interrupted?: string
  playback: ComponentProps<typeof CasaEpisodes>['playback']
  playing: boolean
  select: () => void
  advance: (id: string, household: string) => void
  episode: ComponentProps<
    typeof CasaEpisodes
  >['seasons'][number]['episodes'][number]
  preview: ComponentProps<typeof EpisodePreview>['item']
}

function casaEpisodeRow({
  history,
  viewerProgress,
  interrupted,
  playback,
  playing,
  select,
  advance,
  episode,
  preview,
}: CasaEpisodeRowProps) {
  return (
    <li
      id={episode.episode}
      key={episode.episode}
      className="flex flex-col gap-2 border-b border-line py-2"
    >
      <EpisodePreview
        item={preview}
        image={playback.details.backdrop ?? playback.details.poster}
        status={
          interrupted === episode.episode
            ? 'Continuar'
            : viewerProgress?.next === episode.code
              ? 'A seguir'
              : null
        }
      >
        {viewerProgress?.watched.includes(episode.episode) && (
          <span>visto</span>
        )}
      </EpisodePreview>
      <div>
        <EpisodeAction
          {...playback}
          details={{
            ...playback.details,
            episodeTitle: preview.title,
          }}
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
        {history}
      </div>
    </li>
  )
}

function CasaEpisodePicker({
  viewer,
  viewerProgress,
  selection,
  resume,
  seasons,
  playback,
}: Omit<ComponentProps<typeof CasaEpisodes>, 'details'> & {
  selection: ReturnType<typeof useShowControls>['selection']
}) {
  const item = playback.details
  const interrupted = item.position ? item.episode?.episode : undefined
  const history = useEpisodeHistory(
    viewer,
    playback.film,
    seasons,
    viewerProgress,
  )
  const browse = useSeason(
    playback.film,
    seasons,
    selection[0],
    resume,
    interrupted,
    viewerProgress?.next,
    Route.useLoaderDeps(),
  )
  return (
    <>
      {browse.selector}
      {history.notice}
      <EpisodePicker
        selection={selection}
        resume={resume}
        seasons={browse.seasons}
        season={browse.list}
        row={(episode, playing, select, advance) =>
          casaEpisodeRow({
            history: history.action(episode.episode, episode.code),
            viewerProgress,
            interrupted,
            playback,
            episode,
            preview: browse.preview(episode),
            playing,
            select,
            advance,
          })
        }
      />
    </>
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
function CasaGrid(props: ComponentProps<typeof ProfileShelf>) {
  const selected = Route.useLoaderData()?.selected
  const chooser = selected?.viewers.find((p) => p.person === selected.chooser)
  return chooser ? (
    <RatingGrid key={chooser.person} {...props} chooser={chooser} />
  ) : (
    <ProfileShelf {...props} />
  )
}

function useGridRating(person: string) {
  const deps = Route.useLoaderDeps()
  const [open, select] = useState<Film>()
  const [marks, update] = useState<Record<string, number>>({})
  const [status, change] = useState<'ready' | 'saving' | 'failed'>('ready')
  async function save(value: number) {
    if (!open || status === 'saving') return
    change('saving')
    const page = await changeTitle({
      data: {
        ...deps,
        film: open.id,
        chooser: person,
        action: 'nota:' + value,
      },
    }).catch(() => null)
    if (page?.you?.rating !== value) return change('failed')
    update((current) => ({ ...current, [open.id]: value }))
    change('ready')
    select(undefined)
  }
  function choose(film?: Film) {
    if (status === 'saving') return
    select(film)
    change('ready')
  }
  return { marks, open, status, save, choose }
}

function RatingGrid({
  films,
  href,
  chooser,
}: ComponentProps<typeof ProfileShelf> & {
  chooser: { person: string; name: string }
}) {
  const [rating, toggle] = useState(false)
  const { marks, open, status, save, choose } = useGridRating(chooser.person)
  const close = () => choose()
  return (
    <>
      <button
        type="button"
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
        aria-pressed={rating}
        disabled={status === 'saving'}
        onClick={() => {
          close()
          toggle(!rating)
        }}
      >
        {rating ? 'Concluir' : 'Dar notas'} · {chooser.name}
      </button>
      <ProfileShelf
        films={films.map((f) =>
          marks[f.id] === undefined ? f : { ...f, seen: marks[f.id] },
        )}
        href={href}
        rate={rating ? choose : undefined}
      />
      {open && (
        <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-t-lg border border-line bg-raised px-4 pt-3 pb-bar-safe">
          {status === 'failed' && (
            <Alert>Não foi possível confirmar a nota.</Alert>
          )}
          {status === 'saving' && <p role="status">Salvando nota…</p>}
          <RatingStrip
            key={open.id}
            title={`${open.title} · ${chooser.name}`}
            value={open.seen ?? undefined}
            onRate={(value) => void save(value)}
            onClose={close}
          />
        </div>
      )}
    </>
  )
}

const Browser = createWebDiscovery({
  Home: FinderHome,
  TriChip,
  useTotal: (person, filters) =>
    useCount(
      { person, filters },
      !filters.servico && !filters['sem-servico'],
      countDraft,
    ),
  Shelf: CasaGrid,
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

function useEpisodeHistory(
  viewer: ComponentProps<typeof CasaEpisodes>['viewer'],
  film: string,
  seasons: ComponentProps<typeof CasaEpisodes>['seasons'],
  progress: ComponentProps<typeof CasaEpisodes>['viewerProgress'],
) {
  const router = useRouter()
  const deps = Route.useLoaderDeps()
  const [receipt, remember] = useState<Receipt>()
  const [retry, setRetry] = useState<Change>()
  const [status, setStatus] = useState<'saving' | 'refresh' | 'saved'>()
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  async function run(change: Change) {
    if (!viewer) return
    setStatus('saving')
    setRetry(undefined)
    const result = await saveEpisodes(
      change,
      async (action) => {
        const done = await changeHistory({
          data: { ...deps, film, chooser: viewer.person, ...action },
        })
        if (!done) throw new Error('Episode change refused')
        return done.undo
      },
      () => router.invalidate(),
    )
    if (result.failed === 'write') {
      setRetry(change)
      setStatus(undefined)
      return
    }
    remember(result.receipt)
    setStatus(result.failed ? 'refresh' : 'saved')
  }
  function mark(episode: string, count: number) {
    if (
      viewer &&
      (count === 1 || window.confirm(confirmEpisodes(viewer.name, count)))
    )
      void run({ episode, requestId: crypto.randomUUID() })
  }
  async function refresh() {
    await router.invalidate()
    setStatus('saved')
  }
  const disabled = status === 'saving' || !!retry || status === 'refresh'
  const style = buttonClass({ variant: 'quiet' })
  function notice() {
    if (!viewer || !progress) return null
    return (
      <div role="status">
        {status === 'saving' && 'Salvando…'}
        {status === 'saved' && 'Histórico atualizado. '}
        {retry && (
          <>
            Não foi possível confirmar a alteração.{' '}
            <button className={style} onClick={() => void run(retry)}>
              Tentar salvar novamente
            </button>
          </>
        )}
        {status === 'refresh' && (
          <>
            Salvo. Não foi possível atualizar.{' '}
            <button className={style} onClick={() => void refresh()}>
              Atualizar
            </button>
          </>
        )}
        {receipt && (
          <button
            className={style}
            disabled={!!retry || status === 'saving'}
            onClick={() =>
              void run({
                episode: receipt.episode,
                undo: receipt.token,
                requestId: crypto.randomUUID(),
              })
            }
          >
            Desfazer
          </button>
        )}
      </div>
    )
  }
  return {
    notice: notice(),
    action(episode: string, code: string) {
      const count = counts.get(episode)
      if (!viewer || !progress || !count) return null
      const button = (
        <button
          className={style}
          disabled={disabled}
          onClick={() => mark(episode, count)}
        >
          Vi até aqui
        </button>
      )
      return progress.next === code || (!progress.next && count === 1) ? (
        button
      ) : (
        <details>
          <summary className="cursor-pointer py-2">
            Mais opções de {code}
          </summary>
          {button}
        </details>
      )
    },
  }
}
