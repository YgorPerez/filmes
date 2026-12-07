import { MY_LISTS } from '#/content/list-form'
import type { ProfileNotice } from '#/content/profile'
import { buttonClass } from './ds/button'
import { Alert, Notice } from './kit/status'
import { Panel } from './ds/panel'
import { PROFILE_SWITCH } from './profile.copy'

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless
// she closes it here, and "Ver meu perfil" opens it as anyone sees it. The
// switch is a button in a plain form (`POST /perfil/publico`), so it works
// before the JavaScript; it comes back with `?perfil=` and says what
// happened.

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
  return (
    <Panel
      id="perfil"
      title={text.title}
      aside={open ? text.on : text.off}
      lead={text.lead}
    >
      {notice === 'falha' ? (
        <Alert>{text.notices.falha}</Alert>
      ) : (
        notice && <Notice>{text.notices[notice]}</Notice>
      )}
      <div className="flex flex-wrap items-center gap-md">
        <form method="post" action="/perfil/publico">
          <input type="hidden" name="publico" value={open ? 'nao' : 'sim'} />
          <button
            type="submit"
            role="switch"
            aria-checked={open}
            className={buttonClass({ variant: 'secondary' })}
          >
            <span
              aria-hidden
              className={`relative inline-block h-[22px] w-[38px] rounded-pill border-(length:--border-width-stroke) ${open ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
            >
              <span
                className={`absolute top-[2px] size-[14px] rounded-pill ${open ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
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
