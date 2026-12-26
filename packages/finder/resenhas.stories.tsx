import type { SocialRoute } from './social-parts'
import { find, onTv, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { WRITTEN, writtenReader } from './story-titles'
import {
  TitleWriteups,
  useTitleWriteups,
  type WriteupsReader,
} from './title-writeups'
import { useUnfolded } from './use-unfolded'

// Resenhas on a title's page (#3832), on the phone and the TV: several with
// the rest on demand, one, a Spoiler, a long one, and a profile without a
// Conta, who reads them alone. In place, on the page: `Screens/Filme`.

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
  const unfolded = useUnfolded()
  const read = useTitleWriteups(
    'tt9000101',
    { total: total ?? items.length, items, canReact },
    reader,
  )!
  return (
    <ScreenFrame television={television} tab="today">
      <TitleWriteups
        read={read}
        reader={reader}
        television={television}
        unfolded={unfolded}
      />
    </ScreenFrame>
  )
}

const [IARA, CAIO, DORA] = WRITTEN
const first = WRITTEN.slice(0, 3)

const has = (words: string) => document.body.textContent.includes(words)
const buttons = () =>
  [...document.querySelectorAll('[role="button"]')].map(
    (node) => node.getAttribute('aria-label') ?? node.textContent,
  )
const press = async ({ userEvent }: Play, words: string) =>
  userEvent.click(await find('[role="button"]', words))

/** The first three, then all of them. */
const onDemand = async (play: Play) => {
  if (has('Elis')) throw new Error('More than the first few')
  await press(play, 'Ver todas as 6')
  for (let i = 0; i < 60 && !has('Lia'); i++)
    await new Promise(requestAnimationFrame)
  if (!has('Lia') || buttons().includes('Ver todas as 6'))
    throw new Error('Not all of them')
}

/** Her name goes to her Perfil, the balloon to the comments. */
export const PhoneSeveral = {
  ...phone,
  render: () => <Resenhas items={first} total={6} />,
  play: async (play: Play) => {
    gone.length = 0
    await press(play, 'Ver o Perfil de Iara')
    await press(play, 'Comentar, 1 comentário')
    const [profile, comments] = gone
    if (profile?.kind !== 'profile' || profile.handle !== 'iara')
      throw new Error('Not her Perfil')
    if (comments?.kind !== 'reactions' || comments.target !== IARA.target)
      throw new Error('Not her comments')
  },
}
export const PhoneOnDemand = { ...PhoneSeveral, play: onDemand }

export const PhoneOne = {
  ...phone,
  render: () => <Resenhas items={[IARA]} />,
}

const spoiler = async (play: Play) => {
  if (has(CAIO.text)) throw new Error('The Spoiler shows')
  await press(play, 'Mostrar spoiler')
  if (!has(CAIO.text)) throw new Error('The Spoiler did not open')
}
export const PhoneSpoiler = {
  ...phone,
  render: () => <Resenhas items={[CAIO]} />,
  play: spoiler,
}

const long = async (play: Play) => {
  if (has(DORA.text.slice(-20))) throw new Error('All of it at once')
  await press(play, 'Ler a Resenha inteira de Dora')
  if (!has(DORA.text.slice(-20))) throw new Error('Still cut')
}
export const PhoneLong = {
  ...phone,
  render: () => <Resenhas items={[DORA]} />,
  play: long,
}

/** Nothing to press but what opens the text. */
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
  play: async () => {
    const extra = buttons().filter((name) =>
      /Perfil|Curtir|Comentar/.test(name),
    )
    if (extra.length) throw new Error('She may press ' + extra.join())
  },
}

/** The phone has no connection for the rest. */
export const PhoneOnDemandFailed = {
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
    await press(play, 'Ver todas as 6')
    await find('[role="alert"]', 'Não deu para trazer mais.')
    await find('[role="button"]', 'Ver todas as 6')
  },
}

/** The TV reads them: the counts are words, and no Perfil opens. */
export const TVSeveral = {
  ...tv,
  render: () => <Resenhas television items={first} total={6} />,
  play: (play: Play) => onTv(() => onDemand(play)),
}
export const TVOne = {
  ...tv,
  render: () => <Resenhas television items={[IARA]} />,
}
export const TVSpoiler = {
  ...tv,
  render: () => <Resenhas television items={[CAIO]} />,
  play: spoiler,
}
export const TVLong = {
  ...tv,
  render: () => <Resenhas television items={[DORA]} />,
  play: long,
}
