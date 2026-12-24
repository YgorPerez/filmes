import { Text } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import type { Pairing } from './client'
import { BackLink, PageTitle } from './page-parts'
import { HiddenCode, QrFirst } from './qr-first'

// Parear (#2099, #2723): the device joins a Casa through the site. The TV
// opens here (#3039): the QR first, its code and the Casa's password behind
// a button each; no "Já confirmei", since the TV moves on alone once the Dono
// approves. The phone cannot read its own screen, so it opens the browser.
export function PairScreen({
  pairing,
  openUrl,
  backTo = 'Voltar à entrada',
  back,
  password,
}: {
  pairing: Pairing
  openUrl: (url: string) => void
  /** The way back's name. */
  backTo?: string
  back: () => void
  /** The TV's other way in. */
  password: () => void
}) {
  const { code, qr, url, from } = pairing
  // Only the TV has a QR.
  if (qr)
    return (
      <>
        <PageTitle>Conectar à Casa</PageTitle>
        <QrFirst
          television
          qr={qr}
          label="QR para conectar à Casa"
          code={code}
          codeHelp={`Abra ${new URL(url).host}/tv e digite este código:`}
          preferred={!from}
        >
          <Text className={body}>
            Leia o QR com a câmera do celular e escolha sua Casa. A TV continua
            sozinha quando você confirmar.
          </Text>
          <Choice preferred={from === 'password'} onPress={password}>
            <Text className={label}>Entrar com senha</Text>
          </Choice>
        </QrFirst>
      </>
    )
  return (
    <>
      <BackLink label={backTo} onPress={back} />
      <PageTitle>Conectar à Casa</PageTitle>
      <Text className={body}>
        Entre no navegador e escolha sua Casa. O Finder continua sozinho quando
        você confirmar.
      </Text>
      <Choice primary onPress={() => openUrl(url)}>
        <Text className={primaryLabel}>Entrar com Google</Text>
      </Choice>
      <HiddenCode
        television={false}
        link="Mostrar o código"
        code={code}
        help="Confira se o navegador mostra este mesmo código:"
      />
    </>
  )
}
