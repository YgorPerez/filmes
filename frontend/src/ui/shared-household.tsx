import { signInPath } from '#/content/paths'
import { useEffect, useState, type ComponentProps } from 'react'
import { forgetFiles } from '@filmes/finder/forget-links'
import { forgetStarts } from '@filmes/finder/pending-starts'
import { changeRefusal, waitSeconds } from '@filmes/finder/pin-wait'
import { browserStorage } from '@filmes/finder/settings'
import {
  createWebDiscovery,
  forgetLastViewers,
  homeLinks,
  WebProfilePicker,
  useRememberViewers,
} from '@filmes/finder/web-discovery'
import { PROFILE_MENU } from '@filmes/finder/profile-menu-words'
import { viewerTheme } from '@filmes/finder/viewer-theme'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { changeCasaProfile } from '#/content/profile-change'
import type {
  SharedHouseholdAsk,
  SharedHouseholdView as View,
} from '#/content/shared-household'
import { Avatar } from './ds/avatar'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FinderHome } from './ds/finder-home'
import { ResumeAction } from './ds/resume-action'
import { Alert, EmptyState } from './ds/notice'
import { ProfileMenu } from './ds/profile-menu'
import { ScreenBackLink } from './ds/screen-back-link'
import { TabBar } from './ds/tab-bar'
import {
  DeviceSettings,
  HouseholdSettings,
  ProfileSettings,
  SettingsMenu,
  type SettingsArea,
} from './finder-settings'
import { RequiredField } from './household-field'
import { HouseholdLoginForm } from './login'
import { AppLink, OutsideShell } from './outside-shell'
import { CasaExploreHead } from './shared-household-explore'
import { CasaGrid } from './shared-household-grid'
import { useTitleOrigin } from './shared-household-origin'
import { CasaPlayer, RemoveFromContinue } from './shared-household-player'
import { CasaViewers } from './shared-household-title'
import { useCasaMarks } from './shared-household-marks'
import { activeViewer, GridRating } from './shared-household-viewer'
import { ProfileFilm } from './shelf-page'

/** The address of `/perfis`. */
type SharedHouseholdSearch = {
  escolha?: string
  sessao: string
  pessoa: string
  explorar?: string
  filme?: string
  continuar?: string
  erro?: string
  espera?: string | number | undefined
  ajustes?: SettingsArea
  /** The picker, ready to choose several (#3674). */
  grupo?: 'sim'
}

function profileFrame(
  selected: View['selected'] | undefined,
  { explorar, filme, ajustes }: SharedHouseholdSearch,
) {
  // What fills the page: the home, Explorar's grid, or a column.
  const kind =
    !selected || ajustes || filme
      ? 'page'
      : explorar === undefined
        ? 'home'
        : 'explore'
  return {
    home: kind === 'home',
    frame: FRAME[kind],
    palette: viewerTheme(
      !ajustes,
      activeViewer(selected)?.playbackProfile.theme,
    ),
  } as const
}

type PageProps = {
  /** The Casa open in this browser; without one, the page asks for it. */
  data: View | null
  /** The saved home, when the read that checks it failed. */
  stale?: boolean
  search: SharedHouseholdSearch
  /** The address as the loader read it, the same object until it changes. */
  ask: SharedHouseholdAsk
}

/** `/perfis`: the Casa's login, "Quem está assistindo?", a PIN, or the
 * Casa's titles for who was picked. */
export function SharedHouseholdPage({ data, stale, search, ask }: PageProps) {
  const selected = data?.selected
  useTitleOrigin(data, search)
  const { home, frame, palette } = profileFrame(selected, search)
  return (
    <OutsideShell
      palette={palette}
      wide={home}
      tabs={!!selected}
      aside={data && <Bar data={data} search={search} />}
      watchers={selected?.viewers.map((viewer) => viewer.person)}
    >
      <div className={frame.page}>
        {stale && (
          <Alert>Mostrando dados salvos. Não foi possível atualizar.</Alert>
        )}
        {data ? (
          <Casa
            data={data}
            search={search}
            ask={ask}
            settings={frame.settings}
          />
        ) : (
          // The router keeps the keys `validateSearch` does not list.
          <SharedLogin
            erro={search.erro}
            back={(search as { voltar?: string }).voltar}
          />
        )}
      </div>
    </OutsideShell>
  )
}

type CasaProps = {
  data: View
  search: SharedHouseholdSearch
  ask: SharedHouseholdAsk
  settings: string
}

/** The signed-in Casa: its settings, then the picker or what was picked. */
function Casa({ data, search, ask, settings }: CasaProps) {
  const router = useRouter()
  const { pessoa, explorar, filme, continuar } = search
  const { selected } = data
  const [rating, setRating] = useState(false)
  useRememberViewers(data.household, selected)
  return (
    <>
      <Settings data={data} ajustes={search.ajustes} className={settings} />
      {selected ? (
        <div
          data-theme="dark"
          className={`flex flex-col bg-canvas text-fg scheme-dark ${filme ? 'gap-6' : 'gap-4'}`}
        >
          <GridRating
            value={{ chooser: activeViewer(selected), ask, rating, setRating }}
          >
            <ResumeAction
              value={(id) => (
                <RemoveFromContinue
                  household={data.household}
                  selected={selected}
                  film={id}
                />
              )}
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
                    ask={ask}
                    continuar={continuar}
                  />
                )}
              />
            </ResumeAction>
          </GridRating>
        </div>
      ) : (
        <Entry data={data} search={search} />
      )}
    </>
  )
}

/** "Quem está assistindo?", or the PIN of who was picked. */
function Entry({
  data: { household, locked, profiles },
  search,
}: {
  data: View
  search: SharedHouseholdSearch
}) {
  return locked ? (
    <Unlock person={locked.person} name={locked.name} search={search} />
  ) : (
    <Picker
      household={household}
      profiles={profiles}
      erro={search.erro}
      group={search.grupo === 'sim'}
    />
  )
}

const FRAME = {
  page: {
    page: 'mx-auto flex w-full max-w-page flex-col gap-section px-gutter pt-8',
    settings: 'contents',
  },
  explore: {
    page: 'mx-auto flex w-full max-w-page flex-col gap-4 px-gutter pt-4 min-[900px]:max-w-wide min-[900px]:pt-6',
    settings: 'contents',
  },
  home: {
    page: 'flex w-full flex-col',
    settings: 'flex flex-col gap-4 px-gutter pb-4 min-[900px]:px-gutter-wide',
  },
}

/** Você is a page of the site, of who chooses (#3679), where a phone changes
 * profile (#3685); the face, from 900px, has the settings of this browser. */
function Bar({ data, search }: { data: View; search: SharedHouseholdSearch }) {
  const { selected } = data
  return (
    <>
      {selected && (
        <TabBar
          shared
          viewers={selected.viewers}
          current={
            search.ajustes
              ? 'you'
              : search.explorar !== undefined
                ? 'explore'
                : 'today'
          }
          hrefs={{
            ...homeLinks(selected, search.explorar),
            you: '/voce',
          }}
        />
      )}
      <div className={selected ? 'max-[899px]:hidden' : undefined}>
        <ProfileMenu
          households={
            selected
              ? [{ id: data.household, name: data.name, faces: data.profiles }]
              : []
          }
          viewers={selected?.viewers ?? []}
          change={changeCasaProfile}
          pickerHref="/perfis"
          groupHref="/perfis?grupo=sim"
        >
          <SettingsMenu
            current={search.ajustes}
            href={(area) => settingsPath(search, area)}
          />
        </ProfileMenu>
      </div>
    </>
  )
}

/** The settings area the avatar menu opened (#1952), if any. */
function Settings({
  data,
  ajustes,
  className,
}: {
  data: View
  ajustes: SettingsArea | undefined
  className: string
}) {
  const { selected } = data
  const client = useQueryClient()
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
          person={chooser?.person}
          signOut={async () => {
            forgetLastViewers()
            await forgetFiles(browserStorage())
            client.clear()
          }}
        />
      )}
    </div>
  )
}

/** This page with the settings area opened or closed, the rest kept but what
 * asks to play, which is of the tap that opened it (#3912). */
function settingsPath(
  search: SharedHouseholdSearch,
  area: SettingsArea | undefined,
) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({
    ...search,
    continuar: undefined,
    ajustes: area,
  }))
    if (value) params.set(key, String(value))
  const query = params.toString()
  return '/perfis' + (query ? '?' + query : '')
}

const panel =
  'mx-auto flex w-full max-w-[464px] flex-col gap-4 rounded-lg border border-line bg-raised p-6'
const quiet = buttonClass({ variant: 'quiet' })
function accessError(error: string | undefined, message: string) {
  return (
    error && (
      <Alert>{error === 'limite' ? PROFILE_MENU.errors.limite : message}</Alert>
    )
  )
}

function SharedLogin({ erro, back }: { erro?: string; back?: string }) {
  // No Casa is open here: what the last one played is not for the next.
  useEffect(() => void forgetStarts(['shared'], browserStorage()), [])
  return (
    <div className={panel}>
      <h1 className="text-display font-stretch-condensed">
        Entrar com uma Casa
      </h1>
      <p>
        Use o acesso que um Dono criou em Casas para escolher um perfil e abrir
        as páginas dele.
      </p>
      {accessError(erro, 'Confira o identificador e a senha da Casa.')}
      <HouseholdLoginForm back={back} />
      <AppLink
        href={back ? signInPath(back) : '/entrar'}
        data-reload
        className={quiet}
      >
        Voltar para a entrada
      </AppLink>
    </div>
  )
}

/** A profile on the picker: her face and her name, with no box around them;
 * the ring that marks her is on the face. */
const TILE =
  'h-auto w-33 flex-col justify-start gap-1 p-1 text-center text-fg no-underline hover:no-underline'

function Picker({
  household,
  profiles,
  erro,
  group,
}: {
  household: string
  profiles: View['profiles']
  erro?: string
  group: boolean
}) {
  return (
    <WebProfilePicker
      household={household}
      profiles={profiles}
      group={group}
      Button={Button}
      tile={TILE}
      tileLink={buttonClass({ variant: 'quiet', className: TILE })}
      avatar={({ avatar, name }) => (
        <Avatar large person={{ ...avatar, color: avatar.color ?? 0, name }} />
      )}
    >
      {erro === 'perfis' && <Alert>Confira os perfis e tente de novo.</Alert>}
    </WebProfilePicker>
  )
}

function Unlock({
  person,
  name,
  search: { erro, espera, pessoa, explorar, sessao, escolha },
}: {
  person: string
  name: string
  search: SharedHouseholdSearch
}) {
  return (
    <form method="post" action="/api/casa/desbloquear" className={panel}>
      <h1 className="text-display font-stretch-condensed">
        Desbloquear perfil
      </h1>
      {erro && (
        <Alert>
          {changeRefusal({
            error: erro === 'limite' ? erro : 'pin',
            wait: waitSeconds(espera),
          })}
        </Alert>
      )}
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
      <RequiredField
        label={PROFILE_MENU.pin(name)}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        name="pin"
        pattern="[0-9]{4}"
        maxLength={4}
      />
      <Button type="submit">{PROFILE_MENU.open}</Button>
      <AppLink data-reload href="/perfis" className={quiet}>
        {PROFILE_MENU.back}
      </AppLink>
    </form>
  )
}

/** The home whose cards mark and rate as the profile that chooses. */
function CasaHome(props: ComponentProps<typeof FinderHome>) {
  return <FinderHome {...props} marks={useCasaMarks()} />
}

const Browser = createWebDiscovery({
  Home: CasaHome,
  Shelf: CasaGrid,
  Detail: ProfileFilm,
  Viewers: CasaViewers,
  Back: ScreenBackLink,
  ExploreHead: CasaExploreHead,
  Empty: ({ title, action }) => (
    <EmptyState icon="search" title={title} action={action}>
      Tente outras palavras ou menos filtros.
    </EmptyState>
  ),
  Alert,
  Button,
  secondary: buttonClass({ variant: 'secondary', className: 'self-start' }),
})
