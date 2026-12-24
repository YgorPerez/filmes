import { Image, Text, View } from 'react-native'
import { Choice, primaryLabel } from './access'
import { body, codeStyle } from './cinema'
import type { Pairing } from './client'
import { BackLink, PageTitle } from './page-parts'

// Parear (#2099, #2723): the device joins a Casa through the site. The TV
// fits on one screen: the QR, which takes the focus, beside the address and
// the code; no "Já confirmei", since the TV moves on alone once the Dono
// approves. The phone opens the browser and shows the code to check there.
export function PairScreen({
  pairing,
  television,
  check,
  openUrl,
  from = 'Voltar à entrada',
  back,
}: {
  pairing: Pairing
  television: boolean
  /** The TV's QR, pressed: ask the site again now. */
  check: () => void
  openUrl: (url: string) => void
  /** The way back's name. */
  from?: string
  back: () => void
}) {
  if (television)
    return (
      <>
        <BackLink label={from} preferred={!pairing.qr} onPress={back} />
        <PageTitle>Conectar à Casa</PageTitle>
        <View style={{ flexDirection: 'row', gap: 32 }}>
          {pairing.qr && (
            <Choice
              card
              preferred
              accessibilityLabel={'QR para conectar: ' + pairing.url}
              onPress={check}
            >
              <Image
                source={{ uri: pairing.qr }}
                accessible={false}
                style={{ width: 200, height: 200 }}
              />
            </Choice>
          )}
          <View style={{ flex: 1, gap: 14 }}>
            <Text className={body}>
              {pairing.qr ? 'Leia o QR com o celular ou abra ' : 'Abra '}
              {pairing.url}. Para controlar a TV pelo celular, deixe marcado
              Android TV ou Fire TV Stick.
            </Text>
            <Text className={codeStyle} style={{ letterSpacing: 3 }}>
              {pairing.code}
            </Text>
            <Text className={body}>
              A TV continua sozinha quando você confirmar.
            </Text>
          </View>
        </View>
      </>
    )
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>Conectar à Casa</PageTitle>
      <Text className={body}>
        Entre no navegador, confira o código e escolha sua Casa. O Finder
        continua sozinho quando você confirmar.
      </Text>
      <Choice primary onPress={() => openUrl(pairing.url)}>
        <Text className={primaryLabel}>Entrar com Google</Text>
      </Choice>
      <Text selectable className={codeStyle} style={{ letterSpacing: 3 }}>
        {pairing.code}
      </Text>
    </>
  )
}
