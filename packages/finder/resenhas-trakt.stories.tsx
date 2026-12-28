import { useState } from 'react'
import type { OutsideReviewView } from './outside-reviews'
import type { PhoneTranslator } from './phone-translator'
import { PreviewReads } from './preview-section'
import { find, settles, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ARABIC, OUTSIDE } from './story-titles'
import { OutsideReviews } from './title-outside'

// The reviews from Trakt on a title's page (#3833, #4536), on the phone and the TV: the rail, one whole in its sheet, a
// spoiler, a translation (#4360), none and one that did not open. In place, on the page: `Screens/Filme`.

export default {
  title: 'Title page/Resenhas do Trakt',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const come = async (): Promise<readonly OutsideReviewView[]> => OUTSIDE

function Trakt({
  television = false,
  outsideReviews = come,
  translator,
}: {
  television?: boolean
  outsideReviews?: typeof come
  translator?: PhoneTranslator
}) {
  // Each story reads its own.
  const [reads] = useState(() => new Map())
  return (
    <ScreenFrame television={television} tab="today">
      <PreviewReads value={reads}>
        <OutsideReviews
          client={{ outsideReviews }}
          person="ana"
          film="tt9000101"
          television={television}
          {...(translator && { translator })}
        />
      </PreviewReads>
    </ScreenFrame>
  )
}

const has = (words: string) => document.body.textContent.includes(words)
const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}
const shows = (words: string) => settles(() => check(has(words), 'No ' + words))
const press = async ({ userEvent }: Play, words: string) =>
  userEvent.click(await find('[role="button"]', words))

const LONG =
  'Resenha de Sample Long, 4 de 5 estrelas, The lighthouse is the only thing on screen for ten minutes, and it is enough…, 12 mar 2025'
const TWIST = 'Resenha de sample_twist, Tem spoiler, 12 mar 2025'

const closed = () =>
  check(
    !/Nobody lives|never there/.test(document.body.innerHTML),
    'A spoiler is on the page',
  )

/** Whole at once, then the spoiler in it. */
const long = async (play: Play) => {
  await find('[role="button"]', TWIST)
  closed()
  await press(play, LONG)
  await shows('Log it, and light it.')
  closed()
  await press(play, 'Mostrar spoilers do texto')
  await shows('never there')
}
/** The one that is all a spoiler opens with its card. */
const spoiler = async (play: Play) => {
  await press(play, TWIST)
  await shows('Nobody lives')
}
/** No empty rail. */
const away = () =>
  settles(() => check(!has('Resenhas do Trakt'), 'An empty section'))

export const PhoneRail = {
  ...phone,
  render: () => <Trakt />,
  play: async () => {
    await find('[role="button"]', LONG)
    closed()
  },
}
export const PhoneLong = {
  ...PhoneRail,
  play: async (play: Play) => {
    await long(play)
    await find('[role="button"]', 'Abrir no Trakt: Sample Long')
  },
}
export const PhoneSpoiler = { ...PhoneRail, play: spoiler }

/** In Arabic: from the right, though it starts with the film's name. */
export const PhoneRightToLeft = {
  ...phone,
  render: () => <Trakt outsideReviews={async () => [ARABIC, ...OUTSIDE]} />,
  play: async () => {
    await shows('Sand Lighthouse')
    const text = [...document.querySelectorAll('div, span')]
      .filter((node) => node.textContent.includes('Sand Lighthouse'))
      .at(-1)
    const { direction, textAlign } = getComputedStyle(text!)
    check(
      direction === 'rtl' && textAlign === 'right',
      `Read from ${direction}, against ${textAlign}`,
    )
  },
}
export const PhoneNone = {
  ...phone,
  render: () => <Trakt outsideReviews={async () => []} />,
  play: away,
}
export const PhoneFailed = {
  ...phone,
  render: () => (
    <Trakt outsideReviews={() => Promise.reject(new Error('offline'))} />
  ),
  play: away,
}

const sent: string[] = []
/** A phone with Google Tradutor. */
const translator: PhoneTranslator = {
  available: async () => true,
  open: (text) => void sent.push(text),
}
const TRANSLATE = 'Traduzir no Google Tradutor'

/** Its text goes there without the spoiler still closed; the one in
 * Portuguese has no button (#3847). */
export const PhoneTranslates = {
  ...phone,
  render: () => <Trakt translator={translator} />,
  play: async (play: Play) => {
    sent.length = 0
    await press(play, LONG)
    await press(play, TRANSLATE)
    if (sent.length !== 1 || !sent[0]!.includes('[spoiler]'))
      throw new Error('Not the text once, with its spoiler closed')
    check(!sent[0]!.includes('never there'), 'The spoiler went')
    await press(play, 'Fechar')
    await press(
      play,
      'Resenha de sample_portuguese, 4,5 de 5 estrelas, Um filme lento, e cada minuto vale a pena., 12 mar 2025',
    )
    await find('[role="button"]', 'Abrir no Trakt: sample_portuguese')
    check(!has(TRANSLATE), 'Offered in Portuguese')
  },
}
/** No Google Tradutor, no button and no words of it. */
export const PhoneWithoutTranslator = {
  ...phone,
  render: () => (
    <Trakt translator={{ ...translator, available: async () => false }} />
  ),
  play: async (play: Play) => {
    await press(play, LONG)
    await find('[role="button"]', 'Abrir no Trakt: Sample Long')
    check(!has('Tradutor'), 'Offered with nothing to open it')
  },
}

/** The TV reads them, with the address in words: it opens no other site. */
export const TVRail = {
  ...tv,
  render: () => <Trakt television translator={translator} />,
}
export const TVLong = {
  ...TVRail,
  play: async (play: Play) => {
    await long(play)
    check(!has('Tradutor'), 'The TV has no translator')
    check(
      has('trakt.tv/comments/1') && !has('Abrir no Trakt'),
      'Not the address alone',
    )
  },
}
export const TVSpoiler = { ...TVRail, play: spoiler }

const local: PhoneTranslator = {
  ...translator,
  inline: {
    availability: async ({ sourceLanguage }) =>
      sourceLanguage === 'en' ? 'available' : 'unavailable',
    create: async () => ({
      translate: async (text) => {
        if (text.startsWith('The lighthouse'))
          return 'Por dez minutos, só o farol aparece na tela, e basta. O último ato depende de um plano.'
        if (text.startsWith('More on')) return 'Mais na página da ilha.'
        if (text.startsWith('"Log')) return '“Anote e acenda.”'
        if (text.includes('never there')) return 'O segredo.'
        if (text === 'lighthouse') return 'farol'
        return text === 'enough' ? 'basta' : 'página da ilha'
      },
      destroy: () => undefined,
    }),
  },
}
const inline = async (play: Play) => {
  await press(play, LONG)
  await press(play, 'Traduzir')
  await find('[role="button"]', 'Mostrar original')
  check(has('Por dez minutos') && has('Tradução automática'), 'Not translated')
  check(!has('O segredo.'), 'The spoiler shows')
  await press(play, 'Mostrar original')
  await shows('Log it, and light it.')
  await press(play, 'Mostrar tradução')
  await shows('Por dez minutos')
  await press(play, 'Mostrar spoilers do texto')
  await shows('O segredo.')
}
export const PhoneInline = {
  ...phone,
  render: () => <Trakt translator={local} />,
  play: inline,
}
export const TVInline = {
  ...tv,
  render: () => <Trakt television translator={local} />,
  play: inline,
}

/** It never comes; closing the sheet gives it up, and it opens again in the
 * original. */
const givenUp = async (television: boolean, play: Play) => {
  await press(play, LONG)
  await press(play, 'Traduzir')
  await shows('Preparando a tradução…')
  check(asked?.aborted === false, 'Given up while she waits')
  await press(play, 'Fechar')
  await settles(() => check(asked?.aborted === true, 'Still on its way'))
  await press(play, LONG)
  await find('[role="button"]', 'Traduzir')
  check(!has('Preparando'), 'Still waiting')
  check(has('trakt.tv/comments/1') === television, 'Not the whole one')
}
let asked: AbortSignal | undefined
const slow: PhoneTranslator = {
  ...translator,
  inline: {
    availability: async () => 'available',
    create: ({ signal }) => {
      asked = signal
      return new Promise(() => undefined)
    },
  },
}
export const PhoneClosedWhileTranslating = {
  ...phone,
  render: () => <Trakt translator={slow} />,
  play: (play: Play) => givenUp(false, play),
}
export const TVClosedWhileTranslating = {
  ...tv,
  render: () => <Trakt television translator={slow} />,
  play: (play: Play) => givenUp(true, play),
}

const visits: string[] = []
const browser = {
  available: async () => true,
  open: (film: string) => void visits.push(film),
}
const chromeAction = 'Tentar traduzir no Chrome'
export const PhoneBrowser = {
  ...phone,
  render: () => <Trakt translator={{ ...translator, browser }} />,
  play: async (play: Play) => {
    visits.length = 0
    await press(play, LONG)
    await press(play, chromeAction)
    if (visits.join() !== 'tt9000101') throw new Error('Wrong title')
    await find('[role="button"]', TRANSLATE)
  },
}
export const PhoneFailure = {
  ...phone,
  render: () => (
    <Trakt
      translator={{
        ...translator,
        browser,
        inline: {
          availability: async () => 'available',
          create: async () => {
            throw new Error('Offline')
          },
        },
      }}
    />
  ),
  play: async (play: Play) => {
    await press(play, LONG)
    await press(play, 'Traduzir')
    await find('[role="button"]', chromeAction)
    check(
      has('Log it, and light it.') && has('A tradução não funcionou.'),
      'Lost the original',
    )
  },
}
