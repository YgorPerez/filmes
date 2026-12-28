import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { uncut } from './story-fit'
import { EVERY_PRIZE, SCORES, SOME_PRIZES } from './story-prizes'
import {
  framed,
  framedLight,
  framedNarrowLargeText,
  phone,
  tv,
} from './story-rooms'
import { TitlePrizes } from './title-prizes'

// "Prêmios e crítica" on a title's page (#4526), on the phone and the TV: a
// seal for each prize or list, a meter for each critics' score, and what the
// page has when one of the two is missing.

export default { title: 'Title page/Prizes (app)', decorators: [framed] }

const strip = (
  props: Omit<ComponentProps<typeof TitlePrizes>, 'television'>,
  television = false,
) => ({
  ...(television ? tv : phone),
  render: () => (
    <View className="p-4">
      <TitlePrizes {...props} television={television} />
    </View>
  ),
})

type Play = {
  canvas: {
    getByRole: (role: 'heading') => HTMLElement
    getByLabelText: (words: string) => HTMLElement
    queryByRole: (role: 'heading') => HTMLElement | null
  }
  canvasElement: HTMLElement
}

const BOTH = { prizes: SOME_PRIZES, scores: SCORES }

/** Each tile says in words what its picture shows, and none is cut. */
const whole = ({ canvas, canvasElement }: Play) => {
  for (const words of [
    'Venceu: Palma de Ouro',
    'Indicação: Oscar de melhor filme internacional',
    'Lista: Criterion Collection',
    'Rotten Tomatoes: 93%, de 0 a 100%',
    'Metacritic: 8, de 0 a 100',
  ])
    canvas.getByLabelText(words)
  uncut(canvasElement)
}

const titled =
  (title: string) =>
  ({ canvas }: Play) => {
    const said = canvas.getByRole('heading').textContent
    if (said !== title) throw new Error(`Titled ${said}`)
  }

export const Phone = { ...strip(BOTH), play: whole }
export const PhoneLight = { ...strip(BOTH), decorators: [framedLight] }
export const PhoneLargeText = {
  ...strip(BOTH),
  decorators: [framedNarrowLargeText],
  play: whole,
}
export const EverySeal = strip({ prizes: EVERY_PRIZE, scores: SCORES })
export const OnlyPrizes = {
  ...strip({ prizes: SOME_PRIZES }),
  play: titled('Prêmios e listas'),
}
export const OnlyScores = {
  ...strip({ scores: SCORES }),
  play: titled('Crítica'),
}
export const Neither = {
  ...strip({ prizes: [], scores: [] }),
  play: ({ canvas }: Play) => {
    if (canvas.queryByRole('heading')) throw new Error('An empty strip')
  },
}

export const TV = { ...strip(BOTH, true), play: whole }
export const TVEverySeal = strip({ prizes: EVERY_PRIZE, scores: SCORES }, true)
