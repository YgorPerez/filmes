import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import { Button } from './button'
import { Sheet } from './sheet'
import SheetDialog from './sheet-dialog'
import { SheetHeader } from './sheet-header'
import { scrollSheetTo } from './sheet-behaviour'
import {
  dark,
  light,
  filterSample,
  SAMPLE_GROUPS,
  sampleLabel,
} from './theme-decorators'
import { FilterBand } from './filter-sheet'
import { FilterSheet } from './filter-sheet-panel'
import { EMPTY_FILTERS, type FilterState } from './filter-state'
import { FilterFields } from './filter-fields'
import { Toast, ToastRegion } from './toast'

export default { title: 'Design system/Sheet' } satisfies Meta

const sheetMeta = {
  title: 'Design system/Sheet',
  parameters: { axe: true, tapTargets: true },
  component: Sheet,
  args: {
    open: true,
    onClose: fn(),
    title: 'Ordenar por',
    children: 'O conteúdo da folha.',
  },
  decorators: [light],
} satisfies Meta<typeof Sheet>

type SheetStory = StoryObj<typeof sheetMeta>

/** As tall as its content, from the bottom. */
export const SheetAuto: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: sheetMeta.args,
  play: async ({ args }) => {
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Ordenar por',
    })
    await expect(dialog).toBeVisible()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await expect(args.onClose).toHaveBeenCalled()
  },
}

/** Over the whole screen, with an action and a footer. */
export const SheetFull: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: {
    ...sheetMeta.args,
    size: 'full',
    title: 'Filtros',
    action: <Button variant="quiet">Limpar tudo</Button>,
    footer: <Button size="lg">Ver 1.284 filmes</Button>,
  },
}

/** The same playing sheet at the title URL, including on desktop. */
export const SheetPage: SheetStory = {
  ...SheetAuto,
  args: { ...sheetMeta.args, size: 'page', title: 'O Farol de Areia' },
  play: async () => {
    const dialog = within(document.body).getByRole('dialog', {
      name: 'O Farol de Areia',
    })
    await waitFor(async () => {
      const { width, height } = dialog.getBoundingClientRect()
      await expect(width).toBe(window.innerWidth)
      await expect(height).toBe(window.innerHeight)
    })
  },
}

/** The open sheet's own module, the one `Sheet` loads (#2747). */
export const SheetDialogModule: SheetStory = {
  render: (args) => <SheetDialog {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: sheetMeta.args,
  play: async () => {
    await expect(
      within(document.body).getByRole('dialog', { name: 'Ordenar por' }),
    ).toBeVisible()
  },
}

/** The header alone, as the rating strip of Dar notas draws it. */
export const SheetHeaderAlone: SheetStory = {
  render: (args) => (
    <SheetHeader onClose={args.onClose} title="Dar notas" heading="cabeca" />
  ),
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: sheetMeta.args,
}

function Opening() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Abrir
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Quem está">
        <p>Você e Iara.</p>
      </Sheet>
    </>
  )
}

/** Opens on a tap and closes from its header. (Esc is the browser's own,
 * which a script's key press does not reach: `pieces.test.tsx` sends the
 * dialog's `cancel`.) */
export const SheetOpenAndClose: SheetStory = {
  parameters: sheetMeta.parameters,
  args: sheetMeta.args,
  decorators: [dark],
  render: () => <Opening />,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Abrir' }),
    )
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Quem está',
    })
    await expect(dialog).toBeVisible()
    // The sheet and the dimmed room behind it take the same 200ms, to
    // open and to close (#1178).
    for (const part of [undefined, '::backdrop'])
      await expect(getComputedStyle(dialog, part).transitionDuration).toMatch(
        /^0\.2s(?:, 0\.2s)*$/u,
      )
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await waitFor(() => expect((dialog as HTMLDialogElement).open).toBe(false))
  },
}

/** With a description: what the sheet is for, read with its name. */
export const SheetDescribed: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: {
    ...sheetMeta.args,
    title: 'Bloquear Beto?',
    description: 'Vocês deixam de ver o Perfil um do outro.',
  },
  play: async () => {
    const dialog = within(document.body).getByRole('dialog', {
      name: 'Bloquear Beto?',
    })
    await expect(dialog).toHaveAccessibleDescription(
      'Vocês deixam de ver o Perfil um do outro.',
    )
  },
}

const sheetNamed = (name: string) =>
  within(document.body).getByRole('dialog', { name }) as HTMLDialogElement

/** Never taller than 85% of the screen (#1342). */
export const SheetAtMost85: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: {
    ...sheetMeta.args,
    title: 'Filme',
    size: 'tall',
    children: <p className="h-[300dvh]">Muito texto.</p>,
  },
  play: async () => {
    const dialog = sheetNamed('Filme')
    if (window.innerWidth < 900)
      await expect(dialog.getBoundingClientRect().height).toBeLessThanOrEqual(
        window.innerHeight * 0.85 + 1,
      )
  },
}

/** A long title takes two lines, never cut with "…", and a section
 * scrolled to moves the body alone: the X and the title stay on top
 * (#1590). */
export const SheetLongTitleScrolled: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: {
    ...sheetMeta.args,
    title:
      'Quem já viu O Discreto Charme da Burguesia e Outras Histórias de Domingo?',
    size: 'tall',
    children: (
      <>
        <p className="h-[150dvh]">Muito texto.</p>
        <section id="historia-alvo">Fatos de cada um</section>
        <p className="h-[100dvh]">Mais texto.</p>
      </>
    ),
  },
  play: async () => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!
    const heading = within(dialog).getByRole('heading', { level: 2 })
    const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight)
    await expect(heading.getBoundingClientRect().height).toBeGreaterThan(
      lineHeight * 1.5,
    )
    scrollSheetTo(document.getElementById('historia-alvo'))
    await expect(dialog.scrollTop).toBe(0)
    const close = within(dialog).getByRole('button', { name: 'Fechar' })
    await expect(close.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      dialog.getBoundingClientRect().top,
    )
    await expect(close).toBeVisible()
  },
}

/** A finger drags its top down past a quarter of it: it closes; a short
 * drag puts it back (#1342). */
export const SheetDragToClose: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: sheetMeta.args,
  play: async ({ args }) => {
    const dialog = sheetNamed('Ordenar por')
    const top = dialog.querySelector('header')?.parentElement
    if (!top) throw new Error('top missing')
    const touch = { pointerId: 3, pointerType: 'touch', isPrimary: true }
    const from = top.getBoundingClientRect().top + 4
    const drag = async (by: number) => {
      await fireEvent.pointerDown(top, { ...touch, clientY: from })
      await fireEvent.pointerMove(top, { ...touch, clientY: from + by })
      await fireEvent.pointerUp(top, { ...touch, clientY: from + by })
    }
    await drag(4)
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(dialog.style.translate).toBe('')
    await drag(window.innerHeight)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}

/** A tap in the dimmed room closes it; a tap inside does not (#1342). */
export const SheetBackdropTap: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: sheetMeta.args,
  play: async ({ args }) => {
    const dialog = sheetNamed('Ordenar por')
    await userEvent.click(within(dialog).getByText('O conteúdo da folha.'))
    await expect(args.onClose).not.toHaveBeenCalled()
    await fireEvent.click(dialog)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}

/** Scrolled to its end, the X is still on the screen, and closes it
 * (#1342). */
export const SheetCloseAfterScroll: SheetStory = {
  render: (args) => <sheetMeta.component {...args} />,
  parameters: sheetMeta.parameters,
  decorators: sheetMeta.decorators,
  args: {
    ...sheetMeta.args,
    title: 'Filme',
    size: 'tall',
    children: (
      <>
        <p className="h-[200dvh]">Muito texto.</p>
        <p>Fim.</p>
      </>
    ),
  },
  play: async ({ args }) => {
    const dialog = sheetNamed('Filme')
    within(dialog).getByText('Fim.').scrollIntoView()
    const close = within(dialog).getByRole('button', { name: 'Fechar' })
    await waitFor(() =>
      expect(close.getBoundingClientRect().top).toBeGreaterThanOrEqual(0),
    )
    await expect(close).toBeVisible()
    await userEvent.click(close)
    await expect(args.onClose).toHaveBeenCalledOnce()
  },
}

// The full-screen filter sheet with three-state chips and a live count (#986, map #985).

const filterSheetMeta = {
  title: 'Design system/Filter sheet',
  parameters: { axe: true, tapTargets: true },
  component: FilterSheet,
  args: {
    open: true,
    onClose: fn(),
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    onChange: fn(),
    resultCount: 1284,
    onApply: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterSheet>

type FilterSheetStory = StoryObj<typeof filterSheetMeta>

export const FilterSheetWithFilters: FilterSheetStory = {
  render: (args) => <filterSheetMeta.component {...args} />,
  parameters: filterSheetMeta.parameters,
  decorators: filterSheetMeta.decorators,
  args: filterSheetMeta.args,
}

/** While the count is on its way, its skeleton holds the button. */
export const FilterSheetCounting: FilterSheetStory = {
  render: (args) => <filterSheetMeta.component {...args} />,
  parameters: filterSheetMeta.parameters,
  decorators: filterSheetMeta.decorators,
  args: { ...filterSheetMeta.args, resultCount: null },
}

export const FilterSheetNothingLeft: FilterSheetStory = {
  render: (args) => <filterSheetMeta.component {...args} />,
  parameters: filterSheetMeta.parameters,
  decorators: filterSheetMeta.decorators,
  args: { ...filterSheetMeta.args, resultCount: 0 },
  play: async () => {
    const sheet = within(document.body).getByRole('dialog', { name: 'Filtros' })
    await expect(
      within(sheet).getByRole('button', {
        name: 'Nenhum filme com esses filtros',
      }),
    ).toBeDisabled()
  },
}

function Live() {
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  return (
    <FilterSheet
      open
      onClose={() => {}}
      groups={SAMPLE_GROUPS}
      filters={filters}
      onChange={setFilters}
      resultCount={filterSample(filters).length}
      onApply={() => {}}
    />
  )
}

/** Including and excluding change the count at once; Limpar tudo empties it. */
export const FilterSheetLiveCount: FilterSheetStory = {
  parameters: filterSheetMeta.parameters,
  args: filterSheetMeta.args,
  decorators: [dark],
  render: () => <Live />,
  play: async () => {
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await expect(
      sheet.getByRole('button', { name: 'Ver 15 filmes' }),
    ).toBeVisible()
    const drama = sheet.getByRole('button', { name: /^Drama/ })
    await userEvent.click(drama)
    await expect(
      sheet.getByRole('button', { name: 'Ver 10 filmes' }),
    ).toBeVisible()
    // A choice inside a sheet shows at once, with no transition (#1178).
    await expect(getComputedStyle(drama).transitionDuration).toBe('0s')
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await userEvent.click(sheet.getByRole('button', { name: /^Terror/ }))
    await expect(
      sheet.getByRole('button', { name: 'Ver 9 filmes' }),
    ).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: 'Limpar tudo' }))
    await expect(
      sheet.getByRole('button', { name: 'Ver 15 filmes' }),
    ).toBeVisible()
  },
}

const PEOPLE = [
  { value: 'Q1', label: 'Fernanda Montenegro' },
  { value: 'Q2', label: 'Fernanda Torres' },
  { value: 'Q3', label: 'Walter Salles' },
]

/** A group too large to list finds its values as she types; a tap on one
 * found includes it, and the parent keeps its name. */
export const FilterSheetWithSearch: FilterSheetStory = {
  render: (args) => <filterSheetMeta.component {...args} />,
  parameters: filterSheetMeta.parameters,
  decorators: filterSheetMeta.decorators,
  args: {
    ...filterSheetMeta.args,
    filters: {},
    groups: [
      ...SAMPLE_GROUPS.slice(0, 1),
      {
        id: 'person',
        title: 'Pessoa',
        options: [],
        search: {
          label: 'Buscar diretor ou ator',
          find: async (text: string) =>
            PEOPLE.filter((p) =>
              p.label.toLowerCase().includes(text.toLowerCase()),
            ),
        },
      },
    ],
    onFound: fn(),
  },
  play: async ({ args }) => {
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.type(
      sheet.getByRole('searchbox', { name: 'Buscar diretor ou ator' }),
      'fernanda',
    )
    await userEvent.click(
      await sheet.findByRole('button', { name: 'Fernanda Torres' }),
    )
    await expect(args.onFound).toHaveBeenCalledWith('person', PEOPLE[1])
    await expect(args.onChange).toHaveBeenCalledWith({
      person: { Q2: 'include' },
    })
  },
}

const filterBandMeta = {
  title: 'Design system/Filter band',
  parameters: { axe: true, tapTargets: true },
  component: FilterBand,
  args: {
    filters: {
      genre: { Drama: 'include', Terror: 'exclude' },
      country: { Brasil: 'include' },
    },
    labelOf: sampleLabel,
    onChange: fn(),
    onOpen: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterBand>

type FilterBandStory = StoryObj<typeof filterBandMeta>

/** A tap on a value takes it out. */
export const FilterBandActive: FilterBandStory = {
  render: (args) => <filterBandMeta.component {...args} />,
  parameters: filterBandMeta.parameters,
  decorators: filterBandMeta.decorators,
  args: filterBandMeta.args,
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Tirar sem Terror' }),
    )
    await expect(args.onChange).toHaveBeenCalledWith({
      genre: { Drama: 'include' },
      country: { Brasil: 'include' },
    })
  },
}

/** The filters that are no list's value have a chip too (#1102). */
export const FilterBandWithOthers: FilterBandStory = {
  render: (args) => <filterBandMeta.component {...args} />,
  parameters: filterBandMeta.parameters,
  decorators: filterBandMeta.decorators,
  args: {
    ...filterBandMeta.args,
    filters: { genre: { Drama: 'include' } },
    others: [
      { key: 'visto', label: 'Não vi' },
      { key: 'nota', label: 'Nota 8+' },
    ],
    onRemoveOther: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Tirar Nota 8+' }),
    )
    await expect(args.onRemoveOther).toHaveBeenCalledWith('nota')
  },
}

export const FilterBandNoneOn: FilterBandStory = {
  render: (args) => <filterBandMeta.component {...args} />,
  parameters: filterBandMeta.parameters,
  decorators: filterBandMeta.decorators,
  args: { ...filterBandMeta.args, filters: {} },
}

export const FilterBandActiveDark: FilterBandStory = {
  render: (args) => <filterBandMeta.component {...args} />,
  parameters: filterBandMeta.parameters,
  args: filterBandMeta.args,
  decorators: [dark],
}

// The filter sheet's groups as a plain form, for the page with no script (#989, map #985): each value a three-way
// radio drawn as the tri-chip (#1294).

const filterFieldsMeta = {
  title: 'Design system/Filter fields',
  parameters: { axe: true, tapTargets: true },
  component: FilterFields,
  args: {
    groups: SAMPLE_GROUPS,
    filters: { genre: { Drama: 'include', Terror: 'exclude' } },
    nameOf: (group: string) => `${group}~`,
  },
  decorators: [
    light,
    (FilterFieldsStory) => (
      <form method="get" action="#">
        <FilterFieldsStory />
      </form>
    ),
  ],
} satisfies Meta<typeof FilterFields>

type FilterFieldsStory = StoryObj<typeof filterFieldsMeta>

/** What is on comes checked; a value never touched sends nothing, and
 * the name brings a value back to "tanto faz". */
export const FilterFieldsWithFilters: FilterFieldsStory = {
  render: (args) => <filterFieldsMeta.component {...args} />,
  parameters: filterFieldsMeta.parameters,
  decorators: filterFieldsMeta.decorators,
  args: filterFieldsMeta.args,
  play: async ({ canvasElement }) => {
    const form = canvasElement.querySelector('form')
    if (form === null) throw new Error('no form')
    const sent = new URLSearchParams(
      [...new FormData(form)].map(([k, v]) => [
        k,
        typeof v === 'string' ? v : v.name,
      ]),
    ).toString()
    await expect(sent).toBe('genre%7EDrama=so&genre%7ETerror=sem')
    const page = within(canvasElement)
    await expect(
      page.getByRole('radio', { name: 'Excluir Terror' }),
    ).toBeChecked()
    // The name is the way back to "tanto faz": its label takes the tap.
    const any = page.getByRole('radio', { name: 'Tanto faz Terror' })
    const label = any.closest('label')
    if (label === null) throw new Error('no label')
    await userEvent.click(label)
    await expect(any).toBeChecked()
  },
}

export const FilterFieldsWithFiltersDark: FilterFieldsStory = {
  render: (args) => <filterFieldsMeta.component {...args} />,
  parameters: filterFieldsMeta.parameters,
  args: filterFieldsMeta.args,
  decorators: [dark],
}

const toastMeta = {
  title: 'Design system/Toast',
  parameters: { axe: true, tapTargets: true },
  component: Toast,
  args: {
    message: 'Filtro tirado.',
    action: 'Desfazer',
    onAction: fn(),
    onClose: fn(),
  },
  decorators: [
    light,
    (ToastStory: () => React.ReactNode) => (
      <ToastRegion>
        <ToastStory />
      </ToastRegion>
    ),
  ],
} satisfies Meta<typeof Toast>

type ToastStory = StoryObj<typeof toastMeta>

/** A polite status with one action. */
export const ToastUndo: ToastStory = {
  render: (args) => <toastMeta.component {...args} />,
  parameters: toastMeta.parameters,
  decorators: toastMeta.decorators,
  args: toastMeta.args,
  play: async ({ args, canvasElement }) => {
    const region = within(canvasElement).getByRole('status')
    await userEvent.click(
      within(region).getByRole('button', { name: 'Desfazer' }),
    )
    await expect(args.onAction).toHaveBeenCalled()
    await userEvent.click(
      within(region).getByRole('button', { name: 'Fechar aviso' }),
    )
    await expect(args.onClose).toHaveBeenCalled()
  },
}

export const ToastDone: ToastStory = {
  render: (args) => <toastMeta.component {...args} />,
  parameters: toastMeta.parameters,
  args: {
    ...toastMeta.args,
    message: 'Nota salva.',
    tone: 'ok',
    action: undefined,
  },
  decorators: [dark],
}
