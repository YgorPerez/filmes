import { useEffect, useState } from 'react'
import type { AccountPage } from './administration'
import { LanguageOrder } from './language-order'
import { Manage } from './manage'
import type { ProfileSection } from './profile-sections'
import { find } from './story-press'
import { receiveFailures } from './failure-report'
import { ScreenFrame } from './story-screen'
import { onTv } from './story-press'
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
    audioLanguages: ['original', 'pt-BR', 'en'],
    onlyAudioLanguages: false,
    onlySubtitleLanguages: false,
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: ['en'],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'yellow',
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
  userEvent: {
    click: (element: Element) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
}

/** What the Conta was asked to keep. */
let saves: (typeof ANA.playback)[] = []

/** The Conta that answers: it keeps each choice, after `wait` ms. */
function account(wait = 0, look: Partial<typeof ANA.playback> = {}) {
  let kept = { ...ANA, playback: { ...ANA.playback, ...look } }
  saves = []
  return async (command: Record<string, unknown>) => {
    await new Promise((done) => setTimeout(done, wait))
    if (command.action === 'playback') {
      const playback = command.profile as typeof ANA.playback
      saves.push(playback)
      kept = { ...kept, playback }
    }
    if (command.action === 'titleNames' && command.person === kept.person)
      kept = {
        ...kept,
        titleNames: command.titleNames as typeof ANA.titleNames,
      }
    // A new answer each time, as the server's.
    return structuredClone(kept)
  }
}

function Page({
  section,
  television,
  wait,
  look,
}: {
  section: ProfileSection
  television: boolean
  wait: number
  look?: Partial<typeof ANA.playback>
}) {
  const [send] = useState(() => account(wait, look))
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

const page = (
  section: ProfileSection,
  television: boolean,
  wait = 0,
  look?: Partial<typeof ANA.playback>,
) => ({
  ...(television ? tv : phone),
  render: () => (
    // A TV's code page stands alone; the phone's settings are pages of Você.
    <ScreenFrame television={television} tab={television ? undefined : 'you'}>
      <Page section={section} television={television} wait={wait} look={look} />
    </ScreenFrame>
  ),
  play: async ({ canvas, userEvent }: Play) => {
    if (television) await userEvent.click(canvas.getByText('Já autorizei'))
    await canvas.findByText(
      section === 'playback' ? 'Episódios' : 'Privacidade',
    )
    if (section === 'profile') canvas.getByText('Nome principal')
  },
})

export const PhonePlayback = page('playback', false)
export const TVPlayback = page('playback', true)
/** Her audio in order (#3937): up to the top and out, each kept by the Conta,
 * and "Só estes" by itself. */
const ordered = (television: boolean) => {
  const reproducao = page('playback', television)
  const rows = (canvasElement: HTMLElement) =>
    [...canvasElement.querySelectorAll('div')]
      .filter((node) => !node.children.length)
      .flatMap((node) => /^\d\. .+/.exec(node.textContent ?? '')?.[0] ?? [])
      .join()
  return {
    ...reproducao,
    play: async (play: Play) => {
      const { canvasElement, userEvent } = play
      await reproducao.play(play)
      const press = async (name: string) => {
        const button = canvasElement.querySelector(`[aria-label^="${name}"]`)
        if (!button) throw new Error('No button says ' + name)
        await userEvent.click(button)
        await new Promise((done) => setTimeout(done, 100))
      }
      const subtitles = '1. Português (Brasil),2. Inglês'
      await press('Subir Português')
      await press('Remover Áudio original')
      expect(
        'Portuguese, then English',
        rows(canvasElement) === `1. Português (Brasil),2. Inglês,${subtitles}`,
      )
      expect(
        'no way up from the top',
        !canvasElement.querySelector('[aria-label^="Subir Português"]'),
      )
      // One save may still run while the next one waits (#3936).
      expect(
        'no pair of an older app beside the list',
        saves.every((saved) => !('preferredAudioLanguage' in saved)),
      )
      await press('Só estes: nenhum outro áudio')
      const on = canvasElement.querySelectorAll(
        '[aria-label^="Só estes"] [aria-checked=true]',
      )
      expect('only the audio limited', on.length === 1)
    },
  }
}

export const PhoneLanguages = ordered(false)
export const TVLanguages = ordered(true)
const names = (television: boolean) => {
  const profile = page('profile', television)
  return {
    ...profile,
    play: async (play: Play) => {
      await profile.play(play)
      const { canvas, userEvent } = play
      await userEvent.click(canvas.getByText('Brasileiro'))
      await userEvent.click(await find('[dir="auto"]', 'Romaji'))
      await canvas.findByText('Romaji')
      await userEvent.click(canvas.getByText('Automático'))
      await userEvent.click(await find('[dir="auto"]', 'Nenhum'))
      await canvas.findByText('Nenhum')
      canvas.getByText('Romaji')
    },
  }
}
export const PhoneNames = names(false)
export const TVNames = names(true)

function FourLanguages() {
  const [list, setList] = useState(['original', 'pt-BR', 'en', 'de'])
  return (
    <LanguageOrder
      title="Idiomas do áudio, em ordem"
      add="Adicionar idioma de áudio"
      options={[
        ['original', 'Áudio original'],
        ['pt-BR', 'Português (Brasil)'],
        ['en', 'Inglês'],
        ['de', 'Alemão'],
      ]}
      list={list}
      change={setList}
    />
  )
}

/** "Subir" twice in a row (#3936): the remote is sent to the language on every
 * move, as Android drops the focus of a row that changes place. */
export const TVUpTwice = {
  ...tv,
  render: () => <FourLanguages />,
  play: async ({ canvasElement, userEvent }: Play) => {
    const sent: string[] = []
    const views = HTMLElement.prototype as { requestTVFocus?: () => void }
    const asked = views.requestTVFocus
    views.requestTVFocus = function (this: HTMLElement) {
      sent.push(this.getAttribute('aria-label') ?? '')
    }
    const upTwice = async () => {
      const up = async () => {
        await userEvent.click(
          canvasElement.querySelector('[aria-label="Subir Alemão"]')!,
        )
        await settled(50)
      }
      await up()
      const first = sent.length
      await up()
      expect(
        'the remote back on Alemão at each move, not ' + sent.join(),
        first > 0 &&
          sent.length > first &&
          sent.every((name) => name === 'Subir Alemão'),
      )
    }
    await onTv(upTwice).finally(() => {
      views.requestTVFocus = asked
    })
  },
}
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

/** Her next change gets no answer (#5057): the page stays, at what is really
 * saved, says so, and the reason leaves. `arrived`: only the answer was lost;
 * `offline`: nor can the page be read again. */
const unanswered = (
  television: boolean,
  { arrived = false, offline = false, queued = false } = {},
) => {
  let release: () => void
  const reasons: unknown[] = []
  let left = 0
  const refused = (code: string) =>
    Object.assign(new Error('no answer'), { code })
  /** The Conta whose first change gets no answer, by either way in. */
  const losing = () => {
    const keep = account()
    let first = queued
    let lost = false
    let read = !offline
    const send = async (command: Record<string, unknown>) => {
      if (command.action !== 'playback' || lost) return keep(command)
      if (first) {
        first = false
        await new Promise<void>((done) => {
          release = done
        })
        return keep(command)
      }
      lost = true
      if (arrived) await keep(command)
      throw refused('refused')
    }
    const openedProfile = async (
      _: string,
      command: Record<string, unknown>,
    ) => {
      if (lost && !read) {
        read = true
        throw refused('offline')
      }
      return { ...(await send(command)), confirmPin: true }
    }
    return { send, openedProfile }
  }
  const leave = () => {
    left += 1
  }
  function Lost() {
    const [conta] = useState(losing)
    useEffect(
      () =>
        receiveFailures({
          leaves: () => Promise.resolve(true),
          send: (failure) => void reasons.push(failure.steps),
        }),
      [],
    )
    return (
      <Manage
        account={{ ...ACCOUNT, authorizeProfile: async () => 'approved' }}
        id="aparelho-7f3a"
        code="482913"
        personal="ana"
        section="playback"
        television={television}
        origin={ORIGIN}
        {...conta}
        serviceStatus={async () => ({})}
        onTheme={press}
        exit={leave}
        signedOut={press}
      />
    )
  }
  return {
    ...(television ? tv : phone),
    render: () => (
      <ScreenFrame television={television}>
        <Lost />
      </ScreenFrame>
    ),
    play: async ({ canvas, canvasElement, userEvent }: Play) => {
      reasons.length = 0
      left = 0
      const name = 'Reproduzir o próximo episódio automaticamente'
      const on = () =>
        canvasElement
          .querySelector(`[aria-label^="${name}"]`)
          ?.closest('[aria-checked]')
          ?.getAttribute('aria-checked') ??
        canvasElement
          .querySelector(`[aria-label^="${name}"] [aria-checked]`)
          ?.getAttribute('aria-checked')
      await canvas.findByText('Episódios')
      const press = () =>
        userEvent.click(canvasElement.querySelector(`[aria-label^="${name}"]`)!)
      const was = on()
      if (queued) {
        await userEvent.click(
          canvasElement.querySelector('[aria-label^="Ocultar spoilers"]')!,
        )
        // The TV remote activates the row even while touch is blocked.
        canvasElement
          .querySelector<HTMLElement>(`[aria-label^="${name}"]`)!
          .click()
        await new Promise(requestAnimationFrame)
        expect(
          'the second choice on screen while the first waits',
          on() !== was,
        )
        release()
        await canvas.findByText('Não foi possível salvar. Tente de novo.')
        expect(
          'only the first change saved',
          saves.length === 1 && saves[0]!.hideSpoilers === true && on() === was,
        )
        return
      }
      await press()
      await settled(200)
      expect('the page to stay', left === 0)
      expect('the value really saved', (on() !== was) === arrived)
      expect(
        'the reason in a report',
        JSON.stringify(reasons) ===
          JSON.stringify([
            [{ step: 'save_settings', ago: 0, reason: 'refused' }],
          ]),
      )
      expect(
        'to say that it was not saved, and only then',
        /Não foi possível salvar|Alteração não confirmada/.test(
          canvasElement.textContent ?? '',
        ) === !arrived,
      )
      const before = on()
      await press()
      await settled(200)
      expect('the next change to be saved', on() !== before)
    },
  }
}
export const PhoneUnanswered = unanswered(false)
export const PhoneAnswerLost = unanswered(false, { arrived: true })
export const PhoneUnansweredOffline = unanswered(false, { offline: true })
export const TVQueuedFailure = unanswered(true, { queued: true })
export const TVUnanswered = unanswered(true)
export const TVUnansweredOffline = unanswered(true, { offline: true })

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

const settled = (ms = 0) => new Promise((done) => setTimeout(done, ms))

/** Moves a slider to the right: by the finger, or by `presses` of the arrow. */
async function slide(
  { userEvent }: Play,
  television: boolean,
  name: string,
  presses: number,
) {
  const slider = choice(name) as HTMLElement
  slider.scrollIntoView({ block: 'center' })
  if (television) {
    slider.focus()
    await settled()
    await userEvent.keyboard('{ArrowRight}'.repeat(presses - 1))
    await settled()
    const before = customize()!.textContent
    // Held, and let go as soon as it counts as held.
    const key = { key: 'ArrowRight', bubbles: true }
    slider.dispatchEvent(new KeyboardEvent('keydown', { ...key, repeat: true }))
    slider.dispatchEvent(new KeyboardEvent('keyup', key))
    await settled()
    expect('a held arrow to move at once', customize()!.textContent !== before)
  } else {
    const before = customize()!.textContent
    const moves = async () => {
      const { left, top, width } = slider.getBoundingClientRect()
      const finger = (type: string, part: number) =>
        slider.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            buttons: type === 'mouseup' ? 0 : 1,
            clientX: left + width * part,
            clientY: top + 1,
          }),
        )
      finger('mousedown', 0.5)
      finger('mousemove', 0.7)
      await settled()
      finger('mousemove', 0.8)
      finger('mouseup', 0.8)
      await new Promise(requestAnimationFrame)
      return customize()!.textContent !== before
    }
    // The browser tells the slider its width some frames after it draws it, and
    // a finger before that moves nothing (#4361).
    for (let i = 0; i < 60; i++) if (await moves()) break
    expect('the slider to move', customize()!.textContent !== before)
  }
  await settled()
}

/** Personalizar (#3369, #3945): the line changes with the slider and the
 * colour before the Conta answers, the choices scroll under the preview, one
 * save says where a slider stopped, and closing keeps it all. */
const customized = (television: boolean) => {
  const reproducao = page('playback', television, 300)
  return {
    ...reproducao,
    play: async (play: Play) => {
      const { canvas, userEvent } = play
      await reproducao.play(play)
      await userEvent.click(canvas.getByText('Personalizar'))
      const medium = Number.parseFloat(line().fontSize)
      await slide(play, television, 'Tamanho', 20)
      expect('a larger line', Number.parseFloat(line().fontSize) > medium * 1.4)
      await userEvent.click(choice('Cor do texto, Amarela'))
      expect('a yellow line', line().color === YELLOW)
      const before = saves.length
      await userEvent.click(choice('Cor do texto, Outra cor'))
      expect(
        'saturation on the phone alone',
        !customize()!.querySelector(
          '[aria-label="Cor do texto, saturação"]',
        ) === television,
      )
      await slide(play, television, 'Cor do texto, matiz', 10)
      const mixed = line().color
      expect('a line in another colour', mixed !== YELLOW)
      expect('no save on the way', saves.length === before)
      const picture = customize()!.querySelector('[role=img]')!
      const { top } = picture.getBoundingClientRect()
      const last = choice('Opacidade do fundo')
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
      // It rested, and every save has answered.
      await settled(1300)
      expect('one save of the slider', saves.length === before + 1)
      const kept = saves.at(-1)!
      expect(
        'no name of an app from before',
        !('subtitleSize' in kept || 'subtitleStyle' in kept),
      )
      expect('the mixed colour kept', line().color === mixed)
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

/** The largest line at the greatest height stays whole inside the preview, on
 * the page and in Personalizar (#3936). */
const highest = (television: boolean) => {
  const reproducao = page('playback', television, 0, {
    subtitleScale: 200,
    subtitlePosition: '80%',
  })
  return {
    ...reproducao,
    play: async (play: Play) => {
      await reproducao.play(play)
      const inside = (what: string, root: Element) => {
        const picture = root.querySelector('[role=img][aria-label^="Prévia"]')!
        const { top, bottom } = picture.getBoundingClientRect()
        const lines = [...picture.querySelectorAll('*')].filter(
          (node) => node.textContent === SAMPLE_CUE && !node.children.length,
        )
        expect(
          what,
          lines.length > 0 &&
            lines.every((node) => {
              const drawn = node.getBoundingClientRect()
              return drawn.top >= top - 1 && drawn.bottom <= bottom + 1
            }),
        )
      }
      inside('the line inside the page’s preview', play.canvasElement)
      await play.userEvent.click(play.canvas.getByText('Personalizar'))
      inside('the line inside Personalizar’s preview', customize()!)
    },
  }
}

export const PhoneHighest = highest(false)
export const TVHighest = highest(true)
