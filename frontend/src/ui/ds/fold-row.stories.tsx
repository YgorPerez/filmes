import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within, fn, waitFor } from 'storybook/test'
import { FoldRow, FoldSection, RowMenu, LinkList } from './fold-row'
import { MENU_ROW } from './button-class'
import { RowArrow } from './row-arrow'
import { dark, light } from './theme-decorators'
import { LoadMore, VirtualGrid } from './virtual-grid'

export default { title: 'Design system/FoldRow' } satisfies Meta

// A fold with no box, inside a slip: "Ou envie o ZIP do Trakt" on the import page (#274).

const foldRowMeta = {
  component: FoldRow,
  args: {
    summary: 'Ou envie o ZIP do Trakt',
    children: <p className="text-evidence">Envie o ZIP aqui, sem abrir.</p>,
  },
  decorators: [
    (FoldRowStory) => (
      <div className="flex max-w-[480px] flex-col gap-xl rounded-card border border-rule bg-surface p-xl">
        <p className="text-meta text-ink-2">
          Conecte a conta e o Finder lê sozinho.
        </p>
        <FoldRowStory />
      </div>
    ),
  ],
} satisfies Meta<typeof FoldRow>

type FoldRowStory = StoryObj<typeof foldRowMeta>

/** Closed, the row says what it holds and draws a +; a tap opens it and
 * the + turns into a ×. It is no box: no border of its own but the rule
 * above. */
export const FoldRowClosed: FoldRowStory = {
  render: (args) => <foldRowMeta.component {...args} />,
  decorators: foldRowMeta.decorators,
  args: foldRowMeta.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const summary = canvas.getByText('Ou envie o ZIP do Trakt')
    const fold = summary.closest('details')!
    await expect(
      canvas.getByText('Envie o ZIP aqui, sem abrir.'),
    ).not.toBeVisible()
    await expect(getComputedStyle(fold).borderLeftWidth).toBe('0px')
    await expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
    await userEvent.click(summary)
    await expect(canvas.getByText('Envie o ZIP aqui, sem abrir.')).toBeVisible()
    await expect(fold.open).toBe(true)
  },
}

/** Open from the start: what it holds came back refused. A fold inside it
 * stays closed. */
export const FoldRowOpenWithANestedFold: FoldRowStory = {
  render: (args) => <foldRowMeta.component {...args} />,
  decorators: foldRowMeta.decorators,
  args: {
    ...foldRowMeta.args,
    open: true,
    children: (
      <FoldRow summary="Ler outro perfil">
        <p>O campo do perfil.</p>
      </FoldRow>
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const inner = canvas.getByText('Ler outro perfil')
    await expect(inner).toBeVisible()
    await expect(inner.closest('details')!.open).toBe(false)
    await expect(canvas.getByText('O campo do perfil.')).not.toBeVisible()
  },
}

// A section card, open by default (#1044), that a tap on its head folds: the Casa's Serviços, Coleção and
// Estatísticas.

const foldSectionMeta = {
  component: FoldSection,
  args: {
    id: 'servicos',
    title: 'Serviços',
    summary: 'Netflix, Globoplay',
    children: (
      <p className="text-meta text-ink-2">Os streamings que a Casa tem.</p>
    ),
  },
  decorators: [
    (FoldSectionStory) => (
      <div className="max-w-[720px]">
        <FoldSectionStory />
      </div>
    ),
  ],
} satisfies Meta<typeof FoldSection>

type FoldSectionStory = StoryObj<typeof foldSectionMeta>

/** Folded, it is still a region named by its title, with what it holds
 * under it; a tap on the head opens it. */
export const FoldSectionFolded: FoldSectionStory = {
  render: (args) => <foldSectionMeta.component {...args} />,
  decorators: foldSectionMeta.decorators,
  args: { ...foldSectionMeta.args, open: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = canvas.getByRole('region', { name: 'Serviços' })
    await expect(region).toHaveTextContent('Netflix, Globoplay')
    const body = canvas.getByText('Os streamings que a Casa tem.')
    await expect(body).not.toBeVisible()
    const head = canvas.getByText('Serviços').closest('summary')!
    await expect(head.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await userEvent.click(head)
    await expect(body).toBeVisible()
  },
}

/** Open, the default (#1044). */
export const FoldSectionOpen: FoldSectionStory = {
  render: (args) => <foldSectionMeta.component {...args} />,
  decorators: foldSectionMeta.decorators,
  args: foldSectionMeta.args,
}

/** No card: its insides are cards of their own. */
export const FoldSectionBare: FoldSectionStory = {
  render: (args) => <foldSectionMeta.component {...args} />,
  decorators: foldSectionMeta.decorators,
  args: {
    ...foldSectionMeta.args,
    id: 'estatisticas',
    title: 'Estatísticas da Casa',
    boxed: false,
  },
}

// The ⋯ of a list's row (#1368): closed, then open with its rows.

const rowMenuMeta = {
  component: RowMenu,
  args: {
    label: 'Mais sobre O Farol de Areia',
    children: (
      <>
        <a href="#editar" className={MENU_ROW}>
          Editar
        </a>
        <a href="#curtidas" className={MENU_ROW}>
          Curtidas e comentários
        </a>
      </>
    ),
  },
  decorators: [
    (RowMenuStory) => (
      <div className="flex justify-end p-4 pb-40">
        <RowMenuStory />
      </div>
    ),
  ],
} satisfies Meta<typeof RowMenu>

type RowMenuStory = StoryObj<typeof rowMenuMeta>

export const RowMenuClosed: RowMenuStory = {
  render: (args) => <rowMenuMeta.component {...args} />,
  decorators: rowMenuMeta.decorators,
  args: rowMenuMeta.args,
}

/** The ⋯ opens its rows. */
export const RowMenuOpen: RowMenuStory = {
  render: (args) => <rowMenuMeta.component {...args} />,
  decorators: rowMenuMeta.decorators,
  args: rowMenuMeta.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByLabelText('Mais sobre O Farol de Areia'))
    const edit = await within(canvasElement.ownerDocument.body).findByRole(
      'link',
      { name: 'Editar' },
    )
    await waitFor(() => expect(edit).toBeVisible())
  },
}

// The arrow at the end of a row that leads to another page.

const rowArrowMeta = { component: RowArrow } satisfies Meta<typeof RowArrow>

type RowArrowStory = StoryObj<typeof rowArrowMeta>

export const RowArrowInARow: RowArrowStory = {
  render: () => (
    <a href="#pessoas" className="flex items-center justify-between gap-sm">
      Pessoas
      <RowArrow />
    </a>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Pessoas' }),
    ).toBeVisible()
  },
}

const linkListMeta = {
  title: 'Design system/Link list',
  component: LinkList,
  args: {
    title: 'Seu gosto',
    items: [
      {
        href: '#gosto',
        label: 'Meu gosto',
        hint: 'Vetos e o que você declarou',
      },
      {
        href: '#notas',
        label: 'Notas',
        hint: 'Dar notas aos filmes que você viu',
        aside: '12',
      },
      { href: '#diario', label: 'Diário' },
    ],
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof LinkList>

type LinkListStory = StoryObj<typeof linkListMeta>

/** Each row is one link, named by its label and its line. */
export const LinkListRows: LinkListStory = {
  render: (args) => <linkListMeta.component {...args} />,
  parameters: linkListMeta.parameters,
  decorators: linkListMeta.decorators,
  args: linkListMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { name: 'Seu gosto' })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Notas/ })).toHaveAttribute(
      'href',
      '#notas',
    )
    await expect(page.getAllByRole('link')).toHaveLength(3)
  },
}

export const LinkListDark: LinkListStory = {
  render: (args) => <linkListMeta.component {...args} />,
  parameters: linkListMeta.parameters,
  args: linkListMeta.args,
  decorators: [dark],
}

/** With no heading, the rows alone. */
export const LinkListUntitled: LinkListStory = {
  render: (args) => <linkListMeta.component {...args} />,
  parameters: linkListMeta.parameters,
  decorators: linkListMeta.decorators,
  args: { ...linkListMeta.args, title: undefined },
}

const loadMoreMeta = {
  title: 'Design system/Load more',
  component: LoadMore,
  args: {
    loading: false,
    failed: false,
    onMore: fn(),
    words: {
      more: 'Mais filmes',
      loading: 'Carregando mais filmes',
      failed: 'Não deu para trazer mais filmes.',
      retry: 'Tentar de novo',
    },
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof LoadMore>

type LoadMoreStory = StoryObj<typeof loadMoreMeta>

export const LoadMoreReady: LoadMoreStory = {
  render: (args) => <loadMoreMeta.component {...args} />,
  parameters: loadMoreMeta.parameters,
  decorators: loadMoreMeta.decorators,
  args: loadMoreMeta.args,
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Mais filmes' }),
    )
    await expect(args.onMore).toHaveBeenCalledOnce()
  },
}

/** The next page on its way: the cards' skeletons where it will land. */
export const LoadMoreLoading: LoadMoreStory = {
  render: (args) => <loadMoreMeta.component {...args} />,
  parameters: loadMoreMeta.parameters,
  decorators: loadMoreMeta.decorators,
  args: { ...loadMoreMeta.args, loading: true },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      'Carregando mais filmes',
    )
    await userEvent.click(page.getByRole('button', { name: 'Mais filmes' }))
    await expect(args.onMore).not.toHaveBeenCalled()
  },
}

export const LoadMoreFailed: LoadMoreStory = {
  render: (args) => <loadMoreMeta.component {...args} />,
  parameters: loadMoreMeta.parameters,
  args: { ...loadMoreMeta.args, failed: true },
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status')).toHaveTextContent(
      'Não deu para trazer mais filmes.',
    )
    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeVisible()
  },
}

// A long grid that scrolls with the page (#894): only the rows near the screen are drawn, and the end asks for more.

const ITEMS = Array.from({ length: 600 }, (_, i) => `Filme ${i + 1}`)

const virtualGridMeta = {
  component: VirtualGrid<string>,
  args: {
    items: ITEMS,
    keyOf: (item: string) => item,
    renderItem: (item: string) => (
      <div className="flex aspect-[2/3] items-center justify-center rounded-case bg-surface-2 text-meta">
        {item}
      </div>
    ),
    columns: [
      { from: 0, count: 3 },
      { from: 560, count: 4 },
    ],
    estimateRow: 200,
    label: 'Filmes',
    className: 'grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4',
    onEnd: fn(),
  },
  decorators: [
    (VirtualGridStory: () => React.ReactNode) => (
      <div className="p-lg">
        <VirtualGridStory />
      </div>
    ),
  ],
} satisfies Meta<typeof VirtualGrid<string>>

type VirtualGridStory = StoryObj<typeof virtualGridMeta>

/** Six hundred films, but only the first rows on the page; the list keeps
 * its whole height, and the end is far. */
export const VirtualGridFirstRows: VirtualGridStory = {
  render: (args) => <virtualGridMeta.component {...args} />,
  decorators: virtualGridMeta.decorators,
  args: virtualGridMeta.args,
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem').length).toBeLessThan(100),
    )
    await expect(within(list).getByText('Filme 1')).toBeVisible()
    await expect(list.getBoundingClientRect().height).toBeGreaterThan(10_000)
    await expect(args.onEnd).not.toHaveBeenCalled()
  },
}

/** Scrolled to the bottom: the last films are drawn, the first are not,
 * and the end asks for more. */
export const VirtualGridAtTheEnd: VirtualGridStory = {
  render: (args) => <virtualGridMeta.component {...args} />,
  decorators: virtualGridMeta.decorators,
  args: virtualGridMeta.args,
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    window.scrollTo(0, document.documentElement.scrollHeight)
    await waitFor(() =>
      expect(within(list).getByText('Filme 600')).toBeInTheDocument(),
    )
    await expect(within(list).queryByText('Filme 1')).toBeNull()
    await waitFor(() => expect(args.onEnd).toHaveBeenCalled())
    window.scrollTo(0, 0)
  },
}

/** A short list: every item, and the end is already in sight. */
export const VirtualGridShort: VirtualGridStory = {
  render: (args) => <virtualGridMeta.component {...args} />,
  decorators: virtualGridMeta.decorators,
  args: { ...virtualGridMeta.args, items: ITEMS.slice(0, 5) },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    await expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    await waitFor(() => expect(args.onEnd).toHaveBeenCalled())
  },
}
