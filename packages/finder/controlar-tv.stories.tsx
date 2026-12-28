import { framed, framedLight, phone } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { TvBar } from './tv-bar'
import { TvPicker } from './tv-picker'
import { tvBar } from './watch-on-tv'

// Controlar TV on the phone (#3035): the open TVs that remember it, and the
// code of a TV whose QR it could not read. The bar above the tabs (#3037)
// leads there from any page.

export default {
  title: 'Screens/Controlar TV',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const SALA = { id: 'a1', name: 'TV da sala' }

function Page(props: Partial<Parameters<typeof TvPicker>[0]>) {
  return (
    <ScreenFrame television={false} tab="today">
      <TvPicker control={press} claim={press} guide={press} {...props} />
    </ScreenFrame>
  )
}

export const None = { ...phone, render: () => <Page tvs={[]} /> }

export const Reconnecting = {
  ...phone,
  render: () => <Page lost={{ id: 'a1', name: 'TV da sala' }} />,
}

export const Remembered = {
  ...phone,
  render: () => <Page tvs={[{ id: 'a1', name: 'TV da sala' }]} />,
}

/** One of them is set up for the whole TV, with Finder closed (#3145). */
export const FinderClosed = {
  ...phone,
  render: () => (
    <Page tvs={[SALA]} outside={[{ id: 'b2', name: 'TV do quarto' }]} />
  ),
}

export const Refused = {
  ...phone,
  render: () => (
    <Page
      tvs={[]}
      notice="Este código já foi usado. Na TV, abra Conectar celular de novo."
    />
  ),
}

/** The one velvet choice, with the words that go on it in both themes. */
export const TypedCode = {
  ...phone,
  decorators: [framedLight],
  render: () => <Page tvs={[]} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.type(canvas.getByLabelText('Código da TV'), 'KTMZQPWX')
    const words = await canvas.findByText('Conectar')
    const button = words.closest('[role=button]')
    if (!button) throw new Error('No button')
    const { color } = getComputedStyle(words)
    if (color !== 'rgb(255, 255, 255)') throw new Error(color)
  },
}

type Play = {
  canvas: {
    getByLabelText: (label: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { type: (field: HTMLElement, text: string) => Promise<void> }
}

const QUARTO = { id: 'b2', name: 'TV do quarto da frente, Android TV 14' }

function Bar({ link }: { link: Parameters<typeof tvBar>[0] }) {
  const bar = tvBar(link)
  if (!bar) return null
  return (
    <ScreenFrame
      television={false}
      tab="today"
      bar={<TvBar title={bar.title} detail={bar.detail} open={press} />}
    >
      {null}
    </ScreenFrame>
  )
}

export const BarOneOpen = {
  ...phone,
  render: () => <Bar link={{ tvs: [SALA] }} />,
}

export const BarControlling = {
  ...phone,
  render: () => <Bar link={{ tvs: [SALA, QUARTO], tv: SALA }} />,
}

export const BarSeveral = {
  ...phone,
  render: () => <Bar link={{ tvs: [SALA, QUARTO] }} />,
}

/** A name longer than the bar is cut. */
export const BarLongName = {
  ...phone,
  decorators: [framedLight],
  render: () => <Bar link={{ tvs: [QUARTO], tv: QUARTO }} />,
}
