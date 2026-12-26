import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  Notice,
  Alert,
  PlainNotice,
  POST_FAILED,
  PostFailed,
  EmptyState,
} from './notice'
import { dark, light } from './theme-decorators'
import { Button, PendingLine } from './button'
import { Skeleton, SkeletonText } from './skeleton'
import { Breakable } from './breakable'

export default { title: 'Design system/Notice' } satisfies Meta

const noticeMeta = {
  title: 'Design system/Notice',
  component: Notice,
  args: { children: 'Você segue Ana.', tone: 'ok' },
  parameters: { axe: true },
  decorators: [light],
} satisfies Meta<typeof Notice>

type NoticeStory = StoryObj<typeof noticeMeta>

/** What went through: the check and a polite status. */
export const NoticeOk: NoticeStory = {
  render: (args) => <noticeMeta.component {...args} />,
  parameters: noticeMeta.parameters,
  decorators: noticeMeta.decorators,
  args: noticeMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Você segue Ana.',
    )
  },
}

/** A refusal: the alert mark, read at once. */
export const NoticeAlert: NoticeStory = {
  render: (args) => <noticeMeta.component {...args} />,
  parameters: noticeMeta.parameters,
  decorators: noticeMeta.decorators,
  args: {
    ...noticeMeta.args,
    tone: 'alert',
    children: 'Não deu para mudar agora. Tente de novo daqui a pouco.',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

/** A plain fact about the page. */
export const NoticeInfo: NoticeStory = {
  render: (args) => <noticeMeta.component {...args} />,
  parameters: noticeMeta.parameters,
  decorators: noticeMeta.decorators,
  args: {
    ...noticeMeta.args,
    tone: 'info',
    children: 'Seu Perfil está fechado para os outros.',
  },
}

export const NoticeDark: NoticeStory = {
  render: (args) => <noticeMeta.component {...args} />,
  parameters: noticeMeta.parameters,
  args: noticeMeta.args,
  decorators: [dark],
}

// The alert of a refusal, boxed and as the shell's strip, and the notice of what went through, and the alert of a
// post that got no answer.

const statusMeta = {
  component: Alert,
  args: { children: 'Não deu para salvar: tente de novo.' },
} satisfies Meta<typeof Alert>

type StatusStory = StoryObj<typeof statusMeta>

export const StatusBoxed: StatusStory = {
  render: (args) => <statusMeta.component {...args} />,
  args: statusMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

export const StatusStrip: StatusStory = {
  render: (args) => <statusMeta.component {...args} />,
  args: { ...statusMeta.args, strip: true },
}

export const StatusNoticeOfSuccess: StatusStory = {
  args: statusMeta.args,
  render: () => <PlainNotice>Nota salva.</PlainNotice>,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}

export const StatusPostFailedToConfirm: StatusStory = {
  args: statusMeta.args,
  render: () => <PostFailed failed />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      POST_FAILED,
    )
  },
}

const emptyStateMeta = {
  title: 'Design system/Empty state',
  parameters: { axe: true, tapTargets: true },
  component: EmptyState,
  args: {
    icon: 'filter',
    title: 'Nenhum filme com esses filtros',
    children:
      'Tire um dos filtros acima, ou limpe todos para ver o catálogo inteiro.',
    action: <Button variant="secondary">Limpar filtros</Button>,
  },
  decorators: [light],
} satisfies Meta<typeof EmptyState>

type EmptyStateStory = StoryObj<typeof emptyStateMeta>

export const EmptyStateNoResults: EmptyStateStory = {
  render: (args) => <emptyStateMeta.component {...args} />,
  parameters: emptyStateMeta.parameters,
  decorators: emptyStateMeta.decorators,
  args: emptyStateMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Nenhum filme com esses filtros' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Limpar filtros' }),
    ).toBeVisible()
  },
}

export const EmptyStateNoFriendsDark: EmptyStateStory = {
  render: (args) => <emptyStateMeta.component {...args} />,
  parameters: emptyStateMeta.parameters,
  decorators: [dark],
  args: {
    ...emptyStateMeta.args,
    icon: 'friends',
    title: 'Você ainda não segue ninguém',
    children:
      'Siga quem esteve nas suas Sessões para ver o que elas andam vendo.',
    action: <Button>Encontrar pessoas</Button>,
  },
}

// A line that waits (#995): its shape on screen, its words for the reader.

const pendingLineMeta = {
  component: PendingLine,
  args: { label: 'Carregando mais filmes…' },
  render: (args) => (
    <p role="status" className="text-caption text-fg-2">
      <PendingLine {...args} />
    </p>
  ),
} satisfies Meta<typeof PendingLine>

type PendingLineStory = StoryObj<typeof pendingLineMeta>

export const PendingLineInAStatus: PendingLineStory = {
  args: pendingLineMeta.args,
  render: pendingLineMeta.render,
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole('status')
    await expect(status.textContent).toBe('Carregando mais filmes…')
  },
}

export const PendingLineWide: PendingLineStory = {
  render: pendingLineMeta.render,
  args: { ...pendingLineMeta.args, width: '14rem' },
}

const skeletonMeta = {
  title: 'Design system/Skeleton',
  parameters: { axe: true },
  component: Skeleton,
  args: { className: 'h-11 w-40 rounded-md' },
  decorators: [light],
} satisfies Meta<typeof Skeleton>

type SkeletonStory = StoryObj<typeof skeletonMeta>

/** Hidden from the screen reader: who waits says so in words. */
export const SkeletonBlock: SkeletonStory = {
  render: (args) => <skeletonMeta.component {...args} />,
  parameters: skeletonMeta.parameters,
  decorators: skeletonMeta.decorators,
  args: skeletonMeta.args,
  play: async ({ canvasElement }) => {
    const block = canvasElement.querySelector('[aria-hidden="true"]')
    await expect(block).not.toBeNull()
  },
}

export const SkeletonLines: SkeletonStory = {
  parameters: skeletonMeta.parameters,
  args: skeletonMeta.args,
  decorators: [dark],
  render: () => (
    <div className="text-body-m">
      <SkeletonText width="100%" />
      <SkeletonText width="92%" />
      <SkeletonText width="40%" />
    </div>
  ),
}

// A file name in a narrow column: the import's files and the queue's Nota lines (#1363).

const breakableMeta = {
  component: Breakable,
  args: {
    text: '4 estrelas · da planilha minhas_notas_do_letterboxd-2024.csv',
  },
  decorators: [
    (BreakableStory) => (
      <div className="w-[180px] rounded-md border border-line bg-raised p-3 text-title-s">
        <BreakableStory />
      </div>
    ),
  ],
} satisfies Meta<typeof Breakable>

type BreakableStory = StoryObj<typeof breakableMeta>

/** The name wraps after a separator, each part whole, the text the same. */
export const BreakableAtSeparators: BreakableStory = {
  render: (args) => <breakableMeta.component {...args} />,
  decorators: breakableMeta.decorators,
  args: breakableMeta.args,
  play: async ({ canvasElement }) => {
    const text = canvasElement.querySelector('span')!
    await expect(text.textContent).toBe(
      '4 estrelas · da planilha minhas_notas_do_letterboxd-2024.csv',
    )
    await expect(text.querySelectorAll('wbr').length).toBe(5)
  },
}
