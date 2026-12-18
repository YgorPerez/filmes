import { useCallback, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { TvProfile } from './client'
import { listDetails, memberSince, profileCounts } from './personal'
import {
  Busy,
  Cover,
  Failed,
  Heading,
  backChoice,
  cardStyle,
  titled,
  useRead,
} from './social-parts'
import { Favorites, WatchCard } from './social-screens'
import type { ListJsonView, ListView } from './social-views'

// Her Perfil, Listas and Histórico on the Casa's TV (#2155): the same pieces as the phone's, only what her
// followers see, read-only. The TV is the Casa's, so nothing she alone sees, and no Seguir, Curtir or editing.

/** The TV client's reads of a Perfil and a Lista. */
type Reads = {
  socialProfile: (person: string) => Promise<TvProfile>
  socialList: (person: string, id: string) => Promise<ListView>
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
    return <Text className={body}>Nenhuma Lista pública ainda.</Text>
  return (
    <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
      {lists.map((list, index) => (
        <Choice
          card
          key={list.id}
          preferred={index === 0}
          onPress={() => open(list.id)}
        >
          <View style={{ gap: 2, width: 220 }}>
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
  page,
  open,
  back,
}: {
  page: TvProfile
  open: (id: string) => void
  back: () => void
}) {
  const { profile } = page.profile
  return (
    <>
      {backChoice(back)}
      <Heading>{profile.name}</Heading>
      <Text className={body}>{memberSince(profile.memberSince)}</Text>
      <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
      <Favorites favorites={page.profile.favorites} />
      <Text accessibilityRole="header" className={label}>
        Listas
      </Text>
      <ListCards lists={page.profile.lists} open={open} />
      <Text accessibilityRole="header" className={label}>
        Histórico
      </Text>
      {page.history.items.length === 0 && (
        <Text className={body}>Nada público no Histórico ainda.</Text>
      )}
      {page.history.items.slice(0, 12).map((watch) => (
        <WatchCard key={watch.id} watch={watch} />
      ))}
    </>
  )
}

function OpenList({
  read,
  back,
}: {
  read: () => Promise<ListView>
  back: () => void
}) {
  const { value } = useRead(read)
  if (value === 'busy') return <Busy />
  if (value === 'failed' || value === 'missing')
    return (
      <>
        {backChoice(back)}
        <Failed>Não deu para abrir esta Lista.</Failed>
      </>
    )
  const { list } = value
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
        <View
          key={item.film}
          style={{ ...cardStyle, flexDirection: 'row', gap: 12 }}
        >
          <Cover
            film={item.film}
            title={item.title}
            poster={value.covers[item.film]}
          />
          <View style={{ flex: 1, gap: 4 }}>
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

/** "Perfil e Listas" of the chosen profile on the TV. */
export function TvSocial({
  client,
  person,
  back,
}: {
  client: Reads
  person: string
  back: () => void
}) {
  const readProfile = useCallback(
    () => client.socialProfile(person),
    [client, person],
  )
  const { value } = useRead(readProfile)
  const [opened, setOpened] = useState<string | null>(null)
  const readList = useCallback(
    () =>
      opened
        ? client.socialList(person, opened)
        : Promise.reject(new Error('none')),
    [client, person, opened],
  )
  if (opened) return <OpenList read={readList} back={() => setOpened(null)} />
  if (value === 'busy') return <Busy />
  if (value === 'failed' || value === 'missing')
    return (
      <>
        {backChoice(back)}
        <Failed>
          {value === 'missing'
            ? 'Este perfil ainda não tem Perfil público no filmes.'
            : 'Não deu para abrir o Perfil. Tente de novo.'}
        </Failed>
      </>
    )
  return <ProfilePage page={value} open={setOpened} back={back} />
}
