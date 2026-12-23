import {
  useCallback,
  useState,
  useMemo,
  useEffect,
  type ReactNode,
} from 'react'
import { BackHandler, Text } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { EpisodeHistory } from './episode-history'
import type { TvProfile } from './client'
import { ListEditor } from './list-editor'
import { NewListHead } from './new-list'
import { NO_LISTS } from './list-card'
import type { finderClient } from './client'
import { memberSince, profileCounts } from './personal'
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
import { ListCards, ListPage, ListRows } from './personal-lists'
import { backName } from './page-names'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import {
  Favorites,
  SeenLine,
  WatchCard,
  ProfileScreen,
  FollowsScreen,
} from './social-screens'
import type { ListView } from './social-views'

export type SocialSection = 'history' | 'lists' | 'preview'

/** The TV client's reads of a Perfil and a Lista. */
type Reads = Pick<
  ReturnType<typeof finderClient>,
  'removeEpisode' | 'createList' | 'saveList' | 'search' | 'sharedList'
> & {
  socialProfile: (person: string, personal: boolean) => Promise<TvProfile>
  socialList: (
    person: string,
    id: string,
    personal: boolean,
  ) => Promise<ListView>
}

/** Histórico or Listas, the section as the title and the Pessoa under it; or her whole Perfil, as others see it.
 * `newList` is the head of Listas. */
function ProfilePage({
  newList,
  remove,
  section,
  page,
  open,
  openTitle,
  friends,
  back,
}: {
  /** The head of Listas, with its +. */
  newList: ReactNode
  section: SocialSection
  remove: (episode: string) => Promise<void>
  page: TvProfile
  open: (id: string) => void
  openTitle?: OpenTitle
  friends?: () => void
  back: () => void
}) {
  const { profile } = page.profile
  if (section === 'preview' && page.profile.asFollower !== 'open')
    return (
      <>
        <BackLink label="Você" onPress={back} />
        <PageTitle>{profile.name}</PageTitle>
        <Text className={body}>Seu Perfil não está público.</Text>
        {friends && <ListRow title="Amigos" onPress={friends} />}
      </>
    )
  return (
    <>
      <BackLink label="Você" onPress={back} />
      {section === 'history' && (
        <>
          <PageTitle>Histórico</PageTitle>
          <Text className={body}>{profile.name}</Text>
        </>
      )}
      {section === 'lists' && (
        <>
          {newList}
          <ListCards
            lists={page.profile.lists}
            covers={page.profile.listCovers}
            open={(list) => open(list.id)}
          />
        </>
      )}
      {section === 'preview' && (
        <>
          <PageTitle>{profile.name}</PageTitle>
          <Text className={body}>{memberSince(profile.memberSince)}</Text>
          <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
          <Text className={body}>Assim os outros veem o seu Perfil.</Text>
          {friends && <ListRow title="Amigos" onPress={friends} />}
          <Favorites favorites={page.profile.favorites} />
        </>
      )}
      {section === 'preview' && (
        <>
          <SectionTitle>Listas</SectionTitle>
          <ListRows
            lists={page.profile.lists}
            owner={profile.name}
            open={(list) => open(list.id)}
          />
        </>
      )}
      {section !== 'lists' && (
        <>
          {section === 'preview' && <SectionTitle>Histórico</SectionTitle>}
          {section === 'history' && <SeenLine history={page.history} />}
          {section === 'history' && (
            <EpisodeHistory
              series={page.history.series ?? []}
              remove={remove}
              openTitle={openTitle}
            />
          )}
          {!page.history.series?.length && page.history.items.length === 0 && (
            <Text className={body}>Nenhum registro no Histórico.</Text>
          )}
          {page.history.items.map((watch) => (
            <WatchCard key={watch.id} watch={watch} openTitle={openTitle} />
          ))}
        </>
      )}
    </>
  )
}

/** One shortcut for the active Casa profile. The preview always reads as a follower. */
export function TvSocial({
  origin,
  section,
  client,
  person,
  friends,
  back,
  openTitle,
}: {
  origin: string
  section: SocialSection
  client: Reads
  person: string
  /** Opens Amigos from her Perfil, where no tab does (#2972). */
  friends?: () => void
  back: () => void
  openTitle?: OpenTitle
}) {
  const readProfile = useCallback(
    () => client.socialProfile(person, section !== 'preview'),
    [client, person, section],
  )
  const { value, reload } = useRead(readProfile)
  const [updated, setUpdated] = useState<{ person: string; page: TvProfile }>()
  const [opened, setOpened] = useState<string | null>(null)
  const [shared, setShared] = useState<string | null>(null)
  const readList = useCallback(
    () =>
      shared
        ? client.sharedList(person, shared)
        : opened
          ? client.socialList(person, opened, section !== 'preview')
          : Promise.reject(new Error('none')),
    [client, person, opened, section, shared],
  )
  if (opened || shared)
    return (
      <ListPage
        key={opened ?? shared}
        me={section === 'lists' ? person : undefined}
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
        from={section === 'lists' ? 'Listas' : 'Perfil'}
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
        <BackLink label="Você" onPress={back} />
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
  return (
    <>
      <ProfilePage
        newList={
          <NewListHead
            title="Listas"
            detail={value.profile.profile.name}
            television
            empty={value.profile.lists.length === 0 ? NO_LISTS : undefined}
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
        }
        section={section}
        page={
          section === 'history' && updated?.person === person
            ? updated.page
            : value
        }
        remove={async (episode) => {
          await client.removeEpisode(person, episode)
          setUpdated({ person, page: await readProfile() })
        }}
        open={setOpened}
        openTitle={openTitle}
        friends={friends}
        back={back}
      />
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
  const readList = useCallback(
    () =>
      top?.kind === 'list'
        ? account.list(top.id, top.owner)
        : Promise.reject(new Error('none')),
    [top, account],
  )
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
  const from = backName(stack, 'Amigos')
  const nav: SocialNav = {
    account,
    me: person,
    actor: value.profile.name,
    paired: true,
    go: (route) => setStack((routes) => [...routes, route]),
    openTitle,
  }
  if (top?.kind === 'profile')
    return (
      <ProfileScreen
        key={stack.length}
        nav={nav}
        handle={top.handle}
        from={from}
        back={pop}
      />
    )
  if (top?.kind === 'follows')
    return (
      <FollowsScreen
        key={stack.length}
        nav={nav}
        handle={top.handle}
        name={top.name}
        side={top.side}
        from={from}
        back={pop}
      />
    )
  if (top?.kind === 'block')
    return (
      <BlockScreen
        key={stack.length}
        route={top}
        nav={nav}
        from={from}
        back={pop}
      />
    )
  if (top?.kind === 'list')
    return <ListPage read={readList} back={pop} from={from} />
  return (
    <>
      <BackLink label="Perfil" onPress={back} />
      <FriendsSection nav={nav} />
    </>
  )
}
