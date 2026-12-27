import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  ConnectPhone,
  DeviceAnswer,
  DeviceLogin,
  DeviceSignIn,
} from '../device-login'
import { onScreen } from './screen.fixture'

// The pages a phone sees outside the app: the device login (#3373), and the QR of Conectar celular (#3035).

export default {
  title: 'Screens/Conectar um aparelho',
  component: DeviceLogin,
  ...onScreen('/oauth/device', 'none'),
  args: { device: null, refused: false },
} satisfies Meta<typeof DeviceLogin>

type Story = StoryObj<typeof DeviceLogin>

export const TypesTheCode: Story = {}

export const CodeRefused: Story = { args: { refused: true } }

export const Confirms: Story = {
  args: {
    device: { client: 'Finder no celular', personal: true, shown: 'ABCD-EFGH' },
  },
}

const signsIn = (households: { household: string; name: string }[]): Story => ({
  render: () => (
    <DeviceSignIn
      name="Bruno"
      person="bruno"
      shown="ABCD-EFGH"
      address="/oauth/device?user_code=ABCD-EFGH"
      households={households}
    />
  ),
})
const HOME = { household: 'casa-do-bruno', name: 'Casa do Bruno' }

export const ConnectsHerCasa = signsIn([HOME])

export const PicksTheCasa = signsIn([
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

export const NeedsConsent: Story = {
  render: () => (
    <DeviceAnswer
      title="Falta um passo no site"
      words="Antes de conectar, entre no site, declare que tem 18 anos ou mais e aceite os Termos. Depois peça um novo código ao aplicativo."
      next={{ href: '/aceite', label: 'Abrir o site' }}
    />
  ),
}

export const ConnectsThePhone: Story = {
  render: () => <ConnectPhone code="ABCDEFGH" />,
}

export const PhoneCodeRefused: Story = {
  render: () => <ConnectPhone code={null} />,
}
