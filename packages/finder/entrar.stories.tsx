import { Login } from './access'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// Entrar on the phone and the TV (#2723, #3198): her Conta first on the
// phone and the QR first on the TV, then the Casa's senha and the Sessão's code.
// Outside her shell, so no tabs.

export default {
  title: 'Screens/Entrar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Entrar({
  television,
  downloads,
}: {
  television: boolean
  downloads?: () => void
}) {
  return (
    <ScreenFrame television={television} center>
      <Login
        television={television}
        editing={press}
        signIn={press}
        pair={press}
        continueAccount={press}
        enterSession={press}
        downloads={downloads}
        about={press}
        report={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Entrar television={false} /> }

/** What she downloaded opens without an account. */
export const PhoneWithDownloads = {
  ...phone,
  render: () => <Entrar television={false} downloads={press} />,
}

export const TV = { ...tv, render: () => <Entrar television /> }
