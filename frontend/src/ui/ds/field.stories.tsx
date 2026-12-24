import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  userEvent,
  within,
  isInaccessible,
  spyOn,
  waitFor,
} from 'storybook/test'
import { Choices, Select, TextField } from './field'
import { Frame } from './field-frame'
import { TextArea } from './text-area'
import { dark, light } from './theme-decorators'
import { FIELD } from './button-class'
import { FieldLabel } from './chip'
import { FilePicker } from './file-picker'
import { Hint } from './hint'
import { Checkbox } from '../shadcn/checkbox'
import { NativeSelect, NativeSelectOption } from '../shadcn/native-select'
import { useState } from 'react'
import { Segmented } from './segmented'
import { SegmentedGroup } from './segmented-group'
import { SegmentedLinks } from './segmented-links'

import { HouseholdLoginForm } from '../login'

export const HouseholdSignIn = { render: () => <HouseholdLoginForm /> }
export const SetHouseholdLogin = {
  render: () => <HouseholdLoginForm household="casa-do-bruno" />,
}

export default { title: 'Design system/Field' } satisfies Meta

const fieldMeta = {
  title: 'Design system/Field',
  parameters: { axe: true, tapTargets: true },
  component: TextField,
  args: { label: 'Nome da Lista', hint: 'Até 100 letras.' },
  decorators: [light],
} satisfies Meta<typeof TextField>

type FieldStory = StoryObj<typeof fieldMeta>

export const FieldText: FieldStory = {
  render: (args) => <fieldMeta.component {...args} />,
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: fieldMeta.args,
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox', {
      name: 'Nome da Lista',
    })
    await userEvent.type(field, 'Para ver com a Iara')
    await expect(field).toHaveValue('Para ver com a Iara')
    await expect(field).toHaveAccessibleDescription('Até 100 letras.')
  },
}

/** The error says what is wrong and how to fix it, with the mark. */
export const FieldError: FieldStory = {
  render: (args) => <fieldMeta.component {...args} />,
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: {
    ...fieldMeta.args,
    error: 'Escreva um nome para a Lista.',
    hint: undefined,
  },
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(
      'Escreva um nome para a Lista.',
    )
  },
}

/** The label and the hint alone, around a box a piece brings. */
export const FieldFrame: FieldStory = {
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: fieldMeta.args,
  render: () => (
    <Frame id="moldura" label="Serviço" hint="Só os que a Casa assina.">
      <NativeSelect id="moldura" aria-describedby="moldura-hint">
        <NativeSelectOption value="mubi">MUBI</NativeSelectOption>
      </NativeSelect>
    </Frame>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('combobox', { name: 'Serviço' }),
    ).toHaveAccessibleDescription('Só os que a Casa assina.')
  },
}

export const FieldSearch: FieldStory = {
  render: (args) => <fieldMeta.component {...args} />,
  parameters: fieldMeta.parameters,
  args: {
    ...fieldMeta.args,
    label: 'Buscar',
    icon: 'search',
    type: 'search',
    placeholder: 'Filme, pessoa ou tag',
    hint: undefined,
  },
  decorators: [dark],
}

/** The browser's own select, dressed. */
export const FieldSelectField: FieldStory = {
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: fieldMeta.args,
  render: () => (
    <Select
      label="Ordenar por"
      defaultValue="votes"
      options={[
        { value: 'votes', label: 'Mais votados' },
        { value: 'rating', label: 'Maior nota' },
        { value: 'year', label: 'Mais novos' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', {
      name: 'Ordenar por',
    })
    await userEvent.selectOptions(select, 'rating')
    await expect(select).toHaveValue('rating')
  },
}

export const FieldSelectDark: FieldStory = {
  parameters: fieldMeta.parameters,
  args: fieldMeta.args,
  decorators: [dark],
  render: () => (
    <Select
      label="Década"
      error="Escolha uma década."
      options={[{ value: '', label: 'Qualquer' }]}
    />
  ),
}

/** A few lines of free text (#990). */
export const FieldArea: FieldStory = {
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: fieldMeta.args,
  render: () => (
    <TextArea
      label="O que você acha deste título?"
      hint="Fica no seu gosto e pesa nas próximas Sessões."
      name="texto"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', {
        name: 'O que você acha deste título?',
      }),
    ).toHaveAttribute('rows', '3')
  },
}

/** One of a few, each a 44px row. */
export const FieldOneOfAFew: FieldStory = {
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  args: fieldMeta.args,
  render: () => (
    <Choices
      legend="Motivo"
      name="motivo"
      options={[
        { value: 'spam', label: 'Spam' },
        { value: 'harassment', label: 'Assédio' },
        { value: 'other', label: 'Outro' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('radio', { name: 'Assédio' }))
    await expect(page.getByRole('radio', { name: 'Assédio' })).toBeChecked()
  },
}

// A field's label over its input, with and without the hint.

const fieldLabelMeta = {
  component: FieldLabel,
  args: {
    label: 'Duração máxima',
    children: <input name="duration" className={FIELD} />,
  },
} satisfies Meta<typeof FieldLabel>

type FieldLabelStory = StoryObj<typeof fieldLabelMeta>

export const FieldLabelWithHint: FieldLabelStory = {
  render: (args) => <fieldLabelMeta.component {...args} />,
  args: { ...fieldLabelMeta.args, hint: 'em minutos' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', { name: /Duração máxima/ }),
    ).toBeVisible()
  },
}

export const FieldLabelWithoutHint: FieldLabelStory = {
  render: (args) => <fieldLabelMeta.component {...args} />,
  args: fieldLabelMeta.args,
}

/** A field the form would refuse: marked, with why under it (#268). */
export const FieldLabelWithError: FieldLabelStory = {
  render: (args) => <fieldLabelMeta.component {...args} />,
  args: {
    ...fieldLabelMeta.args,
    label: 'Alvo',
    hint: 'tt… de um filme ou Q… de uma entidade do Catálogo',
    error: {
      id: 'alvo-erro',
      text: 'Falta o alvo: um filme ou uma entidade pelo ID (tt… ou Q…), ou um grupo de tags.',
    },
    children: (
      <input
        name="alvo"
        aria-invalid
        aria-describedby="alvo-erro"
        className={FIELD}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', { name: /^Alvo/ }),
    ).toHaveAccessibleDescription(/Falta o alvo/)
  },
}

// The file field of the imports: empty, and refused by the server.

const filePickerMeta = {
  component: FilePicker,
  args: {
    name: 'arquivo',
    label: 'ZIP do Letterboxd',
    accept: '.zip,application/zip',
    extensions: ['.zip'],
    wrongType:
      'Esse não é o ZIP do Letterboxd: ele termina em .zip. Envie como baixou, sem abrir.',
    copy: {
      pick: 'Escolher o arquivo',
      none: 'Nenhum arquivo escolhido',
      change: 'Tocar para trocar',
    },
  },
  decorators: [
    (FilePickerStory) => (
      <form className="max-w-[480px]">
        <FilePickerStory />
      </form>
    ),
  ],
} satisfies Meta<typeof FilePicker>

type FilePickerStory = StoryObj<typeof filePickerMeta>

export const FilePickerEmpty: FilePickerStory = {
  render: (args) => <filePickerMeta.component {...args} />,
  decorators: filePickerMeta.decorators,
  args: filePickerMeta.args,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Escolher o arquivo'),
    ).toBeVisible()
  },
}

/** The server refused the last post: the field says why, under it. */
export const FilePickerRefused: FilePickerStory = {
  render: (args) => <filePickerMeta.component {...args} />,
  decorators: filePickerMeta.decorators,
  args: {
    ...filePickerMeta.args,
    error:
      'Esse arquivo não parece ser do Letterboxd, do Trakt, do IMDb nem do Simkl.',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

// A word with a hint under it: the Presente's name in the Nota prevista line of "Por que cada um vai gostar" (#326).

const HINT = 'pela nota de 4 pessoas de gosto parecido'
const LABEL = `Bruno: ${HINT}`

const hintMeta = {
  component: Hint,
  args: { label: LABEL, hint: HINT, children: 'Bruno' },
  decorators: [
    (HintStory) => (
      <p className="mt-4 text-caption text-fg-2">
        previsto · <HintStory /> 8,3
      </p>
    ),
  ],
} satisfies Meta<typeof Hint>

type HintStory = StoryObj<typeof hintMeta>

/** A mouse over the name opens its hint and leaving closes it. A screen
 * reader hears the hint once, as the name's, and not the open popover
 * again. */
export const HintOnHover: HintStory = {
  render: (args) => <hintMeta.component {...args} />,
  decorators: hintMeta.decorators,
  args: hintMeta.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const word = canvas.getByRole('button', { name: LABEL })
    await userEvent.hover(word)
    await expect(canvas.getByText(HINT)).toBeVisible()
    await expect(isInaccessible(canvas.getByText(HINT))).toBe(true)
    await userEvent.unhover(word)
    await expect(canvas.getByText(HINT)).not.toBeVisible()
    // The word is small; its tap target is 44px tall (#268).
    const box = word.getBoundingClientRect()
    const centre = box.left + box.width / 2
    const middle = box.top + box.height / 2
    for (const y of [middle - 21, middle + 21])
      await expect(word.contains(document.elementFromPoint(centre, y))).toBe(
        true,
      )
  },
}

/** In a browser without CSS anchor positioning (Firefox, Safari before
 * 26), the hint still opens under its word, not at the page's top left. */
export const HintWithoutAnchorPositioning: HintStory = {
  render: (args) => <hintMeta.component {...args} />,
  decorators: hintMeta.decorators,
  args: hintMeta.args,
  play: async ({ canvasElement }) => {
    // Chrome has anchor positioning: say it has not, and turn it off.
    const supports = spyOn(CSS, 'supports').mockReturnValue(false)
    const off = document.createElement('style')
    off.textContent =
      '[popover] { position-anchor: none !important; position-area: none !important }'
    document.head.append(off)
    try {
      const canvas = within(canvasElement)
      const word = canvas.getByRole('button', { name: LABEL })
      await userEvent.hover(word)
      const below = word.getBoundingClientRect()
      const popover = canvas.getByText(HINT).getBoundingClientRect()
      await expect(popover.left).toBeCloseTo(below.left, 0)
      await expect(popover.top).toBeGreaterThanOrEqual(below.bottom)
      await expect(popover.top).toBeLessThan(below.bottom + 8)
      await userEvent.unhover(word)
    } finally {
      off.remove()
      supports.mockRestore()
    }
  },
}

function Kind({ showLabel = false }: { showLabel?: boolean }) {
  const [kind, setKind] = useState<'film' | 'show'>('film')
  return (
    <Segmented
      label="Tipo"
      showLabel={showLabel}
      value={kind}
      onChange={setKind}
      options={[
        { value: 'film', label: 'Filmes' },
        { value: 'show', label: 'Séries' },
      ]}
    />
  )
}

const segmentedMeta = {
  title: 'Design system/Segmented',
  parameters: { axe: true, tapTargets: true },
  component: Kind,
  decorators: [light],
} satisfies Meta<typeof Kind>

type SegmentedStory = StoryObj<typeof segmentedMeta>

export const SegmentedFilmsOrShows: SegmentedStory = {
  render: (args) => <segmentedMeta.component {...args} />,
  parameters: segmentedMeta.parameters,
  decorators: segmentedMeta.decorators,
  play: async ({ canvasElement }) => {
    const group = await within(canvasElement).findByRole('radiogroup', {
      name: 'Tipo',
    })
    await userEvent.click(within(group).getByRole('radio', { name: 'Séries' }))
    await expect(
      within(group).getByRole('radio', { name: 'Séries' }),
    ).toBeChecked()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(
      within(group).getByRole('radio', { name: 'Filmes' }),
    ).toBeChecked()
  },
}

export const SegmentedDark: SegmentedStory = {
  render: (args) => <segmentedMeta.component {...args} />,
  parameters: segmentedMeta.parameters,
  decorators: [dark],
}

/** The name above the track (#1235), where the options alone mislead. */
export const SegmentedWithLabel: SegmentedStory = {
  render: (args) => <segmentedMeta.component {...args} />,
  parameters: segmentedMeta.parameters,
  decorators: segmentedMeta.decorators,
  args: { showLabel: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Tipo')).toBeVisible()
    await expect(
      await canvas.findByRole('radiogroup', { name: 'Tipo' }),
    ).toBeInTheDocument()
  },
}

/** The track itself, the module `Segmented` loads when it first draws one
 * (#2747): the same control, here without the wait. */
export const SegmentedTrack: SegmentedStory = {
  render: () => (
    <SegmentedGroup
      label="Tipo"
      labelledBy={undefined}
      value="film"
      onChange={() => {}}
      options={[
        { value: 'film', label: 'Filmes' },
        { value: 'show', label: 'Séries' },
      ]}
    />
  ),
  parameters: segmentedMeta.parameters,
  decorators: segmentedMeta.decorators,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('radio', { name: 'Filmes' }),
    ).toBeChecked()
  },
}

const segmentedLinksMeta = {
  title: 'Design system/Segmented links',
  component: SegmentedLinks,
  args: {
    label: 'Filmes ou séries',
    options: [
      { href: '#filmes', label: 'Filmes', current: true },
      { href: '#series', label: 'Séries', current: false },
    ],
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof SegmentedLinks>

type SegmentedLinksStory = StoryObj<typeof segmentedLinksMeta>

/** Each view is a link; the current one says so in words. */
export const SegmentedLinksFilmsOrShows: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  decorators: segmentedLinksMeta.decorators,
  args: segmentedLinksMeta.args,
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Filmes ou séries',
    })
    await expect(
      within(nav).getByRole('link', { name: 'Filmes' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      within(nav).getByRole('link', { name: 'Séries' }),
    ).not.toHaveAttribute('aria-current')
  },
}

export const SegmentedLinksDark: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  args: segmentedLinksMeta.args,
  decorators: [dark],
}

export const SegmentedLinksThreeViews: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  decorators: segmentedLinksMeta.decorators,
  args: {
    ...segmentedLinksMeta.args,
    label: 'Ordem',
    options: [
      { href: '#data', label: 'Data', current: false },
      { href: '#nota', label: 'Nota prevista', current: true },
      { href: '#votos', label: 'Mais votados', current: false },
    ],
  },
}

/** More views than a phone's width holds (#1044): one line, the track
 * scrolls sideways. */
export const SegmentedLinksScrolling: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  decorators: segmentedLinksMeta.decorators,
  args: {
    ...segmentedLinksMeta.args,
    label: 'Partes de Meu gosto',
    scroll: true,
    options: [
      { href: '#gosto', label: 'Gosto', current: true },
      { href: '#disse', label: 'Você disse', current: false },
      { href: '#dados', label: 'Dados e apps', current: false },
      { href: '#avisos', label: 'Avisos', current: false },
      { href: '#conta', label: 'Conta', current: false },
    ],
  },
}

/** Narrower than its views (#1098): the edge that hides more fades, so
 * "Con…" does not read as the row's end; scrolled to the end, the other
 * edge fades instead. */
export const SegmentedLinksScrollingFades: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  args: SegmentedLinksScrolling.args,
  decorators: [
    (SegmentedLinksStory) => (
      <div style={{ width: 240 }}>
        <SegmentedLinksStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Partes de Meu gosto',
    })
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'end'))
    await expect(nav.style.maskImage).toContain('to left')
    nav.scrollLeft = nav.scrollWidth
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'start'))
  },
}

/** The current view is far along (#1098): the track opens scrolled to it,
 * fading the edge it left behind. */
export const SegmentedLinksScrollingToCurrent: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  args: {
    ...segmentedLinksMeta.args,
    ...SegmentedLinksScrolling.args,
    options: SegmentedLinksScrolling.args!.options!.map((option) => ({
      ...option,
      current: option.label === 'Avisos',
    })),
  },
  decorators: SegmentedLinksScrollingFades.decorators,
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Partes de Meu gosto',
    })
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'both'))
    await expect(nav.scrollLeft).toBeGreaterThan(0)
    await expect(nav.style.maskImage).toContain('to right')
    const current = within(nav).getByRole('link', { name: 'Avisos' })
    await expect(current.getBoundingClientRect().right).toBeLessThanOrEqual(
      nav.getBoundingClientRect().right + 1,
    )
  },
}

/** Beside the search, away from the page's edge (#2713): the first view,
 * current, stays in sight and the track does not open scrolled. */
export const SegmentedLinksScrollingBesideSearch: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  args: {
    ...segmentedLinksMeta.args,
    label: 'Tipo de título',
    scroll: true,
    options: [
      { href: '#todos', label: 'Todos', current: true },
      { href: '#filmes', label: 'Filmes', current: false },
      { href: '#series', label: 'Séries', current: false },
      { href: '#anime', label: 'Anime', current: false },
    ],
  },
  decorators: [
    (SegmentedLinksStory) => (
      <div style={{ display: 'flex', width: 360, gap: 8 }}>
        <div style={{ width: 180, flexShrink: 0 }} />
        <div style={{ width: 172, minWidth: 0 }}>
          <SegmentedLinksStory />
        </div>
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Tipo de título',
    })
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'end'))
    await expect(nav.scrollLeft).toBe(0)
  },
}

/** Every view fits: no fade. */
export const SegmentedLinksScrollingFits: SegmentedLinksStory = {
  render: (args) => <segmentedLinksMeta.component {...args} />,
  parameters: segmentedLinksMeta.parameters,
  decorators: segmentedLinksMeta.decorators,
  args: {
    ...segmentedLinksMeta.args,
    label: 'Ordem',
    scroll: true,
    options: [
      { href: '#data', label: 'Data', current: false },
      { href: '#nota', label: 'Nota', current: true },
    ],
  },
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Ordem' })
    await expect(nav).not.toHaveAttribute('data-more')
    await expect(nav.style.maskImage).toBe('')
  },
}

/** The box to tick (#2870): it posts its value, the label ticks it, and the
 * form's reset puts it back. */
export const CheckboxInAForm: StoryObj = {
  parameters: fieldMeta.parameters,
  decorators: fieldMeta.decorators,
  render: () => (
    <form aria-label="Aceite">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox name="adulto" value="sim" required />
        <span>Tenho 18 anos ou mais.</span>
      </label>
      <button type="reset" className="min-h-11 px-3">
        Limpar
      </button>
    </form>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const box = canvas.getByRole('checkbox', { name: 'Tenho 18 anos ou mais.' })
    const form = canvas.getByRole<HTMLFormElement>('form', { name: 'Aceite' })
    await expect(form.checkValidity()).toBe(false)
    await userEvent.click(canvas.getByText('Tenho 18 anos ou mais.'))
    await expect(box).toBeChecked()
    await expect(new FormData(form).get('adulto')).toBe('sim')
    await userEvent.click(canvas.getByRole('button', { name: 'Limpar' }))
    await waitFor(() => expect(box).not.toBeChecked())
    await expect(new FormData(form).get('adulto')).toBeNull()
  },
}
