import { listRead } from './app-openings'
import { BlockScreen } from './feed-block'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { backName, PAGE_NAMES } from './page-names'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { AccountZip } from './account-zip'
import { DiaryPage, ProfileDiaryScreen } from './diary-screen'
import { ProfileTop } from './profile-top'
import { PROFILE_WORDS } from './profile-words'
import { PhoneEdits } from './phone-edits'
import { leaveAccount, storageFailed } from './edit-feedback'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AppState, BackHandler, Text, View } from 'react-native'
import { Choice, label, link, primaryLabel } from './access'
import { body, codeStyle, alert } from './cinema'
import { PersonCsv } from './person-csv'
import { FavoritesScreen } from './favorites-screen'
import { FindPeopleScreen } from './find-people-screen'
import { FriendsSection } from './friends-screens'
import { ListScreen, MyLists } from './personal-lists'
import type { PageEvent } from './page-cache'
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
  type SocialNav,
  type SocialRoute,
} from './social-parts'
import { FollowsScreen, ProfileScreen, ReactionsScreen } from './social-screens'
import { ask } from './question'
import { toast } from './toast'

type State =
  | { kind: 'locked' }
  | { kind: 'loading' }
  | { kind: 'out'; notice?: string }
  | { kind: 'pair'; pairing: PersonalPairing; notice?: string }
  | { kind: 'in'; profile: ProfileView; history: HistoryView }
  | { kind: 'error' }

const NOTICES = {
  pending:
    'Ainda não chegou a confirmação. Confirme no navegador e toque de novo.',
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
}: {
  state: Extract<State, { kind: 'in' }>
  change: (history: HistoryView) => void
  route: SocialRoute
  nav: SocialNav
  back: () => void
  /** The page Voltar goes to. */
  from: string
  importedHistory: () => void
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
            read={nav.account.history}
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
}: {
  state: Extract<State, { kind: 'in' }>
  nav: SocialNav
  focus?: SocialRoute['kind']
}) {
  const { profile } = state
  return (
    <>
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
  viewer,
  friendsOnly,
  account,
  openUrl,
  back,
  listen,
  accountChanged,
  openTitle,
}: {
  initial?: { person: string; kind: 'history' | 'lists' | 'stats' }
  /** The page the way back opens, when it has a name. */
  from?: string
  viewer?: string
  friendsOnly: boolean
  accountChanged: () => void
  account: PersonalClient
  openUrl: (url: string) => void
  back: () => void
  /** Hears when her kept pages came newer, or her Conta was refused (#2152). */
  listen?: (listener: (event: PageEvent) => void) => () => void
  openTitle?: OpenTitle
}) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const load = useCallback(() => {
    setState({ kind: 'loading' })
    void signedInState(account, viewer).then(setState)
  }, [account, viewer])
  const confirm = useCallback(
    async (pairing: PersonalPairing) => {
      try {
        const status = await account.poll()
        if (status === 'done') {
          accountChanged()
          return
        }
        if (status === 'pending')
          return setState({ kind: 'pair', pairing, notice: NOTICES.pending })
        setState({ kind: 'out', notice: NOTICES[status] })
      } catch {
        setState({ kind: 'error' })
      }
    },
    [account, accountChanged],
  )
  useEffect(() => {
    const asked = signedInState(account, viewer)
    void asked.then(setState)
    return listRead(asked)
  }, [account, viewer])
  useEffect(
    () =>
      listen?.((event) => {
        if (event.kind === 'revoked' && event.key.startsWith('conta:'))
          setState({ kind: 'error' })
        if (event.kind === 'refused' && event.personal) {
          accountChanged()
          setState({ kind: 'out' })
        }
        if (event.kind === 'fresh' && event.key.startsWith('conta:'))
          void signedInState(account, viewer).then((next) =>
            setState((current) => (current.kind === 'in' ? next : current)),
          )
      }),
    [account, accountChanged, listen, viewer],
  )
  useEffect(() => {
    if (state.kind !== 'pair') return
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void confirm(state.pairing)
    })
    return () => subscription.remove()
  }, [state, confirm])

  async function signIn() {
    setState({ kind: 'loading' })
    try {
      const pairing = await account.start()
      setState({ kind: 'pair', pairing })
      openUrl(pairing.url)
    } catch {
      setState({ kind: 'error' })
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
          {backButton}
          <PageTitle alert>Não foi possível abrir a sua Conta</PageTitle>
          <Text className={body}>Confira sua conexão e tente de novo.</Text>
          <Choice primary onPress={load}>
            <Text className={primaryLabel}>Tentar novamente</Text>
          </Choice>
        </>
      )
    case 'out':
      return (
        <>
          {backButton}
          <PageTitle>Sua Conta</PageTitle>
          {state.notice && (
            <Text accessibilityRole="alert" className={alert}>
              {state.notice}
            </Text>
          )}
          <Text className={body}>
            Entre com a sua Conta do Google para ver o seu Perfil, o seu Diário,
            as suas Listas, as suas Estatísticas e os seus Amigos neste celular,
            como no site. O acesso da Casa continua como está.
          </Text>
          <Choice primary onPress={() => void signIn()}>
            <Text className={primaryLabel}>Entrar com Google</Text>
          </Choice>
        </>
      )
    case 'pair':
      return (
        <>
          {backButton}
          <PageTitle>Entrar com a sua Conta</PageTitle>
          <Text className={body}>
            Confira no navegador se o código é o mesmo e entre com o Google.
            Depois volte ao Finder.
          </Text>
          {state.notice && (
            <Text accessibilityRole="alert" className={alert}>
              {state.notice}
            </Text>
          )}
          <Text selectable className={codeStyle} style={{ letterSpacing: 3 }}>
            {state.pairing.code}
          </Text>
          <Choice onPress={() => openUrl(state.pairing.url)}>
            <Text className={label}>Abrir o navegador</Text>
          </Choice>
          <Choice primary onPress={() => void confirm(state.pairing)}>
            <Text className={primaryLabel}>Já confirmei</Text>
          </Choice>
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
          initial={initial?.kind}
          leave={back}
          friendsOnly={friendsOnly}
          account={account}
          state={state}
          change={setState}
          signOut={() => signOut(state.profile.profile.handle)}
          backButton={backButton}
          openTitle={openTitle}
        />
      )
  }
}

/** Signed in: Você and Amigos as tabs, and the screens a tap opens over them (a Perfil, a Lista, the comments), each
 * closed by Voltar back to where she was. Coming back to the tabs reads Você again, so a Lista she changed shows. */
function SignedIn({
  initial,
  leave,
  friendsOnly,
  account,
  state,
  change,
  signOut,
  backButton,
  openTitle,
}: {
  account: PersonalClient
  state: Extract<State, { kind: 'in' }>
  initial?: 'history' | 'lists' | 'stats'
  leave: () => void
  change: (state: State) => void
  signOut: () => void
  friendsOnly: boolean
  backButton: ReactNode
  openTitle?: OpenTitle
}) {
  const [stack, setStack] = useState<SocialRoute[]>(
    initial ? [{ kind: initial }] : [],
  )
  const [focus, setFocus] = useState<SocialRoute['kind']>()
  const [tab, setTab] = useState<'you' | 'friends'>('you')
  const nav: SocialNav = {
    account,
    me: state.profile.profile.handle,
    actor: state.profile.profile.name,
    go: (route) => setStack((open) => [...open, route]),
    openTitle,
  }
  const top = stack.at(-1)
  function back() {
    if (stack.length === 1 && initial) return leave()
    if (stack.length === 1) setFocus(top?.kind)
    setStack((open) => open.slice(0, -1))
    if (stack.length === 1 || top?.kind === 'list')
      void signedInState(account, state.profile.profile.handle).then(change)
  }
  useEffect(() => {
    if (!top) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => listener.remove()
  })
  if (top)
    return (
      <RouteScreen
        importedHistory={() => {
          setStack([{ kind: 'history' }])
          void signedInState(account, nav.me).then(change)
        }}
        state={state}
        change={(history) => change({ ...state, history })}
        key={stack.length}
        route={top}
        nav={nav}
        back={back}
        from={backName(
          stack,
          initial ? 'Você' : friendsOnly ? 'Amigos' : 'Sua Conta',
        )}
      />
    )
  if (friendsOnly)
    // A tab of its own: nothing is above it.
    return <FriendsSection nav={nav} />
  return (
    <>
      {backButton}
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
        <YouTab state={state} nav={nav} focus={focus} />
      )}
      <Choice quiet onPress={signOut}>
        <Text className={link}>Sair da sua Conta</Text>
      </Choice>
    </>
  )
}
