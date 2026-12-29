// Para ver of who signed in on a phone that is in no Casa (#3684): its row in Sua Conta, and its page over it. Nothing
// plays there and the app has no page of a title, so a press opens the title on the site.
import { useCallback, useMemo } from 'react'
import { actionFailed } from './app-failure-report'
import { REMOVE_CONTINUE } from './remove-continue'
import { toast } from './toast'
import type { PageEvent } from './page-cache'
import type { PersonalClient } from './personal'
import type { PosterSize } from './poster-size'
import { useRead } from './social-parts'
import { theme } from './theme'
import type { ToWatchCard } from './to-watch'
import { ToWatchArea } from './to-watch-area'
import type { ToWatchList } from './to-watch-list'
import { ToWatchRow } from './to-watch-row'
import { useFreshToWatch } from './use-fresh-to-watch'
import { useViewport } from './viewport-root'

/** What the site opens for her, and the posters as she chose them. */
export type AccountToWatch = {
  posterSize: PosterSize
  title: (film: ToWatchCard) => void
  explore: () => void
}

type Listen = (listener: (event: PageEvent) => void) => () => void

/** The room a page of hers takes, with its margins (`pageRoom`). */
const PAGE = 560 + 2 * theme.spacing.gutter

export function AccountToWatchPage({
  account,
  person,
  list,
  listen,
  opens,
  back,
  from,
}: {
  account: Pick<PersonalClient, 'toWatch' | 'hideProgress' | 'tracking'>
  person: string
  list: ToWatchList
  listen?: Listen
  opens: AccountToWatch
  back: () => void
  from: string
}) {
  const { width } = useViewport()
  const { title } = opens
  useFreshToWatch(
    listen,
    useCallback(() => void list.renew(), [list]),
  )
  const actions = useMemo(
    () => ({
      press: title,
      tracking: account.tracking(person),
      sheet: {
        open: title,
        play: title,
        resumes: () => false,
        remove: ({ id }: ToWatchCard) => {
          void account.hideProgress(person, id).then(
            () => toast(REMOVE_CONTINUE.done),
            (error) => {
              actionFailed('remove_continue', error, [person])
              toast(REMOVE_CONTINUE.failed)
            },
          )
        },
      },
    }),
    [account, person, title],
  )
  return (
    <ToWatchArea
      list={list}
      owner={person}
      read={account.toWatch}
      television={false}
      width={Math.min(width, PAGE)}
      posterSize={opens.posterSize}
      actions={actions}
      explore={opens.explore}
      back={back}
      from={from}
    />
  )
}

export function AccountToWatchRow({
  account,
  listen,
  opens,
  all,
}: {
  account: Pick<PersonalClient, 'toWatch'>
  listen?: Listen
  opens: AccountToWatch
  all: () => void
}) {
  const { toWatch } = account
  const { value, revisit } = useRead(useCallback(() => toWatch({}), [toWatch]))
  useFreshToWatch(listen, revisit)
  return (
    <ToWatchRow
      view={value === 'missing' ? 'failed' : value}
      all={all}
      press={opens.title}
    />
  )
}
