import { Text } from 'react-native'
import { Choice, CONTINUE_ACCOUNT, label, primaryLabel } from './access'
import { body, codeStyle, alert } from './cinema'
import { PageTitle } from './page-parts'
import type { PersonalPairing } from './personal'

export type SignInState =
  | { kind: 'out'; notice?: string }
  /** The browser is open on the site's confirmation. */
  | { kind: 'browser' }
  /** The code typed by hand, for when the browser did not come back. */
  | { kind: 'pair'; pairing: PersonalPairing; notice?: string }

/** She confirmed, and left the Casa or lost it before the phone came in (#3199). */
export const UNPAIRED =
  'Você entrou na sua Conta. Não deu para conectar este celular à Casa.'

const JOINS =
  'Se você tem uma Casa, o navegador também conecta este celular a ela.'

/** Her Conta before she is in: one tap to the browser and back (#3198). */
export function AccountSignIn({
  state,
  notice,
  inCasa,
  open,
  useCode,
  confirm,
  openUrl,
}: {
  state: SignInState
  /** Why the browser's return did not sign her in. */
  notice?: string
  /** The phone is in a Casa already; in none, the browser connects it to
   * hers (#3199). */
  inCasa: boolean
  open: () => void
  useCode: () => void
  confirm: (pairing: PersonalPairing) => void
  openUrl: (url: string) => void
}) {
  const said = ('notice' in state && state.notice) || notice
  const warning = said && (
    <Text accessibilityRole="alert" className={alert}>
      {said}
    </Text>
  )
  const byCode = (
    <Choice onPress={useCode}>
      <Text className={label}>Usar um código</Text>
    </Choice>
  )
  switch (state.kind) {
    case 'out':
      return (
        <>
          <PageTitle>Sua Conta</PageTitle>
          {warning}
          <Text className={body}>
            Entre com a sua Conta para ver o seu Perfil, o seu Diário, as suas
            Listas, as suas Estatísticas e os seus Amigos neste celular, como no
            site. {inCasa ? 'O acesso da Casa continua como está.' : JOINS}
          </Text>
          <Choice primary onPress={open}>
            <Text className={primaryLabel}>{CONTINUE_ACCOUNT}</Text>
          </Choice>
          {warning && byCode}
        </>
      )
    case 'browser':
      return (
        <>
          <PageTitle>Continue no navegador</PageTitle>
          {warning}
          <Text className={body}>
            Confirme lá que é você. O Finder abre sozinho, com a sua Conta. Se
            ele não abrir, use um código.
          </Text>
          <Choice primary onPress={open}>
            <Text className={primaryLabel}>Abrir o navegador de novo</Text>
          </Choice>
          {byCode}
        </>
      )
    case 'pair':
      return (
        <>
          <PageTitle>Entrar com um código</PageTitle>
          <Text className={body}>
            Confira no navegador se o código é o mesmo e entre com o Google.
            {inCasa ? '' : ` ${JOINS}`} Depois volte ao Finder.
          </Text>
          {warning}
          <Text selectable className={codeStyle} style={{ letterSpacing: 3 }}>
            {state.pairing.code}
          </Text>
          <Choice onPress={() => openUrl(state.pairing.url)}>
            <Text className={label}>Abrir o navegador</Text>
          </Choice>
          <Choice primary onPress={() => confirm(state.pairing)}>
            <Text className={primaryLabel}>Já confirmei</Text>
          </Choice>
        </>
      )
  }
}
