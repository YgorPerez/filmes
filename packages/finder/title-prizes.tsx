// "Prêmios e crítica" on a title's page, on the phone and the TV (#4526): one
// strip of tiles that wraps, a seal for each prize or list and a meter for
// each critics' score. Each tile is one stop of the remote and of the screen
// reader. The site's is `frontend/src/ui/film-prizes.tsx`.
import type { ReactNode } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { asset } from './asset'
import { cn } from './cn'
import { Image } from './image'
import { ReadingRow, SectionTitle } from './page-parts'
import { useColors } from './palette'
import {
  prizesStrip,
  type MeterView,
  type SealView,
  type TitlePrize,
  type TitleScore,
} from './prizes'

/** A tile's width in dp at the usual font size: three on the line of a 360dp phone. */
const TILE = 104

function Tile({
  spoken,
  picture,
  small,
  name,
  television,
}: {
  spoken: string
  picture: ReactNode
  small: string
  name: string
  television: boolean
}) {
  const { fontScale } = useWindowDimensions()
  return (
    <View style={{ width: TILE * Math.max(1, fontScale) }}>
      <ReadingRow
        television={television}
        accessibilityLabel={spoken}
        className="items-center gap-1 p-0.5"
      >
        <View className="h-16 w-full items-center justify-center">
          {picture}
        </View>
        <Text className="text-center text-caption text-fg-2">{small}</Text>
        <Text className="text-center text-control-s text-fg">{name}</Text>
      </ReadingRow>
    </View>
  )
}

/** A win is a full medal with its ribbon, a nomination a ring, a list a
 * square. */
const FRAMES: Readonly<Record<SealView['kind'], string>> = {
  win: 'rounded-full bg-fg',
  nomination: 'rounded-full border-2 border-line-strong',
  list: 'rounded-md bg-sunken',
}

function Seal({ kind, seal }: Pick<SealView, 'kind' | 'seal'>) {
  const { canvas, fg } = useColors()
  return (
    <View className="items-center">
      {kind === 'win' && (
        <View className="absolute top-9 flex-row gap-1">
          <View className="h-6 w-3 rotate-[16deg] bg-line-strong" />
          <View className="h-6 w-3 rotate-[-16deg] bg-line-strong" />
        </View>
      )}
      <View className={cn('size-13 items-center justify-center', FRAMES[kind])}>
        <Image
          accessible={false}
          source={asset('seal-' + seal)}
          tintColor={kind === 'win' ? canvas : fg}
          className="size-8"
        />
      </View>
    </View>
  )
}

const Meter = ({ number, score }: Pick<MeterView, 'number' | 'score'>) => (
  <View className="w-full items-center gap-1 px-2">
    <Text className="text-title-l text-fg">{number}</Text>
    <View className="h-2.5 w-full overflow-hidden rounded-full border border-line-strong bg-sunken">
      <View className="h-full bg-fg" style={{ width: `${score}%` }} />
    </View>
  </View>
)

export function TitlePrizes({
  prizes,
  scores,
  television,
}: {
  prizes?: readonly TitlePrize[]
  scores?: readonly TitleScore[]
  television: boolean
}) {
  const { title, seals, meters } = prizesStrip(prizes, scores)
  if (!title) return null
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      <View className="flex-row flex-wrap gap-x-2 gap-y-3">
        {seals.map(({ id, kind, seal, words, name, spoken }) => (
          <Tile
            key={id}
            spoken={spoken}
            picture={<Seal kind={kind} seal={seal} />}
            small={words}
            name={name}
            television={television}
          />
        ))}
        {meters.map(({ source, score, number, scale, spoken }) => (
          <Tile
            key={source}
            spoken={spoken}
            picture={<Meter number={number} score={score} />}
            small={scale}
            name={source}
            television={television}
          />
        ))}
      </View>
    </View>
  )
}
