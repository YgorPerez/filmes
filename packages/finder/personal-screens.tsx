import { NotOpened } from './not-opened'
import { listRead } from './app-openings'
import { BlockScreen } from './feed-block'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { backName, PAGE_NAMES } from './page-names'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { AccountSignIn, UNPAIRED, type SignInState } from './account-sign-in'
import { AccountFaces } from './account-faces'
import { AccountZip } from './account-zip'
import {
  AccountToWatchPage,
  AccountToWatchRow,
  type AccountToWatch,
} from './account-to-watch'
import { toWatchList } from './to-watch-list'
import { DiaryPage, ProfileDiaryScreen } from './diary-screen'
import { ProfileAside, ProfileTop } from './profile-top'
import { PROFILE_WORDS } from './profile-words'
import { PhoneEdits } from './phone-edits'
import { leaveAccount, storageFailed } from './edit-feedback'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AppState, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body, Brand } from './cinema'
import { PersonCsv } from './person-csv'
import { FavoritesScreen } from './favorites-screen'
import { FIND_PEOPLE } from './find-people'
import { FindPeopleScreen } from './find-people-screen'
import { FriendsSection } from './friends-screens'
import { ListScreen, MyLists } from './personal-lists'
import { personalKey, type PageEvent } from './page-cache'
import { PersonalStatsArea } from './personal-stats-screen'
import { ImportScreen } from './import-screen'
import { SiteLinks } from './site-links'
import {
  signedInState,
  type PersonalClient,
  type PersonalPairing,
} from './personal'
import type { HistoryView, ProfileView } from './social-views'
import {
  Failed,
  type OpenTitle,
  useVisit,
  type SocialNav,
  type SocialRoute,
} from './social-parts'
import { FollowsScreen, ProfileScreen, ReactionsScreen } from './social-screens'
import { ask } from './question'
import { toast } from './toast'
import { usePageBack } from './use-page-back'

type State =
  | { kind: 'locked' }
  | { kind: 'loading' }
  | SignInState
  | { kind: 'in'; profile: ProfileView; history: HistoryView }
  | { kind: 'error' }

const NOTICES = {
  pending:
    'Ainda não chegou a confirmação. Confirme no navegador e toque de novo.',
  unanswered: 'O Finder não respondeu. Confira a conexão e toque de novo.',
  expired: 'O código expirou. Peça um novo.',
  denied:
    'Uma Pessoa do Finder já tem esse e-mail. Reivindique-a no site e entre de novo.',
}

/** The screen a route opens over the tabs. */
function RouteScreen({
  importedHistory,
  state,
  change,
  route,
  nav,
  back,
  from,
  toWatch,
}: {
  state: Extract<State, { kind: 'in' }>
  change: (history: HistoryView) => void
  route: SocialRoute
  nav: SocialNav
  back: () => void
  /** The page Voltar goes to. */
  from: string
  importedHistory: () => void
  /** Para ver over `back`. */
  toWatch: (back: () => void, from: string) => ReactNode
}) {
  switch (route.kind) {
    case 'profile':
      return (
        <ProfileScreen
          nav={nav}
          handle={route.handle}
          asFollower={route.asFollower}
          from={from}
          back={back}
        />
      )
    case 'list':
      return (
        <ListScreen
          nav={nav}
          id={route.id}
          owner={route.owner}
          back={back}
          from={from}
        />
      )
    case 'diary':
      return (
        <ProfileDiaryScreen
          nav={nav}
          handle={route.handle}
          name={route.name}
          asFollower={route.asFollower}
          from={from}
          back={back}
        />
      )
    case 'block':
      return <BlockScreen route={route} nav={nav} from={from} back={back} />
    case 'reactions':
      return (
        <ReactionsScreen
          nav={nav}
          target={route.target}
          title={route.title}
          from={from}
          back={back}
        />
      )
    case 'follows':
      return (
        <FollowsScreen
          nav={nav}
          handle={route.handle}
          name={route.name}
          side={route.side}
          from={from}
          back={back}
        />
      )
    case 'import':
      return (
        <ImportScreen
          name={route.name}
          send={(input) => nav.account.importFile(nav.me, input)}
          back={back}
          history={importedHistory}
          web={() =>
            void nav.account
              .openSite('/meu-gosto/importar')
              .catch(() => toast('Não foi possível abrir o site.'))
          }
        />
      )
    case 'lists':
      return (
        <>
          <BackLink label={from} onPress={back} />
          <MyLists
            nav={nav}
            lists={state.profile.lists}
            covers={state.profile.listCovers}
          />
        </>
      )
    case 'toWatch':
      return toWatch(back, from)
    case 'people':
      return <FindPeopleScreen nav={nav} from={from} back={back} />
    case 'favorites':
      return <OwnFavorites nav={nav} from={from} back={back} />
    case 'history':
      return (
        <>
          <BackLink label={from} onPress={back} />
          <DiaryPage
            history={state.history}
            change={change}
            read={(before, kinds) =>
              nav.account.history(before, null, false, kinds)
            }
            removeEpisode={(episode) =>
              nav.account.removeEpisode(nav.me, episode)
            }
            edit={(post) => nav.account.act('diario', post)}
            nav={nav}
            openTitle={nav.openTitle}
            television={false}
          />
        </>
      )
    case 'review':
    case 'stats':
      return (
        <PersonalStatsArea
          account={nav.account}
          shortcut={route.kind === 'review'}
          openTitle={nav.openTitle}
          explore={nav.explore}
          from={from}
          back={back}
        />
      )
  }
}

/** Her Favoritos, changed as her own Conta (#3087, #3197). */
function OwnFavorites({
  nav: { account },
  from,
  back,
}: {
  nav: SocialNav
  from: string
  back: () => void
}) {
  const read = useCallback(
    async () => (await account.profile()).favorites,
    [account],
  )
  return (
    <FavoritesScreen
      source={account.favorites}
      read={read}
      from={from}
      back={back}
      television={false}
    />
  )
}

function YouTab({
  state,
  nav,
  focus,
  lead,
}: {
  state: Extract<State, { kind: 'in' }>
  nav: SocialNav
  /** Over her shortcuts: Para ver, on a phone in no Casa. */
  lead?: ReactNode
  focus?: SocialRoute['kind']
}) {
  const { profile } = state
  return (
    <>
      {lead}
      <SectionTitle>Seus atalhos</SectionTitle>
      {(['history', 'lists', 'stats', 'review'] as const).map((kind) => (
        <ListRow
          key={kind}
          title={PAGE_NAMES[kind]}
          preferred={focus === kind}
          onPress={() => nav.go({ kind })}
        />
      ))}
      <SiteLinks open={nav.account.openSite} />
      <ProfileTop
        view={profile}
        origin={nav.account.origin}
        opens={{
          title: nav.openTitle,
          diary: () => nav.go({ kind: 'history' }),
          lists: () => nav.go({ kind: 'lists' }),
          favorites: () => nav.go({ kind: 'favorites' }),
          follows: (side) =>
            nav.go({
              kind: 'follows',
              handle: nav.me,
              name: profile.profile.name,
              side,
            }),
        }}
      />
      <ProfileAside aside={profile.aside} own open={nav.openTitle} />
      {profile.profile.public ? (
        <ListRow
          title={PROFILE_WORDS.asFollower.label}
          preferred={focus === 'profile'}
          onPress={() =>
            nav.go({ kind: 'profile', handle: nav.me, asFollower: true })
          }
        />
      ) : (
        <Text className={body}>Você não tem um Perfil público.</Text>
      )}
      <PersonCsv key={nav.me} person={nav.me} name={profile.profile.name} />
      <AccountZip key={`zip-${nav.me}`} person={nav.me} />
      <ListRow
        title={PAGE_NAMES.import}
        onPress={() => nav.go({ kind: 'import', name: profile.profile.name })}
      />
    </>
  )
}

/** "Sua Conta" on a phone (#2102): the Entrada pessoal, then her Perfil and
 * Histórico, as the site shows them to her. The Casa pairing stays apart. */
export function PersonalArea({
  from,
  initial,
  route,
  viewer,
  waiting = false,
  notice,
  friendsOnly,
  opened = false,
  connect,
  toWatch,
  account,
  openUrl,
  back,
  listen,
  accountChanged,
  openTitle,
  explore,
  visit,
}: {
  initial?: { person: string; kind: 'history' | 'lists' | 'stats' }
  /** What a Resenha on a title's page opened (#3832): Back from it leaves. */
  route?: SocialRoute
  /** The page the way back opens, when it has a name. */
  from?: string
  viewer?: string
  /** Entrar has just opened her browser (#3198). */
  waiting?: boolean
  /** Why the browser's return did not sign her in. */
  notice?: string
  friendsOnly: boolean
  /** Someone else's profile, which nobody signed in to here (#3680). */
  opened?: boolean
  /** Connects the phone to a Casa, when it is in none (#3199). */
  connect?: () => void
  /** Para ver, which with a Casa is in Você (#3684). */
  toWatch?: AccountToWatch
  accountChanged: () => void
  account: PersonalClient
  openUrl: (url: string) => void
  back: () => void
  /** Hears when her kept pages came newer, or her Conta was refused (#2152). */
  listen?: (listener: (event: PageEvent) => void) => () => void
  openTitle?: OpenTitle
  explore?: SocialNav['explore']
  /** Another each time she comes to Amigos (#3416). */
  visit?: number
}) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const read = useCallback(async (): Promise<State> => {
    const next = await signedInState(account, viewer)
    return next.kind === 'out' && waiting ? { kind: 'browser' } : next
  }, [account, viewer, waiting])
  const load = useCallback(() => {
    setState({ kind: 'loading' })
    void read().then(setState)
  }, [read])
  // Back on the tab: her Conta is read again behind what is there. A page
  // that did not open starts over.
  useVisit(visit, () => {
    if (state.kind !== 'in') return load()
    void read().then((next) => next.kind !== 'error' && setState(next))
  })
  const confirm = useCallback(
    async (pairing: PersonalPairing) => {
      try {
        const status = await account.poll()
        if (status === 'unpaired') {
          toast(UNPAIRED)
          accountChanged()
          return
        }
        if (status === 'done') {
          accountChanged()
          return
        }
        if (status === 'pending')
          return setState({ kind: 'pair', pairing, notice: NOTICES.pending })
        setState({ kind: 'out', notice: NOTICES[status] })
      } catch {
        setState({ kind: 'pair', pairing, notice: NOTICES.unanswered })
      }
    },
    [account, accountChanged],
  )
  useEffect(() => {
    const asked = read()
    void asked.then(setState)
    return listRead(asked)
  }, [read])
  useEffect(
    () =>
      listen?.((event) => {
        if (event.kind === 'revoked' && personalKey(event.key))
          setState({ kind: 'error' })
        if (event.kind === 'refused' && event.personal) {
          accountChanged()
          setState({ kind: 'out' })
        }
        if (event.kind === 'fresh' && personalKey(event.key))
          void read().then((next) =>
            setState((current) => (current.kind === 'in' ? next : current)),
          )
      }),
    [accountChanged, listen, read],
  )
  useEffect(() => {
    if (state.kind !== 'pair') return
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void confirm(state.pairing)
    })
    return () => subscription.remove()
  }, [state, confirm])

  async function openBrowser() {
    try {
      await account.askBrowser()
      setState({ kind: 'browser' })
    } catch {
      setState({ kind: 'error' })
    }
  }
  async function signIn() {
    setState({ kind: 'loading' })
    try {
      const pairing = await account.start()
      setState({ kind: 'pair', pairing })
      openUrl(pairing.url)
    } catch {
      setState({ kind: 'out', notice: NOTICES.unanswered })
    }
  }
  function signOut(person: string) {
    const edits = account.edits(person)
    ask({
      title: 'Sair da sua Conta neste celular?',
      text: 'O acesso da Casa e os downloads continuam.',
      answers: [
        {
          text: 'Sair',
          onPress: () =>
            void leaveAccount(
              {
                ...edits,
                pending: async () => (await edits.pending()).length > 0,
              },
              () =>
                void account
                  .signOut()
                  .finally(accountChanged)
                  .then(
                    () => setState({ kind: 'out' }),
                    () => setState({ kind: 'out' }),
                  ),
            ).catch(storageFailed),
        },
      ],
    })
  }
  const backButton = <BackLink label={from} onPress={back} />

  switch (state.kind) {
    case 'loading':
      return (
        <View accessibilityState={{ busy: true }} style={{ gap: 12 }}>
          <View
            className="bg-sunken"
            style={{
              width: '60%',
              height: 32,
              borderRadius: 6,
            }}
          />
          <View className="h-24 rounded-sm bg-sunken" />
        </View>
      )
    case 'error':
      return (
        <>
          {connect && <AccountFaces account={account} connect={connect} />}
          <NotOpened again={load} />
        </>
      )
    case 'out':
    case 'browser':
    case 'pair':
      return (
        <>
          {/* Nobody is in yet: a page of outside, with the brand (#3686). */}
          {connect && <Brand />}
          {backButton}
          <AccountSignIn
            state={state}
            notice={notice}
            inCasa={!connect}
            open={() => void openBrowser()}
            useCode={() => void signIn()}
            confirm={(pairing) => void confirm(pairing)}
            openUrl={openUrl}
          />
        </>
      )
    case 'locked':
      return (
        <>
          {backButton}
          <Text className={body}>
            Escolha o perfil da sua Conta para continuar.
          </Text>
        </>
      )
    case 'in':
      if (initial && initial.person !== state.profile.profile.handle)
        return (
          <>
            {backButton}
            <Failed>A Conta mudou. Volte e escolha o perfil de novo.</Failed>
          </>
        )
      return (
        <SignedIn
          key={state.profile.profile.handle}
          first={initial ? { kind: initial.kind } : route}
          from={initial ? 'Você' : from}
          leave={back}
          friendsOnly={friendsOnly}
          opened={opened}
          connect={connect}
          toWatch={toWatch}
          listen={listen}
          account={account}
          state={state}
          change={setState}
          signOut={() => signOut(state.profile.profile.handle)}
          backButton={backButton}
          openTitle={openTitle}
          explore={explore}
          visit={visit}
        />
      )
  }
}

/** Signed in: Você and Amigos as tabs, and the screens a tap opens over them (a Perfil, a Lista, the comments), each
 * closed by Voltar back to where she was. Coming back to the tabs reads Você again, so a Lista she changed shows. */
function SignedIn({
  first,
  from,
  leave,
  friendsOnly,
  opened,
  connect,
  toWatch,
  listen,
  account,
  state,
  change,
  signOut,
  backButton,
  openTitle,
  explore,
  visit,
}: {
  account: PersonalClient
  state: Extract<State, { kind: 'in' }>
  /** The page it opened on, which Back leaves. */
  first?: SocialRoute
  from?: string
  leave: () => void
  change: (state: State) => void
  signOut: () => void
  friendsOnly: boolean
  opened: boolean
  connect?: () => void
  toWatch?: AccountToWatch
  listen?: (listener: (event: PageEvent) => void) => () => void
  backButton: ReactNode
  openTitle?: OpenTitle
  explore?: SocialNav['explore']
  visit?: number
}) {
  const [stack, setStack] = useState<SocialRoute[]>(first ? [first] : [])
  const [focus, setFocus] = useState<SocialRoute['kind']>()
  const [tab, setTab] = useState<'you' | 'friends'>('you')
  // Out of its page, so her filters stay (#3684).
  const [titles] = useState(toWatchList)
  const nav: SocialNav = {
    account,
    me: state.profile.profile.handle,
    actor: state.profile.profile.name,
    go: (route) => setStack((open) => [...open, route]),
    openTitle,
    explore,
  }
  const top = stack.at(-1)
  function back() {
    if (stack.length === 1 && first) return leave()
    if (stack.length === 1) setFocus(top?.kind)
    setStack((open) => open.slice(0, -1))
    if (stack.length === 1 || top?.kind === 'list')
      void signedInState(account, state.profile.profile.handle).then(change)
  }
  usePageBack(!!top, back)
  if (top) {
    const page = (
      <RouteScreen
        importedHistory={() => {
          setStack([{ kind: 'history' }])
          void signedInState(account, nav.me).then(change)
        }}
        toWatch={(leave, from) =>
          toWatch && (
            <AccountToWatchPage
              account={account}
              person={nav.me}
              list={titles}
              listen={listen}
              opens={toWatch}
              back={leave}
              from={from}
            />
          )
        }
        state={state}
        change={(history) => change({ ...state, history })}
        key={stack.length}
        route={top}
        nav={nav}
        back={back}
        from={backName(
          stack,
          first ? (from ?? 'Voltar') : friendsOnly ? 'Amigos' : 'Sua Conta',
        )}
      />
    )
    // Sua Conta shows hers; anyone else has no such page here.
    return opened && stack.length === 1 && first && !friendsOnly ? (
      <>
        {page}
        <PhoneEdits account={account} person={nav.me} />
      </>
    ) : (
      page
    )
  }
  if (friendsOnly && state.profile.noConta)
    return (
      <>
        <PageTitle>Amigos</PageTitle>
        <Text className={body}>{FIND_PEOPLE.noConta}</Text>
      </>
    )
  if (friendsOnly)
    // A tab of its own: nothing is above it.
    return <FriendsSection nav={nav} visit={visit} />
  return (
    <>
      {backButton}
      {connect && (
        <AccountFaces
          account={account}
          view={state.profile}
          connect={connect}
        />
      )}
      <PhoneEdits key={nav.me} account={account} person={nav.me} />
      <Tabs
        value={tab}
        onValueChange={(value) =>
          setTab(value === 'friends' ? 'friends' : 'you')
        }
      >
        <TabsList className="flex-nowrap">
          <TabsTrigger value="you">
            <Text className={label}>{tab === 'you' ? '✓ ' : ''}Você</Text>
          </TabsTrigger>
          <TabsTrigger value="friends">
            <Text className={label}>{tab === 'friends' ? '✓ ' : ''}Amigos</Text>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'friends' ? (
        <FriendsSection nav={nav} />
      ) : (
        <YouTab
          state={state}
          nav={nav}
          focus={focus}
          lead={
            toWatch && (
              <AccountToWatchRow
                account={account}
                listen={listen}
                opens={toWatch}
                all={() => nav.go({ kind: 'toWatch' })}
              />
            )
          }
        />
      )}
      <Choice quiet onPress={signOut}>
        <Text className={link}>Sair da sua Conta</Text>
      </Choice>
    </>
  )
}
