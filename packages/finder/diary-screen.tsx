// Her Diário on the phone and the TV (#2983, map #2937 D31), and the one of a Perfil: the months of posters, the pages
// that come as she nears the end, and the sheet of the entry she opens.
import { useCallback, useRef, useState } from 'react'
import { Text } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { DIARY } from './diary'
import { readDiary } from './diary-blocks'
import { DiaryEntrySheet, type EditDiary } from './diary-entry'
import { DiaryGrid } from './diary-grid'
import { EpisodeHistory } from './episode-history'
import { PageTitle } from './page-parts'
import { appendPage } from './personal'
import { seenText } from './seen-words'
import { Busy, Failed, type OpenTitle, type SocialNav } from './social-parts'
import type { HistoryView, HistoryWatchView } from './social-views'

type Change = (next: HistoryView) => void
/** The page after `before`; the first without it. */
type ReadPage = (before?: string | null) => Promise<HistoryView>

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
  read: ReadPage
  television: boolean
  nav?: SocialNav
  openTitle?: OpenTitle
  edit?: EditDiary
}) {
  const [entry, setEntry] = useState<HistoryWatchView | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const reading = useRef(false)
  const { next } = history
  const more = useCallback(async () => {
    if (!next || reading.current) return
    reading.current = true
    setStatus('busy')
    try {
      const page = await read(next)
      change({ ...appendPage(history, page), series: history.series })
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
    reading.current = false
  }, [next, read, change, history])
  // One that failed waits for her.
  const reachEnd = useCallback(() => {
    if (status === 'idle') void more()
  }, [status, more])
  const close = useCallback(() => setEntry(null), [])
  return (
    <>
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
          <Text className={label}>
            {status === 'failed' ? DIARY.pages.retry : DIARY.pages.more}
          </Text>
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
            await readDiary(read, history.items.length).then(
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
  const empty = history.items.length === 0 && !history.series?.length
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
          change(await readDiary(read, history.items.length))
        }}
        openTitle={openTitle}
      />
      {empty && (
        <>
          <Text className={label}>{DIARY.empty.title}</Text>
          <Text className={body}>{DIARY.empty.body}</Text>
        </>
      )}
      {history.items.length > 0 && <DiaryPosters {...posters} />}
    </>
  )
}
