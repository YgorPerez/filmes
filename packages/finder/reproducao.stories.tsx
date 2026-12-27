import { useState } from 'react'
import type { AccountPage } from './administration'
import { Manage } from './manage'
import type { ProfileSection } from './profile-sections'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, ORIGIN } from './story-you'
import { SAMPLE_CUE } from './subtitle-appearance'

// Reprodução and Editar perfil on the phone and the TV (#2961), once Ana
// authorized the change: the phone by her own Conta, the TV by the code.

export default {
  title: 'Screens/Ajustes do perfil',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const ANA: Extract<AccountPage, { playback: unknown }> = {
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
    getByText: (text: string | RegExp) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  canvasElement: HTMLElement
  userEvent: { click: (element: Element) => Promise<void> }
}

/** The Conta that answers: it keeps each choice, after `wait` ms. */
function account(wait = 0) {
  let kept = ANA
  return async (command: Record<string, unknown>) => {
    await new Promise((done) => setTimeout(done, wait))
    if (command.action === 'playback')
      kept = {
        ...ANA,
        playback: command.profile as typeof ANA.playback,
      }
    // A new answer each time, as the server's.
    return { ...kept }
  }
}

function Page({
  section,
  television,
  wait,
}: {
  section: ProfileSection
  television: boolean
  wait: number
}) {
  const [send] = useState(() => account(wait))
  return (
    <Manage
      account={{ ...ACCOUNT, authorizeProfile: async () => 'approved' }}
      id="aparelho-7f3a"
      code="482913"
      personal="ana"
      section={section}
      both={television}
      television={television}
      origin={ORIGIN}
      send={send}
      serviceStatus={async () => ({})}
      onTheme={press}
      exit={press}
      signedOut={press}
    />
  )
}

const page = (section: ProfileSection, television: boolean, wait = 0) => ({
  ...(television ? tv : phone),
  render: () => (
    // A TV's code page stands alone; the phone's settings are pages of Você.
    <ScreenFrame television={television} tab={television ? undefined : 'you'}>
      <Page section={section} television={television} wait={wait} />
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

/** Another's page, as the device has it open (#3671): everything but her PIN
 * and her files, which say whose Conta they take. */
const opened = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <ScreenFrame television={television}>
      <Manage
        // The phone is signed in to a Conta that is not hers.
        account={{ ...ACCOUNT, authorizeProfile: async () => 'denied' }}
        id="aparelho-7f3a"
        code="482913"
        personal="ana"
        both={television}
        television={television}
        origin={ORIGIN}
        send={async () => {
          throw new Error('nobody approved')
        }}
        openedProfile={async () => ({ ...ANA, confirmPin: true })}
        serviceStatus={async () => ({})}
        onTheme={press}
        exit={press}
        signedOut={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas, canvasElement }: Play) => {
    await canvas.findByText('Privacidade')
    canvas.getByText('Trocar avatar')
    canvas.getByText(/^O PIN e os dados de @ana/)
    expect(
      'neither the PIN nor the files',
      !/PIN do perfil|Seus dados/.test(canvasElement.textContent ?? ''),
    )
  },
})

export const PhoneOpened = opened(false)
export const TVOpened = opened(true)

function expect(what: string, held: boolean) {
  if (!held) throw new Error('Expected ' + what)
}

const customize = () => document.querySelector('[role=dialog]')

/** A choice of Personalizar, which opens outside the story's canvas. */
function choice(name: string) {
  const found = customize()?.querySelector(`[aria-label="${name}"]`)
  if (!found) throw new Error('No choice says ' + name)
  return found
}

const line = () => {
  const found = [...(customize()?.querySelectorAll('[role=img] *') ?? [])]
    .filter((node) => node.textContent === SAMPLE_CUE && !node.children.length)
    .at(-1)
  if (!found) throw new Error('No line in the preview')
  return getComputedStyle(found)
}

const YELLOW = 'rgb(255, 235, 59)'

/** Personalizar (#3369): the line changes before the Conta answers, the
 * choices scroll under the preview, and closing keeps the last of two choices
 * made while the first was on its way. */
const customized = (television: boolean) => {
  const reproducao = page('playback', television, 300)
  return {
    ...reproducao,
    play: async (play: Play) => {
      const { canvas, userEvent } = play
      await reproducao.play(play)
      await userEvent.click(canvas.getByText('Personalizar'))
      const medium = Number.parseFloat(line().fontSize)
      await userEvent.click(choice('Tamanho, Muito grande'))
      expect('a larger line', Number.parseFloat(line().fontSize) > medium * 1.4)
      await userEvent.click(choice('Cor do texto, Amarela'))
      expect('a yellow line', line().color === YELLOW)
      const picture = customize()!.querySelector('[role=img]')!
      const { top } = picture.getBoundingClientRect()
      const last = choice('Posição, No alto')
      last.scrollIntoView({ block: 'end' })
      expect(
        'the preview in place',
        picture.getBoundingClientRect().top === top,
      )
      expect(
        'the last choice under the preview',
        last.getBoundingClientRect().top >
          picture.getBoundingClientRect().bottom &&
          last.getBoundingClientRect().bottom <= window.innerHeight,
      )
      // Both saves have answered.
      await new Promise((done) => setTimeout(done, 900))
      expect('the yellow line kept', line().color === YELLOW)
      const close = television ? 'Voltar para Reprodução' : undefined
      await userEvent.click(
        close
          ? choice(close)
          : [...customize()!.querySelectorAll('[role=button]')].find(
              (node) => node.textContent === 'Fechar',
            )!,
      )
      await canvas.findByText('Personalizada')
      expect('nothing over the page', !customize())
    },
  }
}

export const PhoneCustomize = customized(false)
export const TVCustomize = customized(true)

const spoilers = (television: boolean) => {
  const playback = page('playback', television)
  return {
    ...playback,
    play: async (play: Play) => {
      await playback.play(play)
      const control = play.canvas
        .getByText('Ocultar spoilers de episódios que ainda não vi')
        .closest('[role=switch]')!
      expect(
        'off by default',
        control
          .querySelector('[aria-checked]')
          ?.getAttribute('aria-checked') === 'false',
      )
      await play.userEvent.click(control)
      expect(
        'on after pressing',
        control
          .querySelector('[aria-checked]')
          ?.getAttribute('aria-checked') === 'true',
      )
      control.scrollIntoView({ block: 'center' })
    },
  }
}

export const PhoneSpoilers = spoilers(false)
export const TVSpoilers = spoilers(true)
