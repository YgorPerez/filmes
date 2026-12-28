import type { SocialRoute } from './social-parts'
import { find, onTv, settles, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { WRITTEN, writtenReader } from './story-titles'
import {
  TitleWriteups,
  useTitleWriteups,
  type WriteupsReader,
} from './title-writeups'

// Resenhas do Finder on a title's page (#3832, #4536), on the phone and the TV: the rail, one whole in its sheet, a
// Spoiler, all of them in the sheet of "Ver tudo", and a profile without a Conta, who reads them alone. In place, on
// the page: `Screens/Filme`.

export default {
  title: 'Title page/Resenhas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const gone: SocialRoute[] = []
const go = (route: SocialRoute) => void gone.push(route)

function Resenhas({
  television = false,
  items,
  total,
  canReact = true,
  reader = writtenReader(television ? undefined : go),
}: {
  television?: boolean
  items: readonly (typeof WRITTEN)[number][]
  total?: number
  canReact?: boolean
  reader?: WriteupsReader
}) {
  const read = useTitleWriteups(
    'tt9000101',
    { total: total ?? items.length, items, canReact },
    reader,
  )!
  return (
    <ScreenFrame television={television} tab="today">
      <TitleWriteups read={read} reader={reader} television={television} />
    </ScreenFrame>
  )
}

const [IARA, CAIO, DORA] = WRITTEN
const first = WRITTEN.slice(0, 3)

const has = (words: string) => document.body.textContent.includes(words)
const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}
const buttons = () =>
  [...document.querySelectorAll('[role="button"], [role="switch"]')].map(
    (node) => node.getAttribute('aria-label') ?? node.textContent,
  )
const press = async ({ userEvent }: Play, words: string) =>
  userEvent.click(await find('[role="button"]', words))
const shows = (words: string) => settles(() => check(has(words), 'No ' + words))

const IARA_CARD =
  'Resenha de Iara, 4,5 de 5 estrelas, A luz apaga na hora certa., reviu em 8 nov 2026'
const CAIO_CARD = 'Resenha de Caio, Tem spoiler, viu · não lembra quando'

/** Her name goes to her Perfil, the balloon to the comments. */
export const PhoneSeveral = {
  ...phone,
  render: () => <Resenhas items={first} total={6} />,
  play: async (play: Play) => {
    gone.length = 0
    await press(play, IARA_CARD)
    await press(play, 'Ver o Perfil de Iara')
    await press(play, 'Comentar, 1 comentário')
    const [profile, comments] = gone
    if (profile?.kind !== 'profile' || profile.handle !== 'iara')
      throw new Error('Not her Perfil')
    if (comments?.kind !== 'reactions' || comments.target !== IARA.target)
      throw new Error('Not her comments')
  },
}

/** The first three on the page, all of them in the sheet, where a Spoiler
 * stays closed until she opens it. */
const all = async (play: Play) => {
  check(!has('Elis'), 'More than the first few')
  await press(play, 'Ver tudo: Resenhas do Finder')
  await shows('O que Lia achou da ilha.')
  check(!has(CAIO.text), 'The Spoiler shows')
  await press(play, 'Mostrar spoiler')
  await shows(CAIO.text)
  check(!buttons().includes('Ver todas as 6'), 'Not all of them')
}
export const PhoneAll = { ...PhoneSeveral, play: all }

/** The heart she gives in the sheet is there when she opens it again. */
export const PhoneHeart = {
  ...phone,
  render: () => (
    <Resenhas
      items={[DORA]}
      reader={{
        ...writtenReader(go),
        account: {
          ...writtenReader().account,
          act: async () => ({ ok: true }),
        },
      }}
    />
  ),
  play: async ({ userEvent }: Play) => {
    const card = () => find('[role="button"]', longCard())
    await userEvent.click(await card())
    await userEvent.click(await find('[role="switch"]', 'Curtir, 0 curtidas'))
    await find('[role="switch"]', 'Curtir, 1 curtida')
    await userEvent.click(await find('[role="button"]', 'Fechar'))
    await settles(() =>
      check(!document.querySelector('[role="dialog"]'), 'The sheet stays'),
    )
    await userEvent.click(await card())
    await find('[role="switch"]', 'Curtir, 1 curtida')
  },
}

export const PhoneOne = {
  ...phone,
  render: () => <Resenhas items={[IARA]} />,
}

/** Its text is not on the page until she opens the card. */
const spoiler = async (play: Play) => {
  check(!document.body.innerHTML.includes(CAIO.text), 'The Spoiler shows')
  await press(play, CAIO_CARD)
  await shows(CAIO.text)
}
export const PhoneSpoiler = {
  ...phone,
  render: () => <Resenhas items={[CAIO]} />,
  play: spoiler,
}

const longCard = () =>
  buttons().find((name) => name.startsWith('Resenha de Dora')) ?? 'No card'
const long = async (play: Play) => {
  const end = DORA.text.slice(-20)
  check(!has(end), 'All of it at once')
  await press(play, longCard())
  await shows(end)
}
export const PhoneLong = {
  ...phone,
  render: () => <Resenhas items={[DORA]} />,
  play: long,
}

/** Nothing to press but the cards. */
export const PhoneWithoutConta = {
  ...phone,
  render: () => (
    <Resenhas
      canReact={false}
      items={first.map((item) => ({
        ...item,
        counts: { hearts: 3, comments: 1 },
      }))}
    />
  ),
  play: async (play: Play) => {
    await press(play, IARA_CARD)
    await shows('3 Curtidas')
    const extra = buttons().filter((name) =>
      /Perfil|Curtir|Comentar/.test(name),
    )
    if (extra.length) throw new Error('She may press ' + extra.join())
  },
}

/** The phone has no connection for the rest. */
export const PhoneAllFailed = {
  ...phone,
  render: () => (
    <Resenhas
      items={first}
      total={6}
      reader={{
        ...writtenReader(go),
        account: {
          ...writtenReader().account,
          titleWriteups: () => Promise.reject(new Error('offline')),
        },
      }}
    />
  ),
  play: async (play: Play) => {
    await press(play, 'Ver tudo: Resenhas do Finder')
    await find('[role="alert"]', 'Não deu para trazer mais.')
    await find('[role="button"]', 'Ver todas as 6')
  },
}

/** The TV reads them: the counts are words, and no Perfil opens. */
export const TVSeveral = {
  ...tv,
  render: () => <Resenhas television items={first} total={6} />,
}
export const TVAll = {
  ...TVSeveral,
  play: (play: Play) => onTv(() => all(play)),
}
export const TVSpoiler = {
  ...tv,
  render: () => <Resenhas television items={[CAIO]} />,
  play: spoiler,
}

/** OK opens it whole, and the remote goes down its text, a paragraph at a
 * time. */
export const TVLong = {
  ...tv,
  render: () => (
    <Resenhas
      television
      items={[{ ...DORA, text: Array(8).fill(DORA.text).join('\n\n') }]}
    />
  ),
  play: (play: Play) =>
    onTv(async () => {
      await press(play, longCard())
      const stops = await paragraphStops()
      check(stops.length === 16, `${stops.length} stops in the text`)
      const last = stops.at(-1)!
      last.focus()
      await settles(() => {
        const { top, bottom } = last.getBoundingClientRect()
        check(document.activeElement === last, 'The remote jumps over it')
        check(top >= 0 && bottom <= innerHeight, `It is at ${top}`)
      })
    }),
}

/** The parts of the open text the remote stops on. */
async function paragraphStops() {
  const stops = () =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '[role="dialog"] [tabindex="0"]',
      ),
    ].filter(({ textContent }) => /^(Vi com|A partir)/.test(textContent))
  await settles(() => check(stops().length > 0, 'No text'))
  return stops()
}
