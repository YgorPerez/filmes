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
import { DIARY } from './diary'
import { DiaryPage, DiaryPosters } from './diary-screen'
import type { TvProfile } from './client'
import { CreateList, ListEditor } from './list-editor'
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
import { FriendsSection } from './friends-screens'
import { ListPage, ListRows } from './personal-lists'
import { backName } from './page-names'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { Favorites, ProfileScreen, FollowsScreen } from './social-screens'
import type { HistoryView, ListView } from './social-views'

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

/** Histórico or Listas, the section as the title and the Pessoa under it; or her whole Perfil, as others see it.
 * `create` stands under the title of Listas. */
function ProfilePage({
  create,
  diary,
  section,
  page,
  open,
  friends,
  back,
}: {
  create: ReactNode
  section: SocialSection
  /** The months of posters, read-only in the preview. */
  diary: ReactNode
  page: TvProfile
  open: (id: string) => void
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
  if (section === 'history')
    return (
      <>
        <BackLink label="Você" onPress={back} />
        {diary}
      </>
    )
  return (
    <>
      <BackLink label="Você" onPress={back} />
      {section === 'lists' && (
        <>
          <PageTitle>Listas</PageTitle>
          <Text className={body}>{profile.name}</Text>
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
      {section === 'preview' ? <SectionTitle>Listas</SectionTitle> : create}
      <ListRows
        lists={page.profile.lists}
        owner={section === 'preview' ? profile.name : null}
        open={(list) => open(list.id)}
      />
      {section === 'preview' && page.history.items.length > 0 && (
        <>
          <SectionTitle>{DIARY.title}</SectionTitle>
          {diary}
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
  const { value, reload, set } = useRead(readProfile)
  const [opened, setOpened] = useState<string | null>(null)
  const [link, setLink] = useState('')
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
  const posters = {
    history: value.history,
    change: (history: HistoryView) => set({ ...value, history }),
    openTitle,
    television: true,
  }
  return (
    <>
      <ProfilePage
        create={
          <CreateList
            actor={value.profile.profile.name}
            create={async (title) =>
              setOpened(await client.createList(person, title))
            }
          />
        }
        diary={
          section === 'history' ? (
            <DiaryPage
              {...posters}
              person={value.profile.profile.name}
              read={(before) => client.diary(person, before)}
              edit={(post) => client.editDiary(person, post)}
              removeEpisode={(episode) => client.removeEpisode(person, episode)}
            />
          ) : (
            <DiaryPosters
              {...posters}
              read={(before) => client.diary(person, before, false)}
            />
          )
        }
        section={section}
        page={value}
        open={setOpened}
        friends={friends}
        back={back}
      />
      {section === 'lists' && (
        <>
          <SectionTitle>Lista compartilhada</SectionTitle>
          <Field
            title="Link da Lista"
            television
            value={link}
            change={setLink}
            limit={256}
          />
          <Choice onPress={() => setShared(link.trim() || null)}>
            <Text className={label}>Abrir Lista compartilhada</Text>
          </Choice>
        </>
      )}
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
  if (top?.kind === 'list')
    return <ListPage read={readList} back={pop} from={from} />
  return (
    <>
      <BackLink label="Perfil" onPress={back} />
      <FriendsSection nav={nav} />
    </>
  )
}
