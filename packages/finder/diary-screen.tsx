// Her Diário on the phone and the TV (#2983, map #2937 D31), and the one of a Perfil: the months of posters, the pages
// that come as she nears the end, and the sheet of the entry she opens.
import { useCallback, useRef, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { NotOpened } from './not-opened'
import { Choice, label } from './access'
import { body } from './cinema'
import { DIARY } from './diary'
import { readDiary, type ReadDiary } from './diary-blocks'
import { DiaryEntrySheet, type EditDiary } from './diary-entry'
import { DiaryGrid, DiaryPoster } from './diary-grid'
import { EpisodeHistory } from './episode-history'
import { anyKind, NONE_OF_KINDS, type KindFields } from './kind-choices'
import { KindSeats } from './kind-seats'
import { BackLink, PageTitle } from './page-parts'
import { appendPage } from './personal'
import { SectionHead } from './profile-top'
import { LATEST, latestDay, PROFILE_WORDS } from './profile-words'
import { seenText } from './seen-words'
import {
  Busy,
  Failed,
  useRead,
  type OpenTitle,
  type SocialNav,
} from './social-parts'
import { useWideRow } from './use-wide-row'
import type { HistoryView, HistoryWatchView } from './social-views'

type Change = (next: HistoryView) => void

/** The posters of `history`, which grows as she nears its end. */
export function DiaryPosters({
  history,
  change,
  read,
  television,
  nav,
  openTitle,
  edit,
}: {
  history: HistoryView
  change: Change
  read: ReadDiary
  television: boolean
  nav?: SocialNav
  openTitle?: OpenTitle
  edit?: EditDiary
}) {
  const [entry, setEntry] = useState<HistoryWatchView | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const reading = useRef(false)
  const { next, cut } = history
  const more = useCallback(async () => {
    if (!next || reading.current) return
    reading.current = true
    setStatus('busy')
    try {
      const page = await read(next, cut)
      change({ ...appendPage(history, page), series: history.series, cut })
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
    reading.current = false
  }, [next, cut, read, change, history])
  // One that failed waits for her.
  const reachEnd = useCallback(() => {
    if (status === 'idle') void more()
  }, [status, more])
  const close = useCallback(() => setEntry(null), [])
  // The kinds she just chose, on the chips while their first page comes; a
  // later choice takes its place.
  const [chosen, setChosen] = useState<KindFields>()
  const asked = useRef(0)
  const cutBy = async (kinds: KindFields) => {
    const run = ++asked.current
    reading.current = true
    setChosen(kinds)
    setStatus('busy')
    const first = await readDiary(read, 0, kinds).catch(() => null)
    if (run !== asked.current) return
    reading.current = false
    setChosen(undefined)
    setStatus(first ? 'idle' : 'failed')
    if (first) change(first)
  }
  return (
    <>
      <KindSeats
        kinds={chosen ?? cut}
        held={history.kinds}
        go={(kinds) => void cutBy(kinds)}
      />
      {history.items.length === 0 && (
        <Text className={body}>{NONE_OF_KINDS}</Text>
      )}
      <DiaryGrid
        entries={history.items}
        open={setEntry}
        television={television}
        reachEnd={reachEnd}
      />
      {status === 'busy' && <Busy />}
      {status === 'failed' && <Failed>{DIARY.pages.failed}</Failed>}
      {next && status !== 'busy' && (
        <Choice onPress={() => void more()}>
          <Text className={label}>{DIARY.pages.more}</Text>
        </Choice>
      )}
      <DiaryEntrySheet
        entry={entry}
        nav={nav}
        openTitle={openTitle}
        television={television}
        close={close}
        edit={
          edit &&
          (async (post) => {
            const done = await edit(post)
            // The change is made: a read that fails leaves the page as it was.
            await readDiary(read, history.items.length, cut).then(
              change,
              () => undefined,
            )
            return done
          })
        }
      />
    </>
  )
}

/** Her own, the whole page: what she saw, counted, her Episódios in one row, then the months. */
export function DiaryPage({
  person,
  removeEpisode,
  ...posters
}: Parameters<typeof DiaryPosters>[0] & {
  /** Whose it is, on the Casa's TV. */
  person?: string
  removeEpisode: (episode: string) => Promise<void>
}) {
  const { history, change, read, openTitle } = posters
  const posted = history.items.length > 0 || anyKind(history.cut ?? {})
  const empty = !posted && !history.series?.length
  return (
    <>
      <PageTitle>{DIARY.title}</PageTitle>
      {(person || !empty) && (
        <Text className={body}>
          {[person, !empty && seenText(history.counts)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      )}
      <EpisodeHistory
        series={history.series ?? []}
        remove={async (episode) => {
          await removeEpisode(episode)
          change(await readDiary(read, history.items.length, history.cut))
        }}
        openTitle={openTitle}
      />
      {empty && (
        <>
          <Text className={label}>{DIARY.empty.title}</Text>
          <Text className={body}>{DIARY.empty.body}</Text>
        </>
      )}
      {posted && <DiaryPosters {...posters} />}
    </>
  )
}

/** The latest of a Perfil's Diário (#2984), and the way to the whole (`all`); a tap opens the entry's sheet. */
export function LatestEntries({
  history,
  today,
  all,
  nav,
}: {
  history: HistoryView
  today: string | undefined
  all: () => void
  nav: SocialNav
}) {
  const [entry, setEntry] = useState<HistoryWatchView | null>(null)
  const close = useCallback(() => setEntry(null), [])
  const day = useCallback((of: string) => latestDay(of, today), [today])
  const wide = useWideRow()
  const words = PROFILE_WORDS.diary
  if (history.items.length === 0) return null
  return (
    <View className="gap-2">
      <SectionHead
        title={words.title}
        action={words.all}
        label={words.allLabel}
        onPress={all}
      />
      <View className="-mx-1.5 flex-row flex-wrap gap-y-2">
        {history.items.slice(0, LATEST).map((item) => (
          <View key={item.id} className={wide ? 'w-1/6' : 'w-1/3'}>
            <DiaryPoster entry={item} open={setEntry} day={day} />
          </View>
        ))}
      </View>
      <DiaryEntrySheet
        entry={entry}
        nav={nav}
        openTitle={nav.openTitle}
        television={Platform.isTV}
        close={close}
      />
    </View>
  )
}

/** The whole Diário of a Perfil, as who looks may see it: read only, each entry's sheet leading to its Curtidas. */
export function ProfileDiaryScreen({
  nav,
  handle,
  name,
  asFollower = false,
  back,
  from,
}: {
  nav: SocialNav
  handle: string
  name: string
  asFollower?: boolean
  back: () => void
  from?: string
}) {
  const { account } = nav
  const read = useCallback(
    (before?: string | null, kinds?: KindFields) =>
      account.history(before, handle, asFollower, kinds),
    [account, handle, asFollower],
  )
  const first = useCallback(() => read(), [read])
  const { value, again, set } = useRead(first)
  const history = typeof value === 'object' ? value : null
  const posted =
    history !== null && (history.items.length > 0 || anyKind(history.cut ?? {}))
  if (value === 'failed') return <NotOpened again={again} />
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>{PROFILE_WORDS.diary.of(name)}</PageTitle>
      {value === 'busy' && <Busy />}
      {value === 'missing' && <Failed>Não foi possível abrir o Diário.</Failed>}
      {history && (
        <Text className={body}>
          {posted ? seenText(history.counts) : PROFILE_WORDS.diary.empty}
        </Text>
      )}
      {history && posted && (
        <DiaryPosters
          history={history}
          change={set}
          read={read}
          nav={nav}
          openTitle={nav.openTitle}
          television={Platform.isTV}
        />
      )}
    </>
  )
}
