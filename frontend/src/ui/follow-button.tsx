import { followSubmit } from '#/content/social-mutations'
import type { FollowNotice } from '#/content/follows'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { ValidatedForm } from './post-form'
import { FOLLOW } from './social-labels'

// The follow button of `/u/<handle>` (#599, map #459; on the design system
// in #993), for a logged-in Pessoa on someone else's Perfil: "Seguir", the
// Perfil's one red button, the whole width under the thumb, while she does
// not follow it; "Você segue Ana." and a secondary "Deixar de seguir" once
// she does. A plain form (`POST /u/<handle>/seguir`), so it works before
// the JavaScript; the answer comes back with `?seguir=` and says what
// happened. Right after Seguir, that answer takes the place of "Você segue
// Ana.": one line, not two (#929).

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
    <div className="flex flex-col gap-2">
      {notice === 'falha' ? (
        <Notice tone="alert">{FOLLOW.notices.falha}</Notice>
      ) : (
        notice &&
        (notice !== 'seguindo' || following) && (
          <Notice tone="ok">{FOLLOW.notices[notice](name)}</Notice>
        )
      )}
      <ValidatedForm
        submit={followSubmit}
        values={{ acao: following ? 'deixar' : 'seguir' }}
        action={`/u/${encodeURIComponent(handle)}/seguir`}
        label={FOLLOW.label(name)}
        className="flex flex-wrap items-center gap-x-3 gap-y-2"
      >
        {(busy) => (
          <>
            {following && notice !== 'seguindo' && (
              <p className="flex-1 text-body-m text-fg">
                {FOLLOW.youFollow(name)}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className={
                following
                  ? buttonClass({ variant: 'secondary' })
                  : buttonClass({ variant: 'primary', className: 'w-full' })
              }
            >
              {following ? FOLLOW.unfollow : FOLLOW.follow}
            </button>
          </>
        )}
      </ValidatedForm>
    </div>
  )
}
