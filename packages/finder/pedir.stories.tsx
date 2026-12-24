import { AskScreen } from './ask-screen'
import { find, press, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { storySessions } from './story-sessions'

// O que assistir? on the phone and the TV (#2956, path `/sessoes/nova`): Ana and
// Iara in the room, then who, Filme or Série, the Clima, the time, Mais
// ajustes and Recomendar on one screen.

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
}: {
  television: boolean
  viewers?: string[]
  refused?: string
}) {
  return (
    <ScreenFrame television={television} tab="sessions">
      <AskScreen
        tv={television}
        access={storySessions({ refused })}
        profiles={PROFILES}
        viewers={viewers}
        chosen="ana"
        back={nothing}
        backLabel="Início"
        open={nothing}
      />
    </ScreenFrame>
  )
}

/** Someone else, a Clima and a time, with no page change before Recomendar
 * (#2956). */
async function choose({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Teo')
  await click('leve')
  await click('tenso')
  await click('tenso, puxando')
  await click('2h')
  await find('[role=button]', 'tenso, nada de')
  const submit = await find('[role=button]', 'Recomendar')
  if (submit.getAttribute('aria-disabled') === 'true')
    throw new Error('Recomendar waits')
}

/** Anime asks once more, and starts at Série (#3190). */
async function chooseAnime({ userEvent }: Play) {
  await userEvent.click(await find('[role=radio]', 'Anime'))
  await find('[aria-label]', 'Anime em série ou em filme?')
}

/** Refused for the years: Mais ajustes opens on them, saying why. */
async function refuse({ userEvent }: Play) {
  await find('[role=button]', 'leve')
  await press(userEvent)('Recomendar')
  await find('[role=heading]', 'Desde o ano')
  if (!document.body.textContent?.includes('Use anos de quatro dígitos'))
    throw new Error('The refusal is not said on its field')
}

/** A limit set in Mais ajustes is counted on the screen's row. */
async function openMore({ userEvent }: Play) {
  const click = press(userEvent)
  await find('[role=button]', 'leve')
  await click('Mais ajustes')
  await userEvent.click(await find('[role=checkbox]', 'Nada lento'))
  await click('Quantos títulos')
  await click('5')
  await click('Voltar para Mais ajustes')
  await find('[role=button]', 'Quantos títulos, 5')
  await click('Voltar ao pedido')
  await click('Mais ajustes, 2 ajustes')
}

export const Phone = { ...phone, render: () => <Pedir television={false} /> }

export const PhoneChosen = { ...Phone, play: choose }

/** Ana alone on the Casa: the hint says why Recomendar waits (#2885). */
export const PhoneAlone = {
  ...phone,
  render: () => <Pedir television={false} viewers={['ana']} />,
}

export const PhoneAnime = { ...Phone, play: chooseAnime }

export const PhoneMore = { ...Phone, play: openMore }

export const PhoneRefused = {
  ...phone,
  render: () => <Pedir television={false} refused="anos" />,
  play: refuse,
}

/** Its one way back is to the request, where Recomendar is (#2982). */
export const PhoneRefusedBack = {
  ...PhoneRefused,
  play: async (context: Play) => {
    await refuse(context)
    await press(context.userEvent)('Voltar ao pedido')
    await find('[role=button]', 'Recomendar')
    if (document.body.textContent?.includes('Desde o ano'))
      throw new Error('It went back to Mais ajustes')
  },
}

export const TV = { ...tv, render: () => <Pedir television /> }

export const TVAnime = { ...TV, play: chooseAnime }

export const TVMore = { ...TV, play: openMore }

export const TVRefused = {
  ...tv,
  render: () => <Pedir television refused="anos" />,
  play: refuse,
}
