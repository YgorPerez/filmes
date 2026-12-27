// Conectar celular (#3035), on the TV: the QR a phone of the Casa reads once,
// and the phones this TV remembers. `connect-screen.tsx` keeps them current.
import { useEffect, useRef } from 'react'
import { Platform, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { RememberedRemote } from './live'
import type { ViewNode } from './native-refs'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { QrFirst } from './qr-first'
import { landFocus } from './tv-focus'

/** Removing a phone takes its button away with the TV's focus on it: the next
 * one takes the focus, or the QR's link when it was the last. */
function useFocusAfterRemoval(remotes: readonly RememberedRemote[]) {
  const link = useRef<ViewNode>(null)
  const buttons = useRef(new Map<string, ViewNode>())
  const removed = useRef<{ id: string; next?: string }>(undefined)
  useEffect(() => {
    const gone = removed.current
    if (!gone || remotes.some(({ id }) => id === gone.id)) return
    removed.current = undefined
    const next = gone.next && buttons.current.get(gone.next)
    landFocus(Platform.isTV, next || link.current)
  }, [remotes])
  return {
    link,
    button: (id: string) => (node: ViewNode | null) => {
      if (node) buttons.current.set(id, node)
      else buttons.current.delete(id)
    },
    removing: (id: string) => {
      const at = remotes.findIndex((each) => each.id === id)
      const next = remotes[at + 1] ?? remotes[at - 1]
      removed.current = { id, next: next?.id }
    },
  }
}

const NONE: readonly RememberedRemote[] = []

export function ConnectPhoneView({
  invite,
  remotes = NONE,
  forget,
  back,
}: {
  /** The code of now; none while the TV has no connection. */
  invite?: { code: string; qr: string }
  remotes?: readonly RememberedRemote[]
  forget: (id: string) => void
  back: () => void
}) {
  const { link, button, removing } = useFocusAfterRemoval(remotes)
  return (
    <>
      <BackLink label="Você" onPress={back} />
      <PageTitle>Conectar celular</PageTitle>
      {invite ? (
        <QrFirst
          link={link}
          television
          qr={invite.qr}
          label="QR para conectar o celular"
          code={invite.code}
          codeHelp="No app do celular, abra Você › Controlar TV. No computador, abra a Casa no site e escolha Controlar TV, que com a sua conta fica em Ajustes técnicos › Aparelhos. Digite este código:"
        >
          <Text className={body}>
            Leia o QR com o celular que tem o app Finder, na mesma Casa desta
            TV. O celular vira o controle, sem confirmar nada aqui.
          </Text>
        </QrFirst>
      ) : (
        <Text accessibilityLiveRegion="polite" className={body}>
          Conectando a TV ao Finder…
        </Text>
      )}
      <SectionTitle>Controles conectados</SectionTitle>
      {remotes.length === 0 && (
        <Text className={body}>Nenhum controle conectado a esta TV.</Text>
      )}
      <View className="gap-2">
        {remotes.map(({ id, name, connected }) => (
          <Choice
            key={id}
            ref={button(id)}
            accessibilityLabel={
              'Remover ' + name + (connected ? ', conectado' : '')
            }
            onPress={() => {
              removing(id)
              forget(id)
            }}
          >
            <Text className={label}>
              {name + (connected ? ' · conectado' : '') + ' · Remover'}
            </Text>
          </Choice>
        ))}
      </View>
    </>
  )
}
