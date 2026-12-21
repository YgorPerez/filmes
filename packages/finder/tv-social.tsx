import { useCallback, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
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
} from './social-parts'
import { Favorites, WatchCard } from './social-screens'
import type { ListJsonView, ListView } from './social-views'

export type SocialSection = 'history' | 'lists' | 'preview'

/** The TV client's reads of a Perfil and a Lista. */
type Reads = Pick<
  ReturnType<typeof finderClient>,
  'createList' | 'saveList' | 'search' | 'sharedList'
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
  section,
  page,
  open,
  back,
}: {
  section: SocialSection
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
          {page.history.items.length === 0 && (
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
  client,
  person,
  read,
  origin,
  back,
}: {
  origin: string
  person: string | null
  client: Reads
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
  if (person && value.viewer === 'owner' && list.owner === person)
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
        origin={origin}
        key={opened ?? shared}
        client={client}
        person={section === 'lists' ? person : null}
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
        page={value}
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
