import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import { cardLabel } from '@filmes/finder/title-card'
import { sameFacts, useCardMarks, type CardSends } from '../card-marks'
import { STORY_SENDS } from '../card-marks.fixture'
import { CARD_ACTION } from './button-class'
import { CardMenu } from './card-menu'
import { CardNewList } from './card-new-list'
import { CardOptions } from './card-options'
import { CARD_LINK, FinderCard } from './finder-card'
import type { HomeFilm } from './finder-home'
import { Menu, MenuLink } from './popover'
import { dark } from './theme-decorators'

const CAIS: HomeFilm = { id: '1', title: 'Cais', year: 2024 }

/** A card of a shelf, whose link says when it was followed. */
function Card({
  film = CAIS,
  sends,
  onFollow,
}: {
  film?: HomeFilm
  sends?: CardSends
  onFollow?: () => void
}) {
  const marks = useCardMarks(sends, sameFacts)
  const card = marks?.film(film) ?? film
  return (
    <CardMenu
      film={card}
      href="/filme/1"
      playHref={sends ? '/filme/1#continuar' : undefined}
      row="para-voce"
      marks={marks?.menu(film)}
      actions={(close) => (
        <button type="button" className={CARD_ACTION} onClick={close}>
          Remover de Continuar assistindo
        </button>
      )}
    >
      <a
        href="/filme/1"
        aria-label={cardLabel(card)}
        className={CARD_LINK}
        onClick={(event) => {
          event.preventDefault()
          onFollow?.()
        }}
      >
        <FinderCard menu film={card} />
      </a>
    </CardMenu>
  )
}

export default {
  title: 'Design system/Card menu',
  component: Card,
  args: { sends: STORY_SENDS, onFollow: fn() },
  // Half a star is 28px wide, as in the star scale's own stories.
  parameters: { axe: true },
  decorators: [
    (Story) => (
      <div className="m-4 w-36">
        <Story />
      </div>
    ),
    dark,
  ],
} satisfies Meta<typeof Card>

type Story = StoryObj<typeof Card>

/** A new Lista with the film, from the sheet (#2986): the form of Listas,
 * then the options again with what was done. */
export const NewList: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = within(await sheet(canvasElement))
    await userEvent.click(
      dialog.getByRole('button', { name: 'Pôr numa nova Lista' }),
    )
    const title = await dialog.findByRole('textbox', { name: 'Título' })
    await expect(title).toHaveFocus()
    await userEvent.type(title, 'Portos{Enter}')
    await expect(
      await dialog.findByText('Está na sua nova Lista “Portos”.'),
    ).toBeVisible()
    await expect(dialog.queryByRole('textbox')).toBeNull()
  },
}

/** The form of a new Lista that was not saved: it says so, and keeps what she wrote. */
export const NewListFailed: StoryObj = {
  render: () => (
    <CardNewList
      film={CAIS}
      create={async () => 'failed'}
      back={() => undefined}
      close={() => undefined}
    />
  ),
  play: async ({ canvasElement }) => {
    const form = within(canvasElement)
    const title = form.getByRole('textbox', { name: 'Título' })
    await expect(title).toHaveFocus()
    await userEvent.type(title, 'Portos{Enter}')
    await expect(await form.findByRole('alert')).toBeVisible()
    await expect(title).toHaveValue('Portos')
  },
}

const options = (canvas: HTMLElement) =>
  within(canvas).getByRole('button', { name: 'Opções: Cais' })

/** The open sheet, once what it holds has loaded. */
const sheet = async (canvas: HTMLElement) => {
  const dialog = await within(canvas.ownerDocument.body).findByRole('dialog', {
    name: 'Cais',
  })
  await within(dialog).findByRole('link', { name: 'Ver detalhes' })
  return dialog
}

const names = (elements: HTMLElement[]) =>
  elements.map((element) => element.textContent)

/** What plays, her marks, then the row's own (#2968). */
export const Options: Story = {
  play: async ({ canvasElement }) => {
    const trigger = options(canvasElement)
    const touch = { pointerType: 'touch', isPrimary: true, button: 0 }
    await fireEvent.pointerDown(trigger, touch)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await fireEvent.pointerCancel(trigger, touch)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    // A closed sheet is in the page but hidden: none is mounted, even once the
    // press has brought its module.
    await import('./card-options')
    await expect(
      within(canvasElement.ownerDocument.body).queryByRole('dialog', {
        hidden: true,
      }),
    ).toBeNull()
    await userEvent.click(trigger)
    const dialog = within(await sheet(canvasElement))
    await expect(names(dialog.getAllByRole('link'))).toEqual([
      'Assistir',
      'Ver detalhes',
    ])
    await expect(
      dialog.getAllByRole('button', { pressed: false }),
    ).toHaveLength(12)
    await userEvent.click(dialog.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(options(canvasElement)).toHaveFocus())
  },
}

/** Já vi, the stars and Minha lista answer in the sheet and on the card,
 * and Desfazer takes the first two back. */
export const Marks: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = within(await sheet(canvasElement))
    const pressed = (name: string, on: boolean) =>
      waitFor(() =>
        expect(dialog.getByRole('button', { name })).toHaveAttribute(
          'aria-pressed',
          String(on),
        ),
      )
    await userEvent.click(dialog.getByRole('button', { name: 'Já vi' }))
    await pressed('Já vi', true)
    await userEvent.click(
      dialog.getByRole('button', { name: '4,5 de 5 estrelas' }),
    )
    await pressed('4,5 de 5 estrelas', true)
    await userEvent.click(dialog.getByRole('button', { name: 'Minha lista' }))
    await pressed('Minha lista', true)
    await expect(
      canvasElement.querySelector('a[href="/filme/1"]'),
    ).toHaveTextContent('4,5')
    await userEvent.click(dialog.getByRole('button', { name: 'Desfazer' }))
    await pressed('Já vi', false)
    await pressed('Minha lista', true)
  },
}

/** A press on a Já vi from before is Não vi, which Desfazer brings back. */
export const Unmarks: Story = {
  args: { film: { ...CAIS, seen: 8 } },
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = within(await sheet(canvasElement))
    const seen = dialog.getByRole('button', { name: 'Já vi' })
    await expect(seen).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(seen)
    await waitFor(() => expect(seen).toHaveAttribute('aria-pressed', 'false'))
    await userEvent.click(dialog.getByRole('button', { name: 'Desfazer' }))
    await waitFor(() =>
      expect(
        dialog.getByRole('button', { name: '4 de 5 estrelas' }),
      ).toHaveAttribute('aria-pressed', 'true'),
    )
  },
}

/** A finger held on the card opens the sheet: not the browser's menu of
 * the link, nor the title once it lifts. A tap still opens the title. */
export const LongPress: Story = {
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement).getByRole('link')
    const touch = { pointerType: 'touch', isPrimary: true, button: 0 }
    await fireEvent.pointerDown(card, touch)
    await expect(fireEvent.contextMenu(card)).toBe(false)
    const dialog = within(await sheet(canvasElement))
    await fireEvent.pointerUp(card, touch)
    await expect(fireEvent.touchEnd(card)).toBe(false)
    await expect(args.onFollow).not.toHaveBeenCalled()
    await userEvent.click(dialog.getByRole('button', { name: 'Fechar' }))
    await fireEvent.pointerDown(card, touch)
    await fireEvent.pointerUp(card, touch)
    await expect(fireEvent.touchEnd(card)).toBe(true)
    await fireEvent.click(card)
    await expect(args.onFollow).toHaveBeenCalledOnce()
  },
}

/** An import's list is changed at its service. */
export const Imported: Story = {
  args: { film: { ...CAIS, watchlist: 'Letterboxd' } },
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = within(await sheet(canvasElement))
    await expect(
      dialog.getByText('Para tirar, tire no Letterboxd.'),
    ).toBeVisible()
    await expect(
      dialog.queryByRole('button', { name: 'Minha lista' }),
    ).toBeNull()
  },
}

/** Nothing to mark without an account. */
export const Visitor: Story = {
  parameters: { tapTargets: true },
  args: { sends: undefined },
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = within(await sheet(canvasElement))
    await expect(dialog.queryByRole('button', { name: 'Já vi' })).toBeNull()
  },
}

/** What the sheet holds, on its own. */
export const Content: Story = {
  render: () => (
    <CardOptions film={CAIS} href="/filme/1" row="para-voce" close={fn()} />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Ver detalhes' }),
    ).toHaveAttribute('href', '/filme/1')
  },
}

/** A click replayed after hydration has no pointer entry or new focus.
 * The first open dialog must already offer its actions. */
export const ReplayedClick: Story = {
  play: async ({ canvasElement }) => {
    const trigger = options(canvasElement)
    const first = new Promise<boolean>((resolve) => {
      const observer = new MutationObserver(() => {
        const dialog = canvasElement.querySelector('dialog[open]')
        if (!dialog) return
        observer.disconnect()
        resolve(dialog.querySelector('a[href="/filme/1"]') !== null)
      })
      observer.observe(canvasElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open'],
      })
    })
    trigger.click()
    await expect(first).resolves.toBe(true)
    const dialog = await sheet(canvasElement)
    await expect(dialog.contains(document.activeElement)).toBe(true)
    await expect(getComputedStyle(document.documentElement).overflow).toBe(
      'hidden',
    )
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(trigger).toHaveFocus())
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  },
}

export const NestedMenu: Story = {
  render: () => (
    <CardMenu
      film={CAIS}
      href="/filme/1"
      row="para-voce"
      actions={() => (
        <Menu title="Listas" trigger="Listas" triggerClassName={CARD_ACTION}>
          <MenuLink href="/listas">Ver listas</MenuLink>
        </Menu>
      )}
    >
      <a href="/filme/1" aria-label={cardLabel(CAIS)} className={CARD_LINK}>
        <FinderCard menu film={CAIS} />
      </a>
    </CardMenu>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(options(canvasElement))
    const dialog = await sheet(canvasElement)
    // Let the trigger reach its place before opening the menu anchored to it.
    await Promise.all(
      dialog.getAnimations().map((animation) => animation.finished),
    )
    const inside = within(dialog)
    await userEvent.click(inside.getByRole('button', { name: 'Listas' }))
    await expect(
      await inside.findByRole('menuitem', { name: 'Ver listas' }),
    ).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(inside.queryByRole('menu')).toBeNull())
    await expect(dialog).toHaveAttribute('open')
    await userEvent.click(inside.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(options(canvasElement)).toHaveFocus())
  },
}
