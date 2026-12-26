import { AskScreen } from './ask-screen'
import { ASK_FILM } from './ask-words'
import { find, press, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { similarDraft, type AskDraft } from './request-guide'
import milagresPoster from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import { storySessions } from './story-sessions'

// O que assistir? on the phone and the TV (#2956, path `/sessoes/nova`): Ana and
// Iara in the room, then a line for each question, the rows of Mais ajustes,
// each with its page, and Recomendar always there (#3192).

export default {
  title: 'Screens/Pedir',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const nothing = () => undefined

const PROFILES = [
  { person: 'ana', name: 'Ana' },
  { person: 'iara', name: 'Iara' },
  { person: 'teo', name: 'Teo' },
]

function Pedir({
  television,
  viewers = ['ana', 'iara'],
  refused,
  start,
}: {
  television: boolean
  viewers?: string[]
  start?: AskDraft
  refused?: string
}) {
  return (
    <ScreenFrame
      television={television}
      tab={television ? undefined : 'sessions'}
      scrolls={false}
    >
      <AskScreen
        tv={television}
        access={storySessions({ refused })}
        profiles={PROFILES}
        viewers={viewers}
        chosen="ana"
        start={start}
        back={nothing}
        backLabel="Início"
        open={nothing}
      />
    </ScreenFrame>
  )
}

/** Someone else, a Clima and a time, with no page before Recomendar
 * (#2956). */
async function choose({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Teo')
  await click('leve')
  await click('tenso')
  await click('tenso, incluído')
  await click('2h')
  await find('[role=button]', 'tenso, excluído')
  const submit = await find('[role=button]', 'Recomendar')
  if (submit.getAttribute('aria-disabled') === 'true')
    throw new Error('Recomendar waits')
  says('Para vocês três · leve · até 2h · nada tenso')
}

/** What the foot, or the TV's pane, says of the request. */
function says(words: string) {
  if (!document.body.textContent?.includes(words))
    throw new Error('It does not say ' + words)
}

/** Anime asks once more, and starts at Série (#3190). */
async function chooseAnime({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Anime')
  await find('[role=heading]', 'Anime em série ou em filme?')
  await find('[role=button]', 'Série, incluído')
}

/** On the TV, Limpar comes over Recomendar, in line with it, and Recomendar
 * stays in its place. */
async function chooseOnTV(context: Play) {
  const at = async (name: string) =>
    (await find('[role=button]', name)).getBoundingClientRect()
  const before = await at('Recomendar')
  await choose(context)
  const [after, undo] = [await at('Recomendar'), await at('Limpar')]
  if (after.top !== before.top || after.left !== before.left)
    throw new Error(`Recomendar moved from ${before.top} to ${after.top}`)
  if (undo.left !== after.left || undo.width !== after.width)
    throw new Error('Limpar is not in line with Recomendar')
}

/** The remote has no touch: the TV's pages say OK. */
async function similarOnTV(context: Play) {
  await similar(context)
  says('Aperte OK nos que têm a cara da noite')
}

/** Refused for the years: their page opens, saying why, with Recomendar
 * still there. */
async function refuse({ userEvent }: Play) {
  await press(userEvent)('leve')
  await press(userEvent)('Recomendar')
  await find('[role=heading]', 'Ano exato')
  says('Use anos de quatro dígitos')
  await find('[role=button]', 'Recomendar')
}

const openPage =
  (button: string, heading: string) =>
  async ({ userEvent }: Play) => {
    await press(userEvent)(button)
    await find('[role=heading]', heading)
    await find('[role=button]', 'Recomendar')
  }

/** A limit set on its page is said on its row. */
async function limits({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Limites, ninguém viu')
  await click('Nada lento')
  await click('8+')
  await click('Voltar')
  await find('[role=button]', 'Limites, ninguém viu · nada lento · nota 8+')
}

/** A cover taken brings one like it, and the page says how many. */
async function similar(context: Play) {
  await openPage('Buscar, Parecido com', 'Buscar um título')(context)
  await press(context.userEvent)('Fronteira (2008)')
  await find('[role=button]', 'Fronteira (2008), escolhido')
  await find('[role=heading]', 'Sua escolha · 1')
  await find('[role=button]', 'Estrada de Terra (2005)')
}

/** With no service marked, Só o que temos opens the page that has them. */
async function ours({ userEvent }: Play) {
  await press(userEvent)('Só o que temos')
  await find('[role=heading]', 'Serviços desta Sessão')
}

const page = (
  room: typeof phone | typeof tv,
  play: (context: Play) => Promise<void>,
) => ({
  ...room,
  render: () => <Pedir television={room === tv} />,
  play,
})

export const Phone = { ...phone, render: () => <Pedir television={false} /> }

export const PhoneChosen = { ...Phone, play: choose }

/** Ana alone on the Casa: the hint says why Recomendar waits (#2885). */
export const PhoneAlone = {
  ...phone,
  render: () => <Pedir television={false} viewers={['ana']} />,
}

export const PhoneAnime = page(phone, chooseAnime)
/** "Só esses climas" shows once one pulls. */
export const PhoneMood = page(phone, async (context) => {
  await press(context.userEvent)('leve')
  const { clima } = ASK_FILM.lines
  await openPage(`Ver todos, ${clima}`, clima)(context)
  await find('[role=switch]', 'Só esses climas')
})
export const PhoneSimilar = page(phone, similar)

/** From a title's page: the suggestions do not have it, and it comes first
 * with its cover, named on the foot (#3759). */
async function fromTitle() {
  const pick = await find('[role=button]', 'Pequenos Milagres, escolhido')
  if (!pick.querySelector('img')) throw new Error('The pick has no cover')
  says('parecidos com Pequenos Milagres')
}
const MILAGRES = similarDraft({
  id: 'tt9000601',
  title: 'Pequenos Milagres',
  poster: milagresPoster,
})
export const PhoneFromTitle = {
  ...phone,
  render: () => <Pedir television={false} start={MILAGRES} />,
  play: fromTitle,
}
export const TVFromTitle = {
  ...tv,
  render: () => <Pedir television start={MILAGRES} />,
  play: fromTitle,
}
export const PhoneGenre = page(phone, openPage('Ver todos, Gênero', 'Gênero'))
export const PhoneWhere = page(phone, ours)
export const PhoneLimits = page(phone, limits)
export const PhoneOrigin = page(
  phone,
  openPage('Época, origem e prêmios', 'Década'),
)
export const PhoneTags = page(phone, openPage('Tags', 'Subgênero ou tag'))
export const PhoneTuning = page(
  phone,
  openPage('Ajuste fino da lista', 'Como o grupo escolhe'),
)
export const PhoneWords = page(
  phone,
  openPage('Frase ou Programa', 'Em uma frase'),
)

export const PhoneRefused = {
  ...phone,
  render: () => <Pedir television={false} refused="anos" />,
  play: refuse,
}

/** Its one way back is to the request, as she left it (#2982, #3192). */
export const PhoneRefusedBack = {
  ...PhoneRefused,
  play: async (context: Play) => {
    await refuse(context)
    await press(context.userEvent)('Voltar')
    await find('[role=button]', 'leve, incluído')
    await find('[role=button]', 'Recomendar')
  },
}

export const TV = { ...tv, render: () => <Pedir television /> }

export const TVChosen = page(tv, chooseOnTV)
export const TVAnime = page(tv, chooseAnime)
export const TVSimilar = page(tv, similarOnTV)
export const TVWhere = page(tv, ours)
export const TVLimits = page(tv, openPage('Limites, ninguém viu', 'Criança'))
export const TVOrigin = page(tv, openPage('Época, origem e prêmios', 'Década'))
/** The hint over the tags says OK too. */
export const TVTags = page(tv, async (context) => {
  await openPage('Tags', 'Subgênero ou tag')(context)
  says('aperte OK nela em Tag')
})
export const TVTuning = page(
  tv,
  openPage('Ajuste fino da lista', 'Como o grupo escolhe'),
)

export const TVRefused = {
  ...tv,
  render: () => <Pedir television refused="anos" />,
  play: refuse,
}
