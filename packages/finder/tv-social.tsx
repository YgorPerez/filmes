import {
  useCallback,
  useState,
  useMemo,
  useEffect,
  type ReactNode,
} from 'react'
import { BackHandler, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { EpisodeHistory } from './episode-history'
import type { TvProfile } from './client'
import { CreateList, ListEditor } from './list-editor'
import type { finderClient } from './client'
import { listDetails, memberSince, profileCounts } from './personal'
import {
  Busy,
  Cover,
  Failed,
  Field,
  card,
  titled,
  useRead,
  type SocialNav,
  type SocialRoute,
  type OpenTitle,
} from './social-parts'
import type { PersonalClient } from './personal'
import { FriendsSection } from './friends-screens'
import { ListRows } from './personal-lists'
import { backName } from './page-names'
import { cn } from './cn'
import { BackLink, PageTitle, ReadingRow, SectionTitle } from './page-parts'
import {
  Favorites,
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
 * `create` stands under the title of Listas. */
function ProfilePage({
  create,
  remove,
  section,
  page,
  open,
  openTitle,
  back,
}: {
  create: ReactNode
  section: SocialSection
  remove: (episode: string) => Promise<void>
  page: TvProfile
  open: (id: string) => void
  openTitle?: OpenTitle
  back: () => void
}) {
  const { profile } = page.profile
  if (section === 'preview' && page.profile.asFollower !== 'open')
    return (
      <>
        <BackLink label="Você" onPress={back} />
        <Text className={body}>Seu Perfil não está público.</Text>
      </>
    )
  return (
    <>
      <BackLink label="Você" onPress={back} />
      {section !== 'preview' && (
        <>
          <PageTitle>
            {section === 'history' ? 'Histórico' : 'Listas'}
          </PageTitle>
          <Text className={body}>{profile.name}</Text>
        </>
      )}
      {section === 'preview' && (
        <>
          <PageTitle>{profile.name}</PageTitle>
          <Text className={body}>{memberSince(profile.memberSince)}</Text>
          <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
          <Favorites favorites={page.profile.favorites} />
        </>
      )}
      {section !== 'history' && (
        <>
          {section === 'preview' ? <SectionTitle>Listas</SectionTitle> : create}
          <ListRows
            lists={page.profile.lists}
            owner={section === 'preview' ? profile.name : null}
            open={(list) => open(list.id)}
          />
        </>
      )}
      {section !== 'lists' && (
        <>
          {section === 'preview' && <SectionTitle>Histórico</SectionTitle>}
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

function OpenList({
  editor,
  read,
  back,
  from,
}: {
  editor?: { origin: string; person: string; client: Reads }
  read: () => Promise<ListView>
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const { value, reload } = useRead(read)
  if (value === 'busy') return <Busy />
  if (value === 'failed' || value === 'missing')
    return (
      <>
        <BackLink label={from} onPress={back} />
        <Failed>Não deu para abrir esta Lista.</Failed>
      </>
    )
  const { list } = value
  if (editor && value.viewer === 'owner' && list.owner === editor.person) {
    const { client, person, origin } = editor
    return (
      <>
        <BackLink label={from} onPress={back} />
        <PageTitle>{list.title}</PageTitle>
        <ListEditor
          tv
          origin={origin}
          view={value}
          search={(query) => client.search(person, query)}
          save={async (body) => {
            await client.saveList(person, body)
            reload()
          }}
        />
      </>
    )
  }
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>{list.title}</PageTitle>
      <Text className={body}>{`${value.name} · ${listDetails(list)}`}</Text>
      {list.description && <Text className={body}>{list.description}</Text>}
      {list.items.length === 0 && (
        <Text className={body}>Esta Lista ainda não tem filmes.</Text>
      )}
      {list.items.map((item, index) => (
        <ReadingRow key={item.film} className={cn(card, 'p-[9px]')}>
          <Cover
            film={item.film}
            title={item.title}
            poster={value.covers[item.film]}
          />
          <View className="flex-1 gap-1">
            <Text className={label}>
              {list.ranked ? `${index + 1}. ` : ''}
              {titled(item)}
            </Text>
            {item.note && <Text className={body}>{item.note}</Text>}
          </View>
        </ReadingRow>
      ))}
    </>
  )
}

/** One shortcut for the active Casa profile. The preview always reads as a follower. */
export function TvSocial({
  origin,
  section,
  client,
  person,
  back,
  openTitle,
}: {
  origin: string
  section: SocialSection
  client: Reads
  person: string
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
      <OpenList
        key={opened ?? shared}
        editor={section === 'lists' ? { origin, person, client } : undefined}
        read={readList}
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
      </>
    )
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
        <BackLink label="Você" onPress={back} />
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
    return <OpenList read={readList} back={pop} from={from} />
  return (
    <>
      <BackLink label="Você" onPress={back} />
      <FriendsSection nav={nav} />
    </>
  )
}
