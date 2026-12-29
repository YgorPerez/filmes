import { declineMotor } from '@filmes/finder/local-service'
import { browserStorage } from '@filmes/finder/settings'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import type { BrowserTranslator } from './browser-translator'
import { dark } from './ds/theme-decorators'
import { EpisodeCard } from './episode-card'
import { MarkAction, type MarkPlace } from './episode-menu'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'

// An episode's card (#2976): its picture, what it says under it, and the
// player that takes the picture's place. The season under it is the page's.

const show = playable(SHOW_PAGE)
const { profile } = show.viewer!.episodePlayback!
const [first, second] = show.seasons[0]!.episodes
const still = FILM_PAGE.details.backdrop!
const SYNOPSIS =
  'A médica desce do barco numa vila que não a esperava, e o faroleiro finge não ouvir a pergunta dela. À noite, a luz do farol apaga por três minutos, e ninguém na vila fala disso na manhã seguinte, nem o padre, nem as crianças, nem o dono do bar. Ela anota a hora, sobe a escada do farol sozinha e encontra a porta trancada por dentro, com a chave ainda na fechadura e uma mala que ela jura ter deixado no barco.'

const ENGLISH =
  'The doctor steps off the boat in a village that did not expect her, and the keeper pretends not to hear her question. At night the light goes out for three minutes, and nobody in the village speaks of it the next morning, not the priest, not the children, not the owner of the bar.'

/** Vi até aqui as the page keeps it: marked, it is its own undo. */
function useMark(count: number) {
  const [marked, set] = useState(false)
  return {
    marked,
    mark: (at: MarkPlace) => (
      <MarkAction
        at={at}
        state={marked ? 'undo' : 'mark'}
        label={marked ? 'Desfazer Vi até aqui' : 'Vi até aqui'}
        question={
          count > 1 && !marked
            ? `Marcar ${count} episódios como vistos por Bruno?`
            : undefined
        }
        onPress={() => {
          if (count > 1 && !marked && !at.asking) return at.ask(true)
          at.ask(false)
          set(!marked)
        }}
      />
    ),
  }
}

/** Two cards, as a season sets them: the second says what the first moves. */
function Season({
  stills = true,
  art = null,
  plays = true,
  marks = 1,
  synopsis = SYNOPSIS,
  translator = null,
}: {
  stills?: boolean
  art?: string | null
  plays?: boolean
  /** How many episodes Vi até aqui takes in; none, it does not apply. */
  marks?: number
  synopsis?: string
  /** With one, the synopsis is in English (#4419). */
  translator?: BrowserTranslator | null | undefined
}) {
  const [playing, select] = useState<string>()
  const { marked, mark } = useMark(marks)
  return (
    <ul aria-label="Temporada 1" className="flex flex-col gap-section">
      {[first!, second!].map((episode, i) => (
        <EpisodeCard
          key={episode.episode}
          item={{
            ...episode,
            title: ['Chegada', 'A maré volta'][i]!,
            still: stills ? still : undefined,
            synopsis,
            ...(synopsis === ENGLISH && { synopsisLanguage: 'en' as const }),
          }}
          translator={translator}
          art={art}
          show="Vila Serena"
          status={i ? 'A seguir' : 'Continuar'}
          fraction={i ? undefined : 0.4}
          seen={!i && marked}
          mark={i || !marks ? undefined : mark}
          play={
            plays
              ? {
                  household: 'casa-do-bruno',
                  film: show.id,
                  person: 'bruno',
                  profile,
                  episode: {
                    episodeId: episode.episode,
                    season: 1,
                    episode: i + 1,
                    code: episode.code!,
                  },
                  playing: playing === episode.episode,
                  select: () => select(episode.episode),
                }
              : undefined
          }
        />
      ))}
    </ul>
  )
}

const meta = {
  title: 'Title page/Episode card',
  component: Season,
  decorators: [dark],
  // The first play on a computer offers the Motor in a card under the player
  // (#4919), by the Owner's decision. It has its own stories: here she already
  // said "Agora não", so what is measured is the episode's card alone.
  beforeEach: () => {
    const kept = Object.entries(localStorage)
    declineMotor(browserStorage())
    return () => {
      localStorage.clear()
      for (const [key, value] of kept) localStorage.setItem(key, value)
    }
  },
} satisfies Meta<typeof Season>
export default meta
type Story = StoryObj<typeof meta>

/** The server accepts the start report even when the source lookup fails. */
const server = (answer: () => Promise<Response>) => () => {
  const real = window.fetch
  const warn = console.warn
  // A play that fails says so in the console, on purpose.
  console.warn = (...said: unknown[]) => {
    if (said[0] !== 'Playback failed') warn(...said)
  }
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/api/tv/desfecho'))
      return Promise.resolve(new Response(null, { status: 204 }))
    return url.includes('/api/') ? answer() : real(input, init)
  }
  return () => {
    window.fetch = real
    console.warn = warn
  }
}

/** Presses play on the first card and says how far anything else went. */
async function pressPlay({
  canvas,
  userEvent,
}: Parameters<NonNullable<Story['play']>>[0]) {
  // The two-line preview gains its action after the first layout.
  await canvas.findByRole('button', { name: 'Detalhes de T1E1' })
  const boxes = () => {
    const [card, next] = canvas.getAllByRole('listitem')
    const top = card!.getBoundingClientRect().top
    const picture = card!
      .querySelector(':scope > div > :first-child')!
      .getBoundingClientRect()
    return {
      picture: [picture.width, picture.height].map(Math.round),
      name: Math.round(
        canvas
          .getByRole('heading', { name: 'T1E1 · Chegada' })
          .getBoundingClientRect().top - top,
      ),
      next: Math.round(next!.getBoundingClientRect().top - top),
    }
  }
  const before = boxes()
  await userEvent.click(
    canvas.getByRole('button', { name: 'Reproduzir T1E1 · Chegada' }),
  )
  return { before, boxes }
}

export const Stills: Story = {}

export const Hidden: Story = {
  render: () => (
    <ul>
      <EpisodeCard
        show="Vila Serena"
        item={{
          ...first,
          title: '',
          hidden: true,
          reveal: async () => ({
            ...first,
            title: 'Chegada',
            still,
            synopsis: SYNOPSIS,
          }),
        }}
      />
    </ul>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByText(SYNOPSIS)).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Mostrar detalhes de T1E1' }),
    )
    await expect(await canvas.findByText(SYNOPSIS)).toBeVisible()
  },
}

/** The show's own picture, held down, under the episode's number. */
export const WithoutStill: Story = { args: { stills: false, art: still } }

/** No picture of anything. */
export const WithoutArt: Story = { args: { stills: false } }

/** Looking for a source, in the picture's place and at its size. */
export const Playing: Story = {
  beforeEach: server(() => new Promise<Response>(() => undefined)),
  play: async (context) => {
    const { before, boxes } = await pressPlay(context)
    await expect(
      await context.canvas.findByText(/Procurando fonte/),
    ).toBeVisible()
    await expect(boxes()).toEqual(before)
  },
}

/** Nothing plays it: said where the picture was, with nothing pushed down. */
export const Failed: Story = {
  beforeEach: server(async () =>
    Response.json({ error: 'no_source' }, { status: 404 }),
  ),
  play: async (context) => {
    const { before, boxes } = await pressPlay(context)
    await expect(await context.canvas.findByRole('alert')).toHaveTextContent(
      'T1E1',
    )
    await expect(boxes()).toEqual(before)
  },
}

const sheetOf = async (
  canvas: Parameters<NonNullable<Story['play']>>[0]['canvas'],
) => within(await canvas.findByRole('dialog', { name: 'T1E1 · Chegada' }))

/** Everything she may do with it, and Vi até aqui taken back in its place. */
export const Menu: Story = {
  play: async ({ canvas, userEvent }) => {
    const more = canvas.getByRole('button', {
      name: 'Mais sobre T1E1 de Vila Serena',
    })
    await userEvent.click(more)
    const sheet = await sheetOf(canvas)
    await expect(sheet.getByText(SYNOPSIS)).toBeVisible()
    await expect(
      sheet.getByRole('button', { name: 'Baixar no celular' }),
    ).toBeVisible()
    // Her own file goes in before anything plays, and stays as she closes.
    await userEvent.click(
      await sheet.findByText('Usar arquivo ou link próprio'),
    )
    const link = sheet.getByLabelText('Link HTTPS do vídeo')
    await userEvent.type(link, 'https://media.example/a')
    await userEvent.click(sheet.getByRole('button', { name: 'Vi até aqui' }))
    await userEvent.click(
      sheet.getByRole('button', { name: 'Desfazer Vi até aqui' }),
    )
    await expect(
      sheet.getByRole('button', { name: 'Vi até aqui' }),
    ).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await userEvent.click(more)
    await expect(link).toHaveValue('https://media.example/a')
    await expect(canvas.queryByRole('button', { name: /Cancelar/ })).toBeNull()
    await userEvent.click(sheet.getByText('Usar arquivo ou link próprio'))
  },
}

/** More than this episode goes in: asked in the sheet. */
export const Question: Story = {
  args: { marks: 4 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Mais sobre T1E1 de Vila Serena' }),
    )
    const sheet = await sheetOf(canvas)
    await userEvent.click(sheet.getByRole('button', { name: 'Vi até aqui' }))
    await expect(
      sheet.getByText('Marcar 4 episódios como vistos por Bruno?'),
    ).toBeVisible()
  },
}

/** One action alone is no menu: it stands where the ⋯ would. */
export const OneAction: Story = {
  args: { plays: false, synopsis: 'A médica desce do barco.' },
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.queryByRole('button', { name: /^Mais sobre/ }),
    ).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Vi até aqui' }))
    await expect(
      canvas.getByRole('button', { name: 'Desfazer Vi até aqui' }),
    ).toBeVisible()
  },
}

/** Nothing but the rest of the synopsis: it opens in the card. */
export const SynopsisAlone: Story = {
  args: { plays: false, marks: 0 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Detalhes de T1E1' }),
    )
    await expect(
      canvas.getByRole('button', { name: 'Detalhes de T1E1' }),
    ).toHaveAttribute('aria-expanded', 'true')
    await expect(
      canvas.queryByRole('button', { name: /^Mais sobre/ }),
    ).toBeNull()
  },
}

const create = fn<BrowserTranslator['create']>()
const translates = async () => ({
  translate: async (text: string) =>
    text === ENGLISH ? SYNOPSIS : Promise.reject(new Error()),
  destroy: () => undefined,
})
/** A browser that says `status` of English to Portuguese. */
const browser = (status: string): BrowserTranslator => ({
  availability: async ({ sourceLanguage, targetLanguage }) =>
    sourceLanguage === 'en' && targetLanguage === 'pt-BR'
      ? status
      : 'unavailable',
  create,
})
const TRANSLATOR = browser('available')
type Play = Parameters<NonNullable<Story['play']>>[0]
const press = async ({ canvas, userEvent }: Play, name: string) =>
  userEvent.click(await canvas.findByRole('button', { name }))
/** What the first card says of the episode, under its name. */
const says = async ({ canvas }: Play, words: string) =>
  waitFor(() =>
    expect(canvas.getAllByRole('listitem')[0]).toHaveTextContent(words),
  )

/** The language is there (#4419): it reads in Portuguese with no press, the
 * card and the sheet alike, and the name stays as it is. */
export const Translated: Story = {
  args: { synopsis: ENGLISH, translator: browser('available') },
  beforeEach: () => void create.mockImplementation(translates),
  play: async (play) => {
    const { canvas, userEvent } = play
    const made = 'Tradução automática · ' + SYNOPSIS
    await says(play, made)
    await press(play, 'Detalhes de T1E1')
    await says(play, made)
    await press(play, 'Detalhes de T1E1')
    await press(play, 'Mais sobre T1E1 de Vila Serena')
    const sheet = await sheetOf(canvas)
    await expect(sheet.getByText(SYNOPSIS)).toBeVisible()
    await userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await press(play, 'Ver original: T1E1')
    await says(play, 'Em inglês · ' + ENGLISH)
    await expect(canvas.getAllByText(ENGLISH)[0]).toHaveAttribute('lang', 'en')
    await press(play, 'Ver tradução: T1E1')
    await says(play, made)
    await says(play, 'T1E1 · Chegada')
  },
}

/** A language still to come is not there: only a press may bring it. */
export const TranslationToDownload: Story = {
  args: { synopsis: ENGLISH, translator: browser('downloadable') },
  beforeEach: () => void create.mockImplementation(translates),
  play: async (play) => {
    await press(play, 'Detalhes de T1E1')
    await play.canvas.findByText(/pode baixar o idioma/)
    await says(play, 'Em inglês · ' + ENGLISH)
    await expect(create).not.toHaveBeenCalled()
    const make = play.canvas.getByRole('button', { name: 'Traduzir: T1E1' })
    await play.userEvent.click(make)
    await says(play, 'Tradução automática · ' + SYNOPSIS)
    // The same button, so the keyboard stays on it.
    await expect(make).toHaveFocus()
    await expect(make).toHaveTextContent('Ver original')
    await expect(create).toHaveBeenCalledTimes(1)
  },
}

/** A browser that cannot do it: labelled, with nothing to press. */
export const TranslationMissing: Story = {
  args: { synopsis: ENGLISH, translator: browser('unavailable') },
  play: async (play) => {
    await says(play, 'Em inglês · ' + ENGLISH)
    await expect(
      play.canvas.queryByRole('button', { name: /Traduz|original|tradução/ }),
    ).toBeNull()
  },
}

/** The English stays, and it tries again only on a press. */
export const TranslationFailed: Story = {
  args: { synopsis: ENGLISH, translator: browser('available') },
  beforeEach: () =>
    void create.mockRejectedValue(new DOMException('', 'NetworkError')),
  play: async (play) => {
    await waitFor(() => expect(create).toHaveBeenCalled())
    await press(play, 'Detalhes de T1E1')
    await play.canvas.findByText('A tradução não funcionou.')
    await says(play, 'Em inglês · ' + ENGLISH)
    const before = create.mock.calls.length
    create.mockImplementation(translates)
    await press(play, 'Traduzir: T1E1')
    await says(play, 'Tradução automática · ' + SYNOPSIS)
    await expect(create).toHaveBeenCalledTimes(before + 1)
  },
}

/** One card given to another episode while the first is being translated. */
function Turning({ translator }: { translator: BrowserTranslator }) {
  const [at, turn] = useState(1)
  return (
    <ul>
      <EpisodeCard
        item={{
          episode: 'tt' + at,
          title: 'Episódio',
          code: 'T1E' + at,
          synopsis: 'Synopsis ' + at,
          synopsisLanguage: 'en',
        }}
        show="Vila Serena"
        translator={translator}
      />
      <li>
        <button type="button" onClick={() => turn(at + 1)}>
          Outro
        </button>
      </li>
    </ul>
  )
}
const asked: { signal: AbortSignal; answer: (text: string) => void }[] = []

/** What came late of the first says nothing on the second. */
export const TranslationOfAnother: Story = {
  render: () => <Turning translator={TRANSLATOR} />,
  beforeEach: () => {
    asked.length = 0
    create.mockImplementation(async ({ signal }) => ({
      translate: () =>
        new Promise<string>((answer) => asked.push({ signal, answer })),
      destroy: () => undefined,
    }))
  },
  play: async (play) => {
    await waitFor(() => expect(asked).toHaveLength(1))
    await press(play, 'Outro')
    await waitFor(() => expect(asked).toHaveLength(2))
    await expect(asked[0]!.signal.aborted).toBe(true)
    asked[0]!.answer('A primeira.')
    await says(play, 'Em inglês · Synopsis 2')
    asked[1]!.answer('A segunda.')
    await says(play, 'Tradução automática · A segunda.')
    await expect(play.canvas.queryByText('A primeira.')).toBeNull()
  },
}

/** A season's cards far down the page wait until she gets there, and one she
 * leaves before the end is cancelled. */
export const TranslationInSight: Story = {
  render: () => (
    <ul className="flex flex-col gap-section">
      {Array.from({ length: 30 }, (_, i) => (
        <EpisodeCard
          key={i}
          item={{
            episode: 'tt' + i,
            title: 'Episódio',
            code: 'T1E' + (i + 1),
            synopsis: 'Synopsis ' + (i + 1),
            synopsisLanguage: 'en',
          }}
          show="Vila Serena"
          translator={TRANSLATOR}
        />
      ))}
    </ul>
  ),
  beforeEach: TranslationOfAnother.beforeEach!,
  play: async ({ canvas }) => {
    await waitFor(() => expect(asked.length).toBeGreaterThan(0))
    const first = asked.length
    await expect(first).toBeLessThan(10)
    canvas.getAllByRole('listitem').at(-1)!.scrollIntoView()
    await waitFor(() => expect(asked.length).toBeGreaterThan(first))
    await waitFor(() => expect(asked[0]!.signal.aborted).toBe(true))
    await expect(asked.length).toBeLessThan(20)
    canvas.getAllByRole('listitem')[0]!.scrollIntoView()
  },
}
