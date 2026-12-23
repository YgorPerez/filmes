import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link, primaryLabel } from './access'
import { body } from './cinema'
import {
  dayText,
  followWords,
  listsWords,
  memberSince,
  profileCounts,
  watchDetails,
} from './personal'
import { ListRows } from './personal-lists'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import {
  Busy,
  Cover,
  EntryCard,
  Failed,
  Field,
  FlagChoices,
  ReactLine,
  titled,
  useAct,
  useRead,
  type SocialNav,
  type OpenTitle,
} from './social-parts'
import type {
  HistoryView,
  FavoriteView,
  HistoryWatchView,
  ProfileView,
} from './social-views'
import { seenText } from './seen-words'
import { ask } from './question'
import { FOLLOW_ROWS } from './you-words'

// Another Perfil, the follow lists and an item's Curtidas and comments on the phone (#2155), as the site's
// `/u/<handle>`, `/seguidores` and the reactions under a watch or a Lista show them. What she may see is the engine's.

export function Favorites({
  favorites,
}: {
  favorites: readonly FavoriteView[]
}) {
  if (favorites.length === 0) return null
  return (
    <>
      <SectionTitle>Favoritos</SectionTitle>
      <View className="flex-row gap-2">
        {favorites.map((favorite) => (
          <View key={favorite.film} className="w-18 gap-0.5">
            <Cover
              film={favorite.film}
              title={favorite.title}
              poster={favorite.poster}
            />
            <Text className="text-caption text-fg-2" numberOfLines={3}>
              {titled(favorite)}
            </Text>
          </View>
        ))}
      </View>
    </>
  )
}

/** The header of a Perfil: the name, since when, the counts (Seguidores and Seguindo open their lists). */
export function ProfileHeader({
  view,
  nav,
}: {
  view: ProfileView
  nav: SocialNav
}) {
  const { profile } = view
  const counts = profileCounts(profile)
  const follows = (side: 'followers' | 'following') =>
    nav.go({
      kind: 'follows',
      handle: profile.handle,
      name: profile.name,
      side,
    })
  return (
    <View className="gap-1.5">
      <PageTitle>{profile.name}</PageTitle>
      <Text className={body}>{memberSince(profile.memberSince)}</Text>
      {!profile.public && (
        <Text className={body}>Seu Perfil está fechado: só você o vê.</Text>
      )}
      {profile.hidden && (
        <Text className={body}>
          Oculto pela moderação: {profile.hidden.reason}.
        </Text>
      )}
      <Text className={body}>{counts.slice(0, 2).join(' · ')}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice quiet onPress={() => follows('followers')}>
          <Text className={link}>{counts[2]}</Text>
        </Choice>
        <Choice quiet onPress={() => follows('following')}>
          <Text className={link}>{counts[3]}</Text>
        </Choice>
      </View>
      <Favorites favorites={view.favorites} />
    </View>
  )
}

/** What her Histórico has, counted as the Perfil and the Estatísticas count it. */
export function SeenLine({ history }: { history: HistoryView }) {
  if (history.items.length === 0 && !history.series?.length) return null
  return <Text className={body}>{seenText(history.counts)}</Text>
}

export function WatchCard({
  watch,
  nav,
  openTitle: given,
}: {
  watch: HistoryWatchView
  nav?: SocialNav
  openTitle?: OpenTitle
}) {
  const openTitle = given ?? nav?.openTitle
  return (
    <EntryCard
      title={titled(watch)}
      rating={watch.rating}
      details={watchDetails(watch)}
      text={watch.text}
      spoiler={watch.spoiler}
      open={openTitle && (() => openTitle(watch.film))}
      cover={
        <Cover film={watch.film} title={watch.title} poster={watch.poster} />
      }
    >
      {nav && watch.visibility === 'public' && (
        <ReactLine
          nav={nav}
          target={watch.target}
          title={titled(watch)}
          hearts={0}
          comments={0}
        />
      )}
    </EntryCard>
  )
}

/** Seguir, Denunciar and Bloquear on another's Perfil; none on her own. */
function ProfileActions({
  view,
  nav,
  reload,
  gone,
}: {
  view: ProfileView
  nav: SocialNav
  reload: () => void
  gone: () => void
}) {
  const act = useAct(nav.account)
  const [flagging, setFlagging] = useState(false)
  const { handle, name } = view.profile
  if (handle === nav.me) return null
  const words = followWords(name, view.follow?.following ?? false)
  async function toggle() {
    const on = !(view.follow?.following ?? false)
    if (await act.run('seguir', { handle, on })) reload()
  }
  function block() {
    ask({
      title: `Bloquear ${name}?`,
      text: 'Nenhuma das duas verá a outra, e o Seguir entre vocês sai.',
      answers: [
        {
          text: 'Bloquear',
          danger: true,
          onPress: () =>
            void act.run('bloquear', { handle }).then((done) => done && gone()),
        },
      ],
    })
  }
  return (
    <View className="gap-2">
      <Text className={body}>Agindo como {nav.actor}</Text>
      {words.state && <Text className={body}>{words.state}</Text>}
      {view.follow && (
        <Choice primary={!view.follow.following} onPress={() => void toggle()}>
          <Text className={!view.follow.following ? primaryLabel : label}>
            {words.action}
          </Text>
        </Choice>
      )}
      <View className="flex-row flex-wrap gap-2">
        {!nav.paired && (
          <Choice quiet onPress={() => setFlagging(!flagging)}>
            <Text className={label}>Denunciar</Text>
          </Choice>
        )}
        <Choice quiet onPress={block}>
          <Text className={label}>Bloquear</Text>
        </Choice>
      </View>
      {flagging && (
        <FlagChoices
          target={`profile:${handle}`}
          act={act}
          done={() => setFlagging(false)}
        />
      )}
      {act.failed && <Failed>{act.failed}</Failed>}
    </View>
  )
}

/** A Perfil, hers or another's, as she sees it: the header, Seguir, Favoritos, Listas and the first watches. */
export function ProfileScreen({
  nav,
  handle,
  asFollower = false,
  back,
  from,
}: {
  nav: SocialNav
  handle: string
  asFollower?: boolean
  back: () => void
  /** The page Voltar goes to. */
  from?: string
}) {
  const read = useCallback(
    () =>
      Promise.all([
        nav.account.profile(handle, asFollower),
        nav.account.history(null, handle, asFollower).catch(() => null),
      ]),
    [nav.account, handle, asFollower],
  )
  const { value, reload } = useRead(read)
  if (value === 'busy')
    return (
      <>
        <BackLink label={from} onPress={back} />
        <Busy />
      </>
    )
  if (value === 'failed' || value === 'missing')
    return (
      <>
        <BackLink label={from} onPress={back} />
        <Failed>
          {value === 'missing'
            ? 'Este Perfil não existe ou você não pode vê-lo.'
            : 'Não foi possível abrir o Perfil. Tente de novo.'}
        </Failed>
      </>
    )
  const [view, history] = value
  if (asFollower && view.asFollower !== 'open')
    return (
      <>
        <BackLink label={from} onPress={back} />
        <Text className={body}>Seu Perfil não está público.</Text>
      </>
    )
  return (
    <>
      <BackLink label={from} onPress={back} />
      {asFollower && (
        <Text className={body}>Assim os outros veem o seu Perfil.</Text>
      )}
      <ProfileHeader view={view} nav={nav} />
      {!asFollower && (
        <ProfileActions view={view} nav={nav} reload={reload} gone={back} />
      )}
      <SectionTitle>{listsWords(view.profile.name).heading}</SectionTitle>
      <ListRows
        open={(list) =>
          nav.go({ kind: 'list', id: list.id, owner: list.owner })
        }
        lists={view.lists}
        owner={view.profile.name}
      />
      {history && history.items.length > 0 && (
        <>
          <SectionTitle>Histórico</SectionTitle>
          {history.items.map((watch, index) => (
            <WatchCard key={`${watch.id}-${index}`} watch={watch} nav={nav} />
          ))}
        </>
      )}
    </>
  )
}

/** Who follows a Perfil, or whom it follows; a name opens that Perfil. */
export function FollowsScreen({
  nav,
  handle,
  name,
  side,
  back,
  from,
}: {
  nav: SocialNav
  handle: string
  name: string
  side: 'followers' | 'following'
  back: () => void
  /** The page Voltar goes to. */
  from?: string
}) {
  const read = useCallback(
    () => nav.account.follows(handle, side),
    [nav.account, handle, side],
  )
  const { value } = useRead(read)
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>
        {handle === nav.me
          ? FOLLOW_ROWS[side]
          : side === 'followers'
            ? `Seguidores de ${name}`
            : `${name} segue`}
      </PageTitle>
      {value === 'busy' && <Busy />}
      {(value === 'failed' || value === 'missing') && (
        <Failed>Não foi possível abrir a lista.</Failed>
      )}
      {typeof value === 'object' && value.list.people.length === 0 && (
        <Text className={body}>Ninguém por aqui ainda.</Text>
      )}
      {typeof value === 'object' &&
        value.list.people.map((person) => (
          <ListRow
            key={person.handle}
            title={person.name}
            detail={`desde ${dayText(person.since)}`}
            onPress={() => nav.go({ kind: 'profile', handle: person.handle })}
          />
        ))}
    </>
  )
}

/** An item's Curtidas and comments: Curtir, the comments she sees, hers to remove, and a new one. */
export function ReactionsScreen({
  nav,
  target,
  title,
  back,
  from,
}: {
  nav: SocialNav
  target: string
  title: string
  back: () => void
  /** The page Voltar goes to. */
  from?: string
}) {
  const read = useCallback(
    () => nav.account.reactions(target),
    [nav.account, target],
  )
  const { value, reload } = useRead(read)
  const act = useAct(nav.account)
  const [text, setText] = useState('')
  async function heart(on: boolean) {
    if (await act.run('curtir', { target, on })) reload()
  }
  async function send() {
    if (await act.run('comentar', { target, text: text.trim() })) {
      setText('')
      reload()
    }
  }
  async function remove(id: string) {
    if (await act.run('comentario-apagar', { id })) reload()
  }
  if (typeof value !== 'object')
    return (
      <>
        <BackLink label={from} onPress={back} />
        {value === 'busy' ? (
          <Busy />
        ) : (
          <Failed>Isso não está mais aqui.</Failed>
        )}
      </>
    )
  const mine = value.owner === nav.me
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>{title}</PageTitle>
      <Text className={body}>
        {value.hearts === 1 ? '1 Curtida' : `${value.hearts} Curtidas`}
      </Text>
      {!mine && (
        <Choice
          selected={value.hearted}
          onPress={() => void heart(!value.hearted)}
        >
          <Text className={label}>
            {value.hearted ? '✓ Curtido' : 'Curtir'}
          </Text>
        </Choice>
      )}
      {value.comments.map((said) => (
        <EntryCard
          key={said.id}
          title={said.name}
          details={dayText(said.written)}
          text={said.text}
          spoiler={false}
        >
          {(said.author === nav.me || mine) && (
            <Choice quiet onPress={() => void remove(said.id)}>
              <Text className={label}>Apagar</Text>
            </Choice>
          )}
        </EntryCard>
      ))}
      <Field
        title="Comentar"
        value={text}
        change={setText}
        limit={2000}
        multiline
      />
      <Choice primary onPress={() => void send()}>
        <Text className={primaryLabel}>Comentar</Text>
      </Choice>
      {act.failed && <Failed>{act.failed}</Failed>}
    </>
  )
}
