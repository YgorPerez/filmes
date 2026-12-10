// The options to mark: pills and rows, checkbox and radio, marked or not.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Disclosure } from '../person-parts'
import { PERSON } from '../person.copy'
import { Option, OptionHint } from './option'
import { OwnerTag } from './owner-tag'

const meta = {
  component: Option,
  args: { name: 'mood', children: 'pra rir' },
} satisfies Meta<typeof Option>

export default meta

type Story = StoryObj<typeof meta>

export const Pill: Story = {
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('checkbox', { name: 'pra rir' })
    await userEvent.click(box)
    await expect(box).toBeChecked()
  },
}

export const Marked: Story = { args: { defaultChecked: true } }

/** Chosen is the velvet outline on the light velvet, in ink (#1350): never
 * the filled velvet, which is the screen's one action. axe checks the text
 * at 4.5:1 in the light and the dark room. */
export const ChosenIsTint: Story = {
  parameters: { axe: true },
  render: () => (
    <div className="flex flex-wrap gap-sm">
      <Option name="mood" value="leve" defaultChecked>
        leve
      </Option>
      <Option name="mood" value="tenso">
        tenso
      </Option>
      <span data-probe className="bg-brand-tint" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement)
      .getByRole('checkbox', { name: 'leve' })
      .closest('label')
    const probe = canvasElement.querySelector('[data-probe]')
    if (!chip || !probe) throw new Error('no chip or probe')
    await expect(getComputedStyle(chip).backgroundColor).toBe(
      getComputedStyle(probe).backgroundColor,
    )
  },
}

export const Rows: Story = {
  render: () => (
    <div className="flex flex-col gap-sm">
      <Option
        type="radio"
        name="rule"
        value="default"
        shape="row"
        defaultChecked
      >
        Padrão: o filme que agrada a todos os Presentes
      </Option>
      <Option type="radio" name="rule" value="mean" shape="row">
        Média: a maior média, mesmo que alguém goste menos
      </Option>
    </div>
  ),
}

function Held() {
  const [checked, setChecked] = useState(false)
  return (
    <Option name="mood" checked={checked} onChange={setChecked}>
      {checked ? 'leve (marcado)' : 'leve'}
    </Option>
  )
}

export const HeldByThePage: Story = {
  render: () => <Held />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('checkbox'))
    await expect(
      within(canvasElement).getByText('leve (marcado)'),
    ).toBeVisible()
  },
}

/** An unmarked option inside a fold that also holds a marked radio: its ✓
 * answers to its own input only (#268). */
export const InsideAFold: Story = {
  render: () => (
    <Disclosure summary="Mais opções" open>
      <div className="flex flex-col gap-sm">
        <Option
          type="radio"
          name="rule"
          value="default"
          shape="row"
          defaultChecked
        >
          Padrão
        </Option>
        <Option name="no-slow">Nada lento</Option>
      </div>
    </Disclosure>
  ),
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('checkbox', {
      name: 'Nada lento',
    })
    const check = box.parentElement?.querySelector('svg')
    await expect(box).not.toBeChecked()
    await expect(check).not.toBeVisible()
    await userEvent.click(box)
    await expect(check).toBeVisible()
  },
}

/** Marking keeps the pill's width, so the row never wraps anew (#268). */
export const SameWidthMarked: Story = {
  render: () => (
    <div className="flex gap-sm">
      <Option name="swap">Trocar</Option>
      <Option name="comment">Comentar</Option>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('checkbox', { name: 'Trocar' })
    const pill = box.closest('label')
    await document.fonts.ready
    const before = pill?.getBoundingClientRect().width ?? 0
    await userEvent.click(box)
    const after = pill?.getBoundingClientRect().width ?? 0
    await expect(Math.abs(after - before)).toBeLessThanOrEqual(1)
  },
}

/** A hint and the DONO tag inside a chosen option take its ink, not the
 * grey that reads about 2:1 on the velvet (#1281). */
export const ChosenHintInk: Story = {
  render: () => (
    <div className="flex flex-col gap-sm">
      <Option name="presentes" value="bruno" defaultChecked>
        <span className="flex items-center gap-sm">
          Bruno <OwnerTag />
        </span>
      </Option>
      <Option
        type="radio"
        shape="row"
        name="vis"
        value="publica"
        defaultChecked
      >
        <span className="flex flex-col">
          <span>Pública</span>
          <OptionHint>Aparece no seu Perfil.</OptionHint>
        </span>
      </Option>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const text of [PERSON.owner, 'Aparece no seu Perfil.']) {
      const part = canvas.getByText(text)
      const chip = part.closest('label')
      if (!chip) throw new Error('no option around the hint')
      await expect(getComputedStyle(part).color).toBe(
        getComputedStyle(chip).color,
      )
    }
  },
}
