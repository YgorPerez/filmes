import { useEffect, useEffectEvent, useState } from 'react'
import { Text } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { HiddenCode, QrFirst } from './qr-first'

/** The site's page that approves this device, with its QR. */
export type Approval = { url: string; qr: string }

// Someone approves this device's administration on the site (#3039): the QR
// opens the page with the code filled in, and the person confirms there. A
// phone cannot read its own screen, so it also opens that page.
export function ApprovalQr({
  television,
  device,
  code,
  personal,
  approval: drawn,
  ask,
  openPage,
  authorized,
  primary = false,
}: {
  television: boolean
  device: string
  code: string
  personal?: string
  /** None when the device could not draw it: the code alone does. */
  approval?: Approval
  /** Asks for it, when it did not come with the page. */
  ask?: () => Promise<Approval | undefined>
  openPage: (url: string) => void
  authorized: () => void
  /** Já autorizei is the page's one velvet button. */
  primary?: boolean
}) {
  const [asked, setAsked] = useState<Approval>()
  const approval = drawn ?? asked
  const bring = useEffectEvent(() => {
    if (!drawn) void ask?.().then(setAsked)
  })
  useEffect(() => bring(), [])
  const form = personal
    ? 'Autorizar minha Conta no aparelho'
    : 'Administrar no aparelho'
  const help = `Na sua Conta pessoal, abra Casas e escolha esta Casa. Em Ajustes técnicos, abra este aparelho (final ${device.slice(-4).toUpperCase()}), “Autorizar com código” e “${form}” e digite este código:`
  const choices = (
    <>
      <Text className={body}>
        {personal
          ? `Leia o QR com o celular de @${personal} e confirme na página que abrir. Para um perfil sem Conta, quem confirma é o responsável, com a própria Conta.`
          : 'Leia o QR com o celular de um Dono da Casa e confirme na página que abrir.'}{' '}
        O pedido vale por 5 minutos.
      </Text>
      {approval && !television && (
        <Choice onPress={() => openPage(approval.url)}>
          <Text className={label}>Autorizar neste celular</Text>
        </Choice>
      )}
      <Choice preferred={primary} primary={primary} onPress={authorized}>
        <Text className={primary ? primaryLabel : label}>Já autorizei</Text>
      </Choice>
    </>
  )
  if (!approval)
    return (
      <>
        {choices}
        <HiddenCode
          television={television}
          link="Mostrar o código"
          code={code}
          help={help}
        />
      </>
    )
  return (
    <QrFirst
      television={television}
      qr={approval.qr}
      label="QR para autorizar este aparelho"
      code={code}
      codeHelp={help}
    >
      {choices}
    </QrFirst>
  )
}
