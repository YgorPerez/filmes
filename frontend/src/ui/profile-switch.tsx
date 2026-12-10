import { MY_LISTS } from '#/content/list-form'
import type { ProfileNotice } from '#/content/profile'
import { buttonClass } from './ds/button-class'
import { useFetchForm } from './kit/fetch-form'
import { Alert, PlainNotice, PostFailed } from './kit/status'
import { Panel } from './ds/panel'
import { PROFILE_SWITCH } from './profile.copy'

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless
// she closes it here, and "Ver meu Perfil" opens it as anyone sees it. The
// switch is a button in a plain form (`POST /perfil/publico`), so it works
// before the JavaScript; it comes back to the Conta tab with `?perfil=` and
// says what happened. With the JavaScript it posts by `fetch` and flips as
// she taps, until the page's answer says how it stands (#1041).

export function ProfileSwitch({
  handle,
  open,
  notice,
}: {
  handle: string
  open: boolean
  notice?: ProfileNotice
}) {
  const text = PROFILE_SWITCH
  const { onSubmit, busy, failed } = useFetchForm()
  // While the post runs, the switch already shows where it goes.
  const shown = busy === null ? open : !open
  return (
    <Panel
      id="perfil"
      title={text.title}
      aside={shown ? text.on : text.off}
      lead={text.lead}
    >
      {notice === 'falha' ? (
        <Alert>{text.notices.falha}</Alert>
      ) : (
        notice && <PlainNotice>{text.notices[notice]}</PlainNotice>
      )}
      <div className="flex flex-wrap items-center gap-md">
        <form method="post" action="/perfil/publico" onSubmit={onSubmit}>
          <PostFailed failed={failed} />
          <input type="hidden" name="publico" value={open ? 'nao' : 'sim'} />
          <button
            type="submit"
            role="switch"
            aria-checked={shown}
            aria-busy={busy !== null || undefined}
            className={buttonClass({ variant: 'secondary' })}
          >
            <span
              aria-hidden
              className={`relative inline-block h-[22px] w-[38px] rounded-pill border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${shown ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
            >
              <span
                className={`absolute top-[2px] size-[14px] rounded-pill transition-[left] duration-(--duration-state) ${shown ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
              />
            </span>
            {text.switchLabel}
          </button>
        </form>
        <a href={`/u/${handle}`} className={buttonClass({ variant: 'quiet' })}>
          {text.see}
        </a>
        <a href={MY_LISTS} className={buttonClass({ variant: 'quiet' })}>
          {text.lists}
        </a>
      </div>
    </Panel>
  )
}
