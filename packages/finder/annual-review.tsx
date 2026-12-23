import { useState, type ReactNode } from 'react'
import { Image, Platform, Share, Text, View } from 'react-native'
import { FinderDevice } from './device'
import { Choice, primaryLabel } from './access'
import { Artwork, body } from './cinema'
import { PageTitle, ReadingRow, SectionTitle } from './page-parts'
import { Stars } from './star-scale'
import { toast } from './toast'
import { plural } from './personal-words'
import {
  chosenLine,
  chosenTitle,
  type Review,
  type HouseholdStats,
} from './personal-stats'

/** A part of the story: a stop for the TV's remote, which scrolls the page
 * as it goes from one to the next. */
const Part = ({ children }: { children: ReactNode }) => (
  <ReadingRow accessible={false} className="mx-[-8px] my-[-3px] gap-3 px-[5px]">
    {children}
  </ReadingRow>
)

/** The numbers that lead: each one large, over what it counts. */
function Figures({ items }: { items: readonly (readonly [number, string])[] }) {
  return (
    <View className="flex-row flex-wrap gap-x-8 gap-y-3">
      {items.map(([value, words]) => (
        <View key={words} accessible>
          <Text className="text-display-wide text-fg">
            {value.toLocaleString('pt-BR')}
          </Text>
          <Text className={body}>{words}</Text>
        </View>
      ))}
    </View>
  )
}

const word = (n: number, one: string, many: string) => (n === 1 ? one : many)

/** The year's highest Notas, each cover over its title and Nota. */
function TopRatings({ top }: { top: PersonalReviewStory['top'] }) {
  return (
    <Part>
      <SectionTitle>As maiores Notas</SectionTitle>
      <View className="flex-row flex-wrap gap-3">
        {top.map((film, index) => {
          const title = film.title ?? 'Fora do catálogo'
          return (
            <View key={String(index)} accessible className="w-26 gap-1">
              <Artwork
                lettering
                film={{ id: String(index), title, poster: film.poster ?? null }}
              />
              <Text className="text-control-s text-fg" numberOfLines={2}>
                {title}
              </Text>
              {film.rating !== null && (
                <Stars
                  rating={film.rating}
                  className="text-caption"
                  size={14}
                />
              )}
            </View>
          )
        })}
      </View>
    </Part>
  )
}

function ShareReview({
  path,
  household,
}: {
  path: string
  household: boolean
}) {
  const [qr, setQr] = useState<string>()
  async function share() {
    const device = FinderDevice
    try {
      if (Platform.isTV) {
        const result = JSON.parse(
          await device.call('site-qr', JSON.stringify({ path })),
        ) as { qr: string }
        setQr(result.qr)
      } else await Share.share({ message: device.origin + path })
    } catch {
      toast('Não foi possível compartilhar. Tente novamente.')
    }
  }
  return (
    <View className="gap-2">
      <Text className={body}>
        {household
          ? 'Só quem tem acesso à Casa pode abrir o link.'
          : 'Quem abrir o link verá apenas o que seu Perfil permite.'}
      </Text>
      <Choice primary onPress={() => void share()}>
        <Text className={primaryLabel}>
          {Platform.isTV ? 'Compartilhar por QR' : 'Compartilhar link'}
        </Text>
      </Choice>
      {qr && (
        <Image
          source={{ uri: qr }}
          accessibilityLabel="QR da Retrospectiva"
          className="w-[200px] h-[200px]"
        />
      )}
    </View>
  )
}

export function HouseholdTotals({
  stats,
}: {
  stats: Pick<HouseholdStats, 'year' | 'sessions' | 'withFeedback' | 'chosen'>
}) {
  if (stats.sessions === 0)
    return (
      <Text className={body}>
        {stats.year === null
          ? 'Nenhuma Sessão nesta Casa.'
          : 'Nenhuma Sessão saiu desta Casa em ' + stats.year + '.'}
      </Text>
    )
  return (
    <>
      <Figures
        items={[
          [stats.sessions, word(stats.sessions, 'Sessão', 'Sessões')],
          [stats.withFeedback, 'com Feedback'],
        ]}
      />
      {stats.chosen.length > 0 && (
        <Text className={body}>
          Filmes escolhidos: {chosenLine(stats.chosen)}
        </Text>
      )}
    </>
  )
}

export function ReviewStory({ review }: { review: Review }) {
  return (
    <>
      <PageTitle>Retrospectiva de {review.year}</PageTitle>
      <Text className={body}>{review.name}</Text>
      {'soon' in review ? (
        <Text className={body}>
          A Retrospectiva abre em 1º de dezembro de {review.year}.
        </Text>
      ) : (
        <>
          {'totals' in review ? (
            <PersonalStory review={review} />
          ) : (
            <Part>
              <HouseholdTotals stats={review} />
              {review.mostLiked && (
                <Text className={body}>
                  O favorito da Casa: {chosenTitle(review.mostLiked)}
                </Text>
              )}
              {review.mostDivided && (
                <Text className={body}>
                  O que mais dividiu a Casa: {chosenTitle(review.mostDivided)}
                </Text>
              )}
            </Part>
          )}
          {review.sharePath && (
            <ShareReview
              path={review.sharePath}
              household={'chosen' in review}
            />
          )}
        </>
      )}
    </>
  )
}

type PersonalReviewStory = Extract<Review, { totals: unknown }>

function PersonalStory({ review }: { review: PersonalReviewStory }) {
  const { totals, shows, first, last, top, sessions, favouriteChoice, year } =
    review
  if (!totals.films && !shows.episodes)
    return (
      <Text className={body}>Nenhum filme ou episódio visto em {year}.</Text>
    )
  const hours = Math.round(totals.minutes / 60)
  const showHours = Math.round(shows.minutes / 60)
  return (
    <>
      <Part>
        <Figures
          items={
            totals.films > 0
              ? [
                  [totals.films, word(totals.films, 'filme', 'filmes')],
                  [hours, word(hours, 'hora de filme', 'horas de filme')],
                ]
              : [
                  [
                    shows.episodes,
                    word(shows.episodes, 'episódio', 'episódios'),
                  ],
                  [
                    showHours,
                    word(showHours, 'hora de série', 'horas de série'),
                  ],
                ]
          }
        />
        {shows.episodes > 0 && (
          <Text className={body}>
            {[
              plural(shows.shows, 'série', 'séries'),
              plural(shows.episodes, 'episódio', 'episódios'),
              plural(showHours, 'hora', 'horas'),
            ].join(' · ')}
          </Text>
        )}
      </Part>
      {top.length > 0 && <TopRatings top={top} />}
      <Part>
        <SectionTitle>O ano</SectionTitle>
        <Text className={body}>
          Assistidas: {totals.viewings} · Sessões: {sessions}
        </Text>
        {first && (
          <Text className={body}>
            O primeiro do ano: {first.title ?? 'Fora do catálogo'}
          </Text>
        )}
        {last && (
          <Text className={body}>
            O último do ano: {last.title ?? 'Fora do catálogo'}
          </Text>
        )}
        {favouriteChoice && (
          <Text className={body}>
            Filme escolhido favorito: {chosenTitle(favouriteChoice)}
          </Text>
        )}
      </Part>
    </>
  )
}
