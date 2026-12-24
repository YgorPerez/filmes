import { AccountSignIn, type SignInState } from './account-sign-in'
import { BackLink } from './page-parts'
import { ScreenFrame } from './story-screen'
import { framed, phone } from './story-rooms'

// Sua Conta before she is in (#3198), on the phone only: the browser is
// open, it did not come back, and the code typed by hand.

export default {
  title: 'Screens/Sua Conta',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const story = (state: SignInState, notice?: string, inCasa = false) => ({
  ...phone,
  render: () => (
    <ScreenFrame television={false}>
      <BackLink onPress={press} />
      <AccountSignIn
        state={state}
        notice={notice}
        inCasa={inCasa}
        open={press}
        useCode={press}
        confirm={press}
        openUrl={press}
      />
    </ScreenFrame>
  ),
})

export const InTheBrowser = story({ kind: 'browser' })

export const NotBack = story(
  { kind: 'out' },
  'Não deu para entrar pelo navegador. Tente de novo ou use um código.',
)

export const InACasa = story({ kind: 'out' }, undefined, true)

export const ByCode = story({
  kind: 'pair',
  pairing: { code: 'BCDF-GHJK', url: 'https://finder.temestudo.cloud' },
})
