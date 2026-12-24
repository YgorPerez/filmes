import { useState } from 'react'
import { Image, Platform, Share, Text, View } from 'react-native'
import { FinderDevice } from './device'
import { Choice, primaryLabel } from './access'
import { body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import type { Review } from './personal-stats'
import type { ReviewPage } from './stats-area'
import { StatsFrame, Waiting, type StatsLook } from './stats-frame'
import { Most, Rankings } from './stats-most'
import {
  nothingSeen,
  STATS_KINDS,
  STATS_PAGE,
  statsPage,
  type StatsKind,
} from './stats-page'
import { useVisit } from './stats-place'
import { reviewYears } from './stats-review'
import { Chips } from './stats-rows'
import { Chart, Counts, Time } from './stats-sections'
import { Parts, PartsPage } from './stats-together'
import type { StatsVisit } from './stats-visit'
import { toast } from './toast'

// Each Retrospectiva on the phone and the TV (#2368, #3196, spec #3166, D26): a Pessoa's, her year's story over the
// charts of her Estatísticas, and a Casa's, the parts of its own. What is on each comes from what the site reads.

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

export function AnnualReview({
  visit,
  look,
  from,
  back,
}: {
  visit: StatsVisit<ReviewPage>
  look: StatsLook
  from: string
  back: () => void
}) {
  const { asked, page, status } = useVisit(visit)
  const [left] = useState(() => visit.get().left)
  const title = `Retrospectiva de ${asked.year}`
  const { own = false, name = '' } = page?.story?.scope ?? {}
  return (
    <StatsFrame visit={visit} look={look} who={{ own, name }} title={title}>
      <BackLink label={from} preferred={left === null} onPress={back} />
      <PageTitle>{title}</PageTitle>
      {page && <Text className={body}>{page.review.name}</Text>}
      {page && (
        <Kinds
          review={page.review}
          kind={asked.kind}
          choose={(kind) => void visit.open({ ...asked, kind })}
        />
      )}
      {page && (
        <Years
          review={page.review}
          year={asked.year ?? page.review.year}
          choose={(year) => void visit.open({ ...asked, year })}
        />
      )}
      {page && status === 'ready' ? <Told page={page} /> : <Waiting />}
    </StatsFrame>
  )
}

const KINDS = STATS_KINDS.filter(({ kind }) => kind !== 'anime')

/** What the story counts, once she has a Série de TV in the year. */
function Kinds({
  review,
  kind,
  choose,
}: {
  review: Review
  kind: StatsKind
  choose: (kind: StatsKind) => void
}) {
  if (!('shows' in review) || review.shows.episodes + review.shows.shows === 0)
    return null
  return (
    <Chips
      label={STATS_PAGE.kinds}
      options={KINDS.map((one) => ({ id: one.kind, label: one.label }))}
      value={kind}
      choose={choose}
    />
  )
}

/** The open years of a Casa's (#3325); one alone is no choice. */
function Years({
  review,
  year,
  choose,
}: {
  review: Review
  year: number
  choose: (year: number) => void
}) {
  if (!('years' in review) || !review.years) return null
  return (
    <Chips
      label={STATS_PAGE.years}
      options={reviewYears(review.years, year).map((one) => ({
        id: String(one),
        label: String(one),
      }))}
      value={String(year)}
      choose={(id) => choose(Number(id))}
    />
  )
}

function Told({ page: { review, view, story } }: { page: ReviewPage }) {
  if ('soon' in review)
    return (
      <Text className={body}>
        A Retrospectiva abre em 1º de dezembro de {review.year}.
      </Text>
    )
  return (
    <>
      {story && <Story story={story} />}
      {view &&
        ('withFeedback' in review && review.sessions === 0 ? (
          <Text className={body}>
            Nenhuma Sessão saiu desta Casa em {review.year}.
          </Text>
        ) : (
          <PartsPage page={view} />
        ))}
      {review.sharePath && (
        <ShareReview path={review.sharePath} household={view !== null} />
      )}
    </>
  )
}

/** The story, read top to bottom, as the site's. */
function Story({
  story: { parts, values, scope },
}: {
  story: NonNullable<ReviewPage['story']>
}) {
  if (values.titles === 0)
    return <Text className={body}>{nothingSeen(scope)}</Text>
  const page = statsPage(values, scope)
  return (
    <View className="gap-section">
      <View className="gap-2">
        <Time time={page.time} />
        <Counts part="counts" label={STATS_PAGE.counts} counts={page.counts} />
      </View>
      <Parts parts={parts.filter(({ id }) => id !== 'sessoes')} />
      {page.calendar && (
        <Chart part="calendar" chart={page.calendar}>
          <Counts
            wide
            part="facts"
            label={STATS_PAGE.facts}
            counts={page.facts}
          />
        </Chart>
      )}
      <Most most={page.most} />
      <Parts parts={parts.filter(({ id }) => id === 'sessoes')} />
      <Rankings page={page} />
    </View>
  )
}
