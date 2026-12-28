import { useCallback, useState } from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import { NotOpened } from './not-opened'
import { Choice, dangerLabel, label, primaryLabel } from './access'
import { body } from './cinema'
import { More } from './card-menu'
import { shortDate } from './dates'
import { followWords } from './personal'
import { ProfileLists } from './personal-lists'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import {
  Busy,
  EntryCard,
  Failed,
  Field,
  FlagChoices,
  useAct,
  useRead,
  type SocialNav,
} from './social-parts'
import type { HistoryView, ProfileView } from './social-views'
import { LatestEntries } from './diary-screen'
import { ProfileAside, ProfileTop } from './profile-top'
import { PROFILE_WORDS } from './profile-words'
import { Dialog, DialogContent } from './ui/dialog'
import { ask } from './question'
import { FOLLOW_ROWS } from './you-words'

// Another Perfil, the follow lists and an item's Curtidas and comments on the phone (#2155), as the site's
// `/u/<handle>`, `/seguidores` and the reactions under a watch or a Lista show them. What she may see is the engine's.

/** Seguir, the one button on someone else's Perfil (D33). */
function Follow({
  view,
  nav,
  reload,
}: {
  view: ProfileView
  nav: SocialNav
  reload: () => void
}) {
  const act = useAct(nav.account)
  const { handle, name } = view.profile
  if (!view.follow) return null
  const { following } = view.follow
  const words = followWords(name, following)
  async function toggle() {
    if (await act.run('seguir', { handle, on: !following })) reload()
  }
  return (
    <View className="gap-2">
      {/* A device many share says who follows. */}
      {nav.paired && <Text className={body}>Agindo como {nav.actor}</Text>}
      {words.state && <Text className={body}>{words.state}</Text>}
      <Choice primary={!following} onPress={() => void toggle()}>
        <Text className={following ? label : primaryLabel}>{words.action}</Text>
      </Choice>
      {act.failed && <Failed>{act.failed}</Failed>}
    </View>
  )
}

/** The ⋯ on someone else's Perfil: Denunciar, which a paired TV has not, and Bloquear. */
function ProfileMenu({
  view,
  nav,
  gone,
}: {
  view: ProfileView
  nav: SocialNav
  gone: () => void
}) {
  const act = useAct(nav.account)
  const [open, setOpen] = useState(false)
  const [flagging, setFlagging] = useState(false)
  const { handle, name } = view.profile
  function close() {
    setOpen(false)
    setFlagging(false)
  }
  function block() {
    close()
    ask({
      title: `Bloquear ${name}?`,
      text: 'Nenhuma das duas verá a outra, e o Seguir entre vocês sai.',
      answers: [
        {
          text: 'Bloquear',
          danger: true,
          onPress: () =>
            void act.run('bloquear', { handle }).then((done) => {
              if (done) gone()
              else setOpen(true)
            }),
        },
      ],
    })
  }
  return (
    <>
      <Choice
        quiet
        accessibilityLabel={PROFILE_WORDS.more(name)}
        expanded={open}
        onPress={() => setOpen(true)}
      >
        <More bare />
      </Choice>
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent side={Platform.isTV ? 'center' : 'bottom'}>
          <ScrollView
            className="grow-0"
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-3 p-4"
          >
            <SectionTitle>{name}</SectionTitle>
            {!nav.paired && (
              <Choice
                expanded={flagging}
                onPress={() => setFlagging(!flagging)}
              >
                <Text className={label}>Denunciar</Text>
              </Choice>
            )}
            {flagging ? (
              <FlagChoices
                target={`profile:${handle}`}
                act={act}
                done={close}
              />
            ) : (
              <Choice danger preferred={nav.paired} onPress={block}>
                <Text className={dangerLabel}>Bloquear</Text>
              </Choice>
            )}
            {act.failed && <Failed>{act.failed}</Failed>}
          </ScrollView>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** What her own Perfil adds (#2984): her own read of it, where she picks her Favoritos, and her own Diário and Listas. */
export type OwnPages = {
  read: () => Promise<readonly [ProfileView, HistoryView]>
  favorites: () => void
  diary: () => void
  lists: () => void
  /** Amigos, where no tab opens it (the TV). */
  friends?: () => void
}

/** A Perfil, hers or another's, as she sees it: the top, the latest of the Diário and the Listas. */
export function ProfileScreen({
  nav,
  handle,
  asFollower = false,
  own,
  back,
  from,
}: {
  nav: SocialNav
  handle: string
  asFollower?: boolean
  own?: OwnPages
  back: () => void
  /** The page Voltar goes to. */
  from?: string
}) {
  const readOwn = own?.read
  const read = useCallback(
    (): Promise<readonly [ProfileView, HistoryView | null]> =>
      readOwn
        ? readOwn()
        : Promise.all([
            nav.account.profile(handle, asFollower),
            nav.account.history(null, handle, asFollower).catch(() => null),
          ]),
    [nav.account, handle, asFollower, readOwn],
  )
  const { value, reload, again } = useRead(read)
  const wayBack = <BackLink label={from} onPress={back} />
  if (value === 'busy')
    return (
      <>
        {wayBack}
        <Busy />
      </>
    )
  if (value === 'failed') return <NotOpened again={again} />
  if (value === 'missing')
    return (
      <>
        {wayBack}
        <Failed>
          {own
            ? 'Esta Pessoa ainda não tem Perfil no Finder.'
            : 'Este Perfil não existe ou você não pode vê-lo.'}
        </Failed>
      </>
    )
  const [view, history] = value
  if (asFollower && view.asFollower !== 'open')
    return (
      <>
        {wayBack}
        <Text className={body}>Seu Perfil não está público.</Text>
      </>
    )
  return (
    <>
      {wayBack}
      <ProfileBody
        view={view}
        history={history}
        nav={nav}
        asFollower={asFollower}
        own={own}
        reload={reload}
        gone={back}
      />
    </>
  )
}

/** Where the numbers and the sections of a Perfil lead: her own to her own pages, someone else's to what she may see. */
function opensOf(
  { profile }: ProfileView,
  nav: SocialNav,
  asFollower: boolean,
  own: OwnPages | undefined,
) {
  const { handle, name, counts } = profile
  const diary =
    own?.diary ?? (() => nav.go({ kind: 'diary', handle, name, asFollower }))
  return {
    title: nav.openTitle,
    all: diary,
    diary: own || counts.watched > 0 ? diary : undefined,
    lists: own?.lists,
    favorites: own?.favorites,
    follows: (side: 'followers' | 'following') =>
      nav.go({ kind: 'follows', handle, name, side }),
  }
}

function ProfileBody({
  view,
  history,
  nav,
  asFollower,
  own,
  reload,
  gone,
}: {
  view: ProfileView
  history: HistoryView | null
  nav: SocialNav
  asFollower: boolean
  own?: OwnPages
  reload: () => void
  gone: () => void
}) {
  const { counts, handle } = view.profile
  const { all, ...opens } = opensOf(view, nav, asFollower, own)
  const theirs = handle !== nav.me
  const lists = view.lists.length > 0
  return (
    <View className="gap-section">
      {asFollower && (
        <Text className={body}>Assim os outros veem o seu Perfil.</Text>
      )}
      <ProfileTop
        view={view}
        origin={nav.origin ?? nav.account.origin}
        opens={opens}
        menu={theirs && <ProfileMenu view={view} nav={nav} gone={gone} />}
      >
        {theirs && <Follow view={view} nav={nav} reload={reload} />}
      </ProfileTop>
      {history && (
        <LatestEntries
          history={history}
          today={view.today}
          all={all}
          nav={nav}
        />
      )}
      {lists && (
        <ProfileLists
          lists={view.lists}
          covers={view.listCovers}
          open={(list) =>
            nav.go({ kind: 'list', id: list.id, owner: list.owner })
          }
        />
      )}
      <ProfileAside
        aside={view.aside}
        // As a follower reads it, it is hers no more.
        own={!theirs && !asFollower}
        open={nav.openTitle}
      />
      {!lists && !counts.history && !counts.shows && (
        <Text className={body}>{PROFILE_WORDS.nothingYet}</Text>
      )}
      {own && (
        <View className="gap-2">
          <ListRow
            title={PROFILE_WORDS.asFollower.label}
            detail={PROFILE_WORDS.asFollower.hint}
            onPress={() =>
              nav.go({ kind: 'profile', handle, asFollower: true })
            }
          />
          {own.friends && <ListRow title="Amigos" onPress={own.friends} />}
        </View>
      )}
    </View>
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
  const { value, again } = useRead(read)
  if (value === 'failed') return <NotOpened again={again} />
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
      {value === 'missing' && <Failed>Não foi possível abrir a lista.</Failed>}
      {typeof value === 'object' && value.list.people.length === 0 && (
        <Text className={body}>Ninguém por aqui ainda.</Text>
      )}
      {typeof value === 'object' &&
        value.list.people.map((person) => (
          <ListRow
            key={person.handle}
            title={person.name}
            detail={`desde ${shortDate(person.since)}`}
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
  const { value, reload, again } = useRead(read)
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
  if (value === 'failed') return <NotOpened again={again} />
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
      {nav.paired && <Text className={body}>Agindo como {nav.actor}</Text>}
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
          details={shortDate(said.written)}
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
