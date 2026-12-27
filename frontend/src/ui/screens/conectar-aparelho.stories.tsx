import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  ConnectPhone,
  DeviceAnswer,
  DeviceSignIn,
  TypeCode,
} from '../device-login'
import { onScreen } from './screen.fixture'

// The pages a phone sees outside the app: the device login (#3373), and the QR of Conectar celular (#3035).

export default {
  title: 'Screens/Conectar um aparelho',
  component: TypeCode,
  ...onScreen('/oauth/device', 'none'),
  args: { refused: false },
} satisfies Meta<typeof TypeCode>

type Story = StoryObj<typeof TypeCode>

export const TypesTheCode: Story = {}

export const CodeRefused: Story = { args: { refused: true } }

const PHONE = {
  client: 'Finder no celular',
  personal: true,
  shown: 'ABCD-EFGH',
}

const confirms = (
  device: typeof PHONE,
  households: { household: string; name: string }[] = [],
): Story => ({
  render: () => (
    <DeviceSignIn
      device={device}
      name="Bruno"
      person="bruno"
      address="/oauth/device?user_code=ABCD-EFGH"
      households={households}
    />
  ),
})
const HOME = { household: 'casa-do-bruno', name: 'Casa do Bruno' }

export const Confirms = confirms(PHONE)

export const ConfirmsTheConnector = confirms({
  ...PHONE,
  client: 'Claude Code',
  personal: false,
})

export const ConnectsHerCasa = confirms(PHONE, [HOME])

export const PicksTheCasa = confirms(PHONE, [
  HOME,
  { household: 'casa-da-praia', name: 'Casa da Praia' },
])

export const Connected: Story = {
  render: () => (
    <DeviceAnswer
      title="Pronto, conectado"
      words="O aplicativo agora usa o Finder como bruno. Feche esta página e volte a ele."
    />
  ),
}

export const ConnectsThePhone: Story = {
  render: () => <ConnectPhone code="ABCDEFGH" />,
}

export const PhoneCodeRefused: Story = {
  render: () => <ConnectPhone code={null} />,
}
