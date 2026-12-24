import { useCallback, useState, useMemo, useEffect } from 'react'
import { BackHandler, Text } from 'react-native'
import { Choice, label } from './access'
import { DiaryPage, ProfileDiaryScreen } from './diary-screen'
import { FavoritesScreen } from './favorites-screen'
import { FindPeopleScreen } from './find-people-screen'
import type { TvProfile } from './client'
import { ListEditor } from './list-editor'
import { NewListHead } from './new-list'
import { NO_LISTS } from './list-card'
import type { finderClient } from './client'
import {
  Busy,
  Failed,
  Field,
  useRead,
  type SocialNav,
  type SocialRoute,
  type OpenTitle,
} from './social-parts'
import type { PersonalClient } from './personal'
import { BlockScreen } from './feed-block'
import { FriendsSection } from './friends-screens'
import { ListCards, ListPage } from './personal-lists'
import { backName } from './page-names'
import { BackLink, SectionTitle } from './page-parts'
import { ProfileScreen, FollowsScreen } from './social-screens'
import type { HistoryView, ListView } from './social-views'

/** `preview` is her own Perfil (`OwnProfile`). */
export type SocialSection = 'history' | 'lists' | 'preview'

/** The TV client's reads of a Perfil and a Lista. */
type Reads = Pick<
  ReturnType<typeof finderClient>,
  | 'removeEpisode'
  | 'diary'
  | 'editDiary'
  | 'createList'
  | 'saveList'
  | 'search'
  | 'sharedList'
> & {
  socialProfile: (person: string, personal: boolean) => Promise<TvProfile>
  socialList: (
    person: string,
    id: string,
    personal: boolean,
  ) => Promise<ListView>
}

/** Diário or Listas of the active Casa profile. */
export function TvSocial({
  origin,
  section,
  client,
  person,
  back,
  from,
  openTitle,
}: {
  origin: string
  section: 'history' | 'lists'
  client: Reads
  person: string
  back: () => void
  /** The page Voltar goes to: Você, or her Perfil. */
  from: string
  openTitle?: OpenTitle
}) {
  const readProfile = useCallback(
    () => client.socialProfile(person, true),
    [client, person],
  )
  const { value, reload, set } = useRead(readProfile)
  const [opened, setOpened] = useState<string | null>(null)
  const [shared, setShared] = useState<string | null>(null)
  const readList = useCallback(
    () =>
      shared
        ? client.sharedList(person, shared)
        : opened
          ? client.socialList(person, opened, true)
          : Promise.reject(new Error('none')),
    [client, person, opened, shared],
  )
  if (opened || shared)
    return (
      <ListPage
        key={opened ?? shared}
        me={person}
        read={readList}
        actions={(view, owner, reloadList) =>
          owner && (
            <ListEditor
              tv
              origin={origin}
              view={view}
              search={(query) => client.search(person, query)}
              save={async (body) => {
                await client.saveList(person, body)
                reloadList()
              }}
            />
          )
        }
        from="Listas"
        back={() => {
          setShared(null)
          setOpened(null)
          reload()
        }}
      />
    )
  if (value === 'busy') return <Busy />
  if (value === 'failed' || value === 'missing')
    return (
      <>
        <BackLink label={from} onPress={back} />
        <Failed>
          {value === 'missing'
            ? 'Esta Pessoa ainda não tem Perfil no Finder.'
            : 'Não deu para abrir o Perfil. Tente de novo.'}
        </Failed>
        {value === 'failed' && (
          <Choice onPress={reload}>
            <Text className={label}>Tentar novamente</Text>
          </Choice>
        )}
      </>
    )
  const { profile, history } = value
  return (
    <>
      <BackLink label={from} onPress={back} />
      {section === 'history' ? (
        <DiaryPage
          history={history}
          change={(next: HistoryView) => set({ ...value, history: next })}
          openTitle={openTitle}
          television
          person={profile.profile.name}
          read={(before) => client.diary(person, before)}
          edit={(post) => client.editDiary(person, post)}
          removeEpisode={(episode) => client.removeEpisode(person, episode)}
        />
      ) : (
        <>
          <NewListHead
            title="Listas"
            detail={profile.profile.name}
            television
            empty={profile.lists.length === 0 ? NO_LISTS : undefined}
            create={async (title) =>
              setOpened(await client.createList(person, title))
            }
            more={(close) => (
              <SharedLink
                open={(link) => {
                  close()
                  setShared(link)
                }}
              />
            )}
          />
          <ListCards
            lists={profile.lists}
            covers={profile.listCovers}
            open={(list) => setOpened(list.id)}
          />
        </>
      )}
    </>
  )
}

/** Under the form of a new Lista: the way to one someone sent her. */
function SharedLink({ open }: { open: (link: string) => void }) {
  const [link, setLink] = useState<string | null>(null)
  if (link === null)
    return (
      <Choice quiet onPress={() => setLink('')}>
        <Text className={label}>Abrir Lista compartilhada</Text>
      </Choice>
    )
  return (
    <>
      <SectionTitle>Lista compartilhada</SectionTitle>
      <Field
        title="Link da Lista"
        television
        value={link}
        change={setLink}
        limit={256}
      />
      <Choice onPress={() => link.trim() && open(link.trim())}>
        <Text className={label}>Abrir</Text>
      </Choice>
    </>
  )
}

/** The screens a paired device opens over a page, one over the other, each closed by Voltar. */
function useStack() {
  const [stack, setStack] = useState<SocialRoute[]>([])
  const top = stack.at(-1)
  const pop = useCallback(() => setStack((routes) => routes.slice(0, -1)), [])
  useEffect(() => {
    if (!top) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      pop()
      return true
    })
    return () => listener.remove()
  }, [top, pop])
  const go = useCallback(
    (route: SocialRoute) => setStack((routes) => [...routes, route]),
    [],
  )
  return { stack, top, pop, go }
}

/** The page of `route`; none for what a paired device does not open. */
function PairedRoute({
  route,
  nav,
  from,
  back,
}: {
  route: SocialRoute
  nav: SocialNav
  from: string
  back: () => void
}) {
  const { account } = nav
  const readList = useCallback(
    () =>
      route.kind === 'list'
        ? account.list(route.id, route.owner)
        : Promise.reject(new Error('none')),
    [route, account],
  )
  const page = { nav, from, back }
  switch (route.kind) {
    case 'profile':
      return (
        <ProfileScreen
          {...page}
          handle={route.handle}
          asFollower={route.asFollower}
        />
      )
    case 'follows':
      return (
        <FollowsScreen
          {...page}
          handle={route.handle}
          name={route.name}
          side={route.side}
        />
      )
    case 'diary':
      return (
        <ProfileDiaryScreen
          {...page}
          handle={route.handle}
          name={route.name}
          asFollower={route.asFollower}
        />
      )
    case 'block':
      return <BlockScreen {...page} route={route} />
    case 'people':
      return <FindPeopleScreen {...page} />
    case 'list':
      return <ListPage read={readList} back={back} from={from} />
    default:
      return null
  }
}

/** A paired device always reads as the selected Pessoa, even while inspecting another Perfil. */
export function PairedFriends({
  client,
  person,
  back,
  openTitle,
}: {
  client: { friends: (person: string) => PersonalClient }
  person: string
  back: () => void
  openTitle?: OpenTitle
}) {
  const account = useMemo(() => client.friends(person), [client, person])
  const { value, reload } = useRead(account.profile)
  const { stack, top, pop, go } = useStack()
  if (value === 'busy') return <Busy />
  if (typeof value !== 'object' || value.profile.handle !== person)
    return (
      <>
        <BackLink label="Perfil" onPress={back} />
        <Failed>
          Para abrir Amigos, escolha um perfil com Conta e desbloqueie se
          precisar.
        </Failed>
        <Choice onPress={reload}>
          <Text className={label}>Tentar de novo</Text>
        </Choice>
      </>
    )
  const nav: SocialNav = {
    account,
    me: person,
    actor: value.profile.name,
    paired: true,
    go,
    openTitle,
  }
  if (top)
    return (
      <PairedRoute
        key={stack.length}
        route={top}
        nav={nav}
        from={backName(stack, 'Amigos')}
        back={pop}
      />
    )
  return (
    <>
      <BackLink label="Perfil" onPress={back} />
      <FriendsSection nav={nav} />
    </>
  )
}

/** Her own Perfil (#2984), which her face over Você opens: as she sees it, with her Avatar and where her Favoritos
 * change; "Como os outros me veem" reads it as a follower does. */
export function OwnProfile({
  origin,
  client,
  person,
  name,
  open,
  friends,
  back,
  openTitle,
}: {
  origin: string
  client: Pick<ReturnType<typeof finderClient>, 'favorites'> &
    Pick<Reads, 'socialProfile'> & {
      friends: (person: string) => PersonalClient
    }
  person: string
  name: string
  /** Her own Diário and Listas, where she edits them. */
  open: (section: 'history' | 'lists') => void
  /** Opens Amigos, where no tab does (#2972). */
  friends?: () => void
  back: () => void
  openTitle?: OpenTitle
}) {
  const account = useMemo(() => client.friends(person), [client, person])
  const { stack, top, pop, go } = useStack()
  const [picking, setPicking] = useState(false)
  const source = useMemo(() => client.favorites(person), [client, person])
  useEffect(() => {
    if (!picking) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setPicking(false)
      return true
    })
    return () => listener.remove()
  }, [picking])
  const read = useCallback(async () => {
    const page = await client.socialProfile(person, true)
    return [page.profile, page.history] as const
  }, [client, person])
  const readFavorites = useCallback(
    async () => (await read())[0].favorites,
    [read],
  )
  const nav: SocialNav = {
    account,
    me: person,
    actor: name,
    paired: true,
    origin,
    go,
    openTitle,
  }
  if (picking)
    return (
      <FavoritesScreen
        source={source}
        read={readFavorites}
        back={() => setPicking(false)}
      />
    )
  if (top)
    return (
      <PairedRoute
        key={stack.length}
        route={top}
        nav={nav}
        from={backName(stack, 'Perfil')}
        back={pop}
      />
    )
  return (
    <ProfileScreen
      nav={nav}
      handle={person}
      from="Você"
      back={back}
      own={{
        read,
        favorites: () => setPicking(true),
        diary: () => open('history'),
        lists: () => open('lists'),
        friends,
      }}
    />
  )
}
