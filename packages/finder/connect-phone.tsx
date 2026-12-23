// Conectar celular (#3035), on the TV: the QR a phone of the Casa reads once,
// and the phones this TV remembers. `connect-screen.tsx` keeps them current.
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { RememberedRemote } from './live'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { QrFirst } from './qr-first'

export function ConnectPhoneView({
  invite,
  remotes = [],
  forget,
  back,
}: {
  /** The code of now; none while the TV has no connection. */
  invite?: { code: string; qr: string }
  remotes?: readonly RememberedRemote[]
  forget: (id: string) => void
  back: () => void
}) {
  return (
    <>
      <BackLink onPress={back} />
      <PageTitle>Conectar celular</PageTitle>
      {invite ? (
        <QrFirst
          // Another code starts hidden again.
          key={invite.code}
          television
          qr={invite.qr}
          label="QR para conectar o celular"
          code={invite.code}
          codeHelp="No app do celular, abra Você › Controlar TV. No computador, abra a Casa no site e, em Ajustes técnicos › Aparelhos, escolha Controlar TV. Digite este código:"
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
            accessibilityLabel={
              'Remover ' + name + (connected ? ', conectado' : '')
            }
            onPress={() => forget(id)}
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
