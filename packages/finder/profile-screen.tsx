import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { Artwork, alert, body, heading, surface } from './cinema'
import { EntryCard } from './friends-screens'
import { PersonalListsSection } from './personal-lists'
import {
  appendPage,
  followWords,
  memberSince,
  profileCounts,
  watchDetails,
  type HistoryView,
  type ListPageView,
  type PersonalClient,
  type PersonalProfile,
  type ProfileView,
} from './personal'
import type { SocialPerson } from './social-views'

/** A Perfil's header as the site's: the name, since when, the counts and
 * the Favoritos with their posters. */
export function ProfileHeader({ page }: { page: ProfileView }) {
  const { profile, favorites } = page
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" className={heading}>
        {profile.name}
      </Text>
      <Text className={body}>{memberSince(profile.memberSince)}</Text>
      {page.asFollower === 'closed' && (
        <Text className={body}>
          Ninguém além de você vê o seu Perfil agora.
        </Text>
      )}
      <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
      {favorites.length > 0 && (
        <>
          <Text className={label}>Favoritos</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {favorites.map((favorite) => (
              <View key={favorite.film} style={{ width: 72 }}>
                <Artwork
                  film={{
                    id: favorite.film,
                    title: favorite.title,
                    poster: favorite.poster,
                  }}
                />
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  )
}

/** A Histórico, from its first page, with "Mais do Histórico" reading the
 * next through `read`. */
export function HistorySection({
  first,
  read,
  empty,
}: {
  first: HistoryView
  /** The next page; none where only the first is shown (the TV). */
  read?: (before: string | null) => Promise<HistoryView>
  empty: string
}) {
  const [history, setHistory] = useState(first)
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function nextPage() {
    if (!read) return
    setMore('busy')
    try {
      setHistory(appendPage(history, await read(history.next)))
      setMore('idle')
    } catch {
      setMore('failed')
    }
  }
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Histórico
      </Text>
      {history.items.length === 0 && <Text className={body}>{empty}</Text>}
      {history.items.map((watch) => (
        <EntryCard
          key={watch.id}
          title={`${watch.title}${watch.year ? ` (${watch.year})` : ''}`}
          details={watchDetails(watch)}
          text={watch.text}
          spoiler={watch.spoiler}
          poster={watch}
        />
      ))}
      {more === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não foi possível ler mais. Tente de novo.
        </Text>
      )}
      {read && history.next && more !== 'busy' && (
        <Choice onPress={() => void nextPage()}>
          <Text className={label}>Mais do Histórico</Text>
        </Choice>
      )}
    </>
  )
}

/** Seguir and Deixar de seguir, as the Perfil's button on the site. */
function FollowButton({
  account,
  page,
}: {
  account: PersonalClient
  page: PersonalProfile
}) {
  const [follow, setFollow] = useState(page.follow)
  const [failed, setFailed] = useState(false)
  const words = followWords(page.profile.name, follow)
  if (!words || !follow) return null
  async function toggle(on: boolean) {
    try {
      await account.follow(page.profile.handle, on)
      setFollow({ following: on })
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      {words.state && <Text className={body}>{words.state}</Text>}
      <Choice
        primary={!follow.following}
        onPress={() => void toggle(!follow.following)}
      >
        <Text className={label}>{words.action}</Text>
      </Choice>
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para mudar agora. Tente de novo.
        </Text>
      )}
    </>
  )
}

type Loaded = { page: PersonalProfile; history: HistoryView | null }

/** A Perfil and the first page of its Histórico, read once she opens it. */
function useLoadedProfile(
  account: PersonalClient,
  handle: string,
  asFollower: boolean,
) {
  const [state, setState] = useState<Loaded | 'busy' | 'missing' | 'failed'>(
    'busy',
  )
  useEffect(() => {
    void Promise.all([
      account.profile(asFollower ? undefined : handle, asFollower),
      asFollower
        ? Promise.resolve(null)
        : account.history(null, handle).catch(() => null),
    ]).then(
      ([page, history]) => setState({ page, history }),
      (error: unknown) =>
        setState(
          error instanceof Object && 'code' in error && error.code === 'missing'
            ? 'missing'
            : 'failed',
        ),
    )
  }, [account, handle, asFollower])
  return state
}

/** Another Pessoa's Perfil on the phone (#2155), as `/u/<handle>` shows it
 * to her: the header, Seguir, the Listas and the Histórico she may see; or
 * with `asFollower` her own as her followers see it. A Perfil she may not
 * see is the same "não existe" as one that does not exist. */
export function OtherProfile({
  account,
  person,
  asFollower = false,
  close,
}: {
  account: PersonalClient
  person: SocialPerson
  asFollower?: boolean
  close: () => void
}) {
  const state = useLoadedProfile(account, person.handle, asFollower)
  const loaded = typeof state === 'object' ? state : null
  return (
    <>
      <Choice quiet onPress={close}>
        <Text className={label}>Voltar</Text>
      </Choice>
      {state === 'busy' && (
        <View
          accessibilityState={{ busy: true }}
          style={{ height: 160, backgroundColor: surface, borderRadius: 8 }}
        />
      )}
      {(state === 'missing' || state === 'failed') && (
        <Text accessibilityRole="alert" className={alert}>
          {state === 'missing'
            ? `O Perfil de ${person.name} não existe ou não está aberto para você.`
            : 'Não foi possível abrir o Perfil. Tente de novo.'}
        </Text>
      )}
      {loaded && (
        <>
          <ProfileHeader page={loaded.page} />
          <FollowButton account={account} page={loaded.page} />
          <PersonalListsSection
            read={(list) => account.list(list.id, list.owner)}
            lists={loaded.page.lists}
            owner={loaded.page.profile.name}
          />
          {loaded.history && (
            <HistorySection
              first={loaded.history}
              read={(before) => account.history(before, person.handle)}
              empty={`${loaded.page.profile.name} não mostra o Histórico.`}
            />
          )}
        </>
      )}
    </>
  )
}

/** Her Perfil on the TV (#2155), as her followers see it on the site: the
 * header, her public Listas and the first page of her Histórico when she
 * shows it. Nothing private: the TV is the Casa's. */
export function TvProfile({
  person,
  read,
  openList,
  close,
}: {
  person: string
  read: (
    person: string,
  ) => Promise<ProfileView & { history: HistoryView | null }>
  openList: (person: string, id: string) => Promise<ListPageView>
  close: () => void
}) {
  const [state, setState] = useState<
    (ProfileView & { history: HistoryView | null }) | 'busy' | 'failed'
  >('busy')
  useEffect(() => {
    void read(person).then(setState, () => setState('failed'))
  }, [read, person])
  return (
    <>
      <Choice quiet preferred onPress={close}>
        <Text className={label}>Voltar</Text>
      </Choice>
      {state === 'busy' && (
        <View
          accessibilityState={{ busy: true }}
          style={{ height: 160, backgroundColor: surface, borderRadius: 8 }}
        />
      )}
      {state === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Este perfil não tem um Perfil aberto no Finder, ou não deu para lê-lo
          agora.
        </Text>
      )}
      {typeof state === 'object' && (
        <>
          <ProfileHeader page={state} />
          <PersonalListsSection
            read={(list) => openList(person, list.id)}
            lists={state.lists}
            owner={state.profile.name}
          />
          {state.history && (
            <HistorySection
              first={state.history}
              empty={`${state.profile.name} não mostra o Histórico.`}
            />
          )}
        </>
      )}
    </>
  )
}
