import { ImportScreen } from './import-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT } from './story-you'

// Importar histórico on the phone and the TV (#2723): a file from
// Letterboxd, Trakt, IMDb or another CSV, the titles still to resolve, and
// the site. The phone opens it from Sua Conta, in her Você tab; the TV, from
// the menu, a page of its own outside her shell.

export default {
  title: 'Screens/Importar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you" center>
      <ImportScreen
        name="Ana"
        send={(input) => ACCOUNT.importFile('ana', input)}
        back={press}
        history={press}
        web={press}
      />
    </ScreenFrame>
  ),
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television center>
      <ImportScreen
        name="Ana"
        send={async () => ({ ok: true })}
        back={press}
        history={press}
        web={press}
      />
    </ScreenFrame>
  ),
}
