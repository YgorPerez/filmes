import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, ScrollView, Share, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { alert, body, codeStyle, heading, TitleCard } from './cinema'
import { sessionFollow } from './client'
import { PageSkeleton } from './page-skeleton'
import type { SessionAccess } from './session-access'
import {
  followEvery,
  sharedVoting,
  type SharedAction,
  inviteWords,
  missingOf,
  missingVotes,
  tonightCaption,
  type SessionCard,
  type SessionInvite,
  type SessionView,
  type SessionVote,
} from './session-view'

// The Sessão on the phone and the TV (#2156, map #2146): the same view
// model the web's Cartaz reads, drawn here. The TV is the room's shared
// screen: the list, who still owes her Votos, the QR and the Código for the
// phones to join, and Hoje é este; it follows the Votos every few seconds.
// Who votes here (#2172), her Conta on a signed-in phone or the profile
// chosen on the TV, gives each card her Sim or Não, as the Link's swipe.

/** The invite as the device has it: on the TV, with its QR drawn natively. */
type DeviceInvite = SessionInvite & { qr?: string }

export type SessionScreenProps = {
  id: string
  tv: boolean
  /** Who reads, votes and confirms here (`session-access.ts`). */
  access: SessionAccess
  back: () => void
  /** "Voltar às Sessões" or "Voltar às Prateleiras". */
  backLabel: string
  open: (card: SessionCard) => void
  posterWidth: number
}

export function SessionScreen(props: SessionScreenProps) {
  const { id, tv, access, back, backLabel, posterWidth } = props
  const read = access.read
  const [view, setView] = useState<SessionView | null>(null)
  const [failed, fail] = useState(false)
  const revision = useRef<string | undefined>(undefined)
  const show = useCallback((next: SessionView) => {
    revision.current = next.revision
    setView(next)
  }, [])
  // After her Confirmar or her Voto, the screen reads the Sessão again at
  // once: a não took the film out, a sim may have made the match.
  const again = async () => {
    const next = await read(id)
    if (next) show(next)
  }
  const confirm = async (film: string) => {
    await access.confirmTonight(id, film)
    await again()
  }
  const vote = async (
    film: string,
    value: SessionVote,
    person?: string,
    shared?: SharedAction,
  ) => {
    if (person) {
      if (!access.sharedVote) throw new Error('Shared voting unavailable')
      await access.sharedVote(id, person, film, value, shared)
    } else await access.vote(id, film, value)
    await again()
  }
  useEffect(() => {
    const follow = sessionFollow(() => read(id, revision.current), show)
    read(id).then(
      (first) => first && show(first),
      () => fail(true),
    )
    const timer = setInterval(() => {
      if (follow.following()) void follow.check()
    }, followEvery(tv))
    return () => {
      follow.stop()
      clearInterval(timer)
    }
  }, [id, read, tv, show])
  return (
    <ScrollView contentContainerClassName={tv ? 'gap-4 p-7' : 'gap-4 p-4.5'}>
      <Choice quiet onPress={back}>
        <Text className={link}>{backLabel}</Text>
      </Choice>
      {view ? (
        <SessionBody
          key={id}
          {...props}
          confirm={confirm}
          vote={vote}
          view={view}
        />
      ) : failed ? (
        <Text className={alert}>
          Não deu para abrir a Sessão. Confira a conexão e tente de novo.
        </Text>
      ) : (
        <PageSkeleton shape="list" poster={posterWidth} />
      )}
    </ScrollView>
  )
}

type Vote = (
  film: string,
  vote: SessionVote,
  person?: string,
  shared?: SharedAction,
) => Promise<void>

function SessionBody({
  view,
  tv,
  confirm,
  vote,
  open,
  posterWidth,
}: SessionScreenProps & {
  view: SessionView
  confirm: (film: string) => Promise<void>
  vote: Vote
}) {
  const [individual, setIndividual] = useState(false)
  const [failed, fail] = useState(false)
  const pending = useRef(false)
  const turn = individual ? undefined : view.shared
  const voter = view.members.find((m) => m.person === turn?.person)
  const act = async (
    person: string,
    action: SharedAction,
    id = '',
    value: SessionVote = 'yes',
  ) => {
    if (pending.current) return
    pending.current = true
    fail(false)
    try {
      await vote(id, value, person, action)
    } catch {
      fail(true)
    }
    pending.current = false
  }
  const error = failed && (
    <Text accessibilityRole="alert" className={alert}>
      Não deu para atualizar a votação. Tente de novo.
    </Text>
  )
  if (turn && voter && view.canVote) {
    const film =
      view.sharedCard ?? view.cards.find((c) => c.id === turn.films[turn.at])
    if (!film)
      return (
        <>
          <Text accessibilityRole="header" className={heading}>
            {sharedVoting.lost}
          </Text>
          <Text className={body}>{sharedVoting.explanation}</Text>
          <Choice preferred onPress={() => setIndividual(true)}>
            <Text className={label}>Ver o Cartaz</Text>
          </Choice>
        </>
      )
    if (turn.handoff)
      return (
        <>
          <Text className={heading}>
            {tv ? 'Passe o controle para ' : 'Passe o celular para '}
            {voter.name}
          </Text>
          <Text className={body}>{sharedVoting.count(turn.films.length)}</Text>
          <Choice
            preferred
            onPress={() => void act(voter.person, 'begin', film.id)}
          >
            <Text className={label}>Sou {voter.name}, começar</Text>
          </Choice>
          {error}
        </>
      )
    return (
      <>
        <Text accessibilityRole="header" className={heading}>
          Vez de {voter.name}
        </Text>
        <Text className={body}>
          Filme {turn.at + 1} de {turn.films.length}
        </Text>
        {turn.goal !== undefined && (
          <Text className={body}>{sharedVoting.progress(turn)}</Text>
        )}
        <View style={{ width: posterWidth }}>
          <TitleCard film={film} tv={tv} />
        </View>
        <Text className={body}>{film.title}</Text>
        <CardVote
          key={voter.person + film.id}
          card={{ ...film, vote: undefined }}
          preferred
          vote={(id, value) => act(voter.person, 'answer', id, value)}
        />
        {turn.canPass && (
          <Choice onPress={() => void act(voter.person, 'pass', film.id)}>
            <Text className={label}>{sharedVoting.pass}</Text>
          </Choice>
        )}
        {turn.at > 0 && (
          <Choice onPress={() => void act(voter.person, 'undo', film.id)}>
            <Text className={label}>Desfazer</Text>
          </Choice>
        )}
        {error}
      </>
    )
  }
  const choose = view.canShareVoting && !individual
  const missing = missingVotes(missingOf(view.members, null))
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        {view.kind === 'show' ? 'Sessão de séries' : 'Sessão de hoje'}
      </Text>
      <Text className={body}>{view.request}</Text>
      {view.shortfall && (
        <Text accessibilityRole="alert" className={alert}>
          {view.shortfall}
        </Text>
      )}
      {view.tonight && (
        <Tonight view={view} confirm={confirm} tonight={view.tonight} />
      )}
      <Members view={view} />
      {missing !== '' && <Text className={body}>{missing}</Text>}
      {choose && (
        <View className="gap-2">
          <Text accessibilityRole="header" className={heading}>
            {sharedVoting.title}
          </Text>
          <Text className={body}>{sharedVoting.lead}</Text>
          {view.sharedPlan && (
            <Text className={body}>{sharedVoting.plan(view.sharedPlan)}</Text>
          )}
          {view.members.map((m, i) => (
            <Choice
              key={m.person}
              preferred={i === 0}
              onPress={() => void act(m.person, 'start')}
            >
              <Text className={label}>{sharedVoting.start(m.name)}</Text>
            </Choice>
          ))}
          {error}
          <Text className={body}>{sharedVoting.mixed}</Text>
          <Choice onPress={() => setIndividual(true)}>
            <Text className={label}>{sharedVoting.individual}</Text>
          </Choice>
        </View>
      )}
      {view.invite && <Invite invite={view.invite} tv={tv} />}
      <ScrollView horizontal contentContainerClassName="gap-2">
        {view.cards.map((card, index) => (
          <View key={card.id} className="gap-1" style={{ width: posterWidth }}>
            <Choice
              card
              preferred={!choose && index === 0 && !view.tonight}
              accessibilityLabel={`${card.number}. ${card.title}`}
              onPress={() => open(card)}
            >
              <TitleCard film={card} tv={tv} />
            </Choice>
            {card.nomination && <Text className={body}>{card.nomination}</Text>}
            {card.outsideRequest && (
              <Text className={body}>
                Fora do pedido: {card.outsideRequest}
              </Text>
            )}
            {!choose && view.canVote && <CardVote card={card} vote={vote} />}
          </View>
        ))}
      </ScrollView>
    </>
  )
}

function Tonight({
  view,
  tonight,
  confirm,
}: {
  view: SessionView
  tonight: NonNullable<SessionView['tonight']>
  confirm: (film: string) => Promise<void>
}) {
  const [saving, save] = useState(false)
  return (
    <View className="gap-1.5">
      <Text className={label}>{tonightCaption(tonight)}</Text>
      <Text className={heading}>{tonight.title}</Text>
      {view.canConfirm && (
        <Choice
          primary
          preferred
          onPress={() => {
            if (saving) return
            save(true)
            void confirm(tonight.film).finally(() => save(false))
          }}
        >
          <Text className={label}>
            {saving ? 'Salvando…' : 'Confirmar: hoje é este'}
          </Text>
        </Choice>
      )}
      {tonight.confirmed && (
        <Text className={body}>
          Os Votos fecharam. Depois do filme, conte como foi.
        </Text>
      )}
    </View>
  )
}

/** The Presentes, each with whether she sent her Votos. */
function Members({ view }: { view: SessionView }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {view.members.map((member) => (
        <Text key={member.person} className={body}>
          {member.name} · {member.voted ? 'votou' : 'falta votar'}
        </Text>
      ))}
    </View>
  )
}

/** Chamar (#1533): the TV shows the QR and the Código; the phone, the Código
 * and the link to share. */
function Invite({ invite, tv }: { invite: DeviceInvite; tv: boolean }) {
  return (
    <View className={tv ? 'flex-row gap-4' : 'gap-4'}>
      {tv && invite.qr && (
        <Image
          source={{ uri: invite.qr }}
          accessibilityLabel={'QR para entrar na Sessão: ' + invite.url}
          className="w-50 h-50"
        />
      )}
      <View className={tv ? 'flex-1 gap-2' : 'gap-2'}>
        <Text className={codeStyle}>{invite.code}</Text>
        <Text className={body}>{inviteWords(invite)}</Text>
        {!tv && (
          <Choice onPress={() => void Share.share({ message: invite.url })}>
            <Text className={label}>Compartilhar o link</Text>
          </Choice>
        )}
      </View>
    </View>
  )
}

/** Her Sim and Não on a card (#2172): one não takes the film out, and each
 * is saved the moment she taps it. */
function CardVote({
  card,
  vote,
  preferred = false,
}: {
  card: SessionCard
  vote: Vote
  preferred?: boolean
}) {
  const [saving, save] = useState<SessionVote>()
  const [failed, fail] = useState(false)
  const choose = (value: SessionVote) => {
    if (saving) return
    save(value)
    fail(false)
    void vote(card.id, value)
      .catch(() => fail(true))
      .finally(() => save(undefined))
  }
  const option = (value: SessionVote, words: string) => (
    <Choice
      preferred={preferred && value === 'yes'}
      selected={card.vote === value}
      accessibilityLabel={`${words}: ${card.title}`}
      onPress={() => choose(value)}
    >
      <Text className={label}>
        {saving === value
          ? 'Salvando…'
          : card.vote === value
            ? '✓ ' + words
            : words}
      </Text>
    </Choice>
  )
  return (
    <View className="gap-1">
      {option('yes', 'Sim')}
      {option('no', 'Não')}
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para salvar o Voto.
        </Text>
      )}
    </View>
  )
}
