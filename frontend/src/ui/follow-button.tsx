import type { FollowNotice } from '#/content/follows'
import { buttonVariants } from './kit/button-variants'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'
import { FOLLOW } from './follow.copy'

// The follow button of `/u/<handle>` (#599, map #459), for a logged-in
// Pessoa on someone else's Perfil: "Seguir" while she does not follow it,
// and "Você segue Ana." with "Deixar de seguir" once she does. A plain
// form (`POST /u/<handle>/seguir`), so it works before the JavaScript; the
// answer comes back with `?seguir=` and says what happened. Right after
// Seguir, that answer takes the place of "Você segue Ana.": one line, not
// two (#929).

export function FollowButton({
  handle,
  name,
  following,
  notice,
}: {
  handle: string
  name: string
  following: boolean
  notice?: FollowNotice
}) {
  return (
    <div className="flex flex-col gap-md">
      {notice === 'falha' ? (
        <Alert>{FOLLOW.notices.falha}</Alert>
      ) : (
        notice &&
        (notice !== 'seguindo' || following) && (
          <Notice>{FOLLOW.notices[notice](name)}</Notice>
        )
      )}
      <PostForm
        action={`/u/${encodeURIComponent(handle)}/seguir`}
        label={FOLLOW.label(name)}
        className="flex flex-wrap items-center gap-md"
      >
        {(busy) => (
          <>
            <input
              type="hidden"
              name="acao"
              value={following ? 'deixar' : 'seguir'}
            />
            {following && notice !== 'seguindo' && (
              <p className="text-meta text-ink-2">{FOLLOW.youFollow(name)}</p>
            )}
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({
                variant: following ? 'option' : 'primary',
              })}
            >
              {following ? FOLLOW.unfollow : FOLLOW.follow}
            </button>
          </>
        )}
      </PostForm>
    </div>
  )
}
