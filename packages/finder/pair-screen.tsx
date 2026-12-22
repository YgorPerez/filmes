import { Image, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body, codeStyle, heading } from './cinema'
import type { Pairing } from './client'

// Parear (#2099, #2723): the device joins a Casa through the site. The TV
// fits on one screen: the QR, which takes the focus, beside the address and
// the code; no "Já confirmei", since the TV moves on alone once the Dono
// approves. The phone opens the browser and shows the code to check there.
export function PairScreen({
  pairing,
  television,
  check,
  openUrl,
  back,
}: {
  pairing: Pairing
  television: boolean
  /** The TV's QR, pressed: ask the site again now. */
  check: () => void
  openUrl: (url: string) => void
  back: () => void
}) {
  if (television)
    return (
      <>
        <Text accessibilityRole="header" className={heading}>
          Conectar à Casa
        </Text>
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
            <Choice preferred={!pairing.qr} onPress={back}>
              <Text className={label}>Voltar à entrada</Text>
            </Choice>
          </View>
        </View>
      </>
    )
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Conectar à Casa
      </Text>
      <Text className={body}>
        Entre no navegador, confira o código e escolha sua Casa. O Finder
        continua sozinho quando você confirmar.
      </Text>
      <Choice onPress={() => openUrl(pairing.url)}>
        <Text className={label}>Entrar com Google</Text>
      </Choice>
      <Text selectable className={codeStyle} style={{ letterSpacing: 3 }}>
        {pairing.code}
      </Text>
      <Choice onPress={back}>
        <Text className={label}>Voltar à entrada</Text>
      </Choice>
    </>
  )
}
