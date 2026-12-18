import { useCallback, useEffect, useState } from 'react'
import { Alert, AppState, Text, View } from 'react-native'
import { Choice, label } from './access'
import { accent, body, codeStyle, heading, surface } from './cinema'
import { EntryCard, FriendsSection } from './friends-screens'
import { PersonalListsSection } from './personal-lists'
import { PersonalStatsArea } from './personal-stats-screen'
import {
  appendHistory,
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
      <Text accessibilityRole="header" style={heading}>
        Histórico
      </Text>
      {history.items.length === 0 && (
        <Text style={body}>
          O que você vir aparece aqui, do mais novo para o mais antigo.
        </Text>
      )}
      {history.items.map((watch, index) => (
        <Watch key={`${watch.film}-${watch.day}-${index}`} watch={watch} />
      ))}
      {more === 'failed' && (
        <Text accessibilityRole="alert" style={{ ...body, color: accent }}>
          Não foi possível ler mais. Tente de novo.
        </Text>
      )}
      {history.next && more !== 'busy' && (
        <Choice onPress={nextPage}>
          <Text style={label}>Mais do Histórico</Text>
        </Choice>
      )}
    </>
  )
}

function Profile({ profile }: { profile: PersonalProfile }) {
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={heading}>
        {profile.name}
      </Text>
      <Text style={body}>{memberSince(profile.memberSince)}</Text>
      {!profile.public && (
        <Text style={body}>Seu Perfil está fechado: só você o vê.</Text>
      )}
      {profile.public && !profile.showHistory && (
        <Text style={body}>Só você vê o seu Histórico.</Text>
      )}
      <Text style={body}>{profileCounts(profile).join(' · ')}</Text>
      {profile.favorites.length > 0 && (
        <>
          <Text style={label}>Favoritos</Text>
          {profile.favorites.map((favorite) => (
            <Text key={favorite.film} style={body}>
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
}: {
  account: PersonalClient
  openUrl: (url: string) => void
  back: () => void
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
      setState({ ...shown, history: appendHistory(shown.history, page) })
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
      <Text style={label}>Voltar</Text>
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
          <Text accessibilityRole="alert" style={heading}>
            Não foi possível abrir a sua Conta
          </Text>
          <Text style={body}>Confira sua conexão e tente de novo.</Text>
          <Choice primary onPress={load}>
            <Text style={label}>Tentar novamente</Text>
          </Choice>
          {backButton}
        </>
      )
    case 'out':
      return (
        <>
          <Text accessibilityRole="header" style={heading}>
            Sua Conta
          </Text>
          {state.notice && (
            <Text accessibilityRole="alert" style={{ ...body, color: accent }}>
              {state.notice}
            </Text>
          )}
          <Text style={body}>
            Entre com a sua Conta do Google para ver o seu Perfil, o seu
            Histórico, as suas Listas, as suas Estatísticas e os seus Amigos
            neste celular, como no site. O acesso da Casa continua como está.
          </Text>
          <Choice primary onPress={() => void signIn()}>
            <Text style={label}>Entrar com Google</Text>
          </Choice>
          {backButton}
        </>
      )
    case 'pair':
      return (
        <>
          <Text accessibilityRole="header" style={heading}>
            Entrar com a sua Conta
          </Text>
          <Text style={body}>
            Confira no navegador se o código é o mesmo e entre com o Google.
            Depois volte ao Finder.
          </Text>
          {state.notice && (
            <Text accessibilityRole="alert" style={{ ...body, color: accent }}>
              {state.notice}
            </Text>
          )}
          <Text selectable style={codeStyle}>
            {state.pairing.code}
          </Text>
          <Choice onPress={() => openUrl(state.pairing.url)}>
            <Text style={label}>Abrir o navegador</Text>
          </Choice>
          <Choice primary onPress={() => void confirm(state.pairing)}>
            <Text style={label}>Já confirmei</Text>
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
              <Text style={label}>Você</Text>
            </Choice>
            <Choice
              selected={tab === 'friends'}
              onPress={() => setTab('friends')}
            >
              <Text style={label}>Amigos</Text>
            </Choice>
          </View>
          {tab === 'friends' ? (
            <FriendsSection account={account} />
          ) : (
            <>
              <Profile profile={state.profile} />
              <Choice onPress={() => setStats(true)}>
                <Text style={label}>Estatísticas</Text>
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
            <Text style={{ ...label, color: accent }}>Sair da sua Conta</Text>
          </Choice>
        </>
      )
  }
}
