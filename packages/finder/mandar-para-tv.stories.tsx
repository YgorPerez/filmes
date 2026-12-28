import { SendTitleView } from './send-title-view'
import type { SendTitleStep } from './send-title'
import { press as pressing, type Play } from './story-press'
import { framed, phone } from './story-rooms'

// Assistir na TV on the phone (#4937): the TVs of the Casa, open or not, and
// what a closed one asks once.

const nothing = () => undefined
let picked: { id?: string; service?: string } | undefined
const Sheet = ({ step }: { step: SendTitleStep }) => (
  <SendTitleView
    step={step}
    pick={(tv) => (picked = tv)}
    code={nothing}
    answer={nothing}
    guide={nothing}
    close={nothing}
  />
)

export default {
  title: 'Screens/Mandar para a TV',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

export const Lista = {
  ...phone,
  render: () => (
    <Sheet
      step={{
        step: 'list',
        choices: [
          { route: 'finder', id: 'aabbccdd', label: 'TV do quarto · Finder' },
          {
            route: 'closed',
            service: 'TV da sala',
            label: 'TV da sala · abrir o Finder',
          },
        ],
        note: 'Procurando outras TVs ligadas nesta rede…',
      }}
    />
  ),
  play: async ({ userEvent }: Play) => {
    await pressing(userEvent)('TV da sala · abrir o Finder')
    if (picked?.service !== 'TV da sala') throw new Error('Another TV went')
  },
}

export const Codigo = {
  ...phone,
  render: () => (
    <Sheet
      step={{
        step: 'code',
        title: 'Código de TV da sala',
        text: 'Digite o código de 6 letras e números que está na TV. É só desta vez neste celular. Para desfazer, abra Você › Controlar TV.',
        wrong: false,
      }}
    />
  ),
}

export const NaoAbriu = {
  ...phone,
  render: () => (
    <Sheet
      step={{
        step: 'refused',
        words:
          'O Finder não abriu em TV da sala. Veja se ele está instalado e conectado à sua Casa.',
      }}
    />
  ),
}
