import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { EpisodeCard } from './episode-card'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'

// An episode's card (#2976): its picture, what it says under it, and the
// player that takes the picture's place. The season under it is the page's.

const show = playable(SHOW_PAGE)
const { profile } = show.viewer!.episodePlayback!
const [first, second] = show.seasons[0]!.episodes
const still = FILM_PAGE.details.backdrop!

/** Two cards, as a season sets them: the second says what the first moves. */
function Season({
  stills = true,
  art = null,
}: {
  stills?: boolean
  art?: string | null
}) {
  const [playing, select] = useState<string>()
  return (
    <ul aria-label="Temporada 1" className="flex flex-col gap-section">
      {[first!, second!].map((episode, i) => (
        <EpisodeCard
          key={episode.episode}
          item={{
            ...episode,
            title: ['Chegada', 'A maré volta'][i]!,
            still: stills ? still : undefined,
            synopsis:
              'A médica desce do barco numa vila que não a esperava, e o faroleiro finge não ouvir a pergunta dela. À noite, a luz do farol apaga por três minutos, e ninguém na vila fala disso na manhã seguinte, nem o padre, nem as crianças, nem o dono do bar. Ela anota a hora, sobe a escada do farol sozinha e encontra a porta trancada por dentro, com a chave ainda na fechadura e uma mala que ela jura ter deixado no barco.',
          }}
          art={art}
          show="Vila Serena"
          status={i ? 'A seguir' : 'Continuar'}
          facts="2021 · 45min"
          fraction={i ? undefined : 0.4}
          play={{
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
          }}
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
  // The synopsis is measured before it says it has more.
  await canvas.findByRole('button', { name: 'Ler sinopse de T1E1' })
  const before = boxes()
  await userEvent.click(
    canvas.getByRole('button', { name: 'Reproduzir T1E1 · Chegada' }),
  )
  return { before, boxes }
}

export const Stills: Story = {}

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
