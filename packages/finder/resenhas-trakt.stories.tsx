import type { OutsideReviewView } from './outside-reviews'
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
}: {
  television?: boolean
  outsideReviews?: typeof come
}) {
  const read = useOutsideReviews({ outsideReviews }, 'ana', 'tt9000101')
  return (
    <ScreenFrame television={television} tab="today">
      <OutsideReviews read={read} television={television} />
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

/** The TV reads them, with the address in words: it opens no other site. */
export const TVReads = {
  ...tv,
  render: () => <Trakt television />,
  play: async (play: Play) => {
    await reads(play)
    if (!has('trakt.tv/comments/1') || has('Abrir no Trakt'))
      throw new Error('Not the address alone')
  },
}
