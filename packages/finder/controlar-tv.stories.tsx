import { framed, phone } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { TvPicker } from './tv-picker'

// Controlar TV on the phone (#3035): the open TVs that remember it, and the
// code of a TV whose QR it could not read.

export default {
  title: 'Screens/Controlar TV',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Page(props: Partial<Parameters<typeof TvPicker>[0]>) {
  return (
    <ScreenFrame television={false} tab="today">
      <TvPicker control={press} claim={press} {...props} />
    </ScreenFrame>
  )
}

export const None = { ...phone, render: () => <Page tvs={[]} /> }

export const Remembered = {
  ...phone,
  render: () => <Page tvs={[{ id: 'a1', name: 'TV da sala' }]} />,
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
