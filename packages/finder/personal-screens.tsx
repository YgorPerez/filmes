import { useCallback, useEffect, useState } from 'react'
import { Alert, AppState, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body, codeStyle, heading, surface, alert } from './cinema'
import { FriendsSection } from './friends-screens'
import { PersonalListsSection } from './personal-lists'
import type { PageEvent } from './page-cache'
import { PersonalStatsArea } from './personal-stats-screen'
import { HistorySection, OtherProfile, ProfileHeader } from './profile-screen'
import type {
  HistoryView,
  ListsView,
  PersonalClient,
  PersonalPairing,
  PersonalProfile,
} from './personal'
import type { SocialPerson } from './social-views'

type State =
  | { kind: 'loading' }
  | { kind: 'out'; notice?: string }
  | { kind: 'pair'; pairing: PersonalPairing; notice?: string }
  | {
      kind: 'in'
      profile: PersonalProfile
      history: HistoryView
      lists: ListsView
    }
  | { kind: 'error' }

const NOTICES = {
  pending:
    'Ainda não chegou a confirmação. Confirme no navegador e toque de novo.',
  expired: 'O código expirou. Peça um novo.',
  denied:
    'Uma Pessoa do Finder já tem esse e-mail. Reivindique-a no site e entre de novo.',
}

/** Where she stands: out, or in with her Perfil, the first page of
 * her Histórico and her Listas. A refused sign-in (`pair`) is out. */
async function signedInState(account: PersonalClient): Promise<State> {
  try {
    if (!(await account.signedIn())) return { kind: 'out' }
    const [profile, history, lists] = await Promise.all([
      account.profile(),
      account.history(),
      account.lists(),
    ])
    return { kind: 'in', profile, history, lists }
  } catch (error) {
    const code =
      error instanceof Object && 'code' in error ? error.code : undefined
    return code === 'pair' ? { kind: 'out' } : { kind: 'error' }
  }
}

/** "Sua Conta" on a phone (#2102): the Entrada pessoal, then her Perfil and
 * Histórico, as the site shows them to her. The Casa pairing stays apart. */
export function PersonalArea({
  account,
  openUrl,
  back,
  listen,
}: {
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
        if (status === 'done') return load()
        if (status === 'pending')
          return setState({ kind: 'pair', pairing, notice: NOTICES.pending })
        setState({ kind: 'out', notice: NOTICES[status] })
      } catch {
        setState({ kind: 'error' })
      }
    },
    [account, load],
  )
  useEffect(() => {
    void signedInState(account).then(setState)
  }, [account])
  useEffect(
    () =>
      listen?.((event) => {
        if (event.kind === 'refused' && event.personal)
          setState({ kind: 'out' })
        if (event.kind === 'fresh' && event.key.startsWith('conta:'))
          void signedInState(account).then((next) =>
            setState((current) =>
              current.kind === 'in' && next.kind === 'in' ? next : current,
            ),
          )
      }),
    [account, listen],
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
            void account.signOut().then(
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
      return (
        <>
          {backButton}
          <SignedIn account={account} state={state} />
          <Choice quiet onPress={signOut}>
            <Text className={link}>Sair da sua Conta</Text>
          </Choice>
        </>
      )
  }
}

type Opened = { person: SocialPerson; asFollower: boolean } | 'stats' | null

/** Você and Amigos once she is in (#2155): her Perfil, Estatísticas, Listas
 * and Histórico, the Feed and the Resenhas; a Perfil opens in place. */
function SignedIn({
  account,
  state,
}: {
  account: PersonalClient
  state: Extract<State, { kind: 'in' }>
}) {
  const [tab, setTab] = useState<'you' | 'friends'>('you')
  const [opened, setOpened] = useState<Opened>(null)
  const me = state.profile.profile
  if (opened === 'stats')
    return <PersonalStatsArea account={account} back={() => setOpened(null)} />
  if (opened)
    return (
      <OtherProfile
        account={account}
        {...opened}
        close={() => setOpened(null)}
      />
    )
  return (
    <>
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
        <FriendsSection
          account={account}
          me={me.handle}
          openProfile={(person) => setOpened({ person, asFollower: false })}
        />
      ) : (
        <YouTab account={account} state={state} open={setOpened} />
      )}
    </>
  )
}

/** Você: her Perfil, "Como os outros me veem", Estatísticas, her Listas and
 * her Histórico. */
function YouTab({
  account,
  state,
  open,
}: {
  account: PersonalClient
  state: Extract<State, { kind: 'in' }>
  open: (opened: Opened) => void
}) {
  const me = state.profile.profile
  return (
    <>
      <ProfileHeader page={state.profile} />
      {!me.public && (
        <Text className={body}>Seu Perfil está fechado: só você o vê.</Text>
      )}
      {me.public && me.showHistory === false && (
        <Text className={body}>Só você vê o seu Histórico.</Text>
      )}
      <Choice onPress={() => open({ person: me, asFollower: true })}>
        <Text className={label}>Como os outros me veem</Text>
      </Choice>
      <Choice onPress={() => open('stats')}>
        <Text className={label}>Estatísticas</Text>
      </Choice>
      <PersonalListsSection
        read={(list) => account.list(list.id)}
        lists={state.lists.lists}
      />
      <HistorySection
        first={state.history}
        read={(before) => account.history(before)}
        empty="O que você vir aparece aqui, do mais novo para o mais antigo."
      />
    </>
  )
}
