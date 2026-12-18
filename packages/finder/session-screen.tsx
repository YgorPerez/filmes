import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, ScrollView, Share, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { alert, body, codeStyle, heading, TitleCard } from './cinema'
import { sessionFollow } from './client'
import { PageSkeleton } from './page-skeleton'
import {
  followEvery,
  inviteWords,
  missingOf,
  missingVotes,
  tonightCaption,
  type SessionCard,
  type SessionInvite,
  type SessionView,
} from './session-view'

// The Sessão on the phone and the TV (#2156, map #2146): the same view
// model the web's Cartaz reads, drawn here. The TV is the room's shared
// screen: the list, who still owes her Votos, the QR and the Código for the
// phones to join, and Hoje é este; it follows the Votos every few seconds.
// The Presentes vote on their phones through the Link da Sessão.

/** The invite as the device has it: on the TV, with its QR drawn natively. */
type DeviceInvite = SessionInvite & { qr?: string }

export type SessionScreenProps = {
  id: string
  tv: boolean
  /** The view, or null while it is still `revision` (`client.session`). */
  read: (id: string, revision?: string) => Promise<SessionView | null>
  /** Hoje é este (`client.confirmTonight`). */
  confirmTonight: (id: string, film: string) => Promise<void>
  back: () => void
  open: (card: SessionCard) => void
  posterWidth: number
}

export function SessionScreen(props: SessionScreenProps) {
  const { id, tv, read, confirmTonight, back, posterWidth } = props
  const [view, setView] = useState<SessionView | null>(null)
  const [failed, fail] = useState(false)
  const revision = useRef<string | undefined>(undefined)
  const show = useCallback((next: SessionView) => {
    revision.current = next.revision
    setView(next)
  }, [])
  // After her Confirmar, the screen reads the Sessão again at once.
  const confirm = async (film: string) => {
    await confirmTonight(id, film)
    const next = await read(id)
    if (next) show(next)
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
    <ScrollView contentContainerStyle={{ padding: tv ? 28 : 18, gap: 16 }}>
      <Choice quiet onPress={back}>
        <Text className={link}>Voltar às Prateleiras</Text>
      </Choice>
      {view ? (
        <SessionBody {...props} confirm={confirm} view={view} />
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

function SessionBody({
  view,
  tv,
  confirm,
  open,
  posterWidth,
}: SessionScreenProps & {
  view: SessionView
  confirm: (film: string) => Promise<void>
}) {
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
      {view.invite && <Invite invite={view.invite} tv={tv} />}
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {view.cards.map((card, index) => (
          <View key={card.id} style={{ width: posterWidth, gap: 4 }}>
            <Choice
              card
              preferred={index === 0 && !view.tonight}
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
    <View style={{ gap: 6 }}>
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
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
    <View style={{ flexDirection: tv ? 'row' : 'column', gap: 16 }}>
      {tv && invite.qr && (
        <Image
          source={{ uri: invite.qr }}
          accessibilityLabel={'QR para entrar na Sessão: ' + invite.url}
          style={{ width: 200, height: 200 }}
        />
      )}
      <View style={{ flex: tv ? 1 : undefined, gap: 8 }}>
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
