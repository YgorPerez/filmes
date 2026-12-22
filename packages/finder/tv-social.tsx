import { useCallback, useState, useMemo, useEffect } from 'react'
import { BackHandler, ScrollView, Text, View } from 'react-native'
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
  Heading,
  backChoice,
  card,
  titled,
  useRead,
  type SocialNav,
  type SocialRoute,
} from './social-parts'
import type { PersonalClient } from './personal'
import { FriendsSection } from './friends-screens'
import {
  Favorites,
  WatchCard,
  ProfileScreen,
  FollowsScreen,
} from './social-screens'
import type { ListJsonView, ListView } from './social-views'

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

/** Her Listas as a row of cards the D-pad walks; OK opens one. */
function ListCards({
  lists,
  open,
}: {
  lists: readonly ListJsonView[]
  open: (id: string) => void
}) {
  if (lists.length === 0)
    return <Text className={body}>Nenhuma Lista ainda.</Text>
  return (
    <ScrollView horizontal contentContainerClassName="gap-3">
      {lists.map((list, index) => (
        <Choice
          card
          key={list.id}
          preferred={index === 0}
          onPress={() => open(list.id)}
        >
          <View className="gap-0.5 w-55">
            <Text className={label} numberOfLines={2}>
              {list.title}
            </Text>
            <Text className={body}>{listDetails(list)}</Text>
          </View>
        </Choice>
      ))}
    </ScrollView>
  )
}

function ProfilePage({
  remove,
  section,
  page,
  open,
  back,
}: {
  section: SocialSection
  remove: (episode: string) => Promise<void>
  page: TvProfile
  open: (id: string) => void
  back: () => void
}) {
  const { profile } = page.profile
  if (section === 'preview' && page.profile.asFollower !== 'open')
    return (
      <>
        {backChoice(back)}
        <Text className={body}>Seu Perfil não está público.</Text>
      </>
    )
  return (
    <>
      {backChoice(back)}
      <Heading>{profile.name}</Heading>
      {section === 'preview' && (
        <>
          <Text className={body}>{memberSince(profile.memberSince)}</Text>
          <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
          <Favorites favorites={page.profile.favorites} />
        </>
      )}
      {section !== 'history' && (
        <>
          <Text accessibilityRole="header" className={label}>
            Listas
          </Text>
          <ListCards lists={page.profile.lists} open={open} />
        </>
      )}
      {section !== 'lists' && (
        <>
          <Text accessibilityRole="header" className={label}>
            Histórico
          </Text>
          {section === 'history' && (
            <EpisodeHistory
              series={page.history.series ?? []}
              remove={remove}
            />
          )}
          {!page.history.series?.length && page.history.items.length === 0 && (
            <Text className={body}>Nenhum registro no Histórico.</Text>
          )}
          {page.history.items.map((watch) => (
            <WatchCard key={watch.id} watch={watch} />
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
}: {
  editor?: { origin: string; person: string; client: Reads }
  read: () => Promise<ListView>
  back: () => void
}) {
  const { value, reload } = useRead(read)
  if (value === 'busy') return <Busy />
  if (value === 'failed' || value === 'missing')
    return (
      <>
        {backChoice(back)}
        <Failed>Não deu para abrir esta Lista.</Failed>
      </>
    )
  const { list } = value
  if (editor && value.viewer === 'owner' && list.owner === editor.person) {
    const { client, person, origin } = editor
    return (
      <>
        {backChoice(back)}
        <Heading>{list.title}</Heading>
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
      {backChoice(back)}
      <Heading>{list.title}</Heading>
      <Text className={body}>{`${value.name} · ${listDetails(list)}`}</Text>
      {list.description && <Text className={body}>{list.description}</Text>}
      {list.items.length === 0 && (
        <Text className={body}>Esta Lista ainda não tem filmes.</Text>
      )}
      {list.items.map((item, index) => (
        <View key={item.film} className={card}>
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
        </View>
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
}: {
  origin: string
  section: SocialSection
  client: Reads
  person: string
  back: () => void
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
        {backChoice(back)}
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
        back={back}
      />
      {section === 'lists' && (
        <>
          <CreateList
            actor={value.profile.profile.name}
            create={async (title) =>
              setOpened(await client.createList(person, title))
            }
          />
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
}: {
  client: { friends: (person: string) => PersonalClient }
  person: string
  back: () => void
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
        {backChoice(back)}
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
    go: (route) => setStack((routes) => [...routes, route]),
  }
  if (top?.kind === 'profile')
    return (
      <ProfileScreen
        key={stack.length}
        nav={nav}
        handle={top.handle}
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
        back={pop}
      />
    )
  if (top?.kind === 'list') return <OpenList read={readList} back={pop} />
  return (
    <>
      {backChoice(back)}
      <FriendsSection nav={nav} />
    </>
  )
}
