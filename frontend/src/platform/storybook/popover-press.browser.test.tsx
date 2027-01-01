import { fireEvent, screen } from 'storybook/test'
import { expect, it } from 'vite-plus/test'
import { composeStory } from '@storybook/react-vite'
import { Popover } from '../../ui/ds/popover'

const mouse = { pointerType: 'mouse', button: 0, bubbles: true }
const trigger = () => screen.getByRole('button', { name: 'Ajuda' })
const expanded = () => trigger().getAttribute('aria-expanded')

const goDown = async (press: typeof mouse) => {
  await fireEvent.pointerDown(trigger(), press)
  await fireEvent.mouseDown(trigger(), press)
}

/** The mouse comes up where it went down; its click counts one press. */
const letGo = async () => {
  await fireEvent.pointerUp(trigger(), mouse)
  await fireEvent.click(trigger(), { detail: 1 })
}

const draw = (instead?: () => boolean) =>
  composeStory(
    {
      render: () => (
        <Popover
          label="Ajuda"
          trigger="?"
          triggerClassName=""
          instead={instead}
        >
          the panel
        </Popover>
      ),
    },
    { title: 'Popover press' },
  ).run()

it('a mouse opens and closes a panel as it goes down, and letting go does nothing more', async () => {
  await draw()
  // The loaded trigger takes the first one's place, and the browser gives no click to a button that is gone.
  await goDown(mouse)
  await screen.findByRole('dialog')

  await goDown(mouse)
  await expect.poll(expanded).toBe('false')
  await letGo()
  expect(expanded()).toBe('false')

  await goDown(mouse)
  await expect.poll(expanded).toBe('true')
  await letGo()
  expect(expanded()).toBe('true')

  // A key's click counts no press, even after a mouse that let go elsewhere.
  await goDown(mouse)
  await expect.poll(expanded).toBe('false')
  await fireEvent.click(trigger(), { detail: 0 })
  await expect.poll(expanded).toBe('true')
})

it('a panel that may open a sheet in its place waits for the click', async () => {
  let asked = 0
  await draw(() => {
    asked++
    return true
  })
  await goDown(mouse)
  expect(asked).toBe(0)
  await letGo()
  expect(asked).toBe(1)
})

it('a finger waits for its tap, and the other buttons open nothing', async () => {
  await draw()
  for (const press of [
    { ...mouse, pointerType: 'touch' },
    { ...mouse, button: 2 },
  ]) {
    await goDown(press)
    expect(expanded()).toBe('false')
  }
  await fireEvent.click(trigger(), { detail: 1 })
  await screen.findByRole('dialog')
})
