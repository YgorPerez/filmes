import { useCallback, useEffect, useState } from 'react'
import { Alert, AppState, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body, codeStyle, heading, surface, alert } from './cinema'
import { EntryCard, FriendsSection } from './friends-screens'
import { PersonalListsSection } from './personal-lists'
import type { PageEvent } from './page-cache'
import { PersonalStatsArea } from './personal-stats-screen'
import {
  appendPage,
  memberSince,
  profileCounts,
  watchDetails,
  type PersonalClient,
  type PersonalHistory,
  type PersonalLists,
  type PersonalPairing,
  type PersonalProfile,
  type PersonalWatch,
} from './personal'

type State =
  | { kind: 'loading' }
  | { kind: 'out'; notice?: string }
  | { kind: 'pair'; pairing: PersonalPairing; notice?: string }
  | {
      kind: 'in'
      profile: PersonalProfile
      history: PersonalHistory
      lists: PersonalLists
    }
  | { kind: 'error' }

const NOTICES = {
  pending:
    'Ainda não chegou a confirmação. Confirme no navegador e toque de novo.',
  expired: 'O código expirou. Peça um novo.',
  denied:
    'Uma Pessoa do Finder já tem esse e-mail. Reivindique-a no site e entre de novo.',
}

function Watch({ watch }: { watch: PersonalWatch }) {
  return (
    <EntryCard
      title={`${watch.title}${watch.year ? ` (${watch.year})` : ''}`}
      details={watchDetails(watch)}
      text={watch.text}
      spoiler={watch.spoiler}
    />
  )
}

/** Her Histórico, the pages read so far, with "Mais do Histórico". */
function HistorySection({
  history,
  more,
  nextPage,
}: {
  history: PersonalHistory
  more: 'idle' | 'busy' | 'failed'
  nextPage: () => void
}) {
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Histórico
      </Text>
      {history.items.length === 0 && (
        <Text className={body}>
          O que você vir aparece aqui, do mais novo para o mais antigo.
        </Text>
      )}
      {history.items.map((watch, index) => (
        <Watch key={`${watch.film}-${watch.day}-${index}`} watch={watch} />
      ))}
      {more === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não foi possível ler mais. Tente de novo.
        </Text>
      )}
      {history.next && more !== 'busy' && (
        <Choice onPress={nextPage}>
          <Text className={label}>Mais do Histórico</Text>
        </Choice>
      )}
    </>
  )
}

function Profile({ profile }: { profile: PersonalProfile }) {
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" className={heading}>
        {profile.name}
      </Text>
      <Text className={body}>{memberSince(profile.memberSince)}</Text>
      {!profile.public && (
        <Text className={body}>Seu Perfil está fechado: só você o vê.</Text>
      )}
      {profile.public && !profile.showHistory && (
        <Text className={body}>Só você vê o seu Histórico.</Text>
      )}
      <Text className={body}>{profileCounts(profile).join(' · ')}</Text>
      {profile.favorites.length > 0 && (
        <>
          <Text className={label}>Favoritos</Text>
          {profile.favorites.map((favorite) => (
            <Text key={favorite.film} className={body}>
              {favorite.title}
              {favorite.year ? ` (${favorite.year})` : ''}
            </Text>
          ))}
        </>
      )}
    </View>
  )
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
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [tab, setTab] = useState<'you' | 'friends'>('you')
  const [stats, setStats] = useState(false)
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
  async function nextPage(shown: Extract<State, { kind: 'in' }>) {
    setMore('busy')
    try {
      const page = await account.history(shown.history.next)
      setState({ ...shown, history: appendPage(shown.history, page) })
      setMore('idle')
    } catch {
      setMore('failed')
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
      if (stats)
        return (
          <PersonalStatsArea account={account} back={() => setStats(false)} />
        )
      return (
        <>
          {backButton}
          <View
            accessibilityRole="tablist"
            style={{ flexDirection: 'row', gap: 8 }}
          >
            <Choice selected={tab === 'you'} onPress={() => setTab('you')}>
              <Text className={label}>Você</Text>
            </Choice>
            <Choice
              selected={tab === 'friends'}
              onPress={() => setTab('friends')}
            >
              <Text className={label}>Amigos</Text>
            </Choice>
          </View>
          {tab === 'friends' ? (
            <FriendsSection account={account} />
          ) : (
            <>
              <Profile profile={state.profile} />
              <Choice onPress={() => setStats(true)}>
                <Text className={label}>Estatísticas</Text>
              </Choice>
              <PersonalListsSection account={account} lists={state.lists} />
              <HistorySection
                history={state.history}
                more={more}
                nextPage={() => void nextPage(state)}
              />
            </>
          )}
          <Choice quiet onPress={signOut}>
            <Text className={link}>Sair da sua Conta</Text>
          </Choice>
        </>
      )
  }
}
