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
// spoiler, none and one that did not open. In place, on the page: `Screens/Filme`.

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
