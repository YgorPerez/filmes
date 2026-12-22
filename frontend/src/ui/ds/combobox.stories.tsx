import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { FIELD } from './button-class'
import { Combobox, type ComboboxProps } from './combobox'
import { LoadedCombobox } from './combobox-parts'

// A field that opens a list as she types (#2745): "Chamar mais alguém" and the catalog's search, on shadcn's
// Combobox.

const PEOPLE = ['Ana', 'Bruno', 'Caio', 'Iara'] as const

function People({ loaded = false }: { loaded?: boolean }) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(loaded)
  const [picked, setPicked] = useState<string | null>(null)
  const items = PEOPLE.filter((name) =>
    name.toLowerCase().includes(typed.toLowerCase()),
  )
  const props = {
    items,
    keyOf: (name: string) => name,
    textOf: (name: string) => name,
    renderItem: (name: string) => name,
    open,
    onOpenChange: setOpen,
    inputValue: typed,
    onInputValueChange: (text: string) => {
      setTyped(text)
      setOpen(true)
    },
    onPick: (name: string) => {
      setPicked(name)
      setTyped('')
      setOpen(false)
    },
    listLabel: 'Pessoas para chamar',
    autoHighlight: true,
    inputProps: {
      'aria-label': 'Chamar mais alguém',
      placeholder: 'Busque pelo nome',
      className: `${FIELD} w-full`,
    },
  }
  return (
    <div className="flex max-w-96 flex-col gap-2 font-ui text-fg">
      {loaded ? (
        <LoadedCombobox
          {...(props as unknown as ComboboxProps<unknown>)}
          focused={false}
        />
      ) : (
        <Combobox {...props} />
      )}
      <p className="text-caption text-fg-2">Chamado: {picked ?? 'ninguém'}</p>
    </div>
  )
}

export default {
  title: 'Design system/Combobox',
  component: Combobox,
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof Combobox>

export const Search: StoryObj = {
  render: () => <People />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = await canvas.findByRole('combobox', {
      name: 'Chamar mais alguém',
    })
    await userEvent.type(field, 'ia')
    const body = within(canvasElement.ownerDocument.body)
    const list = await body.findByRole('listbox', {
      name: 'Pessoas para chamar',
    })
    await expect(within(list).getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    await expect(canvas.getByText('Chamado: Iara')).toBeVisible()
    await waitFor(() => expect(body.queryByRole('listbox')).toBeNull())
  },
}

export const Open: StoryObj = {
  render: () => <People loaded />,
}
