import type { OutsideReviewView } from './outside-reviews'
import type { PhoneTranslator } from './phone-translator'
import { find, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ARABIC, OUTSIDE } from './story-titles'
import { OutsideReviews, useOutsideReviews } from './title-outside'

// The reviews from Trakt on a title's page (#3833), on the phone and the TV:
// closed, several, a spoiler, a long one, none and one that did not open. In
// place, on the page: `Screens/Filme`.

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
  const read = useOutsideReviews({ outsideReviews }, 'ana', 'tt9000101')
  return (
    <ScreenFrame television={television} tab="today">
      <OutsideReviews
        read={read}
        television={television}
        {...(translator && { translator })}
      />
    </ScreenFrame>
  )
}

const has = (words: string) => document.body.textContent.includes(words)
const press = async ({ userEvent }: Play, words: string) =>
  userEvent.click(await find('[role="button"]', words))
const open = (play: Play) => press(play, 'Resenhas do Trakt')

const closed = () => {
  if (has('Sample Long')) throw new Error('Read before she opens it')
}

/** Its start, then the text, then the spoiler in it; and the one that is all
 * a spoiler. Nothing closed is on the page. */
const reads = async (play: Play) => {
  await open(play)
  await press(play, 'Ler mais: Sample Long')
  if (has('never there')) throw new Error('The spoiler shows')
  await press(play, 'Mostrar spoilers do texto: Sample Long')
  if (!has('never there')) throw new Error('The spoiler did not open')
  if (has('Nobody lives')) throw new Error('The other spoiler shows')
  await press(play, 'Mostrar spoiler: sample_twist')
  if (!has('Nobody lives')) throw new Error('It did not open')
}

const none = async (play: Play) => {
  await open(play)
  for (let i = 0; i < 60 && !has('Ninguém escreveu'); i++)
    await new Promise(requestAnimationFrame)
  if (!has('Ninguém escreveu sobre este título')) throw new Error('No words')
}

const failed = async (play: Play) => {
  await open(play)
  await find('[role="alert"]', 'As resenhas do Trakt não abriram.')
}

export const PhoneClosed = {
  ...phone,
  render: () => <Trakt />,
  play: async () => closed(),
}
export const PhoneSeveral = {
  ...phone,
  render: () => <Trakt />,
  play: async (play: Play) => {
    await open(play)
    await find('[role="button"]', 'Abrir no Trakt: Sample Long')
  },
}
export const PhoneReads = { ...PhoneSeveral, play: reads }
/** In Arabic: from the right, though it starts with the film's name. */
const fromRight = async (play: Play) => {
  await open(play)
  await find('[role="button"]', 'Abrir no Trakt: sample_arabic')
  const text = [...document.querySelectorAll('div, span')]
    .filter((node) => node.textContent.includes('Sand Lighthouse'))
    .at(-1)
  const { direction, textAlign } = getComputedStyle(text!)
  if (direction !== 'rtl' || textAlign !== 'right')
    throw new Error(`Read from ${direction}, against ${textAlign}`)
}
export const PhoneRightToLeft = {
  ...phone,
  render: () => <Trakt outsideReviews={async () => [ARABIC, ...OUTSIDE]} />,
  play: fromRight,
}
export const PhoneNone = {
  ...phone,
  render: () => <Trakt outsideReviews={async () => []} />,
  play: none,
}
export const PhoneFailed = {
  ...phone,
  render: () => (
    <Trakt outsideReviews={() => Promise.reject(new Error('offline'))} />
  ),
  play: failed,
}

const sent: string[] = []
/** A phone with Google Tradutor. */
const translator: PhoneTranslator = {
  available: async () => true,
  open: (text) => void sent.push(text),
}
const TRANSLATE = 'Traduzir no Google Tradutor'

/** Its text goes there without the spoiler still closed; the one in
 * Portuguese and the one closed whole have no button (#3847). */
export const PhoneTranslates = {
  ...phone,
  render: () => <Trakt translator={translator} />,
  play: async (play: Play) => {
    sent.length = 0
    await open(play)
    await press(play, `${TRANSLATE}: Sample Long`)
    if (sent.length !== 1 || !sent[0]!.includes('[spoiler]'))
      throw new Error('Not the text once, with its spoiler closed')
    if (sent[0]!.includes('never there')) throw new Error('The spoiler went')
    const offered = [...document.querySelectorAll('[role="button"]')].filter(
      (button) => button.textContent.includes(TRANSLATE),
    )
    if (offered.length !== 1) throw new Error(`Offered ${offered.length} times`)
  },
}
/** No Google Tradutor, no button and no words of it. */
export const PhoneWithoutTranslator = {
  ...phone,
  render: () => (
    <Trakt translator={{ ...translator, available: async () => false }} />
  ),
  play: async (play: Play) => {
    await open(play)
    await find('[role="button"]', 'Abrir no Trakt: Sample Long')
    if (has('Tradutor')) throw new Error('Offered with nothing to open it')
  },
}

/** The TV reads them, with the address in words: it opens no other site. */
export const TVReads = {
  ...tv,
  render: () => <Trakt television translator={translator} />,
  play: async (play: Play) => {
    await reads(play)
    if (has('Tradutor')) throw new Error('The TV has no translator')
    if (!has('trakt.tv/comments/1') || has('Abrir no Trakt'))
      throw new Error('Not the address alone')
  },
}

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
  await open(play)
  await press(play, 'Traduzir: Sample Long')
  await find('[role="button"]', 'Mostrar original: Sample Long')
  if (
    !has('Por dez minutos') ||
    !has('Tradução automática') ||
    has('O segredo.')
  )
    throw new Error('Wrong translation or spoiler visible')
  await press(play, 'Mostrar original: Sample Long')
  if (!has('The lighthouse')) throw new Error('Missing original')
  await press(play, 'Mostrar tradução: Sample Long')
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

const visits: string[] = []
const browser = {
  available: async () => true,
  open: (film: string) => void visits.push(film),
}
const chromeAction = 'Tentar traduzir no Chrome: Sample Long'
export const PhoneBrowser = {
  ...phone,
  render: () => <Trakt translator={{ ...translator, browser }} />,
  play: async (play: Play) => {
    visits.length = 0
    await open(play)
    await press(play, chromeAction)
    if (visits.join() !== 'tt9000101') throw new Error('Wrong title')
    await find('[role="button"]', TRANSLATE + ': Sample Long')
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
    await open(play)
    await press(play, 'Traduzir: Sample Long')
    await find('[role="button"]', chromeAction)
    if (!has('The lighthouse') || !has('A tradução não funcionou.'))
      throw new Error('Lost the original')
  },
}
