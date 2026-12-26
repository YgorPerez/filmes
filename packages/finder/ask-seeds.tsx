import { useState } from 'react'
import { Text, View } from 'react-native'
import type { AskView } from './ask-form'
import { Artwork } from './cinema'
import { cn } from './cn'
import { Row, bleed } from './filter-line'
import { askedKind, similarOf } from './request-guide'
import {
  LINE_TILES,
  pickedTiles,
  SEED_GRID,
  seedWords,
  tileLabel,
  type SeedTile,
} from './seed-tiles'
import { theme } from './theme'
import { Button } from './ui/button'
import { useViewport } from './viewport-root'

// The tiles that suggest a Parecido com on the phone and the TV (#499,
// #3192): a line of them on O que assistir?, all of them on its page. A tile
// says no Nota and nobody's name: the ones who watch may be two.

function Tile({
  tile,
  on,
  full,
  solo,
  width,
  bare = false,
  preferred,
  press,
}: {
  tile: SeedTile
  on: boolean
  full: boolean
  solo: boolean
  width: number
  /** The picture alone, on the line. */
  bare?: boolean
  preferred?: boolean
  press: () => void
}) {
  const name = tileLabel(tile)
  return (
    <View style={{ width }}>
      <Button
        size="card"
        focusable
        disabled={full && !on}
        className="m-[-6px] max-w-none"
        hasTVPreferredFocus={preferred}
        accessibilityState={{ selected: on }}
        accessibilityLabel={name + (on ? ', escolhido' : '')}
        onPress={press}
      >
        <Artwork film={tile} lettering="small">
          {on && (
            <View className="absolute inset-0 rounded-sm border-[3px] border-brand">
              <View className="absolute top-1 right-1 size-6 items-center justify-center rounded-full bg-brand">
                <Text
                  maxFontSizeMultiplier={1}
                  className="text-control-s text-on-brand"
                >
                  ✓
                </Text>
              </View>
            </View>
          )}
        </Artwork>
        {!bare && (
          <View className="pt-1">
            <Text
              numberOfLines={2}
              className={cn('text-caption', on ? 'text-brand-ink' : 'text-fg')}
            >
              {name}
            </Text>
            {tile.newToThem && (
              <Text className="text-caption text-fg-2">
                {SEED_GRID.newTo(solo)}
              </Text>
            )}
          </View>
        )}
      </Button>
    </View>
  )
}

/** The tiles she sees: what she took and they do not have comes first. */
function useTiles(view: AskView) {
  const { draft, seeds } = view
  const [opened] = useState(() => similarOf(draft))
  const chosen = similarOf(draft)
  const tiles = seeds.tiles ?? []
  // As the page opened: one taken since stays where it is.
  const extra = [...opened, ...chosen.filter((c) => !has(opened, c.id))]
  return {
    chosen,
    tiles: [...pickedTiles(extra, tiles), ...tiles],
    waits: seeds.tiles === undefined,
  }
}

const has = (films: readonly { id: string }[], id: string) =>
  films.some((film) => film.id === id)

/** Who is missing for the tiles to come. */
function noOne({ draft }: AskView) {
  return (
    <Text className="text-body-m text-fg-2">
      {seedWords(askedKind(draft.filters)).noAttendees}
    </Text>
  )
}

const pressOf = (view: AskView, tile: SeedTile) => () =>
  view.seed({ id: tile.id, label: tileLabel(tile), poster: tile.poster })

/** The shape of the covers while they come. */
const WaitingTiles = ({ count, width }: { count: number; width: number }) =>
  Array.from({ length: count }, (_, i) => (
    <View
      key={i}
      className="aspect-[2/3] rounded-sm bg-sunken"
      style={{ width }}
    />
  ))

/** The line's covers; nothing where the server has none to suggest. */
export function SeedLine({ view }: { view: AskView }) {
  const { tv, attendees, seeds } = view
  const { tiles, chosen, waits } = useTiles(view)
  if (attendees.length === 0 && tiles.length === 0) return noOne(view)
  const width = tv ? 92 : 80
  if (!waits && tiles.length === 0) return null
  return (
    <View style={bleed(tv)}>
      <Row television={tv} leaves>
        {tiles.slice(0, LINE_TILES + chosen.length).map((tile) => (
          <Tile
            key={tile.id}
            bare
            tile={tile}
            on={has(chosen, tile.id)}
            full={chosen.length >= seeds.max}
            solo={attendees.length === 1}
            width={width}
            press={pressOf(view, tile)}
          />
        ))}
        {waits && <WaitingTiles count={5} width={width} />}
      </Row>
    </View>
  )
}

/** The page's grid, under its title and what a pick does. */
export function SeedGrid({ view }: { view: AskView }) {
  const { tv, attendees, draft, seeds } = view
  const { tiles, chosen, waits } = useTiles(view)
  const full = chosen.length >= seeds.max
  const across = useViewport().width - 2 * theme.spacing.gutter
  // Three across the phone.
  const width = tv ? 120 : Math.floor((across - 2 * 12) / 3)
  if (!waits && attendees.length > 0 && tiles.length === 0) return null
  return (
    <View className="gap-3">
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-title-s text-fg">
          {chosen.length > 0
            ? SEED_GRID.chosen(chosen.length)
            : seedWords(askedKind(draft.filters)).title}
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          className="text-caption text-fg-2"
        >
          {full
            ? SEED_GRID.full(seeds.max)
            : tv
              ? SEED_GRID.remoteLead
              : SEED_GRID.lead}
        </Text>
      </View>
      {attendees.length === 0 && noOne(view)}
      <View className="flex-row flex-wrap gap-3">
        {tiles.map((tile) => (
          <Tile
            key={tile.id}
            tile={tile}
            on={has(chosen, tile.id)}
            full={full}
            solo={attendees.length === 1}
            width={width}
            press={pressOf(view, tile)}
          />
        ))}
        {waits && <WaitingTiles count={9} width={width} />}
      </View>
    </View>
  )
}
