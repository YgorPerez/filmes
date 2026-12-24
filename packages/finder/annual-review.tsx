import { useState } from 'react'
import { Platform, Share, Text, View } from 'react-native'
import { Image } from './image'
import { FinderDevice } from './device'
import { Choice, primaryLabel } from './access'
import { body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import type { ReviewPage } from './stats-area'
import { StatsFrame, Waiting, type StatsLook } from './stats-frame'
import { nothingSeen, STATS_KINDS, STATS_PAGE } from './stats-page'
import { useVisit } from './stats-place'
import { REVIEW, reviewLead, reviewTitle } from './stats-review'
import { Chips } from './stats-rows'
import { Numbers, Section } from './stats-sections'
import { Parts, PartsPage } from './stats-together'
import type { StatsVisit } from './stats-visit'
import { toast } from './toast'
import { useBroughtIn } from './use-landing'

// Each Retrospectiva on the phone and the TV (#2368, #3196, spec #3166, D26): a Pessoa's, her year's story over the
// whole of her Estatísticas of that year (#3323), and a Casa's, the parts of its own. What is on each comes from what the site reads.

function ShareReview({
  path,
  household,
}: {
  path: string
  household: boolean
}) {
  const [qr, setQr] = useState<string>()
  // The TV's opens under its button, past the foot of the screen.
  const brought = useBroughtIn()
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
        <View {...brought} className="self-start">
          <Image
            source={{ uri: qr }}
            accessibilityLabel="QR da Retrospectiva"
            className="w-[200px] h-[200px]"
          />
        </View>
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
  const year = asked.year ?? page?.review.year ?? 0
  const short = `Retrospectiva de ${year}`
  const scope = page?.story && { ...page.story.scope, kind: asked.kind, year }
  const { own = false, name = '' } = scope ?? {}
  // The choices stay as the page under them changes: so does the remote.
  return (
    <StatsFrame visit={visit} look={look} who={{ own, name }} title={short}>
      <BackLink label={from} preferred={left === null} onPress={back} />
      <PageTitle>{scope ? reviewTitle(scope) : short}</PageTitle>
      {page && (
        <Text className={body}>
          {scope ? reviewLead(scope) : page.review.name}
        </Text>
      )}
      {page && (
        <View className="gap-3">
          {scope && (
            <Chips
              label={STATS_PAGE.kinds}
              options={STATS_KINDS.map((one) => ({
                id: one.kind,
                label: one.label,
              }))}
              value={asked.kind}
              choose={(kind) => void visit.open({ ...asked, kind })}
            />
          )}
          <Chips
            label={STATS_PAGE.years}
            options={page.years.map((one) => ({
              id: String(one),
              label: String(one),
            }))}
            value={String(year)}
            choose={(id) => void visit.open({ ...asked, year: Number(id) })}
          />
        </View>
      )}
      {page && status === 'ready' ? <Told page={page} /> : <Waiting />}
    </StatsFrame>
  )
}

function Told({ page: { review, view, story } }: { page: ReviewPage }) {
  if ('soon' in review)
    return (
      <Text className={body}>A Retrospectiva {REVIEW.soon(review.year)}.</Text>
    )
  if (story?.empty)
    return <Text className={body}>{nothingSeen(story.scope)}</Text>
  return (
    <>
      {review.sharePath && (
        // Its QR is of one address.
        <ShareReview
          key={review.sharePath}
          path={review.sharePath}
          household={view !== null}
        />
      )}
      {story && <Story told={story.told} />}
      {view &&
        ('withFeedback' in review && review.sessions === 0 ? (
          <Text className={body}>{REVIEW.noSessions(review.year)}</Text>
        ) : (
          <PartsPage page={view} />
        ))}
    </>
  )
}

/** The year, in the order `reviewPage` gives it. */
function Story({
  told: { page, sections },
}: {
  told: NonNullable<ReviewPage['story']>['told']
}) {
  return (
    <View className="gap-section">
      <Numbers page={page} />
      {sections.map((one) =>
        one.section === 'story' ? (
          <Parts key={one.id} parts={[one.part]} />
        ) : (
          <Section key={one.id} section={one} page={page} />
        ),
      )}
    </View>
  )
}
