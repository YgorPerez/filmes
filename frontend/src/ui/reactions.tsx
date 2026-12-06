import type { ReactNode } from 'react'
import type { PublicCommentJson } from '@filmes/engine'
import type { ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { CommentThread } from './comment-thread'
import { HeartButton } from './heart-button'
import { Alert, Notice } from './kit/status'
import { DONE_ANSWERS, REACTIONS } from './reactions.copy'

// Curtidas and Comentários públicos under an item (#602, map #459): the
// heart, what the last post said, the comments and their form. One line
// on a page that has the item's `ReactionsData` (`readReactions`): an entry
// of the Diário on its page, a Lista (#596) on hers. Nobody logged in
// reads them, with the way in.

export function Reactions({
  data,
  back,
  answer,
  editing,
  moderation,
  notice,
}: {
  data: ReactionsData
  /** This page's path, where the posts come back. */
  back: string
  /** `?reacao=`: what the last post did, or why not. */
  answer?: ReactionAnswer
  /** `?comentario=`: the comment whose edit form is open. */
  editing?: string
  /** Denunciar and Ocultar on a comment (`comment-moderation.tsx`). */
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said (`ModerationStatus`). */
  notice?: ReactNode
}) {
  return (
    <section
      id="curtidas"
      aria-label={REACTIONS.title}
      className="flex scroll-mt-2xl flex-col gap-xl"
    >
      <HeartRow data={data} back={back} />
      {notice}
      {answer &&
        (DONE_ANSWERS.has(answer) ? (
          <Notice>{REACTIONS.answers[answer]}</Notice>
        ) : (
          <Alert>{REACTIONS.answers[answer]}</Alert>
        ))}
      <CommentThread
        target={data.target}
        comments={data.comments}
        total={data.total}
        more={data.more}
        owner={data.owner}
        viewer={data.viewer}
        back={back}
        editing={editing}
        moderation={moderation}
      />
    </section>
  )
}

/** The heart, by who looks, and the way in for nobody logged in. */
function HeartRow({ data, back }: { data: ReactionsData; back: string }) {
  const { viewer } = data
  return (
    <div className="flex flex-wrap items-center gap-md">
      <HeartButton
        target={data.target}
        hearts={data.hearts}
        hearted={data.hearted}
        state={
          viewer === null ? 'signed-out' : viewer === data.owner ? 'own' : 'can'
        }
        back={back}
      />
      {viewer === null && (
        <a
          href="/entrar"
          className="text-link text-ink-2 underline underline-offset-3"
        >
          {REACTIONS.signIn}
        </a>
      )}
    </div>
  )
}
