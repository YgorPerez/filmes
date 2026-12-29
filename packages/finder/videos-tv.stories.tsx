import { useState } from 'react'
import { View } from 'react-native'
import { receiveFailures } from './failure-report'
import { OTHER_VIDEOS } from './other-videos'
import { PreviewReads } from './preview-section'
import { find, settles, type Play } from './story-press'
import { MANY_VIDEOS } from './story-other-videos'
import { hardwareBack } from './story-react-native'
import { framed, framedLargeText, tv } from './story-rooms'
import { TitleVideos } from './title-videos'

// "Vídeos" on the TV and the player it opens over the whole screen (#4521),
// with the device's stand-in for YouTube's player (`story-device.ts`): the
// fourth video is refused, the fifth finds no web view and the sixth never
// answers.

export default {
  title: 'Screens/Vídeos na TV',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const TITLE = 'O Farol de Areia'
const TRAILER = `${TITLE}, Trailer`

type Load = () => Promise<typeof MANY_VIDEOS>

function Videos({ load = async () => MANY_VIDEOS }: { load?: Load }) {
  const [client] = useState(() => ({ otherVideos: load }))
  const [reads] = useState(() => new Map())
  return (
    <PreviewReads value={reads}>
      <View style={{ padding: 48 }}>
        <TitleVideos
          client={client}
          person="ana"
          film="tt9000101"
          title={TITLE}
          about={{
            trailer: 'https://www.youtube.com/watch?v=storyTrailer',
            otherVideos: true,
          }}
          television
        />
      </View>
    </PreviewReads>
  )
}

const reports: unknown[] = []
const heard = () => {
  reports.length = 0
  return receiveFailures({
    leaves: async () => true,
    send: (failure) => reports.push(failure),
  })
}

const story = { ...tv, render: () => <Videos />, beforeEach: heard }

const card = async (words: string) =>
  (await find('[role=button]', words)) as HTMLElement

/** OK on a card, as the remote gives it the focus first. */
async function opened({ userEvent }: Play, words: string) {
  const from = await card(words)
  from.focus()
  await userEvent.click(from)
  await settles(() => {
    if (!document.querySelector('[role="dialog"]')) throw new Error('No player')
  })
  return from
}

const says = (words: string) =>
  settles(() => {
    if (!document.querySelector('[role="dialog"]')?.textContent.includes(words))
      throw new Error('It does not say ' + words)
  })

const key = (type: 'keydown' | 'keyup', name: string, repeat = false) =>
  window.dispatchEvent(new KeyboardEvent(type, { key: name, repeat }))

const gone = () =>
  settles(() => {
    if (document.querySelector('[role="dialog"]'))
      throw new Error('The player is still open')
  })

/** Back closes it and the remote is on the card it came from. */
async function back(from: HTMLElement) {
  hardwareBack()
  await gone()
  await settles(() => {
    if (document.activeElement !== from)
      throw new Error('The remote is not on the card')
  })
}

export const Fileira = {
  ...story,
  play: async () => {
    const trailer = await card(TRAILER)
    const teaser = await card(TITLE + ' | Teaser, Teaser')
    if (trailer.clientWidth <= teaser.clientWidth)
      throw new Error('The trailer is not the largest')
    // Down would stop there, over the cards.
    for (const guide of document.querySelectorAll('[data-guides="true"]'))
      if (!guide.querySelector('[role=button]'))
        throw new Error('A guide with nothing to focus')
  },
}

/** The trailer comes with the page: it plays though the others failed. */
export const OutrosFalharam = {
  ...story,
  render: () => (
    <Videos load={() => Promise.reject(new TypeError('offline'))} />
  ),
  play: async (play: Play) => {
    await find('[role=button]', 'Tentar de novo')
    if (!document.body.textContent.includes(OTHER_VIDEOS.othersFailed))
      throw new Error('It does not say that the others failed')
    if (reports.length !== 1) throw new Error(`${reports.length} reports`)
    await back(await opened(play, TRAILER))
  },
}

export const FileiraFonteGrande = {
  ...story,
  decorators: [framedLargeText],
  play: async () => {
    for (const words of [TRAILER, TITLE + ' | Teaser, Teaser']) {
      const piece = await card(words)
      const { bottom } = piece.getBoundingClientRect()
      for (const text of piece.querySelectorAll('[dir=auto]'))
        if (text.getBoundingClientRect().bottom > bottom + 1)
          throw new Error(text.textContent + ' leaves its card')
    }
  },
}

export const Tocando = {
  ...story,
  play: async (play: Play) => {
    const from = await opened(play, TRAILER)
    await says('0:001:35')
    // A short press, then a held one.
    key('keyup', 'ArrowRight')
    await says('0:101:35')
    key('keydown', 'ArrowRight', true)
    // Release on the first repeat. While held, the clock keeps advancing
    // during the frames that says() checks for a stable reading.
    await find('[role="dialog"] *', '0:30')
    key('keyup', 'ArrowRight')
    await says('0:301:35')
    key('keyup', 'ArrowLeft')
    await find('[role=button]', 'Pausar')
    await back(from)
    if (reports.length > 0) throw new Error('A report of a video that plays')
  },
}

/** OK stops it, and the controls stay; OK again and it goes on. */
export const Pausado = {
  ...story,
  play: async (play: Play) => {
    await opened(play, TRAILER)
    await play.userEvent.click(await card('Pausar'))
    await play.userEvent.click(await card('Continuar'))
    await play.userEvent.click(await card('Pausar'))
    key('keyup', 'ArrowRight')
    await says('0:101:35')
    await card('Continuar')
  },
}

export const Abrindo = {
  ...story,
  play: async (play: Play) => {
    await opened(play, MANY_VIDEOS[5].name + ', Erros de gravação')
    await settles(() => {
      if (!document.querySelector('[aria-label="Abrindo o vídeo"]'))
        throw new Error('It does not say it is on its way')
    })
  },
}

const failing = (at: number, type: string, words: string, code: string) => ({
  ...story,
  play: async (play: Play) => {
    await opened(play, `${MANY_VIDEOS[at].name}, ${type}`)
    await says(words)
    const [told, ...more] = reports as { code: string; film: string }[]
    if (more.length || told?.code !== code || told.film !== 'tt9000101')
      throw new Error('The reports are ' + JSON.stringify(reports))
  },
})

/** YouTube refuses to play it out of its own page. */
export const Recusado = failing(
  3,
  'Cena',
  'O YouTube não deixa tocar este vídeo aqui.',
  'video_refused_150',
)

export const SemWebView = failing(
  4,
  'Bastidores',
  'Esta TV não consegue abrir os vídeos do YouTube.',
  'video_no_web_view',
)

/** "Voltar", on the screen of one that failed, is Back. */
export const RecusadoVoltar = {
  ...story,
  play: async (play: Play) => {
    const from = await opened(play, MANY_VIDEOS[3].name + ', Cena')
    await play.userEvent.click(await card('Voltar'))
    await gone()
    await settles(() => {
      if (document.activeElement !== from)
        throw new Error('The remote is not on the card')
    })
  },
}
