// "Sagas e coleções" on the phone and the TV (#4535), as the site's
// `film-sagas.tsx`: a chip for each saga over one rail of numbered posters,
// which opens at this title. "Ver tudo" has the saga in a grid.
import { useState } from 'react'
import {
  ScrollView,
  Text,
  TVFocusGuideView,
  useWindowDimensions,
  View,
} from 'react-native'
import { Choice, label } from './access'
import { TitleCard as Poster } from './cinema'
import { ReadingRow } from './page-parts'
import { PreviewCard, PreviewSection } from './preview-section'
import {
  sagaCardLabel,
  sagaPlace,
  SAGAS,
  sagaStart,
  sagaTitle,
  type SagaFilm,
  type TitleSaga,
  withOwnMark,
} from './sagas'
import type { SeenMark, TitleCard } from './title-card'
import { useNearEnd } from './use-near-end'

/** The poster and its two lines at her phone's font size, in the ring and its
 * room, 6 a side. */
function useSagaCard(television: boolean) {
  const { fontScale } = useWindowDimensions()
  const poster = television ? 150 : 110
  // As `CardFacts` in cinema.tsx: a large font takes a line more.
  const words = 20 + 17 * (fontScale < 1.3 ? 1 : 2)
  return { width: poster + 12, height: poster * 1.5 + 20 + words * fontScale }
}

export function TitleSagas({
  sagas,
  mark,
  television,
  open,
}: {
  sagas: readonly TitleSaga[] | undefined
  /** What she says now of this title; none for a page that is not hers. */
  mark?: SeenMark | null
  television: boolean
  open: (card: TitleCard) => void
}) {
  const [chosen, choose] = useState<string>()
  const card = useSagaCard(television)
  const saga = sagas?.find(({ id }) => id === chosen) ?? sagas?.[0]
  if (!sagas || !saga) return null
  const films =
    mark === undefined
      ? saga.films
      : saga.films.map((film) => withOwnMark(film, mark))
  return (
    <PreviewSection
      name="sagas"
      words={{ title: sagaTitle(sagas) }}
      read={films}
      card={card}
      television={television}
      start={sagaStart(saga)}
      rail={saga.id}
      above={() =>
        sagas.length > 1 && (
          <Chips sagas={sagas} chosen={saga} choose={choose} />
        )
      }
      sheetTitle={saga.name}
      sheet={(all) => (
        // Right on the last poster of a row stays there.
        <TVFocusGuideView trapFocusRight>
          <Grid films={all} card={card} television={television} open={open} />
        </TVFocusGuideView>
      )}
    >
      {(all) =>
        all.map((film) => (
          <PreviewCard
            key={film.id}
            accessibilityLabel={sagaCardLabel(film)}
            onPress={film.current ? undefined : () => open(film)}
          >
            <Face film={film} />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** As wide as the page, so that Up from any poster finds the chips. */
const Chips = ({
  sagas,
  chosen,
  choose,
}: {
  sagas: readonly TitleSaga[]
  chosen: TitleSaga
  choose: (id: string) => void
}) => (
  <TVFocusGuideView autoFocus trapFocusRight>
    <ScrollView
      horizontal
      accessibilityLabel={SAGAS.chips}
      showsHorizontalScrollIndicator={false}
      className="mx-[-3px]"
      contentContainerClassName="gap-3 p-[3px]"
    >
      {sagas.map((saga) => (
        <Choice
          key={saga.id}
          compact
          selected={saga === chosen}
          onPress={() => choose(saga.id)}
        >
          <Text className={label}>{saga.name}</Text>
        </Choice>
      ))}
    </ScrollView>
  </TVFocusGuideView>
)

/** The poster under its place; this title has a frame and says "Este". */
const Face = ({ film }: { film: SagaFilm }) => (
  <View>
    <Poster film={film} />
    {film.current && (
      <View className="absolute inset-x-0 top-0 aspect-[2/3] rounded-sm border-4 border-fg" />
    )}
    <Text
      maxFontSizeMultiplier={1.2}
      className="absolute top-1.5 left-1.5 overflow-hidden rounded-xs bg-canvas px-1.5 py-0.5 text-title-s text-fg tabular-nums"
    >
      {sagaPlace(film)}
    </Text>
  </View>
)

type GridProps = {
  films: readonly SagaFilm[]
  card: { width: number; height: number }
  television: boolean
  open: (card: TitleCard) => void
}

/** React Native has no grid: it counts its own columns. */
function Grid({ films, ...row }: GridProps) {
  const { width } = row.card
  // A sheet's, until the grid says how wide it is; three on any phone.
  const [columns, setColumns] = useState(row.television ? 5 : 3)
  return (
    <View
      className="mx-[-3px] gap-3"
      onLayout={({ nativeEvent: { layout } }) =>
        setColumns(Math.max(3, Math.floor(layout.width / width)))
      }
    >
      {Array.from({ length: Math.ceil(films.length / columns) }, (_, n) => (
        <GridRow
          key={n}
          {...row}
          films={films.slice(n * columns, (n + 1) * columns)}
          columns={columns}
        />
      ))}
    </View>
  )
}

/** Its posters are drawn as she comes near, and its cards are there before. */
function GridRow({
  films,
  card,
  columns,
  television,
  open,
}: GridProps & { columns: number }) {
  const [near, setNear] = useState(false)
  const place = useNearEnd(near ? undefined : () => setNear(true))
  return (
    <View {...place} className="flex-row">
      {films.map((film) => (
        <View
          key={film.id}
          className="items-center"
          style={{ width: `${100 / columns}%` }}
        >
          <View
            className="w-full"
            style={{
              maxWidth: card.width,
              height: near ? undefined : card.height,
            }}
          >
            {film.current ? (
              <ReadingRow
                television={television}
                accessibilityLabel={sagaCardLabel(film)}
                className="p-[3px]"
              >
                {near && <Face film={film} />}
              </ReadingRow>
            ) : (
              <Choice
                card
                accessibilityLabel={sagaCardLabel(film)}
                onPress={() => open(film)}
              >
                {near && <Face film={film} />}
              </Choice>
            )}
          </View>
        </View>
      ))}
    </View>
  )
}
