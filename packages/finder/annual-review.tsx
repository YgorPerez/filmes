import { useState } from 'react'
import {
  Alert,
  Image,
  NativeModules,
  Platform,
  Share,
  Text,
  View,
} from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'
import {
  chosenLine,
  chosenTitle,
  type Review,
  type HouseholdStats,
} from './personal-stats'

function ShareReview({
  path,
  household,
}: {
  path: string
  household: boolean
}) {
  const [qr, setQr] = useState<string>()
  async function share() {
    const device = NativeModules.FinderDevice
    try {
      if (Platform.isTV) {
        const result = JSON.parse(
          await device.call('site-qr', JSON.stringify({ path })),
        ) as { qr: string }
        setQr(result.qr)
      } else await Share.share({ message: device.origin + path })
    } catch {
      Alert.alert('Não foi possível compartilhar. Tente novamente.')
    }
  }
  return (
    <View className="gap-2">
      <Text className={body}>
        {household
          ? 'Só quem tem acesso à Casa pode abrir o link.'
          : 'Quem abrir o link verá apenas o que seu Perfil permite.'}
      </Text>
      <Choice onPress={() => void share()}>
        <Text className={label}>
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
      <Text className={label}>
        {stats.sessions} {stats.sessions === 1 ? 'Sessão' : 'Sessões'} ·{' '}
        {stats.withFeedback} com Feedback
      </Text>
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
      <Text accessibilityRole="header" className={heading}>
        {review.name} · Retrospectiva de {review.year}
      </Text>
      {'soon' in review ? (
        <Text className={body}>
          A Retrospectiva abre em 1º de dezembro de {review.year}.
        </Text>
      ) : (
        <>
          <View
            focusable={Platform.isTV}
            className="gap-2.5 p-3.5 bg-sunken rounded-xl"
          >
            {'totals' in review ? (
              <PersonalStory review={review} />
            ) : (
              <>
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
              </>
            )}
          </View>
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

function PersonalStory({
  review,
}: {
  review: Extract<Review, { totals: unknown }>
}) {
  const { totals, shows, first, last, top, sessions, favouriteChoice, year } =
    review
  if (!totals.films && !shows.episodes)
    return (
      <Text className={body}>Nenhum filme ou episódio visto em {year}.</Text>
    )
  return (
    <>
      <Text className={label}>
        Filmes: {totals.films} · Assistidas: {totals.viewings} ·{' '}
        {Math.round(totals.minutes / 60)} h
      </Text>
      {shows.episodes > 0 && (
        <Text className={body}>
          Séries: {shows.shows} · Episódios: {shows.episodes} ·{' '}
          {Math.round(shows.minutes / 60)} h
        </Text>
      )}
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
      {top.length > 0 && <Text className={label}>As maiores Notas</Text>}
      {top.map((film, i) => (
        <Text key={String(i)} className={body}>
          {film.title ?? 'Fora do catálogo'} · {film.rating}/10
        </Text>
      ))}
      <Text className={body}>Sessões: {sessions}</Text>
      {favouriteChoice && (
        <Text className={body}>
          Filme escolhido favorito: {chosenTitle(favouriteChoice)}
        </Text>
      )}
    </>
  )
}
