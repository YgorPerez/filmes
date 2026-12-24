import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FormButton, Button, IconButton, BusyLabel } from './button'
import { dark, light } from './theme-decorators'
import { PlayIcon } from './icons'
import { Chip, TriChip } from './chip'
import { useState } from 'react'
import { nextTriState, type TriState } from './filter-state'
import { ActionHint, PressedPill } from './segmented-links'
import { Option, OptionHint } from './option'
import { OwnerTag } from '../owner-tag'

export default { title: 'Design system/Button' } satisfies Meta

const buttonMeta = {
  title: 'Design system/Button',
  parameters: { axe: true, tapTargets: true },
  component: Button,
  args: { children: 'Ver 1.284 filmes', onClick: fn() },
  decorators: [light],
} satisfies Meta<typeof Button>

type ButtonStory = StoryObj<typeof buttonMeta>

/** The screen's one main action. */
export const ButtonPrimary: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: buttonMeta.args,
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'))
    await expect(args.onClick).toHaveBeenCalled()
  },
}

/** The play action (#2719): the filled play icon before the words, on the
 * screen's one velvet. */
export const ButtonPlay: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: {
    ...buttonMeta.args,
    children: (
      <>
        <PlayIcon />
        Continuar de 1:12:40
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    await expect(button).toHaveAccessibleName('Continuar de 1:12:40')
    await expect(button.querySelector('svg')?.getAttribute('fill')).toBe(
      'currentColor',
    )
  },
}

export const ButtonSecondary: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: {
    ...buttonMeta.args,
    variant: 'secondary',
    children: 'Já vi',
    icon: 'eye',
  },
}

export const ButtonQuiet: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: { ...buttonMeta.args, variant: 'quiet', children: 'Limpar tudo' },
}

export const ButtonDanger: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: { ...buttonMeta.args, variant: 'danger', children: 'Excluir a Sessão' },
}

/** The full-width action at a sheet's foot. */
export const ButtonLarge: ButtonStory = {
  render: (args) => <buttonMeta.component {...args} />,
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: { ...buttonMeta.args, size: 'lg' },
}

/** A filter's chip (#2870): the seat takes its colours from its state. */
export const ButtonSeat: ButtonStory = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="seat">Anos 80</Button>
      <Button size="seat" selected aria-pressed>
        Anos 90
      </Button>
      <Button size="seat" excluded>
        Sem terror
      </Button>
      <Button size="seat-dense">2024</Button>
    </div>
  ),
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: buttonMeta.args,
}

/** Disabled, the primary is neutral, never a faded velvet that reads as
 * the light velvet of a choice (#1350). */
export const ButtonDisabled: ButtonStory = {
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  args: { ...buttonMeta.args, disabled: true },
  render: (args) => (
    <>
      <Button {...args} />
      <span data-probe className="bg-sunken" />
    </>
  ),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    const probe = canvasElement.querySelector('[data-probe]')
    if (!probe) throw new Error('no probe')
    await expect(button).toBeDisabled()
    await expect(getComputedStyle(button).backgroundColor).toBe(
      getComputedStyle(probe).backgroundColor,
    )
  },
}

export const ButtonDisabledDark: ButtonStory = {
  parameters: buttonMeta.parameters,
  args: buttonMeta.args,
  ...ButtonDisabled,
  decorators: [dark],
}

/** All four, in the dark room. */
export const ButtonAllDark: ButtonStory = {
  parameters: buttonMeta.parameters,
  args: buttonMeta.args,
  decorators: [dark],
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Button>Quero ver</Button>
      <Button variant="secondary" icon="eye">
        Já vi
      </Button>
      <Button variant="quiet">Limpar tudo</Button>
      <Button variant="danger">Excluir</Button>
      <IconButton icon="filter" label="Filtros" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Filtros' }),
    ).toBeVisible()
  },
}

// A button's words while its post is on the way (#1237, #1285): the words stay on screen, a pulsing line under them,
// the button busy and dimmed, the waiting words for the reader alone.

const busyLabelMeta = {
  component: BusyLabel,
  args: {
    busy: false,
    label: 'Gravar e fechar a Sessão',
    pending: 'Salvando…',
  },
  render: (args) => (
    <FormButton type="button" disabled={args.busy} variant="option">
      <BusyLabel {...args} />
    </FormButton>
  ),
} satisfies Meta<typeof BusyLabel>

type BusyLabelStory = StoryObj<typeof busyLabelMeta>

/** The button's words. */
export const BusyLabelIdle: BusyLabelStory = {
  args: busyLabelMeta.args,
  render: busyLabelMeta.render,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Gravar e fechar a Sessão',
      }),
    ).toBeTruthy()
  },
}

/** On the way: the words still there, the line under them, busy. */
export const BusyLabelBusy: BusyLabelStory = {
  render: busyLabelMeta.render,
  args: { ...busyLabelMeta.args, busy: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Salvando…',
    })
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(
      within(button).getByText('Gravar e fechar a Sessão'),
    ).toBeVisible()
  },
}

// The chips of a film's card: a year, a duration, a coloured genre and an uncoloured one.

const chipMeta = {
  component: Chip,
  args: { children: 'Comédia' },
} satisfies Meta<typeof Chip>

type ChipStory = StoryObj<typeof chipMeta>

export const ChipGenre: ChipStory = {
  render: (args) => <chipMeta.component {...args} />,
  args: chipMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Comédia')).toBeVisible()
  },
}

export const ChipUncoloredGenre: ChipStory = {
  render: (args) => <chipMeta.component {...args} />,
  args: { ...chipMeta.args, children: 'Documentário' },
}

export const ChipYear: ChipStory = {
  render: (args) => <chipMeta.component {...args} />,
  args: { ...chipMeta.args, children: '1994' },
}

export const ChipDuration: ChipStory = {
  render: (args) => <chipMeta.component {...args} />,
  args: { ...chipMeta.args, children: '1h 42min' },
}

// The three-state chip: free, mine (included), taken (excluded) (#986).

const triChipMeta = {
  title: 'Design system/Tri chip',
  parameters: { axe: true, tapTargets: true },
  component: TriChip,
  args: { label: 'Drama', state: 'none', onCycle: fn() },
  decorators: [light],
} satisfies Meta<typeof TriChip>

type TriChipStory = StoryObj<typeof triChipMeta>

export const TriChipNothing: TriChipStory = {
  render: (args) => <triChipMeta.component {...args} />,
  parameters: triChipMeta.parameters,
  decorators: triChipMeta.decorators,
  args: triChipMeta.args,
}

export const TriChipIncluded: TriChipStory = {
  render: (args) => <triChipMeta.component {...args} />,
  parameters: triChipMeta.parameters,
  decorators: triChipMeta.decorators,
  args: { ...triChipMeta.args, state: 'include' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /Drama.*incluído/ }),
    ).toBeVisible()
  },
}

export const TriChipExcluded: TriChipStory = {
  render: (args) => <triChipMeta.component {...args} />,
  parameters: triChipMeta.parameters,
  decorators: triChipMeta.decorators,
  args: { ...triChipMeta.args, state: 'exclude', label: 'Terror' },
}

function Cycling() {
  const [state, setState] = useState<TriState>('none')
  return (
    <TriChip
      label="Comédia"
      state={state}
      onCycle={() => setState(nextTriState(state))}
    />
  )
}

/** A tap moves it along: nothing, included, excluded, nothing. */
export const TriChipTapping: TriChipStory = {
  parameters: triChipMeta.parameters,
  decorators: triChipMeta.decorators,
  args: triChipMeta.args,
  render: () => <Cycling />,
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement).getByRole('button')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('include')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('exclude')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('none')
  },
}

export const TriChipThreeDark: TriChipStory = {
  parameters: triChipMeta.parameters,
  args: triChipMeta.args,
  decorators: [dark],
  render: () => (
    <div className="flex flex-wrap gap-2">
      <TriChip label="Drama" state="include" onCycle={() => {}} />
      <TriChip label="Comédia" state="none" onCycle={() => {}} />
      <TriChip label="Terror" state="exclude" onCycle={() => {}} />
    </div>
  ),
}

// The pill that stays pressed, alone and with its hint under it.

/** The page holds `pressed`; here, a state of the story's own. */
function Held({ hint }: { hint: string | null }) {
  const [pressed, setPressed] = useState(false)
  return (
    <div className="rounded-md bg-sunken py-2.5">
      <ActionHint hint={pressed ? hint : null}>
        <PressedPill pressed={pressed} onChange={setPressed}>
          Nunca mais
        </PressedPill>
      </ActionHint>
    </div>
  )
}

const pressedPillMeta = {
  component: PressedPill,
  args: { pressed: false, onChange: () => undefined, children: 'Nunca mais' },
} satisfies Meta<typeof PressedPill>

type PressedPillStory = StoryObj<typeof pressedPillMeta>

export const PressedPillUnpressed: PressedPillStory = {
  render: (args) => <pressedPillMeta.component {...args} />,
  args: pressedPillMeta.args,
}

export const PressedPillPressed: PressedPillStory = {
  render: (args) => <pressedPillMeta.component {...args} />,
  args: { ...pressedPillMeta.args, pressed: true },
}

/** Pressed, the ✓ shows and the hint comes under it. */
export const PressedPillWithHint: PressedPillStory = {
  args: pressedPillMeta.args,
  render: () => <Held hint="Sai da lista e não volta." />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = canvas.getByRole('button', { name: 'Nunca mais' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(canvas.queryByText('Sai da lista e não volta.')).toBeNull()
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByText('Sai da lista e não volta.')).toBeVisible()
  },
}

// The options to mark: pills and rows, checkbox and radio, marked or not.

const optionMeta = {
  component: Option,
  args: { name: 'mood', children: 'pra rir' },
} satisfies Meta<typeof Option>

type OptionStory = StoryObj<typeof optionMeta>

export const OptionPill: OptionStory = {
  render: (args) => <optionMeta.component {...args} />,
  args: optionMeta.args,
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole('checkbox', { name: 'pra rir' })
    await userEvent.click(box)
    await expect(box).toBeChecked()
  },
}

export const OptionMarked: OptionStory = {
  render: (args) => <optionMeta.component {...args} />,
  args: { ...optionMeta.args, defaultChecked: true },
}

/** Chosen is the velvet outline on the light velvet, in ink (#1350): never
 * the filled velvet, which is the screen's one action. axe checks the text
 * at 4.5:1 in the light and the dark room. */
export const OptionChosenIsTint: OptionStory = {
  args: optionMeta.args,
  parameters: { axe: true },
  render: () => (
    <div className="flex flex-wrap gap-2">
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

export const OptionRows: OptionStory = {
  args: optionMeta.args,
  render: () => (
    <div className="flex flex-col gap-2">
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

function OptionHeld() {
  const [checked, setChecked] = useState(false)
  return (
    <Option name="mood" checked={checked} onChange={setChecked}>
      {checked ? 'leve (marcado)' : 'leve'}
    </Option>
  )
}

export const OptionHeldByThePage: OptionStory = {
  args: optionMeta.args,
  render: () => <OptionHeld />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('checkbox'))
    await expect(
      within(canvasElement).getByText('leve (marcado)'),
    ).toBeVisible()
  },
}

/** An unmarked option inside a fold that also holds a marked radio: its ✓
 * answers to its own input only (#268). */
export const OptionInsideAFold: OptionStory = {
  args: optionMeta.args,
  render: () => (
    <details open>
      <summary>Mais opções</summary>
      <div className="flex flex-col gap-2">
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
    </details>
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
export const OptionSameWidthMarked: OptionStory = {
  args: optionMeta.args,
  render: () => (
    <div className="flex gap-2">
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
export const OptionChosenHintInk: OptionStory = {
  args: optionMeta.args,
  render: () => (
    <div className="flex flex-col gap-2">
      <Option name="presentes" value="bruno" defaultChecked>
        <span className="flex items-center gap-2">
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
    for (const text of ['Dono', 'Aparece no seu Perfil.']) {
      const part = canvas.getByText(text)
      const chip = part.closest('label')
      if (!chip) throw new Error('no option around the hint')
      await expect(getComputedStyle(part).color).toBe(
        getComputedStyle(chip).color,
      )
    }
  },
}

/** The boxes that hold more than words: a number or a ring in its card,
 * chosen or open, a line of a list, and a picture whole. */
export const ButtonBlocks: ButtonStory = {
  render: () => (
    <div className="flex max-w-80 flex-col gap-3">
      <Button variant="card" aria-pressed={false} className="min-h-14">
        <span className="p-2.5">Na Criterion</span>
      </Button>
      <Button variant="card" aria-pressed className="min-h-14">
        <span className="p-2.5">Vencedores do Oscar</span>
      </Button>
      <Button variant="row" aria-expanded={false}>
        Helena Prado
      </Button>
      <Button variant="cover">
        <span className="flex min-h-24 w-full items-end rounded-md bg-sunken p-3">
          612 h na frente da tela
        </span>
      </Button>
    </div>
  ),
  parameters: buttonMeta.parameters,
  decorators: buttonMeta.decorators,
  play: async ({ canvasElement }) => {
    const buttons = within(canvasElement).getAllByRole('button')
    const [plain, chosen] = buttons.map((one) => getComputedStyle(one))
    await expect(chosen?.backgroundColor).not.toBe(plain?.backgroundColor)
    // Each is as wide as its place.
    for (const one of buttons)
      await expect(one.offsetWidth).toBe(one.parentElement!.offsetWidth)
  },
}
