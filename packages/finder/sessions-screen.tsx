import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { useCallback } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { sessionDay, type SessionAccess } from './session-access'
import { sessionLine } from './session-view'
import type { SessionListed } from './personal'
import { Busy, Failed, useRead } from './social-parts'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'

// The Sessões on the phone and the TV (#2172, map #2146): the way to Pedir
// filme (`ask-screen.tsx`), the open ones, any of which opens, and the way
// in with a Código.

export type SessionsScreenProps = {
  enter: () => void
  access: SessionAccess
  /** Opens Pedir filme. */
  ask: () => void
  back: () => void
  open: (id: string) => void
}

export function SessionsScreen({
  access,
  ask,
  back,
  enter,
  open,
}: SessionsScreenProps) {
  const list = useRead(useCallback(() => access.sessions(), [access]))
  return (
    <ScrollView
      // The app's frame gives the margin; the ring needs its room (#2709).
      className="-mx-5"
      contentContainerClassName="gap-4 px-5 py-1"
    >
      <BackLink preferred={false} label="Início" onPress={back} />
      <PageTitle>Sessões</PageTitle>
      <Button focusable hasTVPreferredFocus onPress={ask}>
        <Words>+ Pedir filme</Words>
      </Button>
      {list.value === 'busy' ? (
        <Busy />
      ) : list.value === 'failed' || list.value === 'missing' ? (
        <Failed>Não deu para ler as Sessões. Confira a conexão.</Failed>
      ) : list.value.length === 0 ? (
        <Text className={body}>Nenhuma Sessão aberta.</Text>
      ) : (
        <Listed sessions={list.value} open={open} />
      )}
      <Choice onPress={enter}>
        <Text className={label}>Entrar com código de Sessão</Text>
      </Choice>
    </ScrollView>
  )
}

function Listed({
  sessions,
  open,
}: {
  sessions: SessionListed[]
  open: (id: string) => void
}) {
  return (
    <View className="gap-2.5">
      <SectionTitle>Abertas e recentes</SectionTitle>
      {sessions.map((session) => (
        <ListRow
          key={session.id}
          title={sessionDay(session)}
          detail={session.told ? 'Contada' : sessionLine(session)}
          onPress={() => open(session.id)}
        />
      ))}
    </View>
  )
}
