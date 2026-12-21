import { EpisodeHistory } from './episode-history'
import { PhoneEdits } from './phone-edits'
import { leaveAccount, storageFailed } from './edit-feedback'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, AppState, BackHandler, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body, codeStyle, heading, surface, alert } from './cinema'
import { FriendsSection } from './friends-screens'
import { ListRows, ListScreen, NewList } from './personal-lists'
import type { PageEvent } from './page-cache'
import { PersonalStatsArea } from './personal-stats-screen'
import { SiteLinks } from './site-links'
import {
  appendPage,
  type PersonalClient,
  type PersonalPairing,
} from './personal'
import type { HistoryView, ProfileView } from './social-views'
import {
  backChoice,
  Failed,
  Heading,
  type SocialNav,
  type SocialRoute,
} from './social-parts'
import {
  FollowsScreen,
  ProfileHeader,
  ProfileScreen,
  ReactionsScreen,
  WatchCard,
} from './social-screens'

type State =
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

/** Her Histórico, the pages read so far, with "Mais do Histórico". */
function HistorySection({
  history,
  remove,
  more,
  nextPage,
  nav,
}: {
  history: HistoryView
  remove: (episode: string) => Promise<void>
  more: 'idle' | 'busy' | 'failed'
  nextPage: () => void
  nav: SocialNav
}) {
  return (
    <>
      <Heading>Histórico</Heading>
      <EpisodeHistory series={history.series ?? []} remove={remove} />
      {!history.series?.length && history.items.length === 0 && (
        <Text className={body}>
          O que você vir aparece aqui, do mais novo para o mais antigo.
        </Text>
      )}
      {history.items.map((watch, index) => (
        <WatchCard key={`${watch.id}-${index}`} watch={watch} nav={nav} />
      ))}
      {more === 'failed' && (
        <Failed>Não foi possível ler mais. Tente de novo.</Failed>
      )}
      {history.next && more !== 'busy' && (
        <Choice onPress={nextPage}>
          <Text className={label}>Mais do Histórico</Text>
        </Choice>
      )}
    </>
  )
}

/** Where she stands: out, or in with her Perfil (Favoritos and Listas) and the first page of her Histórico. A refused
 * sign-in (`pair`) is out. */
async function signedInState(account: PersonalClient): Promise<State> {
  try {
    if (!(await account.signedIn())) return { kind: 'out' }
    // Only the verified profile unlocks this reader's saved history.
    const profile = await account.profile()
    const history = await account.history()
    return { kind: 'in', profile, history }
  } catch (error) {
    const code =
      error instanceof Object && 'code' in error ? error.code : undefined
    return code === 'pair' ? { kind: 'out' } : { kind: 'error' }
  }
}

/** The screen a route opens over the tabs. */
function RouteScreen({
  remove,
  state,
  more,
  nextPage,
  route,
  nav,
  back,
}: {
  remove: (episode: string) => Promise<void>
  state: Extract<State, { kind: 'in' }>
  more: 'idle' | 'busy' | 'failed'
  nextPage: () => void
  route: SocialRoute
  nav: SocialNav
  back: () => void
}) {
  switch (route.kind) {
    case 'profile':
      return (
        <ProfileScreen
          nav={nav}
          handle={route.handle}
          asFollower={route.asFollower}
          back={back}
        />
      )
    case 'list':
      return (
        <ListScreen nav={nav} id={route.id} owner={route.owner} back={back} />
      )
    case 'reactions':
      return (
        <ReactionsScreen
          nav={nav}
          target={route.target}
          title={route.title}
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
          back={back}
        />
      )
    case 'lists':
      return (
        <>
          {backChoice(back)}
          <ListRows nav={nav} lists={state.profile.lists} />
          <NewList nav={nav} actor={state.profile.profile.name} />
        </>
      )
    case 'history':
      return (
        <>
          {backChoice(back)}
          <HistorySection
            history={state.history}
            remove={remove}
            more={more}
            nextPage={nextPage}
            nav={nav}
          />
        </>
      )
    case 'review':
    case 'stats':
      return (
        <PersonalStatsArea
          account={nav.account}
          shortcut={route.kind === 'review'}
          back={back}
        />
      )
  }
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
      <Heading>Seus atalhos</Heading>
      {(['history', 'lists', 'stats', 'review'] as const).map((kind) => (
        <Choice
          key={kind}
          preferred={focus === kind}
          onPress={() => nav.go({ kind })}
        >
          <Text className={label}>
            {
              {
                history: 'Histórico',
                lists: 'Listas',
                stats: 'Estatísticas',
                review: 'Retrospectiva',
              }[kind]
            }
          </Text>
        </Choice>
      ))}
      <SiteLinks open={nav.account.openSite} />
      <ProfileHeader view={profile} nav={nav} />
      {profile.profile.public ? (
        <Choice
          preferred={focus === 'profile'}
          onPress={() =>
            nav.go({ kind: 'profile', handle: nav.me, asFollower: true })
          }
        >
          <Text className={label}>Como os outros me veem</Text>
        </Choice>
      ) : (
        <Text className={body}>Você não tem um Perfil público.</Text>
      )}
    </>
  )
}

/** "Sua Conta" on a phone (#2102): the Entrada pessoal, then her Perfil and
 * Histórico, as the site shows them to her. The Casa pairing stays apart. */
export function PersonalArea({
  initial,
  account,
  openUrl,
  back,
  listen,
  accountChanged,
}: {
  initial?: { person: string; kind: 'history' | 'lists' | 'stats' | 'review' }
  accountChanged: () => void
  account: PersonalClient
  openUrl: (url: string) => void
  back: () => void
  /** Hears when her kept pages came newer, or her Conta was refused (#2152). */
  listen?: (listener: (event: PageEvent) => void) => () => void
}) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const load = useCallback(() => {
    setState({ kind: 'loading' })
    void signedInState(account).then(setState)
  }, [account])
  const confirm = useCallback(
    async (pairing: PersonalPairing) => {
      try {
        const status = await account.poll()
        if (status === 'done') {
          accountChanged()
          return load()
        }
        if (status === 'pending')
          return setState({ kind: 'pair', pairing, notice: NOTICES.pending })
        setState({ kind: 'out', notice: NOTICES[status] })
      } catch {
        setState({ kind: 'error' })
      }
    },
    [account, accountChanged, load],
  )
  useEffect(() => {
    void signedInState(account).then(setState)
  }, [account])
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
          void signedInState(account).then((next) =>
            setState((current) =>
              current.kind === 'in' && next.kind === 'in' ? next : current,
            ),
          )
      }),
    [account, accountChanged, listen],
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
  function signOut() {
    Alert.alert(
      'Sair da sua Conta neste celular?',
      'O acesso da Casa e os downloads continuam.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          onPress: () =>
            void account
              .signOut()
              .finally(accountChanged)
              .then(
                () => setState({ kind: 'out' }),
                () => setState({ kind: 'out' }),
              ),
        },
      ],
    )
  }
  const backButton = (
    <Choice quiet onPress={back}>
      <Text className={label}>Voltar</Text>
    </Choice>
  )

  switch (state.kind) {
    case 'loading':
      return (
        <View accessibilityState={{ busy: true }} style={{ gap: 12 }}>
          <View
            style={{
              width: '60%',
              height: 32,
              backgroundColor: surface,
              borderRadius: 6,
            }}
          />
          <View
            style={{ height: 96, backgroundColor: surface, borderRadius: 8 }}
          />
        </View>
      )
    case 'error':
      return (
        <>
          <Text accessibilityRole="alert" className={heading}>
            Não foi possível abrir a sua Conta
          </Text>
          <Text className={body}>Confira sua conexão e tente de novo.</Text>
          <Choice primary onPress={load}>
            <Text className={label}>Tentar novamente</Text>
          </Choice>
          {backButton}
        </>
      )
    case 'out':
      return (
        <>
          <Text accessibilityRole="header" className={heading}>
            Sua Conta
          </Text>
          {state.notice && (
            <Text accessibilityRole="alert" className={alert}>
              {state.notice}
            </Text>
          )}
          <Text className={body}>
            Entre com a sua Conta do Google para ver o seu Perfil, o seu
            Histórico, as suas Listas, as suas Estatísticas e os seus Amigos
            neste celular, como no site. O acesso da Casa continua como está.
          </Text>
          <Choice primary onPress={() => void signIn()}>
            <Text className={label}>Entrar com Google</Text>
          </Choice>
          {backButton}
        </>
      )
    case 'pair':
      return (
        <>
          <Text accessibilityRole="header" className={heading}>
            Entrar com a sua Conta
          </Text>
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
            <Text className={label}>Já confirmei</Text>
          </Choice>
          {backButton}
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
          account={account}
          state={state}
          change={setState}
          signOut={() =>
            void leaveAccount(
              account.edits(state.profile.profile.handle),
              signOut,
            ).catch(storageFailed)
          }
          backButton={backButton}
        />
      )
  }
}

/** Signed in: Você and Amigos as tabs, and the screens a tap opens over them (a Perfil, a Lista, the comments), each
 * closed by Voltar back to where she was. Coming back to the tabs reads Você again, so a Lista she changed shows. */
function SignedIn({
  initial,
  leave,
  account,
  state,
  change,
  signOut,
  backButton,
}: {
  account: PersonalClient
  state: Extract<State, { kind: 'in' }>
  initial?: 'history' | 'lists' | 'stats' | 'review'
  leave: () => void
  change: (state: State) => void
  signOut: () => void
  backButton: ReactNode
}) {
  const [stack, setStack] = useState<SocialRoute[]>(
    initial ? [{ kind: initial }] : [],
  )
  const [focus, setFocus] = useState<SocialRoute['kind']>()
  const [tab, setTab] = useState<'you' | 'friends'>('you')
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle')
  const nav: SocialNav = {
    account,
    me: state.profile.profile.handle,
    actor: state.profile.profile.name,
    go: (route) => setStack((open) => [...open, route]),
  }
  const top = stack.at(-1)
  function back() {
    if (stack.length === 1 && initial) return leave()
    if (stack.length === 1) setFocus(top?.kind)
    setStack((open) => open.slice(0, -1))
    if (stack.length === 1 || top?.kind === 'list')
      void signedInState(account).then(change)
  }
  useEffect(() => {
    if (!top) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => listener.remove()
  })
  async function nextPage() {
    setMore('busy')
    try {
      const page = await account.history(state.history.next)
      change({
        ...state,
        history: {
          ...appendPage(state.history, page),
          series: state.history.series,
        },
      })
      setMore('idle')
    } catch {
      setMore('failed')
    }
  }
  if (top)
    return (
      <RouteScreen
        remove={async (episode) => {
          await account.removeEpisode(nav.me, episode)
          change({ ...state, history: await account.history() })
        }}
        state={state}
        more={more}
        nextPage={() => void nextPage()}
        key={stack.length}
        route={top}
        nav={nav}
        back={back}
      />
    )
  return (
    <>
      {backButton}
      <PhoneEdits account={account} person={nav.me} />
      <View
        accessibilityRole="tablist"
        style={{ flexDirection: 'row', gap: 8 }}
      >
        <Choice selected={tab === 'you'} onPress={() => setTab('you')}>
          <Text className={label}>Você</Text>
        </Choice>
        <Choice selected={tab === 'friends'} onPress={() => setTab('friends')}>
          <Text className={label}>Amigos</Text>
        </Choice>
      </View>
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
