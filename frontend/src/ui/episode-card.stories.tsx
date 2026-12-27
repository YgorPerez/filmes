import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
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
}: {
  stills?: boolean
  art?: string | null
  plays?: boolean
  /** How many episodes Vi até aqui takes in; none, it does not apply. */
  marks?: number
  synopsis?: string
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
          }}
          art={art}
          show="Vila Serena"
          status={i ? 'A seguir' : 'Continuar'}
          facts="2021 · 45min"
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
} satisfies Meta<typeof Season>
export default meta
type Story = StoryObj<typeof meta>

/** The server of a story: `answer` is what every playback read gets. */
const server = (answer: () => Promise<Response>) => () => {
  const real = window.fetch
  const warn = console.warn
  // A play that fails says so in the console, on purpose.
  console.warn = (...said: unknown[]) => {
    if (said[0] !== 'Playback failed') warn(...said)
  }
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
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
  const boxes = () => {
    const [card, next] = canvas.getAllByRole('listitem')
    const top = card!.getBoundingClientRect().top
    const picture = card!.firstElementChild!.getBoundingClientRect()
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
      await canvas.findByRole('button', { name: 'Ler sinopse de T1E1' }),
    )
    await expect(
      canvas.getByRole('button', { name: 'Recolher sinopse de T1E1' }),
    ).toHaveAttribute('aria-expanded', 'true')
    await expect(
      canvas.queryByRole('button', { name: /^Mais sobre/ }),
    ).toBeNull()
  },
}
