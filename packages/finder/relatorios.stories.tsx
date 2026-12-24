import { FailureReportsScreen } from './failure-notice'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// Relatórios de falha on the phone and the TV (#2930): the page Você and the
// strip open. The strip itself is in the Inicio stories, and the TV's in Voce.

export default {
  title: 'Screens/Relatorios',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** Changes stay on the page: the answer is what was asked. */
const account = async (
  _: string,
  { automatic = true }: { automatic?: boolean },
) => ({
  reports: { automatic, notice: 'closed' },
})
const noAccount = async () => ({ reports: null })

function Relatorios({
  television,
  request = account,
}: {
  television: boolean
  request?: typeof account | typeof noAccount
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <FailureReportsScreen
        person="ana"
        request={request}
        policy={television ? undefined : press}
        back={press}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Relatorios television={false} />,
}

export const TV = { ...tv, render: () => <Relatorios television /> }

export const PhoneNoConta = {
  ...phone,
  render: () => <Relatorios television={false} request={noAccount} />,
}
