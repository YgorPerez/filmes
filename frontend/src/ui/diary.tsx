import { useCallback, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { DIARY } from '@filmes/finder/diary'
import { anyKind } from '@filmes/finder/kind-choices'
import { seenText } from '@filmes/finder/seen-words'
import {
  seriesLabel,
  seasonLabel,
  episodeLabel,
  type HistorySeries,
} from '@filmes/finder/social-views'
import { HISTORY_PATH } from '#/content/history-paths'
import { removeEpisode } from '#/content/film-page'
import type { HistoryNotice } from '#/content/person-action'
import type { HistoryCard } from '#/platform/lists'
import { YOU_BACK } from './dates'
import type { KindCut } from '#/content/kinds-address'
import { DiaryEntry } from './diary-entry'
import { DiaryKinds, DiaryMonths } from './diary-grid'
import type { DiaryView } from './diary-view'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { Alert, EmptyState } from './ds/notice'
import { Screen } from './ds/page-head'
import { Toast, ToastRegion } from './ds/toast'
import type { MorePages } from './feed'

// `/diario`, her Diário (#2983, map #2937 D31; the Histórico of #1743): every time she saw a title, from every source, as
// posters by month (`diary-grid.tsx`). A tap opens the entry (`diary-entry.tsx`), where Editar and Apagar are; a post
// that goes through closes it and is said in a toast, and the posters stay where she was. Her marked Episódios, which
// her Perfil never shows, are one closed row over the months.

/** `diary` is null when the engine cannot run here. */
export function DiaryScreen({
  diary,
  notice,
  more,
  onPosted,
  onNoticeSeen,
  kinds = {},
  onKinds = () => undefined,
}: Partial<KindCut> & {
  diary: DiaryView | null
  notice?: HistoryNotice
  more?: MorePages
  onPosted: () => void
  onNoticeSeen: () => void
}) {
  return (
    <Screen
      title={DIARY.title}
      lead={
        diary !== null && (diary.items.length > 0 || anyKind(kinds))
          ? seenText(diary.counts)
          : undefined
      }
      back={YOU_BACK}
      wide
      actions={<Register />}
    >
      {diary === null ? (
        <Alert>{DIARY.refusals.indisponivel}</Alert>
      ) : (
        <Entries
          diary={diary}
          more={more}
          onPosted={onPosted}
          kinds={kinds}
          onKinds={onKinds}
        />
      )}
      <ToastRegion>
        {notice && (
          <Toast
            key={notice}
            tone="ok"
            message={DIARY.notices[notice]}
            closeAfter={6000}
            onClose={onNoticeSeen}
          />
        )}
      </ToastRegion>
    </Screen>
  )
}

function Register() {
  return (
    <AppLink
      href="/explorar"
      aria-label={DIARY.registerHint}
      className={buttonClass({ variant: 'secondary', size: 'compact' })}
    >
      <Icon name="plus" size={18} />
      {DIARY.register}
    </AppLink>
  )
}

function Entries({
  diary,
  more,
  onPosted,
  kinds,
  onKinds,
}: KindCut & {
  diary: DiaryView
  more?: MorePages
  onPosted: () => void
}) {
  const [entry, setEntry] = useState<HistoryCard | null>(null)
  const [open, setOpen] = useState(false)
  const show = useCallback((item: HistoryCard) => {
    setEntry(item)
    setOpen(true)
  }, [])
  const opens = useMemo(() => ({ open: show }), [show])
  const { series = [], items } = diary
  return (
    <>
      {series.length > 0 && <Episodes series={series} />}
      <DiaryKinds
        diary={diary}
        kinds={kinds}
        path={HISTORY_PATH}
        onKinds={onKinds}
      />
      {items.length > 0 && (
        <DiaryMonths diary={diary} more={more} opens={opens} />
      )}
      {items.length === 0 && !anyKind(kinds) && series.length === 0 && (
        <EmptyState icon="film" title={DIARY.empty.title}>
          {DIARY.empty.body}
        </EmptyState>
      )}
      {entry && (
        <DiaryEntry
          item={entry}
          open={open}
          onClose={() => setOpen(false)}
          onPosted={onPosted}
        />
      )}
    </>
  )
}

function useEpisodeRemoval() {
  const client = useQueryClient()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function remove(episode: string) {
    setStatus('busy')
    try {
      if (!(await removeEpisode({ data: episode }))) {
        setStatus('failed')
        return
      }
      await client.invalidateQueries({ queryKey: ['historico'] })
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }
  return { status, remove }
}

const FOLD =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-title-s select-none focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden'

function Chevron() {
  return (
    <Icon
      name="chevronDown"
      size={20}
      className="shrink-0 text-fg-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
    />
  )
}

/** Her marked Episódios, by series and season; an × takes one she may take off. */
function Episodes({ series }: { series: readonly HistorySeries[] }) {
  const { status, remove } = useEpisodeRemoval()
  return (
    <details className="rounded-md border border-line bg-raised px-4">
      <summary className={FOLD}>
        <span className="flex min-w-0 flex-col py-2">
          {DIARY.episodes}
          <span className="text-caption font-normal text-fg-2">
            {DIARY.episodesHint}
          </span>
        </span>
        <Chevron />
      </summary>
      {status === 'failed' && <Alert>{DIARY.episodeRefused}</Alert>}
      {series.map((item) => (
        <details key={item.show} className="border-t border-line">
          <summary className={FOLD}>
            {seriesLabel(item)}
            <Chevron />
          </summary>
          {item.seasons.map((group) => (
            <details key={group.season} className="pl-3">
              <summary className={FOLD}>
                {seasonLabel(group)}
                <Chevron />
              </summary>
              <ul>
                {group.episodes.map((mark) => (
                  <li
                    key={mark.episode}
                    className="flex min-h-11 items-center justify-between gap-2 text-body-m text-fg-2"
                  >
                    {episodeLabel(mark)}
                    {mark.editable && (
                      <button
                        type="button"
                        aria-label={DIARY.unmark(mark.code ?? mark.title)}
                        disabled={status === 'busy'}
                        onClick={() => void remove(mark.episode)}
                        className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-50"
                      >
                        <Icon name="close" size={18} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </details>
      ))}
    </details>
  )
}
