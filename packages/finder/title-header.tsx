// The first screen of a title's page on the phone (#2948): the still,
// the poster beside the title, its facts and its two notes, then the play and
// what she does with it (title-actions.tsx). The TV's is `tv-title-header.tsx`.
import { type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Image } from './image'
import { TitleCard as Poster } from './cinema'
import { cn } from './cn'
import { RING } from './focus-ring'
import { useRoom } from './palette'
// The app's pieces by name: a story would take the site's (`platform.tsx`).
import { Facts, Identity, Original, Title } from './platform.native'
import { PosterView } from './poster-view'
import type { Film } from './screens'
import { Stars } from './star-scale'
import { predictedCaption } from './stars'
import { decimalText } from './title-card'
import { titleFacts } from './title-facts'
import { APP_TITLE_PAGE, type TitlePage, type TitleYou } from './title-page'
import { useStill } from './use-still'

const small = 'text-caption text-fg-2'

/** The still behind the header, past the page's margins. It fades into the
 * room before the title starts, so it reads at any length. */
function Still({ uri }: { uri: string }) {
  const room = useRoom()
  return (
    <View
      testID="title-still"
      importantForAccessibility="no-hide-descendants"
      className="absolute -inset-x-4 top-0 aspect-[16/9] overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      <Image source={{ uri }} className="absolute inset-0" />
      <View
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to bottom, ${room(0.15)} 10%, ${room(1)} 50%)`,
        }}
      />
    </View>
  )
}

/** The phone's poster, which a tap shows over the whole screen (#3497), as on
 * the site. One with no picture opens nothing. The libraries that zoom it
 * load with the first one she opens: `PosterView` is asked for only then. */
function OpenPoster({ film }: { film: Film }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState<string>()
  const still = useStill()
  const { title, poster } = film
  const card = (
    <Poster
      film={film}
      caption={false}
      onNoPicture={() => setFailed(poster ?? undefined)}
    />
  )
  if (!poster || failed === poster) return card
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ampliar o pôster de ${title}`}
        onPress={() => setOpen(true)}
        // The ring's room is outside the poster, which keeps its size.
        className={`m-[-3px] rounded-md active:opacity-82 ${RING}`}
      >
        {card}
      </Pressable>
      {open && (
        <PosterView
          title={title}
          poster={poster}
          still={still}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** The top of the title page: the poster beside the title, its facts and
 * its two notes, the IMDb's and, in amber, the app's for whoever chooses, as
 * the web's `FilmHeader`. `play` is the screen's main action, under them, from
 * edge to edge. The still is behind it, over the title (#2948). */
export function TitleHeader({
  film,
  card = film,
  page,
  posterWidth,
  play,
  actions,
}: {
  film: Film
  /** The poster's own card, with how much she saw. */
  card?: Film
  page?: TitlePage
  posterWidth: number
  play?: ReactNode
  /** Her marks and her stars, under the play. */
  actions?: ReactNode
}) {
  const still = page?.about.backdrop ?? film.backdrop
  return (
    <View className="gap-4">
      {still && <Still uri={still} />}
      {still && <View className="h-24" />}
      <View className="flex-row items-start gap-4">
        <View style={{ width: posterWidth }}>
          <OpenPoster film={card} />
        </View>
        <Identity testID="title-header">
          <Title as="h1" logo={film.logo ?? page?.about.logo}>
            {film.title}
          </Title>
          {film.originalTitle && film.originalTitle !== film.title && (
            <Original>{film.originalTitle}</Original>
          )}
          <Facts badge={null}>{headerFacts(film, page)}</Facts>
          {page?.about.brazil && (
            <Text className={small}>{page.about.brazil}</Text>
          )}
          <Scores
            imdb={film.imdbRating}
            votes={page?.about.votes}
            predicted={page?.you?.predicted}
            className="py-1.5"
          />
        </Identity>
      </View>
      {play}
      {actions}
    </View>
  )
}

/** The facts under the title; the IMDb's Nota is one of the two under them. */
export const headerFacts = (film: Film, page?: TitlePage) =>
  [
    titleFacts({ ...film, imdbRating: null }),
    film.genres?.join(', '),
    page?.about.ageRating && APP_TITLE_PAGE.rating(page.about.ageRating),
  ]
    .filter(Boolean)
    .join(' · ')

/** The IMDb's note and, in amber, the app's for whoever chooses. */
export function Scores({
  imdb,
  votes,
  predicted,
  className,
}: {
  className?: string
  imdb?: number | null
  votes?: string
  predicted?: TitleYou['predicted']
}) {
  if (imdb == null && !predicted) return null
  return (
    <View className={cn('flex-row flex-wrap gap-x-5 gap-y-1', className)}>
      {imdb != null && (
        <View accessible className="shrink">
          <Text className="text-title-m text-fg">{decimalText(imdb)}</Text>
          <Text className={small}>
            {['IMDb', votes].filter(Boolean).join(' · ')}
          </Text>
        </View>
      )}
      {predicted && (
        <View
          accessible
          accessibilityLabel={predicted.caption}
          className="shrink"
        >
          <Stars
            rating={predicted.value}
            predicted
            className="text-title-m"
            size={18}
          />
          <Text className={small}>
            {predictedCaption(predicted.confidence)}
          </Text>
        </View>
      )}
    </View>
  )
}
