import {
  QueryClient,
  QueryClientProvider,
  type QueryClientConfig,
} from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ReactNode } from 'react'
import { expect, fn, screen, waitFor, within } from 'storybook/test'
import type { BrowserTranslator } from './browser-translator'
import { dark } from './ds/theme-decorators'
import { OutsideReviews } from './outside-reviews'
import type { LoadOutsideReviews } from './outside-reviews-query'
import {
  ARABIC_REVIEW,
  LONG_REVIEW,
  OUTSIDE,
  SPOILER_REVIEW,
} from './outside-reviews.fixture'

// The reviews from Trakt on a title's page (#3833, #4536): the rail, one whole in its sheet, a spoiler, none, slow and
// failed. Then its translation (#3847), by a translator made here: these stories never reach the browser's.

/** As the app's, which tries a read that failed again. */
const RETRIES: QueryClientConfig = {
  defaultOptions: { queries: { retry: 2, retryDelay: 0 } },
}

/** Each story reads its own. */
function OwnReads({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient(RETRIES))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const meta = {
  title: 'Title page/Resenhas do Trakt',
  component: OutsideReviews,
  decorators: [
    (Story) => (
      <OwnReads>
        <Story />
      </OwnReads>
    ),
    dark,
  ],
  parameters: { axe: true },
  args: {
    id: 'tt9000101',
    names: ['Sand Lighthouse'],
    load: async () => OUTSIDE,
    translator: null,
  },
} satisfies Meta<typeof OutsideReviews>
export default meta
type Story = StoryObj<typeof OutsideReviews>
type Play = Parameters<NonNullable<Story['play']>>[0]

/** Opens the card of `author`; the whole one is in the sheet. */
const open = async ({ canvas, userEvent }: Play, author = 'Sample Long') => {
  await userEvent.click(
    await canvas.findByRole('button', { name: new RegExp(author) }),
  )
  return within(
    await screen.findByRole('dialog', { name: `Resenha de ${author}` }),
  )
}

const asked = fn<LoadOutsideReviews>(async () => OUTSIDE)

/** The cards: the stars in words, the author, the text in its language and
 * the day; none has the text of a spoiler. */
export const Rail: Story = {
  // Not the sheet's: a link in the text is as tall as its line.
  parameters: { tapTargets: true },
  args: { load: asked },
  play: async ({ canvas }) => {
    asked.mockClear()
    const cards = await canvas.findAllByRole('button', {
      name: /sample/i,
    })
    await expect(cards).toHaveLength(3)
    const [long, twist, portuguese] = cards.map((card) => within(card))
    await expect(
      long!.getByRole('img', { name: '4 de 5 estrelas' }),
    ).toBeVisible()
    await expect(long!.getByText('12 mar 2025')).toBeVisible()
    await expect(twist!.queryByRole('img')).toBeNull()
    await expect(twist!.getByText('Tem spoiler')).toBeVisible()
    await expect(
      portuguese!.getByText('Um filme lento, e cada minuto vale a pena.'),
    ).toHaveAttribute('lang', 'pt')
    await expect(document.body.innerHTML).not.toMatch(
      /Nobody lives|never there/,
    )
  },
}

/** Whole at once, then the spoiler in it. */
export const Long: Story = {
  args: { load: async () => [LONG_REVIEW] },
  play: async (play) => {
    const sheet = await open(play)
    await expect(
      sheet.getByRole('link', { name: 'the island’s page' }),
    ).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc')
    await expect(
      sheet.getByRole('link', { name: 'Abrir no Trakt: Sample Long' }),
    ).toHaveAttribute('href', 'https://trakt.tv/comments/1')
    await expect(document.body.innerHTML).not.toContain('never there')
    await play.userEvent.click(
      sheet.getByRole('button', { name: 'Mostrar spoilers do texto' }),
    )
    const text = sheet.getByText(/The keeper was never there/)
    await expect(text.closest('[lang]')).toHaveFocus()
    await play.userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await waitFor(() =>
      expect(
        play.canvas.getByRole('button', { name: /Sample Long/ }),
      ).toHaveFocus(),
    )
  },
}

/** Not in the page until she taps the card. */
export const Spoiler: Story = {
  args: { load: async () => [SPOILER_REVIEW] },
  play: async (play) => {
    await play.canvas.findByText('Mostrar spoiler')
    await expect(document.body.innerHTML).not.toContain('Nobody lives')
    const sheet = await open(play, 'sample_twist')
    await expect(sheet.getByText(/Nobody lives/)).toBeVisible()
  },
}

export const RightToLeft: Story = {
  args: { load: async () => [ARABIC_REVIEW, LONG_REVIEW] },
  play: async (play) => {
    const card = await play.canvas.findByText(/^Sand Lighthouse/)
    await expect(getComputedStyle(card).direction).toBe('rtl')
    await expect(
      getComputedStyle(play.canvas.getByText(/^The lighthouse/)).direction,
    ).toBe('ltr')
    const sheet = await open(play, 'sample_arabic')
    await expect(
      getComputedStyle(sheet.getByText(/^Sand Lighthouse/)).direction,
    ).toBe('rtl')
  },
}

const gone = async ({ canvas }: Play) =>
  waitFor(() => expect(canvas.queryByText('Resenhas do Trakt')).toBeNull())

export const None: Story = {
  args: { load: async () => [] },
  play: gone,
}

export const Slow: Story = {
  args: { load: () => new Promise(() => undefined) },
}

const fails = fn<LoadOutsideReviews>()

/** No empty rail, and one attempt. */
export const Failed: Story = {
  args: { load: fails },
  play: async (play) => {
    // Storybook clears the mocks before each story.
    fails.mockResolvedValue(null)
    await gone(play)
    await expect(fails).toHaveBeenCalledOnce()
  },
}

const PORTUGUESE: Readonly<Record<string, string>> = {
  lighthouse: 'farol',
  enough: 'basta',
  'the island’s page': 'a página da ilha',
  'The lighthouse is the only thing on screen for ten minutes, and it is enough.':
    'O farol é a única coisa na tela por dez minutos, e basta.',
  'I expected a ghost story. What I got is a film about keeping a job nobody checks. The last act turns on one shot.':
    'Eu esperava uma história de fantasma. O que recebi é um filme sobre manter um trabalho que ninguém confere. O último ato gira em torno de um plano.',
  'The keeper was never there.': 'O faroleiro nunca esteve lá.',
  '"Log it, and light it."': '"Anote e acenda."',
  'More on the island’s page.': 'Mais sobre a página da ilha.',
  'Nobody lives on that island at all.': 'Ninguém mora naquela ilha.',
}

/** A browser that does English to Portuguese alone. */
const translating = (
  create: BrowserTranslator['create'] = async () => ({
    translate: async (text) => PORTUGUESE[text] ?? Promise.reject(new Error()),
    destroy: () => undefined,
  }),
): BrowserTranslator => ({
  availability: async ({ sourceLanguage, targetLanguage }) =>
    sourceLanguage === 'en' && targetLanguage === 'pt-BR'
      ? 'downloadable'
      : 'unavailable',
  create,
})

type Sheet = Awaited<ReturnType<typeof open>>

const press = async (sheet: Sheet, { userEvent }: Play, name: string) =>
  userEvent.click(await sheet.findByRole('button', { name }))

/** Only on one in another language. */
export const TranslationOffered: Story = {
  args: {
    load: async () => [...OUTSIDE, ARABIC_REVIEW],
    translator: translating(),
  },
  play: async (play) => {
    const { canvas, userEvent } = play
    const long = await open(play)
    await long.findByRole('button', { name: 'Traduzir' })
    await userEvent.click(long.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await canvas.findByText('sample_arabic')
    const arabic = await open(play, 'sample_arabic')
    await expect(arabic.queryByText(/tradu/i)).toBeNull()
  },
}

/** A browser with no translator says nothing of it. */
export const TranslationNotAvailable: Story = {
  args: {
    load: async () => [LONG_REVIEW],
    translator: {
      ...translating(),
      availability: async () => 'unavailable',
    },
  },
  play: async (play) => {
    const sheet = await open(play)
    await sheet.findByText('Abrir no Trakt')
    await expect(sheet.queryByText(/tradu/i)).toBeNull()
  },
}

/** She reads on in the original while it comes. */
export const TranslationPreparing: Story = {
  args: {
    load: async () => [LONG_REVIEW],
    translator: translating(() => new Promise(() => undefined)),
  },
  play: async (play) => {
    const sheet = await open(play)
    await press(sheet, play, 'Traduzir')
    await expect(sheet.getByRole('status')).toHaveTextContent(
      'Preparando a tradução…',
    )
    await expect(sheet.getByText(/^I expected/)).toBeVisible()
  },
}

/** The spoiler in it stays closed until she opens it. */
export const Translated: Story = {
  args: { load: async () => [LONG_REVIEW], translator: translating() },
  play: async (play) => {
    const sheet = await open(play)
    await press(sheet, play, 'Traduzir')
    const word = await sheet.findByText('farol')
    await expect(word).toHaveProperty('tagName', 'STRONG')
    await expect(word.closest('[lang]')).toHaveAttribute('lang', 'pt-BR')
    await expect(sheet.getByRole('status')).toHaveTextContent(
      'Tradução automática',
    )
    await expect(
      sheet.getByRole('button', { name: 'Mostrar original' }),
    ).toHaveFocus()
    await expect(
      sheet.getByRole('link', { name: 'a página da ilha' }),
    ).toHaveAttribute('href', 'https://example.org/island')
    await expect(sheet.getByText(/\[spoiler\]/)).toBeVisible()
    await expect(document.body.innerHTML).not.toContain('nunca esteve')
    await press(sheet, play, 'Mostrar spoilers do texto')
    await expect(sheet.getByText(/nunca esteve lá/)).toBeVisible()
  },
}

/** Back in place. */
export const TranslationOriginal: Story = {
  args: { load: async () => [SPOILER_REVIEW], translator: translating() },
  play: async (play) => {
    const sheet = await open(play, 'sample_twist')
    await press(sheet, play, 'Traduzir')
    await sheet.findByText('Ninguém mora naquela ilha.')
    await press(sheet, play, 'Mostrar original')
    const text = sheet.getByText('Nobody lives on that island at all.')
    await expect(text.closest('[lang]')).toHaveAttribute('lang', 'en')
    await expect(sheet.getByRole('status')).toBeEmptyDOMElement()
    await press(sheet, play, 'Mostrar tradução')
    await expect(sheet.getByText('Ninguém mora naquela ilha.')).toBeVisible()
  },
}

const createFails = fn<BrowserTranslator['create']>()

/** The original stays, and she may try again. */
export const TranslationFailed: Story = {
  args: {
    load: async () => [LONG_REVIEW],
    translator: translating(createFails),
  },
  play: async (play) => {
    createFails.mockRejectedValue(new DOMException('', 'NetworkError'))
    const sheet = await open(play)
    await press(sheet, play, 'Traduzir')
    await sheet.findByText(/A tradução não funcionou\./)
    await expect(sheet.getByText('lighthouse')).toBeVisible()
    await press(sheet, play, 'Traduzir')
    await expect(createFails).toHaveBeenCalledTimes(2)
  },
}

/** What the phone's app opens in Chrome (#4360): the model may be still to
 * come, and nothing is translated until she asks. */
export const TranslationDownloads: Story = {
  args: { load: async () => [LONG_REVIEW], translator: translating() },
  play: async (play) => {
    const sheet = await open(play)
    await sheet.findByRole('button', { name: 'Traduzir' })
    await expect(sheet.getByText(/pode baixar o idioma/)).toBeVisible()
    await expect(sheet.getByRole('status')).toBeEmptyDOMElement()
    await press(sheet, play, 'Traduzir')
    await sheet.findByText('farol')
    await expect(sheet.queryByText(/pode baixar o idioma/)).toBeNull()
  },
}

const createWaits = fn<BrowserTranslator['create']>()

/** Closing the sheet gives it up, and it opens again in the original. */
export const ClosedWhileTranslating: Story = {
  args: {
    load: async () => [LONG_REVIEW],
    translator: translating(createWaits),
  },
  play: async (play) => {
    createWaits.mockReturnValue(new Promise(() => undefined))
    const sheet = await open(play)
    await press(sheet, play, 'Traduzir')
    const { signal } = createWaits.mock.calls[0]![0]
    await expect(signal.aborted).toBe(false)
    await play.userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(signal.aborted).toBe(true))
    const again = await open(play)
    await again.findByRole('button', { name: 'Traduzir' })
    await expect(again.getByRole('status')).toBeEmptyDOMElement()
  },
}
