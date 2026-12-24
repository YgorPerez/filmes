import { useCallback, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import {
  askHint,
  homeSession,
  sessionDay,
  type SessionAccess,
} from './session-access'
import {
  backChoice,
  Busy,
  Failed,
  Field,
  Heading,
  useRead,
} from './social-parts'

// The Sessões on the phone and the TV (#2172, map #2146): the open ones,
// any of which opens, and Pedir filme, as the web's Sessões and its
// Recomendar já: who is watching and, on a phone with her Conta, her words.
// The steps of the web's Pedir filme stay on the site.

/** A profile she may pick as a Presente. */
type Pick = { person: string; name: string }

export type SessionsScreenProps = {
  tv: boolean
  access: SessionAccess
  /** The Casa's profiles, for Pedir filme. */
  profiles: Pick[]
  /** Checked at first: the profile chosen here. */
  chosen: string
  back: () => void
  /** Where Voltar goes: the Prateleiras, or Você on the phone (#2183). */
  backLabel?: string
  open: (id: string) => void
}

export function SessionsScreen(props: SessionsScreenProps) {
  const { tv, access, back, open } = props
  const list = useRead(useCallback(() => access.sessions(), [access]))
  return (
    <ScrollView contentContainerStyle={{ padding: tv ? 28 : 18, gap: 16 }}>
      {backChoice(back, props.backLabel ?? 'Voltar às Prateleiras')}
      <Heading>Sessões</Heading>
      {list.value === 'busy' ? (
        <Busy />
      ) : list.value === 'failed' || list.value === 'missing' ? (
        <Failed>Não deu para ler as Sessões. Confira a conexão.</Failed>
      ) : list.value.length === 0 ? (
        <Text className={body}>Nenhuma Sessão aberta.</Text>
      ) : (
        list.value.map((session, index) => (
          <Choice
            key={session.id}
            preferred={index === 0}
            onPress={() => open(session.id)}
          >
            <Text className={label}>{sessionDay(session)}</Text>
          </Choice>
        ))
      )}
      <AskFilm {...props} />
    </ScrollView>
  )
}

/** Pedir filme: who is watching and, with her Conta on a phone, what they
 * want; Recomendar opens the Sessão. */
function AskFilm({ tv, access, profiles, chosen, open }: SessionsScreenProps) {
  const [attendees, setAttendees] = useState([chosen])
  const [words, setWords] = useState('')
  const [asking, setAsking] = useState(false)
  const [failed, fail] = useState(false)
  const hint = askHint(attendees, access.personal)
  const toggle = (person: string) =>
    setAttendees(
      attendees.includes(person)
        ? attendees.filter((p) => p !== person)
        : [...attendees, person],
    )
  const ask = () => {
    if (asking || hint) return
    setAsking(true)
    fail(false)
    access.ask(attendees, words).then(open, () => {
      fail(true)
      setAsking(false)
    })
  }
  return (
    <View style={{ gap: 10 }}>
      <Heading>Pedir filme</Heading>
      <Text className={label}>Quem vai ver?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {profiles.map((profile) => {
          const selected = attendees.includes(profile.person)
          return (
            <Choice
              key={profile.person}
              selected={selected}
              onPress={() => toggle(profile.person)}
            >
              <Text className={label}>
                {selected ? '✓ ' : ''}
                {profile.name}
              </Text>
            </Choice>
          )
        })}
      </View>
      {access.personal && !tv && (
        <Field
          title="O que vocês querem ver? (opcional)"
          value={words}
          change={setWords}
          limit={400}
        />
      )}
      {hint && <Text className={body}>{hint}</Text>}
      <Choice primary onPress={ask}>
        <Text className={label}>{asking ? 'Recomendando…' : 'Recomendar'}</Text>
      </Choice>
      {failed && <Failed>Não deu para pedir o filme. Tente de novo.</Failed>}
    </View>
  )
}

/** Today as YYYY-MM-DD on this device. */
function localDay(now: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** The phone's way into a Sessão from Início (#2183): the latest open one of
 * the Casa (or hers), read once per profile; nothing while none is open. */
export function HomeSessionCard({
  access,
  open,
}: {
  access: () => Promise<SessionAccess>
  open: (id: string, access: SessionAccess) => void
}) {
  const [shown] = useState(() =>
    access().then(async (read) => ({
      read,
      card: homeSession(await read.sessions(), localDay(new Date())),
    })),
  )
  const found = useRead(useCallback(() => shown, [shown])).value
  if (typeof found === 'string' || !found.card) return null
  const { card, read } = found
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={card.title + ': abrir'}
      testID="home/session"
      onPress={() => open(card.id, read)}
    >
      <View className="mx-4 gap-1 rounded-md border border-line bg-raised p-3">
        <Text className="text-caption text-brand-ink">Sessão aberta</Text>
        <Text className="text-title-s text-fg">{card.title}</Text>
        <Text className={body}>Votar e ver o Cartaz</Text>
      </View>
    </Pressable>
  )
}
