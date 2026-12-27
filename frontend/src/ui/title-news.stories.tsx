import type { Meta, StoryObj } from '@storybook/react-vite'
import { TITLE_NEWS } from '@filmes/finder/news-headlines'
import { expect, fn } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { NEWS } from './title-news.fixture'
import { TitleNews, type LoadNews } from './title-news'

// Notícias on a film's page (#3850): closed until she opens it, then the Guardian's headlines with the warning over
// them. With none to offer, the page has no section (`Screens/Filme`).

const meta = {
  title: 'Title page/Notícias',
  component: TitleNews,
  args: { id: 'tt9000101', load: fn<LoadNews>(async () => NEWS) },
} satisfies Meta<typeof TitleNews>
export default meta
type Story = StoryObj<typeof meta>

/** The Guardian is asked only when she opens it. */
export const Closed: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText('Notícias')).toBeVisible()
    await expect(args.load).not.toHaveBeenCalled()
  },
}

const opened: Story['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByText('Notícias'))
}

export const Open: Story = {
  play: async (context) => {
    const { args, canvas } = context
    await opened(context)
    const link = await canvas.findByRole('link', {
      name: 'The Sand Lighthouse review – a slow burn',
    })
    await expect(args.load).toHaveBeenCalledTimes(1)
    await expect(args.load).toHaveBeenCalledWith('tt9000101')
    await expect(link).toHaveAttribute('lang', 'en')
    await expect(link).toHaveAttribute('href', NEWS[1]!.url)
    const warning = canvas.getByText(new RegExp(TITLE_NEWS.warning))
    await expect(
      warning.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // One of the two logos, by the theme.
    await expect(
      canvas.getAllByRole('img', { name: 'Powered by The Guardian' }),
    ).toHaveLength(1)
  },
}

export const Dark: Story = { decorators: [dark], play: Open.play }

/** The Guardian had nothing, did not answer, or the day's limit passed. */
export const Nothing: Story = {
  args: { load: fn<LoadNews>(async () => []) },
  play: async (context) => {
    await opened(context)
    await expect(await context.canvas.findByText(TITLE_NEWS.none)).toBeVisible()
  },
}

/** The site's own server failed: closing and opening asks again. */
export const Failed: Story = {
  args: { load: fn<LoadNews>(async () => null) },
  play: async (context) => {
    const { args, canvas, userEvent } = context
    await opened(context)
    await expect(await canvas.findByText(TITLE_NEWS.failed)).toBeVisible()
    await userEvent.click(canvas.getByText('Notícias'))
    await userEvent.click(canvas.getByText('Notícias'))
    await expect(args.load).toHaveBeenCalledTimes(2)
  },
}
