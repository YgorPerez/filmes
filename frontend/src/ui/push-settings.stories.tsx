// Meu gosto's "Avisos neste aparelho" (#582): each state of this browser
// (looking, an iPhone outside the app, no push, blocked, off, on) and her
// list of devices.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { PushSettings, PushSettingsPanel } from './push-settings'
import { PUSH_SETTINGS as COPY } from './push-settings.copy'

const PHONE = 'https://push.example/phone'

const DEVICES = [
  {
    endpoint: PHONE,
    device: 'Chrome no Android',
    createdOn: '2026-11-20',
    kinds: null,
  },
  {
    endpoint: 'https://push.example/laptop',
    device: 'Firefox no Windows',
    createdOn: '2026-10-02',
    kinds: ['reminder'],
  },
]

const meta = {
  component: PushSettingsPanel,
  args: {
    view: { ready: true, kinds: ['reminder'], devices: [] },
    here: 'off',
    endpoint: null,
    busy: false,
    failure: null,
    onSwitch: fn(),
    onRemove: fn(),
    onKinds: fn(),
  },
} satisfies Meta<typeof PushSettingsPanel>

export default meta

type Story = StoryObj<typeof meta>

const switchOf = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('switch', { name: COPY.switch })

export const Checking: Story = {
  args: { here: 'checking' },
  play: async ({ canvasElement }) => {
    await expect(switchOf(canvasElement)).toBeDisabled()
  },
}

export const Off: Story = {
  play: async ({ canvasElement }) => {
    await expect(switchOf(canvasElement)).toHaveAttribute(
      'aria-checked',
      'false',
    )
    // A 44px tap target around the drawn track (#922).
    const { height, width } = switchOf(canvasElement).getBoundingClientRect()
    await expect(Math.min(height, width)).toBeGreaterThanOrEqual(44)
    await expect(within(canvasElement).getByText(COPY.none)).toBeVisible()
  },
}

export const On: Story = {
  args: {
    here: 'on',
    endpoint: PHONE,
    view: {
      ready: true,
      kinds: ['reminder', 'invite', 'arrival'],
      devices: DEVICES,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(switchOf(canvasElement)).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(
      within(canvasElement).getByText(`Chrome no Android (${COPY.here})`),
    ).toBeVisible()
    await expect(
      within(canvasElement).getAllByRole('checkbox', {
        name: COPY.kinds.invite,
      }),
    ).toHaveLength(2)
  },
}

export const Busy: Story = {
  args: {
    here: 'on',
    endpoint: PHONE,
    busy: true,
    view: { ready: true, kinds: ['reminder'], devices: DEVICES },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(COPY.state.busy)).toBeVisible()
  },
}

export const IPhoneOutsideTheApp: Story = {
  args: { here: 'install' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      COPY.install,
    )
  },
}

export const Unsupported: Story = {
  args: { here: 'unsupported' },
}

export const Denied: Story = {
  args: {
    here: 'denied',
    view: { ready: true, kinds: ['reminder'], devices: DEVICES },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      COPY.denied,
    )
  },
}

/** No VAPID key on the server: off and disabled, said before any tap
 * (#922). */
export const ServerWithoutKey: Story = {
  args: { view: { ready: false, kinds: ['reminder'], devices: [] } },
  play: async ({ canvasElement }) => {
    await expect(switchOf(canvasElement)).toBeDisabled()
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      COPY.state.unready,
    )
  },
}

/** The engine could not read her devices. */
export const Unavailable: StoryObj<typeof PushSettings> = {
  render: () => <PushSettings initial={null} />,
}
