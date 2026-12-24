import { Login } from './access'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// Entrar on the phone and the TV (#2723): the Casa's identificador and
// senha, and the way in by the browser (the phone) or by the QR (the TV).
// Outside her shell, so no tabs.

export default {
  title: 'Screens/Entrar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Entrar({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} center>
      <Login
        television={television}
        editing={press}
        signIn={press}
        pair={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Entrar television={false} /> }

export const TV = { ...tv, render: () => <Entrar television /> }
