import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import type { PublicCommentJson } from '@filmes/engine'
import type { ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { CommentThread } from './comment-thread'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { HeartButton } from './heart-button'
import { DONE_ANSWERS, REACTIONS } from './reactions.copy'

// Curtidas and Comentários públicos under an item (#602, map #459; on the
// design system in #993): the heart, what the last post said, the
// comments and their form. One line on a page that has the item's
// `ReactionsData` (`readReactions`): an entry of the Diário on its page, a
// Lista (#596) on hers. Nobody logged in reads them, with the way in.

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
      className="flex scroll-mt-4 flex-col gap-5 border-t border-line pt-5 font-ui text-fg"
    >
      <HeartRow data={data} back={back} />
      {notice}
      {answer && (
        <Notice tone={DONE_ANSWERS.has(answer) ? 'ok' : 'alert'}>
          {REACTIONS.answers[answer]}
        </Notice>
      )}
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
    <div className="flex flex-wrap items-center gap-3">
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
        <AppLink href="/entrar" className={buttonClass({ variant: 'quiet' })}>
          {REACTIONS.signIn}
        </AppLink>
      )}
    </div>
  )
}
