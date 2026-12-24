import type { AccountPage } from './administration'
import { Manage } from './manage'
import type { ProfileSection } from './profile-sections'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, ORIGIN } from './story-you'

// Reprodução and Meu perfil on the phone and the TV (#2961), once Ana
// authorized the change: the phone by her own Conta, the TV by the code.

export default {
  title: 'Screens/Ajustes do perfil',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const ANA: AccountPage = {
  person: 'ana',
  name: 'Ana',
  public: true,
  showHistory: true,
  playback: {
    theme: 'system',
    preferredAudioLanguage: 'original',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: ['en'],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
  pin: true,
  saved: true,
}

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

const page = (section: ProfileSection, television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <ScreenFrame television={television}>
      <Manage
        account={{ ...ACCOUNT, authorizeProfile: async () => 'approved' }}
        id="aparelho-7f3a"
        code="482913"
        personal="ana"
        section={section}
        both={television}
        television={television}
        origin={ORIGIN}
        send={async () => ANA}
        serviceStatus={async () => ({})}
        onTheme={press}
        exit={press}
        signedOut={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas, userEvent }: Play) => {
    if (television) await userEvent.click(canvas.getByText('Já autorizei'))
    await canvas.findByText(
      section === 'playback' ? 'Episódios' : 'Privacidade',
    )
  },
})

export const PhonePlayback = page('playback', false)
export const TVPlayback = page('playback', true)
export const PhoneProfile = page('profile', false)
export const TVProfile = page('profile', true)
