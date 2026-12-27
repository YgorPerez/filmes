import {
  EPISODE_COMMENTS,
  type EpisodeConversation,
} from '@filmes/finder/social-views'
import { FEED_ITEM } from '@filmes/finder/feed-words'
import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { readFailed } from '@filmes/finder/failure-report'
import { readEpisodeComments } from '#/content/episode-comments'
import { isReactionAnswer } from '#/content/reaction-search'
import { Button, PendingLine } from './ds/button'
import { usePageClient } from './page-client'
import { moderationSearch } from '#/content/moderation-search'
import { MODERATION } from './account-labels'
import { EpisodeReplies, NewComment } from './profile'
import { PostAnswers } from './post-form'
import { REACTIONS } from './social-labels'

type Thread = { target: string; viewer: string; back: string }

export default function EpisodeComments({ target, viewer, back }: Thread) {
  const [reveal, show] = useState(false)
  const data = { target, viewer, reveal }
  const read = useInfiniteQuery(
    {
      queryKey: ['episode-comments', data],
      initialPageParam: 1,
      queryFn: ({ pageParam }) =>
        readEpisodeComments({ data: { ...data, page: pageParam } }).catch(
          readFailed,
        ),
      getNextPageParam: (last) => (last?.more ? last.page + 1 : undefined),
      gcTime: 0,
    },
    usePageClient(),
  )
  if (read.isPending) return <PendingLine label={EPISODE_COMMENTS.title} />
  const pages = read.data?.pages
  const first = pages?.[0]
  if (
    read.isError ||
    !pages ||
    first?.watched === undefined ||
    pages.some((page) => page?.watched === undefined)
  )
    return <p role="alert">{EPISODE_COMMENTS.failed}</p>
  const comments = pages.flatMap((page) => page?.comments ?? [])
  return (
    <Conversation
      viewer={viewer}
      back={back}
      thread={{ ...first, comments }}
      reveal={reveal}
      open={() => show(true)}
      refresh={() => void read.refetch()}
      more={
        read.hasNextPage ? (
          <Button
            variant="secondary"
            disabled={read.isFetchingNextPage}
            onClick={() => void read.fetchNextPage()}
          >
            {EPISODE_COMMENTS.more}
          </Button>
        ) : null
      }
    />
  )
}

export function Conversation({
  thread,
  viewer,
  back,
  reveal,
  open,
  refresh,
  more,
}: {
  thread: EpisodeConversation
  viewer: string
  back: string
  reveal: boolean
  open: () => void
  refresh: () => void
  more?: React.ReactNode
}) {
  const { total, watched, target, comments } = thread
  const [notice, say] = useState('')
  const [editing, edit] = useState<string>()
  const answer = (to: string) => {
    const url = new URL(to, window.location.origin)
    const result = url.searchParams.get('reacao')
    const { moderacao, 'moderacao-erro': refusal } = moderationSearch(
      Object.fromEntries(url.searchParams),
    )
    if (isReactionAnswer(result)) {
      if (result === 'editado') edit(undefined)
      say(REACTIONS.answers[result])
    } else if (moderacao) say(MODERATION.notices[moderacao])
    else if (refusal) say(MODERATION.refusals[refusal])
    else if (url.hash === '#curtidas') say('')
    else return false
    refresh()
    return true
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-title-s">{FEED_ITEM.comments(total)}</p>
      {!watched && !reveal ? (
        <>
          <p className="text-body-m text-fg-2">{EPISODE_COMMENTS.warning}</p>
          <Button onClick={open}>{EPISODE_COMMENTS.reveal}</Button>
        </>
      ) : (
        <PostAnswers onAnswer={answer}>
          <EpisodeReplies
            edit={edit}
            answer={answer}
            admin={thread.admin}
            comments={comments}
            viewer={viewer}
            editing={editing}
            back={back}
          />
          {more}
          {notice && <p role="status">{notice}</p>}
          <NewComment key={total} target={target} back={back} />
        </PostAnswers>
      )}
    </div>
  )
}
