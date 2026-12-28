import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import type { BrowserTranslator } from './browser-translator'
import { dark } from './ds/theme-decorators'
import { OutsideReviews, type LoadOutsideReviews } from './outside-reviews'
import {
  ARABIC_REVIEW,
  LONG_REVIEW,
  OUTSIDE,
  SPOILER_REVIEW,
} from './outside-reviews.fixture'

// The reviews from Trakt on a title's page (#3833): closed, several, a long
// one, a spoiler, none, slow and failed. Then its translation (#3847), by a
// translator made here: these stories never reach the browser's.

const meta = {
  title: 'Title page/Resenhas do Trakt',
  component: OutsideReviews,
  decorators: [dark],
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

const open = async ({ canvas, userEvent }: Play) =>
  userEvent.click(canvas.getByText('Resenhas do Trakt'))

const asked = fn<LoadOutsideReviews>(async () => OUTSIDE)

/** Nothing is asked until she opens it, and then once. */
export const Closed: Story = {
  args: { load: asked },
  play: async (play) => {
    asked.mockClear()
    await expect(asked).not.toHaveBeenCalled()
    await open(play)
    await play.canvas.findByText('Sample Long')
    await open(play)
    await open(play)
    await expect(asked).toHaveBeenCalledTimes(1)
    await open(play)
  },
}

export const Several: Story = {
  play: async (play) => {
    const { canvas } = play
    await open(play)
    await expect(
      await canvas.findByText('Um filme lento, e cada minuto vale a pena.'),
    ).toHaveProperty('parentElement.lang', 'pt')
    await expect(
      canvas.getByRole('link', { name: 'Abrir no Trakt: Sample Long' }),
    ).toHaveAttribute('href', 'https://trakt.tv/comments/1')
  },
}

/** Its start, then the text, then the spoiler in it. */
export const Long: Story = {
  args: { load: async () => [LONG_REVIEW] },
  play: async (play) => {
    const { canvas, canvasElement, userEvent } = play
    await open(play)
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Ler mais: Sample Long' }),
    )
    await expect(
      canvas.getByRole('link', { name: 'the island’s page' }),
    ).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc')
    await expect(canvasElement.innerHTML).not.toContain('never there')
    await userEvent.click(
      canvas.getByRole('button', {
        name: 'Mostrar spoilers do texto: Sample Long',
      }),
    )
    const text = canvas.getByText(/The keeper was never there/)
    await expect(text.closest('[lang]')).toHaveFocus()
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

/** Not in the page until she asks. */
export const Spoiler: Story = {
  args: { load: async () => [SPOILER_REVIEW] },
  play: async (play) => {
    const { canvas, canvasElement, userEvent } = play
    await open(play)
    const show = await canvas.findByRole('button', {
      name: 'Mostrar spoiler: sample_twist',
    })
    await expect(canvasElement.innerHTML).not.toContain('Nobody lives')
    await userEvent.click(show)
    await expect(canvas.getByText(/Nobody lives/)).toBeVisible()
  },
}

export const RightToLeft: Story = {
  args: { load: async () => [ARABIC_REVIEW, LONG_REVIEW] },
  play: async (play) => {
    const { canvas } = play
    await open(play)
    const side = async (words: RegExp) =>
      getComputedStyle(await canvas.findByText(words)).direction
    await expect(await side(/^Sand Lighthouse/)).toBe('rtl')
    await expect(await side(/^The lighthouse/)).toBe('ltr')
  },
}

export const None: Story = {
  args: { load: async () => [] },
  play: async (play) => {
    await open(play)
    await play.canvas.findByText('Ninguém escreveu sobre este título no Trakt.')
  },
}

export const Slow: Story = {
  args: { load: () => new Promise(() => undefined) },
  play: open,
}

const failsOnce = fn<LoadOutsideReviews>(async () => OUTSIDE)

/** Closing and opening asks again. */
export const Failed: Story = {
  args: { load: failsOnce },
  play: async (play) => {
    // Storybook clears the mocks before each story.
    failsOnce.mockResolvedValueOnce(null)
    await open(play)
    await play.canvas.findByText('As resenhas do Trakt não abriram.')
    await open(play)
    await open(play)
    await play.canvas.findByText('Sample Long')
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

const press = async ({ canvas, userEvent }: Play, name: string) =>
  userEvent.click(await canvas.findByRole('button', { name }))

/** Only the one in English, and not the one closed whole. */
export const TranslationOffered: Story = {
  args: {
    load: async () => [...OUTSIDE, ARABIC_REVIEW],
    translator: translating(),
  },
  play: async (play) => {
    await open(play)
    await play.canvas.findByRole('button', { name: 'Traduzir: Sample Long' })
    await expect(
      play.canvas.getAllByRole('button', { name: /^Traduzir/ }),
    ).toHaveLength(1)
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
    await open(play)
    await play.canvas.findByText('Sample Long')
    await expect(play.canvas.queryByText(/tradu/i)).toBeNull()
  },
}

/** She reads on in the original while it comes. */
export const TranslationPreparing: Story = {
  args: {
    load: async () => [LONG_REVIEW],
    translator: translating(() => new Promise(() => undefined)),
  },
  play: async (play) => {
    await open(play)
    await press(play, 'Traduzir: Sample Long')
    await expect(play.canvas.getByRole('status')).toHaveTextContent(
      'Preparando a tradução…',
    )
    await press(play, 'Ler mais: Sample Long')
    await expect(play.canvas.getByText(/^I expected/)).toBeVisible()
  },
}

/** The spoiler in it stays closed until she opens it. */
export const Translated: Story = {
  args: { load: async () => [LONG_REVIEW], translator: translating() },
  play: async (play) => {
    const { canvas, canvasElement } = play
    await open(play)
    await press(play, 'Traduzir: Sample Long')
    const start = await canvas.findByText(/^O farol é a única coisa/)
    await expect(start.closest('[lang]')).toHaveAttribute('lang', 'pt-BR')
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Tradução automática',
    )
    await expect(
      canvas.getByRole('button', { name: 'Mostrar original: Sample Long' }),
    ).toHaveFocus()
    await press(play, 'Ler mais: Sample Long')
    await expect(canvas.getByText('farol')).toHaveProperty('tagName', 'STRONG')
    await expect(
      canvas.getByRole('link', { name: 'a página da ilha' }),
    ).toHaveAttribute('href', 'https://example.org/island')
    await expect(canvas.getByText(/\[spoiler\]/)).toBeVisible()
    await expect(canvasElement.innerHTML).not.toContain('nunca esteve')
    await press(play, 'Mostrar spoilers do texto: Sample Long')
    await expect(canvas.getByText(/nunca esteve lá/)).toBeVisible()
  },
}

/** Back in place, and what she opened stays open. */
export const TranslationOriginal: Story = {
  args: { load: async () => [SPOILER_REVIEW], translator: translating() },
  play: async (play) => {
    const { canvas } = play
    await open(play)
    await press(play, 'Mostrar spoiler: sample_twist')
    await press(play, 'Traduzir: sample_twist')
    await canvas.findByText('Ninguém mora naquela ilha.')
    await press(play, 'Mostrar original: sample_twist')
    const text = canvas.getByText('Nobody lives on that island at all.')
    await expect(text.closest('[lang]')).toHaveAttribute('lang', 'en')
    await expect(canvas.getByRole('status')).toBeEmptyDOMElement()
    await press(play, 'Mostrar tradução: sample_twist')
    await expect(canvas.getByText('Ninguém mora naquela ilha.')).toBeVisible()
    await press(play, 'Mostrar original: sample_twist')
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
    await open(play)
    await press(play, 'Traduzir: Sample Long')
    await play.canvas.findByText(/A tradução não funcionou\./)
    await expect(play.canvas.getByText(/^The lighthouse/)).toBeVisible()
    await press(play, 'Traduzir: Sample Long')
    await expect(createFails).toHaveBeenCalledTimes(2)
  },
}

export const FromPhone: Story = {
  args: { load: async () => [LONG_REVIEW], translator: translating() },
  beforeEach: () => {
    const url = location.href
    history.replaceState(history.state, '', '#resenhas-trakt')
    return () => history.replaceState(history.state, '', url)
  },
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: 'Traduzir: Sample Long' })
    await expect(canvas.getByText(/pode baixar o idioma/)).toBeVisible()
    await expect(canvas.queryByText('Tradução automática')).toBeNull()
  },
}
