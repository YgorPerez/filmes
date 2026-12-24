import { PlaybackTermsScreen } from './playback-terms-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// The Termos de reprodução on the phone and the TV (#2723): asked in place
// of the player the first time a profile plays, with Aceito and Agora não.
// It opens over the page behind it, so it has no path. The terms are the
// engine's `PLAYBACK_TERMS`, as the server sends them.

export default {
  title: 'Screens/TermosDeReproducao',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const TERMS = {
  version: 1,
  title: 'Antes de assistir',
  text: [
    'As fontes que o Finder encontra vêm de terceiros, e o Finder não confere quem tem direito sobre cada uma.',
    'Você responde pelo que assiste: reproduza só o que você tem direito de assistir.',
    'Ao aceitar, você declara isso para esta e as próximas reproduções.',
  ],
  pending: ['ana'],
}

function Termos({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television}>
      <PlaybackTermsScreen
        terms={TERMS}
        name="Ana"
        tv={television}
        accept={async () => undefined}
        decline={() => undefined}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Termos television={false} /> }

export const TV = { ...tv, render: () => <Termos television /> }
