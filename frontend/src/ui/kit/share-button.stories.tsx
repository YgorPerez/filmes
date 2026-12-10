// Compartilhar (#655): with a share sheet, the sheet gets the link; without
// one, the clipboard does, and the button says "Copiado".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { buttonVariants } from './button-variants'
import { ShareButton } from './share-button'

const URL_ = 'https://cinema.example/participar?sessao=x&chave=y'
const sheet = fn<(data: ShareData) => Promise<void>>(async () => {})
const writeText = fn<(text: string) => Promise<void>>(async () => {})

/** The browser as the story wants it: own properties over the
 * prototype's, deleted after, so the real ones come back. */
function browser(share: typeof sheet | undefined) {
  const define = (name: 'share' | 'clipboard', value: unknown) =>
    Object.defineProperty(navigator, name, { value, configurable: true })
  define('share', share)
  define('clipboard', { writeText })
  return () => {
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'clipboard')
  }
}

const meta = {
  component: ShareButton,
  args: {
    url: URL_,
    title: 'Filme de hoje',
    text: 'Vem escolher o filme de hoje:',
    className: buttonVariants({ variant: 'option' }),
  },
} satisfies Meta<typeof ShareButton>

export default meta

type Story = StoryObj<typeof meta>

const press = (canvasElement: HTMLElement) =>
  userEvent.click(
    within(canvasElement).getByRole('button', { name: 'Compartilhar' }),
  )

export const WithShareSheet: Story = {
  beforeEach: () => {
    writeText.mockClear()
    return browser(sheet)
  },
  play: async ({ canvasElement }) => {
    await press(canvasElement)
    await expect(sheet).toHaveBeenCalledWith({
      title: 'Filme de hoje',
      text: 'Vem escolher o filme de hoje:',
      url: URL_,
    })
    // The sheet took it: nothing on the clipboard, nothing said.
    await expect(writeText).not.toHaveBeenCalled()
    await expect(
      canvasElement.querySelector('[role="status"]')?.textContent,
    ).toBe('')
  },
}

export const WithoutShareSheet: Story = {
  beforeEach: () => browser(undefined),
  play: async ({ canvasElement }) => {
    await press(canvasElement)
    await expect(writeText).toHaveBeenCalledWith(
      `Vem escolher o filme de hoje: ${URL_}`,
    )
    await expect(
      await within(canvasElement).findByText('Copiado', {
        selector: 'button span',
      }),
    ).toBeVisible()
  },
}
